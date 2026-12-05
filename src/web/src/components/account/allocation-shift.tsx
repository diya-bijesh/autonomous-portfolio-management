import { BUCKETS, pct } from "@/lib/format";

function Bar({ weights, label }: { weights: Record<string, number>; label: string }) {
  return (
    <div className="grid grid-cols-[56px_1fr] items-center gap-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex h-3 overflow-hidden rounded-[3px] bg-muted" role="img" aria-label={`${label}: ${BUCKETS.map((b) => `${b.label} ${pct(weights[b.key] ?? 0)}`).join(", ")}`}>
        {BUCKETS.map((b) => (weights[b.key] ?? 0) > 0.0005 && <span key={b.key} style={{ width: `${(weights[b.key] ?? 0) * 100}%`, background: b.color }} />)}
      </div>
    </div>
  );
}

export function AllocationShift({ before, after }: { before: Record<string, number>; after: Record<string, number> }) {
  return (
    <div className="space-y-1.5">
      <Bar weights={before} label="Before" />
      <Bar weights={after} label="Target" />
      <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 pl-[68px] text-xs text-muted-foreground">
        {BUCKETS.filter((b) => (before[b.key] ?? 0) > 0.0005 || (after[b.key] ?? 0) > 0.0005).map((b) => (
          <span key={b.key} className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-[2px]" style={{ background: b.color }} />
            {b.label} {pct(before[b.key] ?? 0, 0)} → {pct(after[b.key] ?? 0, 0)}
          </span>
        ))}
      </div>
    </div>
  );
}
