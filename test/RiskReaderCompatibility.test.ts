import { expect } from "chai";
import { ethers, network } from "hardhat";
import fs from "node:fs";

describe("MarginRiskReader wire compatibility", function () {
  async function fixture() {
    const core = await (await ethers.getContractFactory("RiskReaderCoreMock")).deploy();
    const feed = await (await ethers.getContractFactory("RiskReaderFeedMock")).deploy();
    const original = JSON.parse(fs.readFileSync(".tmp-deploy/risk-read-242-20261108/old-reader-code.json", "utf8"));
    // Real deployed runtime includes immutable production addresses. Replace
    // only dependencies on this isolated Hardhat chain to test its decoder.
    const coreAddress = "0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB";
    const feedAddress = "0xB6aF3ED86D1eC09A1724CfffB464bF1CBFb5E498";
    const volumeAddress = "0x7a9D47603BcD94d92C6b65cF0eA4f8b2a57CADA6";
    await network.provider.send("hardhat_setCode", [coreAddress, await ethers.provider.getCode(await core.getAddress())]);
    for (const address of [feedAddress, volumeAddress]) {
      await network.provider.send("hardhat_setCode", [address, await ethers.provider.getCode(await feed.getAddress())]);
    }
    const mockCore = await ethers.getContractAt("RiskReaderCoreMock", coreAddress);
    const mockFeed = await ethers.getContractAt("RiskReaderFeedMock", feedAddress);
    await mockCore.configure();
    await mockFeed.setFee(ethers.parseEther("1"));
    await network.provider.send("hardhat_setCode", [original.address, original.code]);
    const old = await ethers.getContractAt("MarginRiskReader", original.address);
    const fresh = await (await ethers.getContractFactory("MarginRiskReader")).deploy(coreAddress, feedAddress, volumeAddress);
    return { old, fresh, mockFeed };
  }

  it("reproduces legacy runtime revert exactly when wire tier switches from 0 to 3", async () => {
    const { old, mockFeed } = await fixture();
    await mockFeed.setTier(0);
    expect((await old.getMarginRiskSnapshot(242, false)).currentMargin).to.equal(ethers.parseEther("10"));
    await mockFeed.setTier(3);
    await expect(old.getMarginRiskSnapshot(242, true)).to.be.reverted;
    await expect(old.getMarginRiskSnapshot(242, false)).to.be.reverted;
  });

  it("reads both sides with tier 3, preserving risk math and using actual tier config fee", async () => {
    const { fresh, mockFeed } = await fixture();
    await mockFeed.setTier(3);
    for (const side of [true, false]) {
      const result = await fresh.getMarginRiskSnapshot(242, side);
      expect(result.buyerSide).to.equal(side);
      expect(result.latestFeedFeeAmount).to.equal(ethers.parseEther("1"));
    }
    const seller = await fresh.getMarginRiskSnapshot(242, false);
    const pnl = ethers.parseEther(".71") * ethers.parseEther("100") / ethers.parseEther("7.28");
    expect(seller.currentMarginRateBp).to.equal((ethers.parseEther("10") - pnl) * 10000n / ethers.parseEther("100"));
    expect(seller.riskStatus).to.equal(4); // below existing liquidation line; no new grace window
    expect(seller.currentMargin).to.equal(ethers.parseEther("10"));
    await mockFeed.setFee(ethers.parseEther("2.25"));
    expect((await fresh.getMarginRiskSnapshot(242, false)).latestFeedFeeAmount).to.equal(ethers.parseEther("2.25"));
  });

  it("preserves the old risk fields on tiers 0/1/2 while avoiding enum-range coupling", async () => {
    const { old, fresh, mockFeed } = await fixture();
    for (const tier of [0, 1, 2]) {
      await mockFeed.setTier(tier);
      for (const side of [true, false]) {
        const before = await old.getMarginRiskSnapshot(242, side);
        const after = await fresh.getMarginRiskSnapshot(242, side);
        for (const field of ["riskStatus", "currentMarginRateBp", "marginCallDeadline", "requiredToMarginCallLine", "canAddMargin", "needDynamicFeedConfirm"]) {
          expect(after[field]).to.equal(before[field]);
        }
      }
    }
  });
});
