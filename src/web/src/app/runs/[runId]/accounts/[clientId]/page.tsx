"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Activity, buildDecisions } from "@/components/account/activity";
import { Holdings } from "@/components/account/holdings";
import { Letters } from "@/components/account/letters";
import { ValueChart } from "@/components/account/value-chart";
import { RegimeKey } from "@/components/regime-areas";
import { RiskDots } from "@/components/risk-dots";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, useApi } from "@/lib/api";
import { pct, usd } from "@/lib/format";

const KNOWLEDGE: Record<string, string> = { BASIC: "a new investor", INFORMED: "an informed investor", EXPERT: "an expert investor" };
const LIQUIDITY: Record<string, string> = { LOW: "rarely needs cash", MEDIUM: "needs some cash on hand", HIGH: "needs plenty of cash on hand" };

export default function AccountPage() {
  const { runId, clientId } = useParams<{ runId: string; clientId: string }>();
  const detail = useApi(`account:${runId}:${clientId}`, () => api.runs({ id: runId }).accounts({ clientId }).get());
  const activity = useApi(`activity:${runId}:${clientId}`, () => api.runs({ id: runId }).accounts({ clientId }).activity.get());
  const [open, setOpen] = useState<string | null>(null);
  const [scrollTick, setScrollTick] = useState(0);
  const [tab, setTab] = useState("activity");

  if (detail.error) return <p className="mt-16 text-muted-foreground">{detail.error}</p>;
  if (!detail.data) return null;
  const { account: a, universe, regimes } = detail.data;
  const p = a.finalProfile;
  const m = a.mandates[a.mandates.length - 1]!;
  const tradeDays = activity.data ? [...new Set(activity.data.requests.filter((r) => r.accepted && r.from === `agent:${clientId}`).map((r) => r.day))] : [];
  const flow = p.monthlyFlowCents;

  return (
    <div className="mt-8 space-y-10">
      <Link href={`/runs/${runId}`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> All accounts
      </Link>

      <section className="grid gap-8 lg:grid-cols-[1fr_auto]">
        <div className="max-w-2xl">
          <h1 className="text-[2rem] leading-tight font-semibold tracking-tight">{p.name}</h1>
          <p className="mt-3 text-muted-foreground">
            {p.age} years old, {KNOWLEDGE[p.knowledge]}, investing for {p.horizonYears} years. {p.name.split(" ")[0]} {LIQUIDITY[p.liquidityNeed]}
            {flow > 0 ? ` and adds ${usd(flow)} a month` : flow < 0 ? ` and draws ${usd(-flow)} a month` : ""}
            {p.exclusions.length ? `, and does not want to own ${p.exclusions.join(" or ")} investments` : ""}.
          </p>
          <div className="mt-4">
            <RiskDots score={m.riskScore} from={a.mandates[0]!.riskScore} />
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-8 self-end text-right lg:text-left">
          <div>
            <dt className="text-xs text-muted-foreground">Value now</dt>
            <dd className="mt-1 text-xl font-semibold">{usd(a.metrics.endNavCents)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Return a year</dt>
            <dd className={`mt-1 text-xl font-semibold ${a.metrics.annualReturn < 0 ? "text-refused" : ""}`}>{pct(a.metrics.annualReturn, 1, true)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Worst fall</dt>
            <dd className="mt-1 text-xl font-semibold">{pct(a.metrics.maxDrawdown)}</dd>
          </div>
        </dl>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-semibold">Growth, against the policy mix</h2>
          <RegimeKey regimes={regimes} />
        </div>
        <ValueChart
          index={a.index}
          benchmark={a.benchmark}
          regimes={regimes}
          tradeDays={tradeDays}
          onPickDay={(day) => {
            if (!activity.data) return;
            const near = buildDecisions(activity.data, clientId)
              .filter((d) => !d.rogue)
              .reduce<{ key: string; day: number } | null>((best, d) => (!best || Math.abs(d.day - day) < Math.abs(best.day - day) ? d : best), null);
            if (!near) return;
            setTab("activity");
            setOpen(near.key);
            setScrollTick((x) => x + 1);
          }}
        />
        <p className="text-xs text-muted-foreground">Dots mark trading days. Click the chart to open the nearest trade. Returns ignore deposits and withdrawals.</p>
      </section>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="activity">Why it traded</TabsTrigger>
          <TabsTrigger value="letters">Letters to {p.name.split(" ")[0]}</TabsTrigger>
          <TabsTrigger value="holdings">Holdings and limits</TabsTrigger>
        </TabsList>
        <TabsContent value="activity" className="mt-6">
          {activity.data ? <Activity data={activity.data} clientId={clientId} open={open} onOpenChange={setOpen} scrollTick={scrollTick} /> : <p className="text-sm text-muted-foreground">{activity.error ?? "Loading activity…"}</p>}
        </TabsContent>
        <TabsContent value="letters" className="mt-6">
          <Letters letters={a.letters} clientName={p.name} />
        </TabsContent>
        <TabsContent value="holdings" className="mt-6">
          <Holdings holdings={a.holdings} cashCents={a.cashCents} weights={a.weights[a.weights.length - 1] ?? []} mandates={a.mandates} universe={universe} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
