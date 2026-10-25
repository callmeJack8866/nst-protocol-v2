"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.setupWebSocket = setupWebSocket;
exports.broadcastNewOrder = broadcastNewOrder;
exports.broadcastOrderUpdate = broadcastOrderUpdate;
exports.broadcastConsensus = broadcastConsensus;
const database_1 = __importDefault(require("../config/database"));
function parseChannelPayload(payload, key) {
    if (typeof payload === 'string' && payload.trim()) {
        return payload.trim();
    }
    if (payload && typeof payload === 'object' && key in payload) {
        const value = payload[key];
        if (typeof value === 'string' && value.trim()) {
            return value.trim();
        }
    }
    return null;
}
function setupWebSocket(io) {
    io.on('connection', (socket) => {
        console.log(`WebSocket client connected: ${socket.id}`);
        const joinMarket = (payload) => {
            const market = parseChannelPayload(payload, 'market');
            if (!market)
                return;
            socket.join(`market:${market}`);
        };
        const leaveMarket = (payload) => {
            const market = parseChannelPayload(payload, 'market');
            if (!market)
                return;
            socket.leave(`market:${market}`);
        };
        const subscribeOrder = (payload) => {
            const orderId = parseChannelPayload(payload, 'orderId');
            if (!orderId)
                return;
            socket.join(`order:${orderId}`);
        };
        const unsubscribeOrder = (payload) => {
            const orderId = parseChannelPayload(payload, 'orderId');
            if (!orderId)
                return;
            socket.leave(`order:${orderId}`);
        };
        socket.on('join:market', joinMarket);
        socket.on('subscribe:market', joinMarket);
        socket.on('leave:market', leaveMarket);
        socket.on('unsubscribe:market', leaveMarket);
        socket.on('subscribe:order', subscribeOrder);
        socket.on('unsubscribe:order', unsubscribeOrder);
        socket.on('feeder:online', async (address) => {
            socket.data.address = address;
            socket.join(`feeder:${address}`);
            io.emit('feeder:status', { address, status: 'online' });
        });
        socket.on('disconnect', () => {
            console.log(`WebSocket client disconnected: ${socket.id}`);
            if (socket.data.address) {
                io.emit('feeder:status', {
                    address: socket.data.address,
                    status: 'offline',
                });
            }
        });
    });
    setInterval(async () => {
        try {
            const orders = await database_1.default.order.findMany({
                where: {
                    status: { in: ['OPEN', 'GRABBED', 'FEEDING'] },
                    expiresAt: { gt: new Date() },
                },
                select: {
                    id: true,
                    expiresAt: true,
                    status: true,
                },
            });
            const now = Date.now();
            orders.forEach((order) => {
                const timeRemaining = Math.max(0, Math.floor((order.expiresAt.getTime() - now) / 1000));
                io.to(`order:${order.id}`).emit('order:countdown', {
                    orderId: order.id,
                    timeRemaining,
                    status: order.status,
                });
            });
        }
        catch (error) {
            console.error('Countdown broadcast error:', error);
        }
    }, 1000);
    console.log('WebSocket server initialized');
}
function broadcastNewOrder(io, order) {
    io.emit('order:new', order);
    io.to(`market:${order.market}`).emit('order:new', order);
}
function broadcastOrderUpdate(io, orderId, update) {
    const payload = { orderId, ...update };
    io.emit('order:update', payload);
    io.to(`order:${orderId}`).emit('order:update', payload);
}
function broadcastConsensus(io, orderId, consensusPrice) {
    const payload = { orderId, consensusPrice, status: 'CONSENSUS' };
    io.emit('order:consensus', payload);
    io.to(`order:${orderId}`).emit('order:consensus', payload);
}
//# sourceMappingURL=index.js.map