import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import DividendNoAdjustmentConsent from './src/components/DividendNoAdjustmentConsent';
import './src/index.css';

function Preview() {
  const [buyer, setBuyer] = useState(true);
  const [seller, setSeller] = useState(true);
  return <main style={{width: 'min(860px, 100%)', padding:'12px'}}>
    <h2 className="mb-2 text-sm">买方询价 · 分红条款</h2>
    <DividendNoAdjustmentConsent checked={buyer} onChange={setBuyer} />
    {!buyer && <p role="alert" className="text-sm text-destructive">请勾选“分红不调整（确认同意）”后继续。</p>}
    <h2 className="mb-2 mt-4 text-sm">卖方挂单 · 分红条款</h2>
    <DividendNoAdjustmentConsent checked={seller} onChange={setSeller} />
    {!seller && <p role="alert" className="text-sm text-destructive">请勾选“分红不调整（确认同意）”后继续。</p>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
