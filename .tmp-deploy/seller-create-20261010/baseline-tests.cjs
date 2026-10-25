"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// .tmp-deploy/seller-create-20261010/original/frontend/src/utils/sellerOrderTransaction.test.ts
var import_strict = __toESM(require("node:assert/strict"));
var import_node_test = __toESM(require("node:test"));

// .tmp-deploy/seller-create-20261010/original/frontend/src/utils/sellerOrderTransaction.ts
async function submitSellerOrderTransaction(createSellerOrder, args, gasLimit, onProgress) {
  let stage = "preflight";
  let txHash;
  try {
    onProgress?.("\u6B63\u5728\u6821\u9A8C\u5EFA\u5355\u53C2\u6570\u548C Gas \u4E0A\u9650");
    await createSellerOrder.staticCall(...args, { gasLimit });
    stage = "wallet";
    onProgress?.("\u7B49\u5F85\u94B1\u5305\u786E\u8BA4\u53D1\u5E03\u62A5\u4EF7");
    const tx = await createSellerOrder(...args, { gasLimit });
    txHash = tx.hash;
    stage = "receipt";
    onProgress?.("\u94FE\u4E0A\u5904\u7406\u4E2D\uFF0C\u8BF7\u52FF\u91CD\u590D\u63D0\u4EA4");
    const receipt = await tx.wait();
    if (!receipt || Number(receipt.status) !== 1) throw Object.assign(new Error("\u4EA4\u6613\u56DE\u6267\u672A\u786E\u8BA4\u6210\u529F"), { receipt });
    onProgress?.("\u62A5\u4EF7\u53D1\u5E03\u6210\u529F");
    return receipt;
  } catch (cause) {
    const error = cause;
    const hash = error.receipt?.hash || txHash;
    const detail = error.shortMessage || error.message || "\u672A\u8FD4\u56DE\u5177\u4F53\u539F\u56E0";
    const exhausted = error.receipt?.gasUsed !== void 0 && BigInt(error.receipt.gasUsed) >= gasLimit;
    const message = stage === "preflight" ? "\u53D1\u5E03\u524D\u5408\u7EA6\u6821\u9A8C\u5931\u8D25\uFF0C\u5C1A\u672A\u53D1\u9001\u5EFA\u5355\u4EA4\u6613\uFF1A" + detail : stage === "wallet" ? "\u94B1\u5305\u786E\u8BA4\u6216\u53D1\u9001\u5931\u8D25\uFF1A" + detail : exhausted ? "\u5356\u65B9\u5EFA\u5355\u4EA4\u6613\u56DE\u6EDA\uFF0C\u672C\u6B21 Gas \u5DF2\u8017\u5C3D\u3002\u8BF7\u4FDD\u7559\u4EA4\u6613\u8BB0\u5F55\uFF0C\u52FF\u6309\u76F8\u540C\u53C2\u6570\u91CD\u590D\u63D0\u4EA4\u3002" : error.receipt?.status === 0 ? "\u5356\u65B9\u5EFA\u5355\u4EA4\u6613\u5DF2\u56DE\u6EDA\uFF0C\u8BF7\u67E5\u770B\u4EA4\u6613\u8BB0\u5F55\u6838\u5BF9\u539F\u56E0\uFF1A" + detail : "\u5C1A\u672A\u786E\u8BA4\u5EFA\u5355\u7ED3\u679C\uFF0C\u8BF7\u5148\u67E5\u770B\u4EA4\u6613\u8BB0\u5F55\uFF0C\u52FF\u91CD\u590D\u53D1\u5E03\uFF1A" + detail;
    throw Object.assign(new Error(message), { cause, txHash: hash, stage, receipt: error.receipt, data: error.data || error.info?.error?.data });
  }
}

