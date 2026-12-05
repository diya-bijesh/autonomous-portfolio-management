"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, useApi } from "@/lib/api";
import { SCENARIO_LABEL } from "@/lib/format";

type Scenario = "baseline" | "crisis" | "stagflation" | "flash-crash" | "adversarial" | "stress";

export function NewRunDialog({ onStarted, label = "Start a new run" }: { onStarted: (id: number) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const [seed, setSeed] = useState("");
  const [scenario, setScenario] = useState<Scenario>("baseline");
  const [accounts, setAccounts] = useState(50);
  const [busy, setBusy] = useState(false);
  const scenarios = useApi("scenarios", () => api.scenarios.get());
  const note = scenarios.data?.find((s) => s.name === scenario)?.note;

  async function start() {
    setBusy(true);
    const { data, error } = await api.runs.post({ seed: seed || undefined, scenario, accounts, days: 504 });
    setBusy(false);
    if (error || !data) {
      toast.error("The run did not start. Check the values and try again.");
      return;
    }
    toast.success(`Run ${data.id} started`);
    setOpen(false);
    onStarted(data.id);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>{label}</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Start a new run</DialogTitle>
          <DialogDescription>Two simulated years. A new seed builds a new market and a new set of clients.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid gap-1.5">
            <Label htmlFor="scenario">Market</Label>
            <Select value={scenario} onValueChange={(v) => setScenario(v as Scenario)}>
              <SelectTrigger id="scenario">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(SCENARIO_LABEL).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {v}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {note && <p className="text-sm text-muted-foreground">{note}</p>}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="seed">Seed</Label>
              <Input id="seed" placeholder="Random" value={seed} onChange={(e) => setSeed(e.target.value)} maxLength={64} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="accounts">Accounts</Label>
              <Input id="accounts" type="number" min={1} max={200} value={accounts} onChange={(e) => setAccounts(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={start} disabled={busy}>
            {busy ? "Starting…" : "Start run"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
