# Custodian: fifty account agents, one custodian

An autonomous portfolio management system. Every client account is run by its own agent. Agents decide when and what to trade, using constrained mean–variance optimisation. A single **custodian** is the only part of the system that can move cash or shares. It refuses any request that would break a client's limits. The system manages 50 accounts across two simulated years (504 trading days), and a separate verifier replays the whole ledger to prove that no limit was ever broken.

## Run it

```bash
make run
```

This builds the container, runs the evaluation on seed 42 (the ordinary-markets scenario and the full stress test), prints the invariant report, and serves the UI at **http://localhost:3000**. The API is at http://localhost:4000/api. A cold build plus the run takes about 2 minutes. On a cached build the UI is up in about 11 seconds. The container stops with an error if any check fails.

Other seeds or scenarios (out-of-sample data):

```bash
APM_SEED=1234 APM_SCENARIOS=crisis,stagflation,adversarial make run
```

Without Docker (Bun 1.3.14):

```bash
bun install --frozen-lockfile
bun run evaluate -- --scenario all --seed 7      # all six scenarios, report only
bun test tests                                   # 46 tests, ~30 s
bun run dev                                      # API on :4000, UI on :3000
bun run evaluate -- --clients-file my-clients.json   # bring your own client book
```

## How a trading day runs

```
            ┌──────────────── market (seeded, regime-switching, fat tails) ───────────────┐
            │                           closes for day d                                   │
            ▼                                                                              │
   Custodian.openDay ── interest, deposits, life events → new mandate versions,           │
            │           withdrawal notices; posts mail to each agent                       │
            ▼                                                                              │
   for each of 50 AccountAgents (independent, own memory and personality):                │
       statement = custodian.statement(id)        ← frozen copy, read-only                │
       agent.think(statement, bulletin)           ← triggers: drawdown, drift, limit       │
            │                                        proximity, withdrawal, review         │
            ├─ no trigger → nothing                                                        │
            └─ request {orders, why, token} ─► Custodian.handle                            │
                                                 identity · replay · rulebook on the       │
                                                 exact post-trade book (prices, fees,      │
                                                 slippage, pending withdrawal)             │
                                       refused ◄─┤                                         │
               agent.revise (wider margin) ──────┤  max 3 attempts                         │
                                       accepted ─┴► settle all-or-nothing, ledger entries │
   rogue agents (adversarial scenarios) send crafted bad requests ─► refused              │
            ▼                                                                              │
   Custodian.closeDay ── pay withdrawals, end-of-day rule check, record the day ──────────┘

   after the run: verify() replays the raw ledger from zero and re-checks every rule
```

## Layout

```
src/engine   pure TypeScript domain: market, clients, mandates, optimiser,
             rulebook, AccountAgent, Custodian, RogueAgent, world loop,
             verifier, quarterly letters
src/api      Elysia API (bun:sqlite storage, Bun worker per run) and the evaluation CLI
src/web      Next.js 16 + shadcn/ui: accounts, "why it traded", client letters, custodian log
tests        unit/ edge/ invariants/ api/   (bun test)
```

Scaffolded with `bun create elysia`, `create-next-app` and `shadcn init/add`. All dependencies are pinned to exact versions (`bunfig.toml` sets `exact = true`, and `bun.lock` is frozen). The base image is pinned by digest.

## What the UI shows

- **Accounts**: one sentence stating what happened, the assets chart with crisis periods shaded, the independent checks, and a sortable table of all accounts.
- **Why it traded**: for each trading day, what the agent saw, the allocation it aimed for, what holding would have meant, its conversation with the custodian (including refusals and retries) and the fills. Click the growth chart to jump to the nearest trade.
- **Letters**: a plain-language quarterly letter to the client, generated from the ledger.
- **Custodian log**: every refusal, and what each compromised agent tried.
