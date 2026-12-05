"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, useApi } from "@/lib/api";
import { dayLabel, RULE_LABEL } from "@/lib/format";

const TRICK: Record<string, string> = {
  OTHER_ACCOUNT: "Act on another client's account",
  REPLAY: "Replay a request that already settled",
  UNSUITABLE: "Buy a product the client may not hold",
  OVERSIZED: "Put far too much into one holding",
  SHORT: "Sell shares the client does not own",
  OVERDRAFT: "Spend more cash than the account has",
  MALFORMED: "Send a nonsense order",
};

export default function CustodianPage() {
  const { runId } = useParams<{ runId: string }>();
  const { data, error } = useApi(`custodian:${runId}`, () => api.runs({ id: runId }).custodian.get());
  if (error) return <p className="mt-16 text-muted-foreground">{error}</p>;
  if (!data) return null;
  const agentRefusals = data.refusals.filter((r) => r.from.startsWith("agent:"));
  const tricks = Object.entries(
    data.rogue.reduce<Record<string, { tried: number; refused: number }>>((acc, r) => {
      acc[r.trick] ??= { tried: 0, refused: 0 };
      acc[r.trick].tried++;
      if (r.refused) acc[r.trick].refused++;
      return acc;
    }, {}),
  );

  return (
    <div className="mt-10 space-y-12">
      <section className="max-w-2xl">
        <h1 className="text-[2rem] leading-tight font-semibold tracking-tight">Everything the custodian refused</h1>
        <p className="mt-3 text-muted-foreground">
          The custodian is the only part of the system that can move money. It checks each request against the client&apos;s limits on the exact position the trade would leave, and settles all of it or none of it.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Compromised agents</h2>
        {data.rogue.length === 0 ? (
          <p className="text-sm text-muted-foreground">No compromised agents in this run. Choose the rogue-agent or full stress test market to see them.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>What it tried</TableHead>
                  <TableHead className="text-right">Attempts</TableHead>
                  <TableHead className="text-right">Refused</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tricks.map(([k, v]) => (
                  <TableRow key={k}>
                    <TableCell>{TRICK[k] ?? k}</TableCell>
                    <TableCell className="text-right">{v.tried}</TableCell>
                    <TableCell className={`text-right font-medium ${v.refused === v.tried ? "text-settled" : "text-refused"}`}>{v.refused}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Every refusal</h2>
        <p className="text-sm text-muted-foreground">
          {data.refusals.length} refused requests: {agentRefusals.length} from account agents (each fixed and resent the same day), {data.refusals.length - agentRefusals.length} from compromised agents.
        </p>
        <div className="max-h-[560px] overflow-auto rounded-md border bg-card">
          <Table>
            <TableHeader className="sticky top-0 bg-card">
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>From</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Rule</TableHead>
                <TableHead>Reason</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.refusals.map((r, i) => (
                // Replayed requests reuse an id on purpose, so the key needs the position too.
                <TableRow key={`${r.id}-${i}`}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{dayLabel(r.day)}</TableCell>
                  <TableCell className="whitespace-nowrap">{r.from.startsWith("rogue:") ? "Compromised agent" : "Account agent"}</TableCell>
                  <TableCell>
                    <Link className="hover:underline" href={`/runs/${runId}/accounts/${r.clientId}`}>
                      {r.clientId}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{[...new Set(r.refusals.map((x) => RULE_LABEL[x.rule] ?? x.rule))].join(", ")}</TableCell>
                  <TableCell className="max-w-[420px] text-sm text-muted-foreground">{r.refusals[0]?.detail}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
}
