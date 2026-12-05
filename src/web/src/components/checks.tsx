import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils";

/** The last cell stretches over any empty cells, so the grid never shows holes. */
function lastSpan(n: number) {
  const sm = n % 2 === 1 ? "sm:col-span-2" : "";
  const lg = n % 3 === 1 ? "lg:col-span-3" : n % 3 === 2 ? "lg:col-span-2" : "lg:col-span-1";
  return `${sm} ${lg}`;
}

export function Checks({ checks }: { checks: { name: string; passed: boolean; detail: string }[] }) {
  return (
    <ul className="grid gap-px overflow-hidden rounded-md border bg-border sm:grid-cols-2 lg:grid-cols-3">
      {checks.map((c, i) => (
        <li key={c.name} className={cn("flex gap-3 bg-card px-4 py-3", i === checks.length - 1 && lastSpan(checks.length))}>
          {c.passed ? <Check className="mt-0.5 size-4 shrink-0 text-settled" aria-label="Passed" /> : <X className="mt-0.5 size-4 shrink-0 text-refused" aria-label="Failed" />}
          <div className="min-w-0">
            <p className="text-sm font-medium">{c.name}</p>
            <p className="text-sm text-muted-foreground">{c.detail}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
