"use client";

import { useState } from "react";
import { BUCKETS, pct, usd } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Letter {
  quarter: number;
  fromDay: number;
  toDay: number;
  greeting: string;
  paragraphs: string[];
  figures: { startCents: number; endCents: number; netFlowCents: number; returnPct: number; benchmarkPct: number };
  allocation: { label: string; weight: number }[];
}

const quarterName = (q: number) => `Quarter ${((q - 1) % 4) + 1}, year ${Math.floor((q - 1) / 4) + 1}`;

export function Letters({ letters, clientName }: { letters: Letter[]; clientName: string }) {
  const [q, setQ] = useState(letters.length);
  const l = letters.find((x) => x.quarter === q) ?? letters[letters.length - 1];
  if (!l) return <p className="text-sm text-muted-foreground">No letters yet: the run is shorter than a quarter.</p>;
  const color = (label: string) => BUCKETS.find((b) => b.label === label)?.color;
  return (
    <div className="grid gap-8 md:grid-cols-[180px_1fr]">
      <nav aria-label="Quarterly letters">
        <ol className="flex gap-1 overflow-x-auto md:flex-col">
          {letters.map((x) => (
            <li key={x.quarter}>
              <button
                onClick={() => setQ(x.quarter)}
                aria-current={x.quarter === l.quarter ? "true" : undefined}
                className={cn("w-full rounded-sm px-3 py-2 text-left text-sm whitespace-nowrap focus-visible:ring-2 focus-visible:ring-ring", x.quarter === l.quarter ? "bg-card font-medium shadow-[inset_2px_0_0_var(--foreground)]" : "text-muted-foreground hover:text-foreground")}
              >
                {quarterName(x.quarter)}
                <span className={cn("ml-2 text-xs", x.figures.returnPct < 0 ? "text-refused" : "text-muted-foreground")}>{pct(x.figures.returnPct, 1, true)}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <article className="mx-auto w-full max-w-[640px] rounded-sm border bg-paper px-8 py-10 font-serif shadow-[0_1px_0_var(--border),0_12px_32px_-20px_rgba(23,33,49,0.25)] sm:px-14 sm:py-14">
        <header className="flex items-baseline justify-between border-b pb-4 font-sans text-xs text-muted-foreground">
          <span>Custodian, quarterly letter</span>
          <span>{quarterName(l.quarter)}</span>
        </header>
        <p className="mt-8 text-[17px]">{l.greeting}</p>
        {l.paragraphs.map((p, i) => (
          <p key={i} className="mt-4 text-[17px] leading-[1.7] text-pretty">
            {p}
          </p>
        ))}

        <table className="mt-8 w-full font-sans text-sm">
          <tbody className="[&_td]:py-1.5 [&_tr]:border-b [&_tr:last-child]:border-0">
            <tr>
              <td className="text-muted-foreground">Value at the start of the quarter</td>
              <td className="text-right">{usd(l.figures.startCents)}</td>
            </tr>
            <tr>
              <td className="text-muted-foreground">Value at the end</td>
              <td className="text-right font-medium">{usd(l.figures.endCents)}</td>
            </tr>
            <tr>
              <td className="text-muted-foreground">Your return, after costs</td>
              <td className={cn("text-right", l.figures.returnPct < 0 && "text-refused")}>{pct(l.figures.returnPct, 1, true)}</td>
            </tr>
            <tr>
              <td className="text-muted-foreground">Policy mix, for comparison</td>
              <td className="text-right">{pct(l.figures.benchmarkPct, 1, true)}</td>
            </tr>
          </tbody>
        </table>

        <div className="mt-6 font-sans">
          <p className="text-xs text-muted-foreground">How your money is invested now</p>
          <div className="mt-2 flex h-2.5 overflow-hidden rounded-[2px]" role="img" aria-label={l.allocation.map((a) => `${a.label} ${pct(a.weight, 0)}`).join(", ")}>
            {l.allocation.map((a) => (
              <span key={a.label} style={{ width: `${a.weight * 100}%`, background: color(a.label) }} />
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{l.allocation.map((a) => `${a.label} ${pct(a.weight, 0)}`).join(", ")}</p>
        </div>

        <p className="mt-10 text-[17px]">Yours sincerely,</p>
        <p className="mt-1 text-[17px] italic">The agent managing your account, for the custodian</p>
        <p className="mt-6 font-sans text-xs text-muted-foreground">Written for {clientName}. Generated from the account&apos;s ledger; every figure can be traced to a settled trade.</p>
      </article>
    </div>
  );
}
