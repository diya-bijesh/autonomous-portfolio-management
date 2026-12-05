"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { AccountRow } from "@apm/api";
import { RiskDots } from "@/components/risk-dots";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { pct, usd } from "@/lib/format";
import { cn } from "@/lib/utils";

type Key = "name" | "riskScore" | "endNavCents" | "annualReturn" | "excessAnnualReturn" | "maxDrawdown" | "trades";
const COLUMNS: { key: Key; label: string; numeric?: boolean }[] = [
  { key: "name", label: "Account" },
  { key: "riskScore", label: "Risk" },
  { key: "endNavCents", label: "Value now", numeric: true },
  { key: "annualReturn", label: "Return a year", numeric: true },
  { key: "excessAnnualReturn", label: "Against its policy mix", numeric: true },
  { key: "maxDrawdown", label: "Worst fall", numeric: true },
  { key: "trades", label: "Trades", numeric: true },
];

export function AccountsTable({ runId, rows }: { runId: string; rows: AccountRow[] }) {
  const router = useRouter();
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const sorted = useMemo(
    () => [...rows].sort((a, b) => (a[sort.key] < b[sort.key] ? -1 : a[sort.key] > b[sort.key] ? 1 : 0) * sort.dir),
    [rows, sort],
  );
  return (
    <div className="overflow-x-auto rounded-md border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            {COLUMNS.map((c) => (
              <TableHead key={c.key} className={cn(c.numeric && "text-right")} aria-sort={sort.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                <button
                  className={cn("inline-flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", sort.key === c.key && "text-foreground")}
                  onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? ((-s.dir) as 1 | -1) : c.numeric ? -1 : 1 }))}
                >
                  {c.label}
                  {sort.key === c.key && (sort.dir === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                </button>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.map((r) => (
            <TableRow key={r.clientId} className="cursor-pointer" onClick={() => router.push(`/runs/${runId}/accounts/${r.clientId}`)}>
              <TableCell>
                <Link href={`/runs/${runId}/accounts/${r.clientId}`} className="font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={(e) => e.stopPropagation()}>
                  {r.name}
                </Link>
                <span className="ml-2 text-xs text-muted-foreground">
                  {r.clientId}, age {r.age}
                </span>
              </TableCell>
              <TableCell>
                <RiskDots score={r.riskScore} from={r.startRiskScore} />
              </TableCell>
              <TableCell className="text-right">{usd(r.endNavCents)}</TableCell>
              <TableCell className={cn("text-right", r.annualReturn < -0.0005 && "text-refused")}>{pct(r.annualReturn, 1, true)}</TableCell>
              <TableCell className="text-right text-muted-foreground">{pct(r.excessAnnualReturn, 1, true)}</TableCell>
              <TableCell className="text-right">{pct(r.maxDrawdown)}</TableCell>
              <TableCell className="text-right">{r.trades}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
