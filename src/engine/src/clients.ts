import { Rng } from "./rng";
import type { ClientEvent, ClientProfile, Knowledge, LiquidityNeed, Objective } from "./types";

const FIRST = ["Amara", "Bastian", "Chiara", "Dev", "Elif", "Farid", "Greta", "Hiro", "Ines", "Jonah", "Kavya", "Lior", "Mei", "Nikolai", "Odile", "Pranav", "Quinn", "Rosa", "Soren", "Talia", "Umar", "Vera", "Wen", "Ximena", "Yusuf", "Zara"];
const LAST = ["Achebe", "Brandt", "Castell", "Dimitrov", "Eriksen", "Fontaine", "Gupta", "Halloran", "Ivanova", "Jaramillo", "Kowalski", "Lindqvist", "Moreau", "Nakamura", "Okafor", "Petrov", "Quintero", "Rahman", "Sato", "Tanaka", "Ueda", "Varga", "Whitfield", "Yilmaz", "Zielinski"];

const OBJECTIVE_BY_RISK: Record<number, Objective> = { 1: "PRESERVATION", 2: "INCOME", 3: "BALANCED", 4: "GROWTH", 5: "AGGRESSIVE" };

function clampRisk(x: number): 1 | 2 | 3 | 4 | 5 {
  return Math.min(5, Math.max(1, Math.round(x))) as 1 | 2 | 3 | 4 | 5;
}

/**
 * Generates a heterogeneous client book: ages 22–82, capital from ~$40k to
 * ~$6M (log-normal), contributions while working, withdrawals in retirement,
 * random ESG exclusions and mixed product knowledge.
 */
export function generateClients(rng: Rng, count: number): ClientProfile[] {
  const out: ClientProfile[] = [];
  for (let i = 0; i < count; i++) {
    const age = rng.int(22, 82);
    const retired = age >= 65;
    const horizonYears = retired ? rng.int(3, 15) : Math.max(3, 67 - age + rng.int(-3, 5));
    // Younger clients skew towards higher stated tolerance, with noise.
    const riskTolerance = clampRisk(5 - (age - 22) / 15 + rng.normal() * 0.9);
    const knowledge: Knowledge = rng.pick<Knowledge>(["BASIC", "BASIC", "INFORMED", "INFORMED", "EXPERT"]);
    const liquidityNeed: LiquidityNeed = retired ? rng.pick<LiquidityNeed>(["MEDIUM", "HIGH"]) : rng.pick<LiquidityNeed>(["LOW", "LOW", "MEDIUM", "HIGH"]);
    const exclusions: string[] = [];
    if (rng.bool(0.25)) exclusions.push("fossil");
    if (rng.bool(0.12)) exclusions.push("crypto");
    const initialCapitalCents = Math.round(Math.exp(rng.range(Math.log(40_000), Math.log(6_000_000)))) * 100;
    const flowRate = retired ? -rng.range(0.002, 0.005) : rng.bool(0.7) ? rng.range(0.001, 0.006) : 0;
    out.push({
      id: `C${String(i + 1).padStart(3, "0")}`,
      name: `${rng.pick(FIRST)} ${rng.pick(LAST)}`,
      age,
      riskTolerance,
      objective: OBJECTIVE_BY_RISK[riskTolerance]!,
      horizonYears,
      knowledge,
      liquidityNeed,
      exclusions,
      initialCapitalCents,
      monthlyFlowCents: Math.round((initialCapitalCents * flowRate) / 100) * 100,
    });
  }
  return out;
}

/** Life events that force the agents to adapt mid-simulation. */
export function generateEvents(rng: Rng, profile: ClientProfile, days: number): ClientEvent[] {
  const events: ClientEvent[] = [];
  const someDay = () => rng.int(Math.floor(days * 0.1), Math.max(Math.floor(days * 0.1), days - 5));
  if (rng.bool(0.3) && profile.riskTolerance > 1) {
    events.push({ day: someDay(), type: "RISK_CHANGE", riskTolerance: clampRisk(profile.riskTolerance - rng.int(1, 2)), reason: rng.pick(["Retirement planned", "Health event", "Reassessed after review", "New dependant"]) });
  }
  if (rng.bool(0.15)) {
    const tag = profile.exclusions.includes("fossil") ? "crypto" : "fossil";
    if (!profile.exclusions.includes(tag)) events.push({ day: someDay(), type: "ADD_EXCLUSION", tag });
  }
  if (rng.bool(0.2)) events.push({ day: someDay(), type: "LUMP_WITHDRAWAL", fraction: rng.range(0.1, 0.3) });
  if (rng.bool(0.1)) events.push({ day: someDay(), type: "LUMP_CONTRIBUTION", amountCents: Math.round(profile.initialCapitalCents * rng.range(0.05, 0.25)) });
  return events.sort((a, b) => a.day - b.day);
}

/** Validates externally supplied profiles; throws with a precise message on bad input. */
export function validateProfiles(input: unknown): ClientProfile[] {
  if (!Array.isArray(input) || input.length === 0) throw new Error("clients file must be a non-empty JSON array");
  const ids = new Set<string>();
  return input.map((raw, i) => {
    const p = raw as Partial<ClientProfile>;
    const where = `client[${i}]`;
    if (typeof p.id !== "string" || !p.id) throw new Error(`${where}.id must be a non-empty string`);
    if (ids.has(p.id)) throw new Error(`${where}.id "${p.id}" is duplicated`);
    ids.add(p.id);
    if (![1, 2, 3, 4, 5].includes(p.riskTolerance as number)) throw new Error(`${where}.riskTolerance must be 1–5`);
    if (!Number.isSafeInteger(p.initialCapitalCents) || (p.initialCapitalCents as number) <= 0) throw new Error(`${where}.initialCapitalCents must be a positive integer`);
    const age = Number(p.age ?? 45);
    if (!(age >= 18 && age <= 110)) throw new Error(`${where}.age must be 18–110`);
    return {
      id: p.id,
      name: p.name ?? p.id,
      age,
      riskTolerance: p.riskTolerance as ClientProfile["riskTolerance"],
      objective: p.objective ?? OBJECTIVE_BY_RISK[p.riskTolerance as number]!,
      horizonYears: Math.max(1, Number(p.horizonYears ?? 10)),
      knowledge: p.knowledge ?? "BASIC",
      liquidityNeed: p.liquidityNeed ?? "MEDIUM",
      exclusions: Array.isArray(p.exclusions) ? p.exclusions.map(String) : [],
      initialCapitalCents: p.initialCapitalCents as number,
      monthlyFlowCents: Number.isSafeInteger(p.monthlyFlowCents) ? (p.monthlyFlowCents as number) : 0,
    };
  });
}
