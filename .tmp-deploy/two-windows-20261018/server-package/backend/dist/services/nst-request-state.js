"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NST_TERMINAL_STATES = void 0;
exports.nstRequestTerminalStatus = nstRequestTerminalStatus;
exports.syncNstTerminalOrder = syncNstTerminalOrder;
// Shared by event replay and polling: neither may treat a zero-price failure as settlement.
exports.NST_TERMINAL_STATES = ['SETTLED', 'DISPUTED', 'EXPIRED'];
function nstRequestTerminalStatus(request, nowSeconds, cancelled = false) {
    // A valid feed remains historical evidence even if seller confirmation later expires.
    if (request.finalized)
        return request.finalPrice > 0n ? 'SETTLED' : 'EXPIRED';
    if (cancelled || (Number(request.deadline) > 0 && nowSeconds >= Number(request.deadline)))
        return 'EXPIRED';
    return null;
}
async function syncNstTerminalOrder(store, emit, existing, status) {
    if (!existing || exports.NST_TERMINAL_STATES.includes(existing.status))
        return;
    const changed = await store.updateMany({
        where: { id: existing.id, status: { notIn: exports.NST_TERMINAL_STATES } }, data: { status },
    });
    if (changed.count)
        emit('order:update', { orderId: existing.id, status, timeRemaining: 0 });
}
//# sourceMappingURL=nst-request-state.js.map