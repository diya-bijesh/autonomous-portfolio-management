import { RISK_WORD } from "@/lib/format";

export function RiskDots({ score, from }: { score: number; from?: number }) {
  return (
    <span className="inline-flex items-center gap-2" title={`${RISK_WORD[score]} (${score} of 5)`}>
      <span className="inline-flex gap-0.5" aria-hidden>
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={`size-1.5 rounded-full ${i <= score ? "bg-foreground" : "bg-border"}`} />
        ))}
      </span>
      <span className="text-sm">{RISK_WORD[score]}</span>
      {from !== undefined && from !== score && <span className="text-xs text-muted-foreground">was {RISK_WORD[from]}</span>}
    </span>
  );
}
