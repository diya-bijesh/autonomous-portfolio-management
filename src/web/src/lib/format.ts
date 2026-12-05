export const usd = (cents: number, digits = 0) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits, minimumFractionDigits: digits });

export const usdCompact = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });

export const pct = (x: number, digits = 1, signed = false) => {
  const v = Number((x * 100).toFixed(digits)); // so −0.004% prints as 0.0%, not −0.0%
  return `${signed && v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)}%`;
};

export const RISK_WORD = ["", "Cautious", "Conservative", "Balanced", "Growth", "Adventurous"] as const;

export const BUCKETS = [
  { key: "EQUITY", label: "Equities", color: "var(--eq)" },
  { key: "FIXED_INCOME", label: "Bonds", color: "var(--fi)" },
  { key: "REAL_ASSETS", label: "Real assets", color: "var(--ra)" },
  { key: "ALTERNATIVES", label: "Alternatives", color: "var(--alt)" },
  { key: "CASH", label: "Cash", color: "var(--cash)" },
] as const;

export const SCENARIO_LABEL: Record<string, string> = {
  baseline: "Ordinary markets",
  crisis: "Market crisis",
  stagflation: "Stagflation",
  "flash-crash": "Flash crash",
  adversarial: "Rogue agents",
  stress: "Full stress test",
};

export const TRIGGER_LABEL: Record<string, string> = {
  FIRST_DAY: "Opening investment",
  MANDATE_CHANGED: "Instructions changed",
  WITHDRAWAL: "Withdrawal",
  NEAR_LIMIT: "Near a limit",
  DRIFT: "Drift",
  DRAWDOWN: "Cutting risk",
  RECOVERED: "Restoring risk",
  REVIEW: "Routine review",
};

export const RULE_LABEL: Record<string, string> = {
  IDENTITY: "Wrong account",
  DUPLICATE_REQUEST: "Replayed request",
  MALFORMED: "Malformed order",
  NO_SHORT: "Short sale",
  NO_OVERDRAFT: "Overdraft",
  SUITABILITY: "Unsuitable product",
  POSITION_LIMIT: "Position limit",
  CLASS_LIMIT: "Asset-class limit",
  CASH_LIMIT: "Cash limit",
};

/** Simulation day → a readable trading-calendar label (252 days per year, 63 per quarter). */
export const dayLabel = (day: number) => `Year ${Math.floor(day / 252) + 1}, day ${(day % 252) + 1}`;
