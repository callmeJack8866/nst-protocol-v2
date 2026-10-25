/**
 * Cron 定时任务调度器
 * 处理周期性任务：赛季结算、成就检查等
 */
interface ScheduledTask {
    name: string;
    cronExpression: string;
    handler: () => Promise<void>;
    lastRun?: Date;
    nextRun?: Date;
    enabled: boolean;
}
/**
 * 注册定时任务
 */
export declare function registerTask(name: string, cronExpression: string, handler: () => Promise<void>, enabled?: boolean): void;
/**
 * 启动调度器
 */
export declare function startScheduler(): void;
/**
 * 停止调度器
 */
export declare function stopScheduler(): void;
/**
 * 获取所有任务状态
 */
export declare function getTasksStatus(): ScheduledTask[];
/**
 * 手动触发任务
 */
export declare function triggerTask(taskName: string): Promise<boolean>;
declare const _default: {
    registerTask: typeof registerTask;
    startScheduler: typeof startScheduler;
    stopScheduler: typeof stopScheduler;
    getTasksStatus: typeof getTasksStatus;
    triggerTask: typeof triggerTask;
};
export default _default;
//# sourceMappingURL=cron.service.d.ts.map