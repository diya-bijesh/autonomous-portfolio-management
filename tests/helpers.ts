import { buildMandate, buildUniverse, Rng, type ClientProfile, type Instrument } from "../src/engine/src/index";

export const universe: Instrument[] = buildUniverse(new Rng("test-universe"));
export const prices = new Map(universe.map((u) => [u.symbol, 10_000])); // every instrument at $100.00

export function profile(over: Partial<ClientProfile> = {}): ClientProfile {
  return {
    id: "T1",
    name: "Test Client",
    age: 45,
    riskTolerance: 3,
    objective: "BALANCED",
    horizonYears: 20,
    knowledge: "INFORMED",
    liquidityNeed: "MEDIUM",
    exclusions: [],
    initialCapitalCents: 1_000_000_00,
    monthlyFlowCents: 0,
    ...over,
  };
}

export const mandate = (over: Partial<ClientProfile> = {}) => buildMandate(profile(over), universe);
