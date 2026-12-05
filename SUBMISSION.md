# Problem 10: Autonomous Portfolio Management System

**Candidate Name:** Diya Bijesh
**Institution & Roll Identifier:** 23BDS0295
**GitHub Repository Link:** https://github.com/diya-bijesh/autonomous-portfolio-management
**Target Commit Hash:** dbfb43db443b02da59f9668723f535b0679ccf9a

## 1. Problem Definition

Run 50 client portfolios for two simulated years with no human in the loop. Clients' risk, cash needs and exclusions differ and change mid-run. No unsuitable trade, no breached limit at any close, on unseen markets and against bad-faith agents.

## 2. Solution Approach

- Each account has its own **agent** with memory and a KYC-derived personality (risk aversion, review cadence, drift tolerance).
- The agent decides *when* to act (drawdown, drift, near a limit, withdrawal, mandate change, review) and *what* to hold (mean–variance).
- Agents cannot touch money. They send a request with a rationale to the **custodian**, which checks the exact post-trade book and settles all-or-nothing, or refuses with reasons; the agent may revise.

**Trade-offs:** deterministic agents over LLMs (reproducible, testable); one custodian gate (one choke point to prove); whole shares and integer cents (realistic, but caused a rounding bug, §8).

## 3. User Interface

Next.js + shadcn/ui. The overview gives the outcome in one sentence, assets with crises shaded, the verifier's checks and an account table. Each account has **"Why it traded"** (triggers, target allocation, the hold alternative, the custodian conversation, fills), **quarterly client letters** and holdings against limits.

## 4. Architecture & Technical Approach

**Market:** five factors under a hidden Markov regime with Student-t shocks; credit–equity correlation rises under stress. Every parameter comes from the seed, so each seed is out-of-sample; scenarios inject crises, stagflation and flash crashes at random times.

**Suitability:** risk score = min(willingness, capacity). Class bands, position cap, cash bounds, volatility budget and drawdown trigger are smooth formulas of the score; the builder proves feasibility.

**Optimiser:** max μᵀw − ½λwᵀΣw − ½κ‖w−w₀‖² subject to budget, box and class bands, and σ(w) ≤ σ_cap. Σ is Ledoit–Wolf shrunk; μ leans 75% on an equal-Sharpe prior. FISTA with Dykstra projections, then an exact KKT projection (linear limits to 1e-12); λ is bisected for the vol cap. A 1.5% margin, doubled on refusal, absorbs share rounding.

**Runtime:** Bun, Elysia with a typed Eden client, bun:sqlite, a worker per run. Money is integer cents, rounded conservatively.

## 5. Invariants, Concurrency & Edge Conditions

The custodian enforces these; a verifier **re-derives them from the raw ledger**:

1. The ledger reproduces every daily value to the cent.
2. No limit breached at any close, under that day's mandate.
3. Cash and positions never negative.
4. Every purchase suitable on its day.
5. Each request settles at most once: no double fills.
6. Only an account's own agent moves its money (capability tokens).
7. Every rogue request refused.

**Tests:** rogue agents try wrong accounts, replays, unsuitable buys, oversizing, shorts, overdrafts and junk orders. Mutation tests prove the verifier catches one extra cent, a forged fill or a double settlement. Edge cases: $2,000 accounts, forced selling, downgrade liquidation, determinism.

## 6. Benchmarks

M1 Pro, 16 GB, Bun 1.3.14, seed 42, 50 accounts × 504 days, 3% cash rate, 5 bps commission + 5 bps slippage.

| Scenario | Runtime | Day p50/p95/p99 | Median return/yr | Median Sharpe | Median max DD | Settled / refused |
|---|---|---|---|---|---|---|
| Ordinary | 2.2 s | 2/11/25 ms | +8.3% | 0.64 | 5.3% | 1,133 / 0 |
| Stress | 6.8 s | 2/57/123 ms | −0.7% | −0.32 | 17.5% | 1,231 / 227 (all rogue) |

A 72-run sweep (12 seeds × 6 scenarios) passed every invariant; 46 tests run in ~28 s. Only 21 of 50 accounts beat the static policy mix: the optimiser buys safety, not alpha.

## 7. Trade-Offs & Scalability

Whole shares need rounding repair; one custodian is simple to prove but serial; JSON blobs in SQLite write fast but query slowly.

**At 10×**, the bottlenecks are the optimiser when the vol cap binds (stress p99), the single-threaded day loop and the in-memory ledger. **Remediation:** accounts are independent within a day, so shard agents and books across workers and merge ledgers at the close; use an active-set QP; stream the ledger to columnar storage.

## 8. AI Assistance Audit Log

**Tool:** Claude Code (Claude Opus 5.5) for scaffolding, engine, UI and tests, reviewed and debugged by me.

**Flaw:** the AI-written planner skipped trades under $200 and rounded buys down to whole shares. A 72-seed sweep found 2 closes (of ~540,000 account-days) with cash at 25.02% against a 25% ceiling, both small accounts. Every corrective trade fell under the minimum. **Fix:** waive the minimum when a limit is at stake, and use largest-remainder rounding. The sweep now finds 0 failures.

**Also caught:** Elysia `t.Number` params crashed under `Bun.serve` (frozen params), so I switched to validated strings.
