import { createApp, workerRunner } from "./app";
import { DEFAULT_DB, openDb } from "./db";

const dbPath = DEFAULT_DB;
const port = Number(process.env.API_PORT ?? 4000);
const app = createApp(openDb(dbPath), workerRunner(dbPath)).listen({ port, hostname: "0.0.0.0" });
console.log(`API listening on http://localhost:${app.server?.port}/api`);
