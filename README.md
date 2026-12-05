# Custodian: Fifty Account Agents, One Custodian

**Problem 5: Autonomous Portfolio Management System**

An autonomous portfolio management system in which every client account is managed by its own independent agent. Each agent decides when and what to trade using constrained mean–variance optimisation.

A centralised **custodian** is the only component authorised to move cash or shares. It validates every transaction against the client's investment mandate and refuses requests that would violate portfolio constraints.

The system manages **50 client accounts across 504 simulated trading days**, representing two years of market activity. An independent verifier replays the complete transaction ledger to ensure that no portfolio constraint was ever violated.

---

## 1. Key Features

- **Autonomous Account Agents:** 50 independent agents manage individual client portfolios using their own memory, investment preferences and decision-making logic.
- **Constrained Portfolio Optimisation:** Mean–variance optimisation generates allocations while respecting client-specific investment mandates.
- **Centralised Custodian:** All transactions pass through a single execution authority that validates requests before settlement.
- **Dynamic Investment Mandates:** Client constraints can change in response to life events, deposits, withdrawals and updated requirements.
- **Adversarial Testing:** Rogue agents generate malicious or invalid transaction requests to test the system's security.
- **Independent Verification:** A separate verifier reconstructs account balances and portfolio values directly from the transaction ledger.
- **Deterministic Simulation:** Configurable random seeds allow reproducible market simulations and evaluations.
- **Interactive Dashboard:** A Next.js interface provides portfolio analytics, transaction explanations, client letters and custodian activity.

---

## 2. Architecture and Trading Workflow

The system follows a multi-agent architecture with a centralised transaction authority.

### How a Trading Day Runs

```text
              MARKET SIMULATION
       (Seeded, regime-switching, fat tails)
                       |
                       v
              Custodian.openDay
                       |
          Interest, deposits, life events,
          mandate updates and withdrawals
                       |
                       v
           50 Independent AccountAgents
                       |
             custodian.statement(id)
                 (Read-only copy)
                       |
                       v
             agent.think(statement)
                       |
          Triggers: drawdown, drift,
          limit proximity, withdrawal,
          and scheduled portfolio review
                       |
              +--------+--------+
              |                 |
          No trigger         Trade request
              |                 |
          No action              v
                         Custodian.handle
                                |
                     Identity and token checks
                     Request replay validation
                     Post-trade rulebook checks
                                |
                       +--------+--------+
                       |                 |
                    Refused           Accepted
                       |                 |
                Agent revises      All-or-nothing
                request with       transaction
                wider margin       settlement
                       |                 |
                       +---- Retry      v
                           (Max 3)   Ledger entries
                                         |
                                         v
                                Custodian.closeDay
                                         |
                              Withdrawal processing
                              End-of-day rule checks
                              Daily account recording
                                         |
                                         v
                                Independent verify()
                                         |
                              Replay complete ledger
                              Recheck every invariant
```

### Core Components

**Account Agents**

Each client account has an independent agent responsible for monitoring its portfolio, identifying trading opportunities and submitting transaction requests.

Agents respond to events such as:

- Portfolio drawdowns.
- Allocation drift.
- Proximity to investment limits.
- Client withdrawals.
- Scheduled portfolio reviews.

**Custodian**

The custodian acts as the system's single transaction authority.

It is responsible for:

- Validating account identity and transaction permissions.
- Checking transaction requests against the current mandate.
- Evaluating the exact post-trade portfolio.
- Accounting for transaction fees, slippage and pending withdrawals.
- Rejecting unsuitable or invalid transactions.
- Settling accepted requests atomically.
- Recording all transactions in the ledger.

**Independent Verifier**

After the simulation, the verifier reconstructs account balances from the raw transaction ledger and independently checks the system's invariants.

This ensures that the simulation does not simply rely on its own reported portfolio values.

---

## 3. Technology Stack

| Component | Technology |
|---|---|
| Core Engine | TypeScript |
| Runtime | Bun 1.3.14 |
| API Framework | Elysia |
| Frontend | Next.js 16 |
| UI Framework | React |
| UI Components | Tailwind CSS, shadcn/ui |
| Database | SQLite (`bun:sqlite`) |
| Background Processing | Bun Workers |
| Testing | Bun Test |
| Containerisation | Docker |
| Portfolio Optimisation | Constrained mean–variance optimisation |

---

## 4. Getting Started

### Prerequisites

- Git
- Docker Desktop

Docker is the recommended way to run the complete application because it handles dependency installation, evaluation and application startup.

### Option A: Run Using Docker (Recommended)

**1. Clone the repository**

```bash
git clone https://github.com/diya-bijesh/autonomous-portfolio-management.git
cd autonomous-portfolio-management
```

**2. Build the Docker image**

```bash
docker build -t autonomous-portfolio-management .
```

**3. Run the application**

```bash
docker run --rm -p 3000:3000 -p 4000:4000 autonomous-portfolio-management
```

