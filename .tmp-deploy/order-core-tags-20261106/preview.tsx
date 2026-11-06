import { createRoot } from 'react-dom/client';
import { QuoteOrderHeading, QuoteOrderTag } from './src/components/QuoteOrderHeading';
import './src/index.css';
import './src/components/quoteConditions.css';

const narrow = new URLSearchParams(location.search).has('narrow');
createRoot(document.getElementById('root')!).render(
  <main style={{ width: narrow ? 'min(390px, 100%)' : 'min(860px, 100%)', padding: '8px' }}>
    <h1 className="mb-2 text-lg font-semibold">我的订单 → 询价中</h1>
    <div className="nst-card quote-order-card">
      <div>
        <QuoteOrderHeading title="feifei123（987063）" number="买单 240 · #B-00240"
          tags={<><QuoteOrderTag tone="buyer">买单</QuoteOrderTag><QuoteOrderTag tone="structure">差价结构</QuoteOrderTag><QuoteOrderTag tone="put">看跌</QuoteOrderTag><QuoteOrderTag tone="status">询价中</QuoteOrderTag><span className="text-muted-foreground">报价容量 1/5</span><span className="text-rose-400">倒计时 55:58</span></>}
          created="创建时间 2026/11/06 00:08:58（北京时间 UTC+8）" market="987063 · 上交所 · 美国 / 中国 / 全球 · #240"
          actions={<><button className="btn-primary">查看订单详情</button><button className="btn-ghost">取消询价</button><button className="btn-ghost" disabled>归档历史</button></>}
        />
      </div>
    </div>
  </main>
);
