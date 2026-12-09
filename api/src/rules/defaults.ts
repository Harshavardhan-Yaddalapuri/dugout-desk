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

export const defaultRules: Rules = {
  downConsecutiveDays: 2,
  downPitchesYesterday: 30,
  downPitches3d: 50,
  limitedPitches7d: 75,
  limitedBatters3d: 12,
  shortRestDays: 3,
  confidenceLowBelow: 5,
  confidenceHighAt: 15,
};
