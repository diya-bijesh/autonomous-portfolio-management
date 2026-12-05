import { ReferenceArea } from "recharts";

const SHADE: Record<string, { fill: string; label: string }> = {
  STRESS: { fill: "#c08a3e", label: "Stressed market" },
  CRISIS: { fill: "#b3362b", label: "Crisis" },
  STAGFLATION: { fill: "#8a5a83", label: "Stagflation" },
};

export const REGIME_LEGEND = SHADE;

/** Contiguous runs of non-normal regimes, for shading behind time series. */
export function regimeSpans(regimes: string[]) {
  const spans: { from: number; to: number; regime: string }[] = [];
  regimes.forEach((r, d) => {
    if (!SHADE[r]) return;
    const last = spans[spans.length - 1];
    if (last && last.regime === r && last.to === d - 1) last.to = d;
    else spans.push({ from: d, to: d, regime: r });
  });
  return spans;
}

export function regimeAreas(regimes: string[]) {
  return regimeSpans(regimes).map((s) => <ReferenceArea key={`${s.regime}-${s.from}`} x1={s.from} x2={s.to} fill={SHADE[s.regime]!.fill} fillOpacity={0.09} strokeOpacity={0} ifOverflow="extendDomain" />);
}

export function RegimeKey({ regimes }: { regimes: string[] }) {
  const present = [...new Set(regimeSpans(regimes).map((s) => s.regime))];
  if (present.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
      {present.map((r) => (
        <span key={r} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[2px]" style={{ background: SHADE[r]!.fill, opacity: 0.35 }} />
          {SHADE[r]!.label}
        </span>
      ))}
    </div>
  );
}
