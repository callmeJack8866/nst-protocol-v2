import { useMemo, useState } from 'react';

import { type AssetPreset, findAssetPresetMatches } from '../constants/assetPresets';

export function AssetPresetPicker({
  selectedCategory,
  onSelect,
}: {
  selectedCategory: string;
  onSelect: (preset: AssetPreset) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const matches = useMemo(() => findAssetPresetMatches(query), [query]);

  return (
    <div className="asset-preset-picker rounded-xl border border-border/70 bg-secondary/15 p-3">
      <div className="relative">
        <input
          className="nst-input pl-10"
          value={query}
          onChange={(event) => {
            const value = event.target.value;
            setQuery(value);
            setOpen(Boolean(value.trim()));
          }}
          placeholder="搜索资产类别、交易场所或国家地区"
        />
        <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
      </div>

      <button
        type="button"
        aria-expanded={open}
        className="asset-preset-toggle mt-3 flex w-full items-center justify-between rounded-lg px-1 py-1 text-xs text-muted-foreground transition hover:bg-secondary/30 hover:text-foreground"
        onClick={() => setOpen((value) => !value)}
      >
        <span>{query.trim() ? '搜索结果' : '全部市场预设'}</span>
        <span className="inline-flex items-center gap-2">
          <span>共 {matches.length} 项</span>
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-border/70 bg-background/60 text-foreground">
            <svg
              className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M5 7.5 10 12.5 15 7.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </span>
      </button>

      {open ? (
        <div className="custom-scrollbar mt-2 grid max-h-[420px] min-h-0 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3">
          {matches.map((preset) => {
            const active = preset.assetCategory === selectedCategory;
            return (
              <button
                key={`${preset.assetCategory}-${preset.market}`}
                type="button"
                onClick={() => onSelect(preset)}
                className={[
                  'rounded-lg border px-3 py-2 text-left transition-colors',
                  active
                    ? 'border-primary/45 bg-primary/12 text-foreground'
                    : 'border-border/70 bg-background/35 text-muted-foreground hover:border-primary/35 hover:bg-primary/8 hover:text-foreground',
                ].join(' ')}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">{preset.assetCategory}</span>
                  {active ? <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">已选</span> : null}
                </div>
                <div className="mt-1 text-xs leading-5">{preset.market}</div>
                <div className="mt-1 text-xs text-muted-foreground">{preset.country}</div>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default AssetPresetPicker;