The container automatically:

1. Executes the baseline and stress evaluations.
2. Runs the independent invariant verifier.
3. Stops if any verification check fails.
4. Starts the Elysia API server.
5. Starts the Next.js frontend.

**4. Access the application**

| Service | URL |
|---|---|
| Portfolio Dashboard | http://localhost:3000 |
| API | http://localhost:4000/api |

If ports 3000 or 4000 are already occupied, use alternative host ports:

```bash
docker run --rm -p 3001:3000 -p 4001:4000 autonomous-portfolio-management
```

Then access the dashboard at `http://localhost:3001` and the API at `http://localhost:4001/api`.

### Option B: Run Without Docker

**Prerequisites:**

- Bun 1.3.14
- Node.js-compatible environment

Install dependencies:

```bash
bun install --frozen-lockfile
```

Run the evaluation:

```bash
bun run evaluate -- --scenario all --seed 7
```

Run automated tests:

```bash
bun test tests
```

Start the development environment:

```bash
bun run dev
```

Run an evaluation using a custom client book:

```bash
bun run evaluate -- --clients-file my-clients.json
```

---

## 5. Simulation and Reproducibility

The system uses seeded market generation to produce reproducible simulations.

Each evaluation runs 50 client accounts over 504 trading days.

### Available Scenarios

The simulation supports multiple market conditions, including:

- Baseline market conditions.
- Market crises.
- Stagflation.
- Adversarial agent behaviour.
- Additional out-of-sample scenarios.

Run all available scenarios:

```bash
bun run evaluate -- --scenario all --seed 42
```

Run selected scenarios:

```bash
APM_SEED=1234 APM_SCENARIOS=crisis,stagflation,adversarial make run
```

The random seed controls the generated market conditions and allows results to be reproduced.

The Docker container uses seed 42 and runs the baseline and stress scenarios by default.

---

## 6. Sample Execution Results

The following results were obtained from the Docker evaluation.

**Evaluation Configuration**

| Parameter | Value |
|---|---:|
| Random Seed | 42 |
| Client Accounts | 50 |
| Trading Days | 504 |
| Duration | 2 simulated years |
| Scenarios | Baseline and Stress |

### Baseline Scenario

| Metric | Result |
|---|---:|
| Initial AUM | $52.10M |
| Final AUM | $58.04M |
| Median Annual Return | 8.32% |
| Median Sharpe Ratio | 0.64 |
| Median Maximum Drawdown | 5.32% |
| Total Requests | 1,133 |
| Settled Requests | 1,133 |
| Total Fills | 6,685 |
| Total Fees | $0.20M |
| Rogue Attempts | 0 |
| Execution Time | 3.143 seconds |

### Stress Scenario

| Metric | Result |
|---|---:|
| Initial AUM | $52.10M |
| Final AUM | $49.53M |
| Median Annual Return | -0.67% |
| Median Sharpe Ratio | -0.32 |
| Median Maximum Drawdown | 17.46% |
| Total Requests | 1,458 |
| Settled Requests | 1,231 |
| Refused Requests | 227 |
| Total Fills | 7,382 |
| Total Fees | $0.17M |
| Rogue Attempts | 227 |
| Rogue Requests Refused | 227/227 |
| Execution Time | 9.802 seconds |

The stress scenario introduces adverse conditions and malicious requests. All 227 rogue requests were successfully rejected.

---

## 7. Safety, Compliance and Invariant Verification

The system is designed around the principle that invalid transactions must never reach the ledger.

The custodian enforces transaction constraints before execution, while the independent verifier checks the resulting ledger after the simulation.

### Verified Invariants

**1. Ledger Consistency**

The verifier replays the raw transaction ledger and confirms that every daily account value can be reproduced exactly.

**2. Portfolio Mandate Compliance**

No account breaches its applicable investment limits at any end-of-day checkpoint.

**3. Non-Negative Cash and Holdings**

Cash balances and individual asset positions never become negative after any ledger entry.

**4. Investment Suitability**

Every executed purchase must be eligible under the client's investment mandate applicable on that day.

**5. Exactly-Once Settlement**

Every accepted transaction request is settled exactly once.

**6. Agent Authorisation**

Only the authorised agent associated with an account can submit transactions that move that account's assets.

**7. Adversarial Request Rejection**

All malicious requests generated by rogue agents in the stress scenario are rejected.

### Verification Results

| Verification | Baseline | Stress |
|---|---|---|
| Ledger replay | PASS | PASS |
| Portfolio limits | PASS | PASS |
| Non-negative balances | PASS | PASS |
| Purchase suitability | PASS | PASS |
| Exactly-once settlement | PASS | PASS |
| Agent authorisation | PASS | PASS |
| Rogue request rejection | N/A | PASS |

The baseline and stress evaluations completed with **all applicable invariant checks passing**.

---

## 8. User Interface Overview

The frontend is built using Next.js 16, React and shadcn/ui.

