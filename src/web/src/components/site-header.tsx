"use client";

import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { NewRunDialog } from "@/components/new-run-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, useApi } from "@/lib/api";
import { SCENARIO_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";

export function SiteHeader() {
  const params = useParams<{ runId?: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const runs = useApi(`runs:${pathname}`, () => api.runs.get(), (rs) => rs.some((r) => r.status === "running"));
  const runId = params.runId;

  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3 sm:px-8">
        <Link href="/" className="flex items-baseline gap-2 rounded-sm focus-visible:ring-2 focus-visible:ring-ring">
          <span className="text-[17px] font-semibold tracking-tight">Custodian</span>
          <span className="hidden text-sm text-muted-foreground sm:inline">50 accounts, each run by its own agent</span>
        </Link>
        <div className="ml-auto flex items-center gap-3">
          {runs.data && runs.data.length > 0 && (
            <Select value={runId ?? ""} onValueChange={(v) => router.push(`/runs/${v}`)}>
              <SelectTrigger className="w-[200px] sm:w-[260px]" aria-label="Choose a run">
                <SelectValue placeholder="Choose a run" />
              </SelectTrigger>
              <SelectContent>
                {runs.data.map((r) => (
                  <SelectItem key={r.id} value={String(r.id)}>
                    Run {r.id}: {SCENARIO_LABEL[r.scenario]}, seed {r.seed}
                    {r.status === "running" ? ` (${Math.round(r.progress * 100)}%)` : r.status === "failed" ? " (failed)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <NewRunDialog onStarted={(id) => router.push(`/runs/${id}`)} />
        </div>
      </div>
      {runId && (
        <nav className="mx-auto flex max-w-6xl gap-1 px-5 sm:px-8" aria-label="Run sections">
          {[
            { href: `/runs/${runId}`, label: "Accounts", active: !pathname.includes("/custodian") },
            { href: `/runs/${runId}/custodian`, label: "Custodian log", active: pathname.includes("/custodian") },
          ].map((t) => (
            <Link
              key={t.href}
              href={t.href}
              aria-current={t.active ? "page" : undefined}
              className={cn("-mb-px border-b-2 px-3 py-2 text-sm transition-colors", t.active ? "border-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}
