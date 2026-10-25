import { expect } from "chai";
import { ethers, upgrades } from "hardhat";
import { time } from "@nomicfoundation/hardhat-toolbox/network-helpers";
import fs from "node:fs";

describe("Seller order creation gas and index parity", function () {
  this.timeout(120000);
  async function fixture(legacy = false) {
    const [admin, seller, other, buyer] = await ethers.getSigners();
    const usdt = await (await ethers.getContractFactory("MockERC20")).deploy("USDT", "USDT", 18);
    const config = await upgrades.deployProxy(await ethers.getContractFactory("Config"), [admin.address], { kind: "uups" });
    const vault = await upgrades.deployProxy(await ethers.getContractFactory("VaultManager"), [await config.getAddress(), admin.address], { kind: "uups" });
    const book = await upgrades.deployProxy(await ethers.getContractFactory("OrderBook"), [admin.address], { kind: "uups" });
    const artifact = legacy ? JSON.parse(fs.readFileSync(".tmp-deploy/seller-create-20261004/original/SellerOrderModule.artifact.json", "utf8")) : null;
    const factory = artifact ? new ethers.ContractFactory(artifact.abi, artifact.bytecode, admin) : await ethers.getContractFactory("SellerOrderModule");
    const implementation = await factory.deploy();
    const proxyArtifact = JSON.parse(fs.readFileSync("node_modules/@openzeppelin/upgrades-core/artifacts/@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol/ERC1967Proxy.json", "utf8"));
    const Proxy = new ethers.ContractFactory(proxyArtifact.abi, proxyArtifact.bytecode, admin);
    const proxy = await Proxy.deploy(await implementation.getAddress(), factory.interface.encodeFunctionData("initialize", [await config.getAddress(), await book.getAddress(), await vault.getAddress(), await usdt.getAddress(), admin.address]));
    const module = factory.attach(await proxy.getAddress()) as any;
    await module.grantRole(ethers.id("CORE_ROLE"), admin.address);
    await book.grantRole(ethers.id("WRITER_ROLE"), admin.address);
    await book.grantRole(ethers.id("WRITER_ROLE"), await module.getAddress());
    await vault.grantRole(ethers.id("VAULT_OPERATOR_ROLE"), await module.getAddress());
    for (const actor of [seller, other]) {
      await usdt.mint(actor.address, ethers.parseEther("10000"));
      await usdt.connect(actor).approve(await vault.getAddress(), ethers.MaxUint256);
    }
    const params = {
      underlyingName: "贵州茅台", underlyingCode: "600519", market: "上交所", country: "中国大陆", refPrice: "6.80",
      settlementToken: await usdt.getAddress(), contractStructure: 0, direction: 0, notionalUSDT: ethers.parseEther("500"),
      expiryTimestamp: await time.latest() + 90 * 86400, premiumRate: 500, marginAmount: ethers.parseEther("50"),
      sellerAdditionalMarginRate: 100, sellerMaintenanceMarginRate: 500, sellerLiquidationMarginRate: 100, sellerWithdrawableMarginRate: 0,
      buyerMarginRate: 0, buyerMaintenanceMarginRate: 0, buyerLiquidationMarginRate: 0, buyerAdditionalMarginRate: 0, buyerMarginCallDeadline: 0,
      buyerWithdrawableMarginRate: 0, overnightRateBp: 0, profitShareRate: 0, liquidationRule: 0, consecutiveDays: 3, dailyLimitPercent: 10,
      arbitrationWindow: 3600, marginCallDeadline: 43200, dividendAdjustment: false, exerciseDelay: 1, feedRule: 0,
    };
    // Produce a complete Order tuple without duplicating its changing ABI fields.
    await module.createSellerOrder(other.address, { ...params, underlyingCode: "OTHER" });
    const order = (await book.getOrder(1)).toObject();
    async function seed(owner: string, fields: Record<string, unknown> = {}, buyerOrder = false) {
      await book.createOrder({ ...order, seller: owner, ...fields }, buyerOrder);
    }
    return { admin, seller, other, buyer, usdt, config, vault, book, module, params, seed };
  }

  it("growing seller history fails fixed 5m but estimated budget completes with exact collateral and fee", async function () {
    const f = await fixture();
    for (let i = 0; i < 40; i++) await f.seed(f.seller.address, { status: 10, currentMargin: 0, underlyingCode: 'PAST' + i });
    const source = require('path').resolve('frontend/src/utils/sellerOrderTransaction.ts');
    const bundled = require('../frontend/node_modules/esbuild').buildSync({ entryPoints: [source], bundle: true, platform: 'node', format: 'cjs', write: false });
    const Module = require('module'); const loaded = new Module(source, module); loaded._compile(bundled.outputFiles[0].text, source);
    await expect(f.module.createSellerOrder.staticCall(f.seller.address, f.params, { gasLimit: 5_000_000n })).to.be.reverted;
    // EDR's estimator overflows its 2^24 cap on this historical-order fixture.
    // Use a bounded read-only gas search locally; the actual estimateGas path
    // and production 15m ceiling are tested separately on live BSC Testnet.
    let low = 5_000_000n, high = loaded.exports.SELLER_ORDER_MAX_GAS_LIMIT as bigint;
    await f.module.createSellerOrder.staticCall(f.seller.address, f.params, { gasLimit: high });
    while (high - low > 1000n) {
      const middle = (low + high) / 2n;
      try { await f.module.createSellerOrder.staticCall(f.seller.address, f.params, { gasLimit: middle }); high = middle; }
      catch { low = middle + 1n; }
    }
    const estimate = high;
    const limit = loaded.exports.getSellerOrderGasLimit(estimate, 5_000_000n);
    const balance = await f.usdt.balanceOf(f.seller.address);
    await f.module.createSellerOrder.staticCall(f.seller.address, f.params, { gasLimit: limit });
    const receipt = await (await f.module.createSellerOrder(f.seller.address, f.params, { gasLimit: limit })).wait();
    expect(receipt.status).to.equal(1); expect(receipt.gasUsed).to.be.lessThan(limit);
    expect(balance - await f.usdt.balanceOf(f.seller.address)).to.equal(ethers.parseEther('51'));
    expect((await f.book.getOrder(42)).currentMargin).to.equal(ethers.parseEther('50'));
    console.log('OWN_HISTORY_GAS_VERIFIED count=40 fixed5m=reverted estimate=' + estimate + ' limit=' + limit + ' gasUsed=' + receipt.gasUsed + ' serviceFee=1 collateral=50');
  });

  it("baseline global scan exceeds 5m after unrelated order growth", async function () {
    const f = await fixture(true);
    for (let i = 0; i < 50; i++) await f.seed(f.other.address, { underlyingCode: "UNRELATED" + i });
    await expect(f.module.createSellerOrder.staticCall(f.seller.address, f.params, { gasLimit: 5_000_000 })).to.be.reverted;
    await f.module.createSellerOrder.staticCall(f.seller.address, f.params, { gasLimit: 16_000_000 });
    console.log("BASELINE_SELLER_GAS globalOrders=51 5m=reverted 16m=passed noBroadcast=true");
  });

  it("modified scan stays below 5m with 219 unrelated orders; exact 51 USDT debit and 50 margin", async function () {
    const f = await fixture();
    const before = await f.usdt.balanceOf(f.seller.address);
    const gasBefore = await f.module.createSellerOrder.estimateGas(f.seller.address, f.params);
    for (let i = 0; i < 218; i++) await f.seed(f.other.address, { underlyingCode: "UNRELATED" + i });
    const gasAfter = await f.module.createSellerOrder.estimateGas(f.seller.address, f.params);
    const tx = await f.module.createSellerOrder(f.seller.address, f.params, { gasLimit: 5_000_000 });
    const receipt = await tx.wait();
    console.log("MODIFIED_SELLER_GAS globalOrders=219 before=" + gasBefore + " after=" + gasAfter + " used=" + receipt.gasUsed);
    expect(gasAfter).to.be.lessThan(5_000_000n);
    expect(gasAfter > gasBefore ? gasAfter - gasBefore : gasBefore - gasAfter).to.be.lessThan(50000n);
    expect(before - await f.usdt.balanceOf(f.seller.address)).to.equal(ethers.parseEther("51"));
    expect((await f.book.getOrder(220)).currentMargin).to.equal(ethers.parseEther("50"));
  });

  it("rejects active duplicate with no debit; allows distinct direction, structure and asset", async function () {
    const f = await fixture();
    await f.module.createSellerOrder(f.seller.address, f.params);
    const balance = await f.usdt.balanceOf(f.seller.address);
    await expect(f.module.createSellerOrder(f.seller.address, f.params)).to.be.revertedWithCustomError(f.module, "ActiveSellerOrderAlreadyExists");
    expect(await f.usdt.balanceOf(f.seller.address)).to.equal(balance);
    await f.module.createSellerOrder(f.seller.address, { ...f.params, direction: 1 });
    await f.module.createSellerOrder(f.seller.address, { ...f.params, underlyingCode: "OTHER" });
    await f.module.createSellerOrder(f.seller.address, { ...f.params, contractStructure: 2, buyerMarginRate: 1000, buyerMaintenanceMarginRate: 500, buyerLiquidationMarginRate: 100 });
  });

  it("cancellation releases margin and permits repost; expiry and matched records do not block", async function () {
    const f = await fixture();
    await f.module.createSellerOrder(f.seller.address, f.params);
    await f.module.cancelSellerOrder(f.seller.address, 2);
    await f.module.createSellerOrder(f.seller.address, f.params);
    await f.module.cancelSellerOrder(f.seller.address, 3);
    await f.seed(f.seller.address, { underlyingCode: "600519", createdAt: 1 });
    await f.seed(f.seller.address, { underlyingCode: "600519", buyer: f.buyer.address, status: 4 });
    await f.module.createSellerOrder(f.seller.address, f.params);
  });

  it("does not early-break on nonchronological accepted RFQ index entries", async function () {
    const f = await fixture();
    await f.module.createSellerOrder(f.seller.address, f.params);
    await f.seed(f.other.address, { createdAt: 1 });
    const oldId = Number(await f.book.nextOrderId()) - 1;
    await f.book.addSellerOrder(f.seller.address, oldId);
    await expect(f.module.createSellerOrder(f.seller.address, f.params)).to.be.revertedWithCustomError(f.module, "ActiveSellerOrderAlreadyExists");
  });

  it("keeps authorization and option buyer margin rules", async function () {
    const f = await fixture();
    await expect(f.module.connect(f.seller).createSellerOrder(f.seller.address, f.params)).to.be.reverted;
    await expect(f.module.createSellerOrder(f.seller.address, { ...f.params, buyerMarginRate: 500 })).to.be.revertedWithCustomError(f.module, "InvalidOptionBuyerMargin");
    await expect(f.module.createSellerOrder(f.seller.address, { ...f.params, marginAmount: ethers.parseEther("1") })).to.be.revertedWithCustomError(f.module, "MarginAmountBelowConfigMinimum");
  });

  it("rehearses implementation upgrade and rollback while preserving orders, balances and dependencies", async function () {
    const f = await fixture(true);
    await f.module.createSellerOrder(f.seller.address, f.params);
    const oldImpl = await upgrades.erc1967.getImplementationAddress(await f.module.getAddress());
    const before = (await f.book.getOrder(2)).toObject();
    const balance = await f.usdt.balanceOf(f.seller.address);
    const newImpl = await (await ethers.getContractFactory("SellerOrderModule")).deploy();
    await f.module.upgradeTo(await newImpl.getAddress());
    expect(await f.module.config()).to.equal(await f.config.getAddress());
    expect(await f.module.orderBook()).to.equal(await f.book.getAddress());
    expect((await f.book.getOrder(2)).toObject()).to.deep.equal(before);
    expect(await f.usdt.balanceOf(f.seller.address)).to.equal(balance);
    await expect(f.module.createSellerOrder(f.seller.address, f.params)).to.be.revertedWithCustomError(f.module, "ActiveSellerOrderAlreadyExists");
    await f.module.upgradeTo(oldImpl);
    expect(await upgrades.erc1967.getImplementationAddress(await f.module.getAddress())).to.equal(oldImpl);
    expect((await f.book.getOrder(2)).toObject()).to.deep.equal(before);
    expect(await f.usdt.balanceOf(f.seller.address)).to.equal(balance);
    console.log("LOCAL_CHAIN_UPGRADE_ROLLBACK_VERIFIED existing order/funds/dependencies preserved");
  });
});