// .tmp-deploy/seller-create-20261010/original/frontend/src/utils/sellerOrderTransaction.test.ts
(0, import_node_test.default)("seller order preflight precedes send; send skips estimation and waits for receipt", async () => {
  const calls = [];
  const method = Object.assign(
    async (...args) => {
      calls.push(["send", ...args]);
      return { wait: async () => {
        calls.push(["wait"]);
        return { status: 1 };
      } };
    },
    { staticCall: async (...args) => {
      calls.push(["preflight", ...args]);
    } }
  );
  const result = await submitSellerOrderTransaction(method, ["ETH", 50n], 5000000n);
  import_strict.default.deepEqual(calls, [
    ["preflight", "ETH", 50n, { gasLimit: 5000000n }],
    ["send", "ETH", 50n, { gasLimit: 5000000n }],
    ["wait"]
  ]);
  import_strict.default.deepEqual(result, { status: 1 });
});
(0, import_node_test.default)("contract preflight failure does not open the wallet or send a transaction", async () => {
  let sends = 0;
  const revert = new Error("ActiveSellerOrderAlreadyExists");
  const method = Object.assign(
    async () => {
      sends += 1;
      return { wait: async () => void 0 };
    },
    { staticCall: async () => {
      throw revert;
    } }
  );
  await import_strict.default.rejects(submitSellerOrderTransaction(method, [], 5000000n), /发布前合约校验失败.*ActiveSellerOrderAlreadyExists/);
  import_strict.default.equal(sends, 0);
});
(0, import_node_test.default)("same-budget preflight prevents unlimited-success / bounded-send OOG mismatch", async () => {
  let sends = 0;
  const method = Object.assign(async () => {
    sends++;
    return { wait: async () => ({ status: 1 }) };
  }, {
    staticCall: async (...args) => {
      const options = args.at(-1);
      if (options.gasLimit < 25000000n) throw new Error("out of gas");
    }
  });
  await import_strict.default.rejects(submitSellerOrderTransaction(method, [], 5000000n), /尚未发送建单交易.*out of gas/);
  import_strict.default.equal(sends, 0);
});
(0, import_node_test.default)("receipt failure preserves hash and labels exhausted gas rather than claiming success", async () => {
  const method = Object.assign(async () => ({
    hash: "0xHASH",
    wait: async () => {
      throw Object.assign(new Error("transaction execution reverted"), { receipt: { hash: "0xHASH", status: 0, gasUsed: 5000000n } });
    }
  }), { staticCall: async () => {
  } });
  await import_strict.default.rejects(submitSellerOrderTransaction(method, [], 5000000n), (e) => {
    import_strict.default.equal(e.txHash, "0xHASH");
    import_strict.default.equal(e.stage, "receipt");
    import_strict.default.match(e.message, /Gas 已耗尽/);
    return true;
  });
});
(0, import_node_test.default)("wallet rejection has no broadcast hash; progress uses actual stages", async () => {
  const steps = [];
  const method = Object.assign(async () => {
    throw new Error("user rejected");
  }, { staticCall: async () => {
  } });
  await import_strict.default.rejects(submitSellerOrderTransaction(method, [], 5000000n, (s) => steps.push(s)), (e) => {
    import_strict.default.equal(e.txHash, void 0);
    import_strict.default.equal(e.stage, "wallet");
    return true;
  });
  import_strict.default.deepEqual(steps, ["\u6B63\u5728\u6821\u9A8C\u5EFA\u5355\u53C2\u6570\u548C Gas \u4E0A\u9650", "\u7B49\u5F85\u94B1\u5305\u786E\u8BA4\u53D1\u5E03\u62A5\u4EF7"]);
});
(0, import_node_test.default)("status-zero receipt is never accepted as a successful order", async () => {
  const method = Object.assign(async () => ({ hash: "0xHASH", wait: async () => ({ status: 0, hash: "0xHASH", gasUsed: 1n }) }), { staticCall: async () => {
  } });
  await import_strict.default.rejects(submitSellerOrderTransaction(method, [], 5000000n), /交易已回滚/);
});
(0, import_node_test.default)("known contract error selector survives the stage wrapper for readable business errors", async () => {
  const method = Object.assign(async () => ({ wait: async () => ({ status: 1 }) }), { staticCall: async () => {
    throw Object.assign(new Error("unknown custom error"), { data: "0x3f9ca604" });
  } });
  await import_strict.default.rejects(submitSellerOrderTransaction(method, [], 5000000n), (e) => {
    import_strict.default.equal(e.data, "0x3f9ca604");
    return true;
  });
});
