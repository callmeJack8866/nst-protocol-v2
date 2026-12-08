export default function DividendNoAdjustmentConsent({ checked, onChange }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/20 px-4 py-3">
      <span className="text-sm text-foreground">分红不调整（确认同意）</span>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}
