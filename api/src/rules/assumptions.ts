import type { Rules } from "./defaults.js";

export function assumptionLines(rules: Rules): string[] {
  return [
    "These are dugout-desk defaults, not MLB rules.",
    `Down: pitched in each of the previous ${rules.downConsecutiveDays} calendar days, ${rules.downPitchesYesterday} or more pitches yesterday, pitched earlier today, or ${rules.downPitches3d} or more pitches in 3 days.`,
    `Limited: pitched yesterday under ${rules.downPitchesYesterday} pitches, ${rules.limitedPitches7d} or more pitches in 7 days, or ${rules.limitedBatters3d} or more batters faced in 3 days, or a window count is missing and the known sum is under the cutoff.`,
    `Short rest: a start ${rules.shortRestDays} or fewer days ago.`,
    `Confidence: low under ${rules.confidenceLowBelow} appearances this season, medium is ${rules.confidenceLowBelow} to ${rules.confidenceHighAt - 1}, high at ${rules.confidenceHighAt} or more.`,
  ];
}
