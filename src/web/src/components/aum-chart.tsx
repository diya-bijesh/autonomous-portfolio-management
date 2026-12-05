"use client";

import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { regimeAreas } from "@/components/regime-areas";
import { dayLabel, usd, usdCompact } from "@/lib/format";

const config = { aum: { label: "Assets under management", color: "var(--eq)" } } satisfies ChartConfig;

export function AumChart({ aumCents, regimes }: { aumCents: number[]; regimes: string[] }) {
  const data = aumCents.map((aum, day) => ({ day, aum })).filter((d, i, a) => i % 3 === 0 || i === a.length - 1);
  return (
    <ChartContainer config={config} className="aspect-auto h-[220px] w-full">
      <AreaChart data={data} margin={{ left: 4, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} strokeDasharray="2 4" />
        {regimeAreas(regimes)}
        <XAxis dataKey="day" type="number" domain={[0, aumCents.length - 1]} ticks={[0, 126, 252, 378, aumCents.length - 1]} tickFormatter={(d: number) => (d === 0 ? "Start" : d >= aumCents.length - 1 ? "End" : `Month ${Math.round(d / 21)}`)} tickLine={false} axisLine={false} />
        <YAxis tickFormatter={(c: number) => usdCompact(c)} width={64} tickLine={false} axisLine={false} domain={["auto", "auto"]} />
        <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => dayLabel(p[0]?.payload.day ?? 0)} formatter={(v) => usd(Number(v))} />} />
        <Area dataKey="aum" type="monotone" stroke="var(--color-aum)" strokeWidth={1.6} fill="var(--color-aum)" fillOpacity={0.08} isAnimationActive={false} />
      </AreaChart>
    </ChartContainer>
  );
}
