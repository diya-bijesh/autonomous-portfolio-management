"use client";

import { CartesianGrid, Line, LineChart, ReferenceDot, XAxis, YAxis } from "recharts";
import { regimeAreas } from "@/components/regime-areas";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { dayLabel, pct } from "@/lib/format";

const config = {
  account: { label: "This account", color: "var(--eq)" },
  policy: { label: "Policy mix", color: "#9aa5b5" },
} satisfies ChartConfig;

/** Growth of the account (time-weighted, so deposits and withdrawals don't show as gains or losses). */
export function ValueChart({ index, benchmark, regimes, tradeDays, onPickDay }: { index: number[]; benchmark: number[]; regimes: string[]; tradeDays: number[]; onPickDay?: (day: number) => void }) {
  const b0 = benchmark[0] || 1;
  const data = index.map((v, day) => ({ day, account: v - 1, policy: benchmark[day]! / b0 - 1 }));
  return (
    <ChartContainer config={config} className="aspect-auto h-[240px] w-full">
      <LineChart data={data} margin={{ left: 4, right: 8, top: 8 }} onClick={(e) => e?.activeLabel !== undefined && onPickDay?.(Number(e.activeLabel))}>
        <CartesianGrid vertical={false} strokeDasharray="2 4" />
        {regimeAreas(regimes)}
        <XAxis dataKey="day" type="number" domain={[0, index.length - 1]} ticks={[0, 126, 252, 378, index.length - 1]} tickFormatter={(d: number) => (d === 0 ? "Start" : d >= index.length - 1 ? "End" : `Month ${Math.round(d / 21)}`)} tickLine={false} axisLine={false} />
        <YAxis tickFormatter={(x: number) => pct(x, 0, true)} width={48} tickLine={false} axisLine={false} />
        <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => dayLabel(p[0]?.payload.day ?? 0)} formatter={(v, name) => `${config[name as keyof typeof config]?.label}: ${pct(Number(v), 1, true)}`} />} />
        <Line dataKey="policy" type="monotone" stroke="var(--color-policy)" strokeWidth={1.2} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
        <Line dataKey="account" type="monotone" stroke="var(--color-account)" strokeWidth={1.8} dot={false} isAnimationActive={false} />
        {tradeDays.map((d) => (
          <ReferenceDot key={d} x={d} y={data[d]?.account ?? 0} r={2.5} fill="var(--card)" stroke="var(--color-account)" strokeWidth={1.4} />
        ))}
      </LineChart>
    </ChartContainer>
  );
}
