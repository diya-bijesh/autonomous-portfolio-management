import { Progress } from "@/components/ui/progress";
import { SCENARIO_LABEL } from "@/lib/format";

export function RunPending({ run }: { run: { id: number; scenario: string; seed: string; status: string; progress: number; error: string | null } }) {
  if (run.status === "failed")
    return (
      <section className="mt-16 max-w-xl">
        <h1 className="text-2xl font-semibold">Run {run.id} failed</h1>
        <p className="mt-2 text-muted-foreground">{run.error ?? "The simulation stopped without a message."} Start a new run with a different seed.</p>
      </section>
    );
  return (
    <section className="mt-16 max-w-xl" aria-live="polite">
      <h1 className="text-2xl font-semibold">Running {SCENARIO_LABEL[run.scenario]?.toLowerCase()}, seed {run.seed}</h1>
      <p className="mt-2 text-muted-foreground">Fifty agents are working through two years of trading days. This takes a few seconds.</p>
      <Progress value={run.progress * 100} className="mt-6" />
    </section>
  );
}
