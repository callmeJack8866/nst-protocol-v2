/**
 * NST 订单定时同步服务
 *
 * 每 SYNC_INTERVAL_MS 毫秒扫描链上 FeedProtocol 的 feedRequests，
 * 将新的（未注入的）订单同步到 FeedEngine 数据库。
 *
 * 这是 event-listener 的可靠备份：即使事件监听因 RPC 限制或 cursor 问题失败，
 * 定时同步也能保证所有链上订单最终被发现。
 *
 * @module services/nst-sync.service
 */
/**
 * 启动 NST 定时同步服务
 */
export declare function startNstSync(): void;
/**
 * 停止同步
 */
export declare function stopNstSync(): void;
//# sourceMappingURL=nst-sync.service.d.ts.map