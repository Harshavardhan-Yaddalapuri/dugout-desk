export type Rules = {
  downConsecutiveDays: number;
  downPitchesYesterday: number;
  downPitches3d: number;
  limitedPitches7d: number;
  limitedBatters3d: number;
  shortRestDays: number;
  confidenceLowBelow: number;
  confidenceHighAt: number;
};

const FIELDS = [
  "downConsecutiveDays",
  "downPitchesYesterday",
  "downPitches3d",
  "limitedPitches7d",
  "limitedBatters3d",
  "shortRestDays",
  "confidenceLowBelow",
  "confidenceHighAt",
] as const satisfies readonly (keyof Rules)[];

export class RulesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RulesError";
  }
}

export function parseRules(input: unknown): Rules {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new RulesError("rules must be an object");
  }
  const record = input as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!FIELDS.includes(key as (typeof FIELDS)[number])) {
      throw new RulesError(`unknown rule ${key}`);
    }
  }
  const rules = {} as Rules;
  for (const field of FIELDS) {
    const value = record[field];
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
      throw new RulesError(`${field} must be a non-negative integer`);
    }
    rules[field] = value;
  }
  if (rules.confidenceLowBelow > rules.confidenceHighAt) {
    throw new RulesError("confidenceLowBelow must be <= confidenceHighAt");
  }
  return rules;
}

export const defaultRules: Rules = parseRules({
  downConsecutiveDays: 2,
  downPitchesYesterday: 30,
  downPitches3d: 50,
  limitedPitches7d: 75,
  limitedBatters3d: 12,
  shortRestDays: 3,
  confidenceLowBelow: 5,
  confidenceHighAt: 15,
});
