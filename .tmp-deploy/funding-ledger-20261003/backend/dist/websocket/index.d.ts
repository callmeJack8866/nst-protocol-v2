import { Server as SocketIOServer } from 'socket.io';
export declare function setupWebSocket(io: SocketIOServer): void;
export declare function broadcastNewOrder(io: SocketIOServer, order: any): void;
export declare function broadcastOrderUpdate(io: SocketIOServer, orderId: string, update: any): void;
export declare function broadcastConsensus(io: SocketIOServer, orderId: string, consensusPrice: number): void;
//# sourceMappingURL=index.d.ts.map