/// <reference lib="webworker" />
import { run, type SimulationConfig } from "@apm/engine";
import { failRun, openDb, saveRun, setProgress } from "./db";

declare const self: Worker;

/** Runs one simulation off the request thread and writes it to SQLite. */
self.onmessage = (e: MessageEvent<{ id: number; dbPath: string; config: Partial<SimulationConfig> }>) => {
  const { id, dbPath, config } = e.data;
  const db = openDb(dbPath);
  try {
    let last = 0;
    const result = run(config, (day, days) => {
      const p = day / days;
      if (p - last >= 0.05) {
        last = p;
        setProgress(db, id, Math.min(0.95, p * 0.95));
      }
    });
    saveRun(db, id, result);
  } catch (err) {
    failRun(db, id, err instanceof Error ? err.message : String(err));
  } finally {
    db.close();
    postMessage({ id, done: true });
  }
};
