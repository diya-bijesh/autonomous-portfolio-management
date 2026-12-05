"use client";

import { useParams } from "next/navigation";
import { AccountsTable } from "@/components/accounts-table";
import { AumChart } from "@/components/aum-chart";
import { Checks } from "@/components/checks";
import { RegimeKey } from "@/components/regime-areas";
import { RunPending } from "@/components/run-pending";
import { api, useApi } from "@/lib/api";
import { pct, SCENARIO_LABEL, usdCompact } from "@/lib/format";

export default function RunPage() {
  const { runId } = useParams<{ runId: string }>();
  const { data, error } = useApi(`overview:${runId}`, () => api.runs({ id: runId }).overview.get(), (d) => d.run.status === "running");

  if (error) return <p className="mt-16 text-muted-foreground">{error}</p>;
  if (!data) return null;
  const { run, market, accounts } = data;
  if (run.status !== "done" || !run.summary || !market) return <RunPending run={run} />;
  const s = run.summary;
  const passed = run.checks?.every((c) => c.passed);

  return (
    <div className="mt-10 space-y-12">
      <section className="max-w-3xl">
        <p className="text-sm text-muted-foreground">
          Run {run.id}, seed {run.seed}, {SCENARIO_LABEL[run.scenario].toLowerCase()}
        </p>
        <h1 className="mt-2 text-[2rem] leading-tight font-semibold tracking-tight text-balance sm:text-[2.4rem]">
          {s.accounts} agents managed {usdCompact(s.startAumCents)} for {s.days} trading days. {passed ? "Not one limit was broken." : "Some checks failed."}
        </h1>
        <p className="mt-4 max-w-2xl text-muted-foreground">
          They sent {s.requests.toLocaleString()} trade requests. The custodian settled {s.accepted.toLocaleString()} and refused {s.refused.toLocaleString()}
          {s.rogueAttempts > 0 ? `, including all ${s.rogueAttempts} sent by compromised agents` : ""}. Assets ended at {usdCompact(s.endAumCents)}, with a median return of {pct(s.medianAnnualReturn, 1, true)} a year and a median worst fall of {pct(s.medianMaxDrawdown)}.
        </p>
      </section>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-semibold">Assets under management</h2>
          <RegimeKey regimes={market.regimes} />
        </div>
        <AumChart aumCents={market.aumCents} regimes={market.regimes} />
        <p className="text-xs text-muted-foreground">Includes client deposits and withdrawals. Shaded periods are market conditions the agents did not know in advance.</p>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Independent checks</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">A separate verifier replays the raw ledger from zero, re-values every account at every close and re-applies each client&apos;s rules. It trusts nothing the custodian reported.</p>
        <Checks checks={run.checks ?? []} />
      </section>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="font-semibold">Accounts</h2>
          <p className="text-sm text-muted-foreground">Open an account to see why its agent traded, and the letters its client received.</p>
        </div>
        <AccountsTable runId={runId} rows={accounts} />
      </section>
    </div>
  );
}
