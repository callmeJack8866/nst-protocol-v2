import { Order, Feeder } from '@prisma/client';
/**
 * 为喂价员匹配适合的订单
 */
export declare function matchOrdersForFeeder(feederId: string): Promise<Order[]>;
/**
 * 为订单匹配合适的喂价员（带权重排序 — 方案 §5.2）
 * 优先级权重：准确率 40% + 响应速度 30% + 等级 30%
 */
export declare function matchFeedersForOrder(orderId: string): Promise<Feeder[]>;
//# sourceMappingURL=matching.service.d.ts.map