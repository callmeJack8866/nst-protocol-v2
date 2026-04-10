import { useWalletContext } from '../context/WalletContext';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../components/UI';

const FEED_ENGINE_URL = import.meta.env.VITE_FEED_ENGINE_URL || 'http://localhost:5173';

export function FeederPanel() {
  const { isConnected, connect } = useWalletContext();

  const openFeedEngine = () => {
    window.open(FEED_ENGINE_URL, '_blank', 'noopener,noreferrer');
  };

  if (!isConnected) {
    return (
      <div className="mx-auto max-w-3xl">
        <SectionCard>
          <div className="space-y-4 text-center">
            <div className="text-lg font-semibold text-foreground">请先连接钱包</div>
            <div className="text-sm text-muted-foreground">连接钱包后即可进入预言机节点入口，并管理外部 Feed Engine 工作台。</div>
            <ActionButton onClick={() => connect()}>连接钱包</ActionButton>
          </div>
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="预言机节点"
        description="NST 通过外部 Feed Engine 承载喂价员工作台。您可以从这里跳转到独立节点面板，处理喂价请求、节点管理与风控验证。"
        action={<StatusBadge status="ACTIVE" customLabel="节点服务正常" />}
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[
          ['防篡改验证', '节点报价遵循外部验证流程，支持价格提交、拒绝与最终聚合。'],
          ['双重奖励池', '喂价成功后可获得喂价费及生态奖励，收益记录可追踪。'],
          ['信用分级机制', '节点会基于连续参与和有效报价记录提升等级。'],
          ['严格惩戒风控', '异常报价或恶意行为可被拒绝、仲裁并进入处罚流程。'],
        ].map(([title, description]) => (
          <SectionCard key={title}>
            <div className="space-y-3">
              <div className="text-base font-semibold text-foreground">{title}</div>
              <div className="text-sm leading-6 text-muted-foreground">{description}</div>
            </div>
          </SectionCard>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <SectionCard title="节点入口">
          <div className="space-y-4">
            <p className="text-sm leading-6 text-muted-foreground">
              外部 Feed Engine 将负责接收 NST 发起的喂价请求、组织节点报价、执行聚合并回写结果。当前页面仅作为 Portal 入口和流程说明。
            </p>
            <div className="rounded-2xl border border-border bg-secondary/20 p-4 text-sm text-muted-foreground">
              进入后可执行：节点注册、查看待处理请求、提交喂价、拒绝喂价、跟量成交审核、风险仲裁等操作。
            </div>
            <ActionButton onClick={openFeedEngine}>打开 Feed Engine 面板</ActionButton>
          </div>
        </SectionCard>

        <SectionCard title="处理流程">
          <div className="space-y-3 text-sm text-muted-foreground">
            <div className="rounded-xl border border-border bg-secondary/20 p-4">1. NST 合约发出喂价请求事件</div>
            <div className="rounded-xl border border-border bg-secondary/20 p-4">2. Feed Engine 监听并分配给喂价节点</div>
            <div className="rounded-xl border border-border bg-secondary/20 p-4">3. 节点提交、拒绝或修正价格</div>
            <div className="rounded-xl border border-border bg-secondary/20 p-4">4. 聚合结果回写 NST 并推进订单状态</div>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}

export default FeederPanel;
