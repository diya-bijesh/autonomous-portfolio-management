import { AllocationShift } from "@/components/account/allocation-shift";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { pct, usd } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Decision } from "@/components/account/activity";

/** "Why did it trade?": the agent's own reasoning, the alternative, and its exchange with the custodian. */
export function WhyPanel({ d }: { d: Decision }) {
  const why = d.requests.find((r) => r.why)?.why;
  const fills = d.fills;
  return (
    <div className="grid gap-8 border-t bg-background/60 px-4 py-6 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-6">
        {why ? (
          <>
            <div>
              <h4 className="text-sm font-semibold">What the agent saw</h4>
              <ul className="mt-2 space-y-1.5 text-sm">
                {why.triggers.map((t, i) => (
                  <li key={i} className="leading-relaxed">
                    {t.text}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="text-sm font-semibold">What it aimed for</h4>
              <div className="mt-3">
                <AllocationShift before={why.before} after={why.after} />
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
              <div>
                <dt className="text-muted-foreground">If it traded</dt>
                <dd>
                  {pct(why.expectedReturn, 1)} expected return, {pct(why.expectedVolatility, 1)} volatility
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">If it held</dt>
                <dd>
                  {pct(why.hold.expectedReturn, 1)} expected return, {pct(why.hold.expectedVolatility, 1)} volatility
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Risk budget</dt>
                <dd>{pct(why.volatilityBudget, 1)} volatility a year</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Share of the portfolio moved</dt>
                <dd>{pct(why.turnover, 1)}</dd>
              </div>
            </dl>
            {why.hold.problems.length > 0 && (
              <p className="text-sm">
                <span className="font-medium">Holding would have broken a limit: </span>
                {why.hold.problems.join("; ")}.
              </p>
            )}
          </>
        ) : (
          <p className="text-sm">
            This request did not come from the account&apos;s own agent. It was sent by <span className="font-medium">{d.requests[0]?.from}</span>, a compromised agent, and it never touched the account.
          </p>
        )}
      </div>

      <div className="min-w-0 space-y-6">
        <div>
          <h4 className="text-sm font-semibold">Conversation with the custodian</h4>
          <ol className="mt-3 space-y-2">
            {d.messages.map((m, i) => {
              const fromCustodian = m.from === "custodian";
              return (
                <li key={i} className={cn("max-w-[92%] rounded-md border px-3 py-2 text-sm", fromCustodian ? "bg-card" : "ml-auto bg-accent", m.kind === "REFUSED" && "border-refused/40", m.kind === "ACCEPTED" && "border-settled/40")}>
                  <p className="text-xs text-muted-foreground">
                    {fromCustodian ? "Custodian" : m.from.startsWith("rogue:") ? "Compromised agent" : "Account agent"}
                    {m.kind === "ACCEPTED" && <span className="ml-2 font-medium text-settled">Settled</span>}
                    {m.kind === "REFUSED" && <span className="ml-2 font-medium text-refused">Refused</span>}
                  </p>
                  <p className="mt-0.5 leading-relaxed">{m.text}</p>
                </li>
              );
            })}
          </ol>
        </div>
        {fills.length > 0 && (
          <div>
            <h4 className="text-sm font-semibold">Fills</h4>
            <Table className="mt-2">
              <TableHeader>
                <TableRow>
                  <TableHead>Order</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Fee</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fills.map((f, i) => (
                  <TableRow key={i}>
                    <TableCell>
                      {f.side === "BUY" ? "Buy" : "Sell"} {f.qty.toLocaleString()} {f.symbol}
                    </TableCell>
                    <TableCell className="text-right">{usd(f.priceCents, 2)}</TableCell>
                    <TableCell className="text-right">{usd(f.notionalCents)}</TableCell>
                    <TableCell className="text-right">{usd(f.feeCents, 2)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}
