"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const initialFeedKeeper_1 = require("./initialFeedKeeper");
const utils_1 = require("./utils");
const SCAN_INTERVAL_MS = Math.max(15000, Number(process.env.INITIAL_FEED_KEEPER_INTERVAL_MS || 60000));
let running = false;
async function scan() {
    if (running)
        return;
    running = true;
    try {
        await (0, initialFeedKeeper_1.runInitialFeedKeeper)();
    }
    catch (error) {
        (0, utils_1.log)('INITIAL_FEED_KEEPER', 'Scan cycle failed', { error: error.message });
    }
    finally {
        running = false;
    }
}
async function main() {
    (0, utils_1.log)('INITIAL_FEED_KEEPER', `Dedicated service starting; interval=${SCAN_INTERVAL_MS}ms`);
    await scan();
    setInterval(() => void scan(), SCAN_INTERVAL_MS);
}
main().catch((error) => {
    (0, utils_1.log)('INITIAL_FEED_KEEPER', 'Fatal startup error', { error: error.message });
    process.exit(1);
});
