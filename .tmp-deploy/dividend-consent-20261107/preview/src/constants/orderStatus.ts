/**
 * NST 订单状态常量枚举
 * 
 * 与合约 NSTTypes.sol OrderStatus enum 保持一致
 * 枚举顺序: RFQ_CREATED=0, QUOTING=1, MATCHED=2, WAITING_INITIAL_FEED=3,
 *          LIVE=4, WAITING_FINAL_FEED=5, PENDING_SETTLEMENT=6,
 *          ARBITRATION=7, SETTLED=8, LIQUIDATED=9, CANCELLED=10
 * 
 * @module constants/orderStatus
 */

export const ORDER_STATUS = {
    RFQ_CREATED: 0,
    QUOTING: 1,
    MATCHED: 2,
    WAITING_INITIAL_FEED: 3,
    LIVE: 4,
    WAITING_FINAL_FEED: 5,
    PENDING_SETTLEMENT: 6,
    ARBITRATION: 7,
    SETTLED: 8,
    LIQUIDATED: 9,
    CANCELLED: 10,
} as const;

/** 订单状态类型 */
export type OrderStatusValue = typeof ORDER_STATUS[keyof typeof ORDER_STATUS];

/** 状态对应的 i18n key */
export const ORDER_STATUS_I18N_KEY: Record<number, string> = {
    [ORDER_STATUS.RFQ_CREATED]: 'portfolio.status.rfq_created',
    [ORDER_STATUS.QUOTING]: 'portfolio.status.quoting',
    [ORDER_STATUS.MATCHED]: 'portfolio.status.matched',
    [ORDER_STATUS.WAITING_INITIAL_FEED]: 'portfolio.status.waiting_initial_feed',
    [ORDER_STATUS.LIVE]: 'portfolio.status.live',
    [ORDER_STATUS.WAITING_FINAL_FEED]: 'portfolio.status.waiting_final_feed',
    [ORDER_STATUS.PENDING_SETTLEMENT]: 'portfolio.status.pending_settlement',
    [ORDER_STATUS.ARBITRATION]: 'portfolio.status.arbitration',
    [ORDER_STATUS.SETTLED]: 'portfolio.status.settled',
    [ORDER_STATUS.LIQUIDATED]: 'portfolio.status.liquidated',
    [ORDER_STATUS.CANCELLED]: 'portfolio.status.cancelled',
};

/** 喂价档位枚举 */
export const FEED_TIER = {
    TIER_5_3: 0,
    TIER_7_5: 1,
    TIER_10_7: 2,
    TIER_1_1_TEST: 3,
} as const;

/** 喂价类型枚举 */
export const FEED_TYPE = {
    INITIAL: 0,
    DYNAMIC: 1,
    FINAL: 2,
    ARBITRATION: 3,
} as const;
