"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { WhyPanel } from "@/components/account/why-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { api } from "@/lib/api";
import { dayLabel, RULE_LABEL, TRIGGER_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";

type ActivityData = NonNullable<Awaited<ReturnType<ReturnType<ReturnType<typeof api.runs>["accounts"]>["activity"]["get"]>>["data"]>;
type Req = ActivityData["requests"][number];

export interface Decision {
  key: string;
  day: number;
  rogue: boolean;
  settled: boolean;
  requests: Req[];
  fills: ActivityData["fills"];
  messages: ActivityData["messages"];
}

export function buildDecisions(a: ActivityData, clientId: string): Decision[] {
  const out: Decision[] = [];
  const byDay = new Map<number, Req[]>();
  for (const [i, r] of a.requests.entries()) {
    if (r.from === `agent:${clientId}`) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
    else out.push({ key: `${r.id}-${i}`, day: r.day, rogue: true, settled: r.accepted, requests: [r], fills: [], messages: a.messages.filter((m) => m.requestId === r.id) });
  }
  for (const [day, reqs] of byDay) {
    const ids = new Set(reqs.map((r) => r.id));
    out.push({
      key: `d${day}`,
      day,
      rogue: false,
      settled: reqs.some((r) => r.accepted),
      requests: reqs,
      fills: a.fills.filter((f) => ids.has(f.requestId)),
      messages: a.messages.filter((m) => m.day === day && (m.requestId ? ids.has(m.requestId) : m.kind === "MAIL")),
    });
  }
  return out.sort((x, y) => x.day - y.day || Number(x.rogue) - Number(y.rogue));
}

function summary(d: Decision) {
  if (d.rogue) {
    const rules = [...new Set(d.requests[0]!.refusals.map((r) => RULE_LABEL[r.rule] ?? r.rule))];
    return `Compromised agent tried a trade. Refused: ${rules.join(", ").toLowerCase()}.`;
  }
  const verb = (side: string) => d.fills.filter((f) => f.side === side).map((f) => f.symbol);
  const list = (xs: string[]) => (xs.length <= 3 ? xs.join(", ") : `${xs.slice(0, 3).join(", ")} and ${xs.length - 3} more`);
  const bought = verb("BUY"), sold = verb("SELL");
  const parts = [bought.length && `Bought ${list(bought)}`, sold.length && `${bought.length ? "sold" : "Sold"} ${list(sold)}`].filter(Boolean);
  const retry = d.requests.length > 1 ? ` Settled on attempt ${d.requests.length}.` : "";
  return d.settled ? `${parts.join("; ")}.${retry}` : "Every attempt was refused; nothing traded.";
}

export function Activity({ data, clientId, open, onOpenChange: setOpen, scrollTick }: { data: ActivityData; clientId: string; open: string | null; onOpenChange: (key: string | null) => void; scrollTick: number }) {
  const decisions = useMemo(() => buildDecisions(data, clientId), [data, clientId]);
  const [onlyRefused, setOnlyRefused] = useState(false);
  const refs = useRef(new Map<string, HTMLLIElement>());
  const shown = onlyRefused ? decisions.filter((d) => d.requests.some((r) => !r.accepted)) : decisions;

  // Scroll to the trade picked on the chart (DOM-only side effect).
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  useEffect(() => {
    if (scrollTick === 0 || !openRef.current) return;
    const key = openRef.current;
    requestAnimationFrame(() => refs.current.get(key)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [scrollTick]);

  const refusedCount = decisions.filter((d) => d.requests.some((r) => !r.accepted)).length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {decisions.filter((d) => !d.rogue && d.settled).length} trading days. Open any one to see why the agent traded.
        </p>
        <div className="flex gap-1" role="group" aria-label="Filter">
          <Button size="sm" variant={onlyRefused ? "ghost" : "secondary"} onClick={() => setOnlyRefused(false)}>
            Everything
          </Button>
          <Button size="sm" variant={onlyRefused ? "secondary" : "ghost"} onClick={() => setOnlyRefused(true)} disabled={refusedCount === 0}>
            Refused ({refusedCount})
          </Button>
        </div>
      </div>
      <ol className="divide-y rounded-md border bg-card">
        {shown.map((d) => {
          const isOpen = open === d.key;
          const triggers = [...new Set(d.requests.flatMap((r) => r.why?.triggers.map((t) => t.code) ?? []))];
          return (
            <li key={d.key} ref={(el) => void (el ? refs.current.set(d.key, el) : refs.current.delete(d.key))} className="scroll-mt-4">
              <button className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : d.key)}>
                <ChevronRight className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-90")} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:gap-0">
                  <span className="shrink-0 text-sm text-muted-foreground sm:w-36">{dayLabel(d.day)}</span>
                  <span className="min-w-0 flex-1 text-sm">{summary(d)}</span>
                </span>
                <span className="hidden shrink-0 gap-1 sm:flex">
                  {d.rogue ? (
                    <Badge variant="outline" className="border-refused/40 text-refused">
                      Blocked
                    </Badge>
                  ) : (
                    triggers.map((t) => (
                      <Badge key={t} variant="outline" className="font-normal">
                        {TRIGGER_LABEL[t] ?? t}
                      </Badge>
                    ))
                  )}
                </span>
              </button>
              {isOpen && <WhyPanel d={d} />}
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-4 py-6 text-sm text-muted-foreground">Nothing was refused for this account.</li>}
      </ol>
    </div>
  );
}
