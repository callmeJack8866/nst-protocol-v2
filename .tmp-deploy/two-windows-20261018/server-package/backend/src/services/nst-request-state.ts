// Shared by event replay and polling: neither may treat a zero-price failure as settlement.
export const NST_TERMINAL_STATES = ['SETTLED', 'DISPUTED', 'EXPIRED'];

export function nstRequestTerminalStatus(
    request: { finalized: boolean; finalPrice: bigint; deadline: bigint | number },
    nowSeconds: number, cancelled = false,
): 'SETTLED' | 'EXPIRED' | null {
    // A valid feed remains historical evidence even if seller confirmation later expires.
    if (request.finalized) return request.finalPrice > 0n ? 'SETTLED' : 'EXPIRED';
    if (cancelled || (Number(request.deadline) > 0 && nowSeconds >= Number(request.deadline))) return 'EXPIRED';
    return null;
}

export async function syncNstTerminalOrder(
    store: { updateMany: (args: any) => Promise<{count: number}> },
    emit: (event: string, data: any) => unknown,
    existing: {id: string; status: string} | null,
    status: 'SETTLED' | 'EXPIRED',
): Promise<void> {
    if (!existing || NST_TERMINAL_STATES.includes(existing.status)) return;
    const changed = await store.updateMany({
        where: {id: existing.id, status: {notIn: NST_TERMINAL_STATES}}, data: {status},
    });
    if (changed.count) emit('order:update', {orderId: existing.id, status, timeRemaining: 0});
}
