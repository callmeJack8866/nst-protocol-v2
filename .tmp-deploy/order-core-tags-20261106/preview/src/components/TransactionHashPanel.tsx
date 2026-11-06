import { useMemo, useState } from 'react';

import { getChainConfig, TARGET_CHAIN_ID } from '../contracts/config';

async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }

  const input = document.createElement('textarea');
  input.value = value;
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.select();
  const copied = document.execCommand('copy');
  document.body.removeChild(input);
  if (!copied) throw new Error('copy failed');
}

export function TransactionHashPanel({ txHash, chainId = TARGET_CHAIN_ID }: { txHash: string; chainId?: number }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const explorerUrl = useMemo(() => {
    const explorer = getChainConfig(chainId).blockExplorer.replace(/\/$/, '');
    return `${explorer}/tx/${txHash}`;
  }, [chainId, txHash]);

  const handleCopy = async () => {
    try {
      await copyText(txHash);
      setCopyState('copied');
      window.setTimeout(() => setCopyState('idle'), 1800);
    } catch {
      setCopyState('failed');
    }
  };

  return (
    <div className="rounded-lg border border-border/80 bg-background/35 p-3 text-left">
      <div className="text-xs text-muted-foreground">交易哈希</div>
      <div className="mt-1 break-all font-mono text-xs leading-5 text-foreground">{txHash}</div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-xs font-medium text-foreground hover:border-primary/40 hover:text-primary"
          onClick={handleCopy}
        >
          {copyState === 'copied' ? '已复制' : copyState === 'failed' ? '复制失败' : '复制哈希'}
        </button>
        <a
          className="rounded-md border border-primary/35 bg-primary/10 px-3 py-2 text-xs font-medium text-primary hover:bg-primary/15"
          href={explorerUrl}
          target="_blank"
          rel="noreferrer"
        >
          在区块浏览器查看 ↗
        </a>
      </div>
    </div>
  );
}
