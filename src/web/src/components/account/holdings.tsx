import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BUCKETS, dayLabel, pct, RISK_WORD, usd } from "@/lib/format";

interface Mandate {
  version: number;
  effectiveDay: number;
  riskScore: number;
  maxVolatility: number;
  maxPositionWeight: number;
  exclusions: string[];
  eligible: string[];
  classBounds: Record<string, { min: number; max: number }>;
  cash: { min: number; max: number };
  relaxations: string[];
}

/** A limit band with today's weight marked inside it. */
function Band({ min, max, value, color }: { min: number; max: number; value: number; color: string }) {
  return (
    <div className="relative h-4 w-full rounded-[2px] bg-muted">
      <div className="absolute inset-y-0 rounded-[2px] bg-border" style={{ left: `${min * 100}%`, width: `${Math.max(0.4, (max - min) * 100)}%` }} />
      <div className="absolute inset-y-[-2px] w-[3px] rounded-full" style={{ left: `calc(${value * 100}% - 1.5px)`, background: color }} />
    </div>
  );
}

export function Holdings({ holdings, cashCents, weights, mandates, universe }: { holdings: { symbol: string; qty: number; priceCents: number; valueCents: number; weight: number }[]; cashCents: number; weights: number[]; mandates: Mandate[]; universe: { symbol: string; name: string }[] }) {
  const m = mandates[mandates.length - 1]!;
  const name = new Map(universe.map((u) => [u.symbol, u.name]));
  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_340px]">
      <div className="space-y-3">
        <h3 className="font-semibold">Holdings at the end of the run</h3>
        <div className="overflow-x-auto rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Instrument</TableHead>
                <TableHead className="text-right">Shares</TableHead>
                <TableHead className="text-right">Value</TableHead>
                <TableHead className="w-[38%]">Weight, against the {pct(m.maxPositionWeight, 0)} cap</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {holdings.map((h) => (
                <TableRow key={h.symbol}>
                  <TableCell>
                    <span className="font-medium">{h.symbol}</span>
                    <span className="ml-2 text-muted-foreground">{name.get(h.symbol)}</span>
                  </TableCell>
                  <TableCell className="text-right">{h.qty.toLocaleString()}</TableCell>
                  <TableCell className="text-right">{usd(h.valueCents)}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <div className="relative h-2 flex-1 rounded-[2px] bg-muted">
                        <div className="absolute inset-y-0 left-0 rounded-[2px] bg-eq" style={{ width: `${(h.weight / m.maxPositionWeight) * 100}%` }} />
                      </div>
                      <span className="w-12 text-right text-sm">{pct(h.weight)}</span>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell className="text-muted-foreground">Cash</TableCell>
                <TableCell />
                <TableCell className="text-right">{usd(cashCents)}</TableCell>
                <TableCell className="text-sm text-muted-foreground">{pct(weights[4] ?? 0)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="space-y-8">
        <div className="space-y-3">
          <h3 className="font-semibold">Where each asset class sits in its band</h3>
          <ul className="space-y-3">
            {BUCKETS.map((b, i) => {
              const band = b.key === "CASH" ? m.cash : m.classBounds[b.key]!;
              if (band.max === 0 && (weights[i] ?? 0) === 0) return null;
              return (
                <li key={b.key} className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span>{b.label}</span>
                    <span className="text-muted-foreground">
                      {pct(weights[i] ?? 0)} <span className="text-xs">(allowed {pct(band.min, 0)}–{pct(band.max, 0)})</span>
                    </span>
                  </div>
                  <Band min={band.min} max={band.max} value={weights[i] ?? 0} color={b.color} />
                </li>
              );
            })}
          </ul>
        </div>
        <div className="space-y-3">
          <h3 className="font-semibold">Mandate history</h3>
          <ol className="space-y-3 text-sm">
            {mandates.map((x) => (
              <li key={x.version} className="border-l-2 pl-3">
                <p className="font-medium">
                  Version {x.version}: {RISK_WORD[x.riskScore]}
                </p>
                <p className="text-muted-foreground">
                  From {x.effectiveDay === 0 ? "opening" : dayLabel(x.effectiveDay).toLowerCase()}. Volatility up to {pct(x.maxVolatility, 0)}, {x.eligible.length} eligible instruments
                  {x.exclusions.length ? `, excludes ${x.exclusions.join(" and ")}` : ""}.
                </p>
                {x.relaxations.map((r) => (
                  <p key={r} className="text-muted-foreground italic">
                    {r}
                  </p>
                ))}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