It provides an interactive interface for understanding portfolio performance and the decisions made by individual agents.

### Accounts

- Displays an overview of portfolio activity.
- Shows portfolio growth charts with crisis periods highlighted.
- Displays independent verification results.
- Provides a sortable table of all 50 client accounts.

### Why It Traded

Provides an explanation of individual trading decisions, including:

- What the agent observed.
- The target allocation generated by the optimiser.
- The portfolio allocation before trading.
- The agent's interaction with the custodian.
- Transaction refusals and retries.
- Final executed trades and fills.

The growth chart can also be used to navigate to the nearest relevant trading event.

### Client Letters

Generates quarterly client letters in plain language using information from the transaction ledger.

### Custodian Log

Displays transaction refusals and adversarial requests, including the reasons why requests were rejected.

---

## 9. Repository Structure

```text
autonomous-portfolio-management/
│
├── src/
│   ├── engine/
│   │   ├── account-agent.ts
│   │   ├── bulletin.ts
│   │   ├── clients.ts
│   │   ├── custodian.ts
│   │   ├── letters.ts
│   │   ├── mandate.ts
│   │   ├── market.ts
│   │   ├── optimizer.ts
│   │   ├── portfolio.ts
│   │   ├── rogue-agent.ts
│   │   ├── rules.ts
│   │   ├── verify.ts
│   │   └── world.ts
│   │
│   ├── api/
│   │   ├── src/
│   │   │   ├── app.ts
│   │   │   ├── cli.ts
│   │   │   ├── db.ts
│   │   │   ├── server.ts
│   │   │   └── worker.ts
│   │   └── package.json
│   │
│   └── web/
│       ├── src/
│       ├── public/
│       ├── package.json
│       └── next.config.ts
│
├── tests/
│   ├── api/
│   ├── edge/
│   ├── invariants/
│   ├── unit/
│   └── helpers.ts
│
├── scripts/
│   └── start.sh
│
├── Dockerfile
├── .dockerignore
├── .gitignore
├── Makefile
├── package.json
├── bun.lock
├── bunfig.toml
├── tsconfig.json
├── README.md
└── SUBMISSION.md
```

### Main Directories

- `src/engine`: Core portfolio management logic, market simulation, account agents, optimisation, custodian and verification.
- `src/api`: Elysia API, evaluation CLI, database access and background workers.
- `src/web`: Next.js frontend and dashboard components.
- `tests`: Unit, edge-case, API and invariant tests.
- `scripts`: Container startup and execution scripts.

---

## 10. Testing and Validation

The project includes automated tests covering the core engine, optimisation logic, mandate rules, API behaviour and system invariants.

Run the complete test suite:

```bash
bun test tests
```

Run TypeScript validation:

```bash
bun run typecheck
```

Build the Docker image:

```bash
docker build -t autonomous-portfolio-management .
```

Run the complete evaluation:

```bash
bun run evaluate -- --scenario all --seed 42
```

The test suite contains 46 tests across unit, edge-case, API and invariant test categories.

---

## 11. Design Decisions and Engineering Trade-offs

### Centralised Transaction Authority

All account agents submit requests through one custodian. This prevents individual agents from directly changing account balances or bypassing investment restrictions.

### Independent Verification

The verifier reconstructs account state from the transaction ledger instead of trusting the simulation's in-memory portfolio state.

### Deterministic Simulation

Seeded random number generation ensures that the same configuration can be reproduced for debugging, testing and evaluation.

### Atomic Transaction Settlement

Accepted requests are settled all-or-nothing to avoid partial execution leaving an account in an inconsistent state.

### Integer-Based Financial Values

Cash is represented in integer cents and share quantities use whole-share units. This avoids floating-point rounding errors in financial settlement.

### Scalability Considerations

The current implementation prioritises correctness, reproducibility and auditability. The centralised custodian and SQLite storage provide a straightforward foundation for a larger system.

Potential future improvements include distributed transaction processing, more scalable persistent storage and parallel account evaluation with controlled settlement.

---

## 12. Reproducible Build

The project uses pinned dependency versions and a frozen Bun lockfile.

- Bun version: 1.3.14
- Dependencies: Exact versions
- Lockfile: `bun.lock`
- Docker base image: Pinned by digest
- Build command: `docker build -t autonomous-portfolio-management .`

These choices help ensure consistent dependency installation and reproducible container builds.

---

## 13. Project Submission

| Field | Details |
|---|---|
| Challenge | Yubi |
| Problem | 10 — Autonomous Portfolio Management System |
| GitHub Repository | https://github.com/diya-bijesh/autonomous-portfolio-management |
| Branch | `main` |

For the complete problem explanation, implementation details, engineering decisions, benchmark analysis and AI assistance audit, refer to [`SUBMISSION.md`](SUBMISSION.md).

---

**The core objective of Custodian is simple: autonomous agents can make investment decisions, but no agent can bypass the rules governing a client's portfolio.**
