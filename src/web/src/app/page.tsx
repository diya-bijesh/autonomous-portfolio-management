"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { NewRunDialog } from "@/components/new-run-dialog";
import { api, useApi } from "@/lib/api";

export default function Home() {
  const router = useRouter();
  const runs = useApi("runs", () => api.runs.get());
  const latest = runs.data?.find((r) => r.status === "done") ?? runs.data?.[0];

  useEffect(() => {
    if (latest) router.replace(`/runs/${latest.id}`);
  }, [latest, router]);

  if (runs.error) return <p className="mt-16 max-w-prose text-muted-foreground">{runs.error}</p>;
  if (!runs.data || latest) return null;
  return (
    <section className="mt-24 max-w-xl">
      <h1 className="text-3xl font-semibold tracking-tight">No runs yet</h1>
      <p className="mt-3 text-muted-foreground">
        A run opens 50 client accounts, gives each one its own agent, and lets them manage money for two simulated years. Every trade goes through the custodian, which refuses anything that breaks a client&apos;s limits.
      </p>
      <div className="mt-6">
        <NewRunDialog onStarted={(id) => router.push(`/runs/${id}`)} label="Start the first run" />
      </div>
    </section>
  );
}
