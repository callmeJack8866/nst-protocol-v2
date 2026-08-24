import { runInitialFeedKeeper } from './initialFeedKeeper';
import { log } from './utils';

const SCAN_INTERVAL_MS = Math.max(15_000, Number(process.env.INITIAL_FEED_KEEPER_INTERVAL_MS || 60_000));
let running = false;

async function scan(): Promise<void> {
    if (running) return;
    running = true;
    try {
        await runInitialFeedKeeper();
    } catch (error) {
        log('INITIAL_FEED_KEEPER', 'Scan cycle failed', { error: (error as Error).message });
    } finally {
        running = false;
    }
}

async function main(): Promise<void> {
    log('INITIAL_FEED_KEEPER', `Dedicated service starting; interval=${SCAN_INTERVAL_MS}ms`);
    await scan();
    setInterval(() => void scan(), SCAN_INTERVAL_MS);
}

main().catch((error) => {
    log('INITIAL_FEED_KEEPER', 'Fatal startup error', { error: (error as Error).message });
    process.exit(1);
});
