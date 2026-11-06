import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import HallOrderCard from './src/components/HallOrderCard';
import { ActionButton } from './src/components/UI';
import './src/index.css';

function Preview() {
  const [status, setStatus] = useState('');
  const narrow = new URLSearchParams(location.search).has('narrow');
  const fields = [
    { label: '名义本金', value: '$100' },
    { label: '最高开仓费率', value: '5.00%' },
    { label: '买方最高可接受隔夜利率', value: '0.05%/天' },
    { label: '卖方最低保证金率', value: '20.00%', highlight: true },
    { label: '结算币种', value: 'USDT' },
    { label: '合约期限', value: '60天' },
    { label: '当前参考价格', value: '$230.00' },
    { label: '合约到期日', value: '2027/01/04' },
  ];
  const common = { title: 'feifei123', structure: '差价结构', direction: '买入看跌', status: '等待报价', metadata: '987063 · 上交所 · 美国 / 中国 / 全球 · #240', createdAt: '2026/11/06 00:08:58', countdown: '57分43秒', requirement: '开放 + 席位卖方' };
  return <main style={{width: narrow ? 'min(390px, 100%)' : 'min(860px, 100%)', padding: '7px 2px'}}>
    <HallOrderCard {...common} summary="报价容量 0/5" fields={fields} actions={<>
      <ActionButton size="sm" variant="ghost" onClick={() => setStatus('买方详情已触发')}>查看详情</ActionButton>
      <ActionButton size="sm" disabled>不能给自己的询价单报价</ActionButton>
    </>} />
    <div style={{height: '12px'}} />
    <HallOrderCard {...common} title="示例卖方订单" direction="卖出看跌" status="待成交" summary="卖方挂单 #241" fields={[
      fields[0], { label: '卖方开仓费率', value: '5.00%' }, { label: '卖方隔夜利率', value: '0.05%/天' }, { label: '卖方初始保证金率', value: '20.00%', highlight: true }, ...fields.slice(4),
    ]} actions={<>
      <ActionButton size="sm" variant="ghost" onClick={() => setStatus('卖方详情已触发')}>查看详情</ActionButton>
      <ActionButton size="sm" onClick={() => setStatus('卖方选择成交已触发（预览）')}>选择成交</ActionButton>
    </>} />
    <output role="status">{status}</output>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
