import { assumptionLines } from "./assumptions.js";
import { RULE_IDS, reasonText } from "./availability.js";
import type { Rules } from "./defaults.js";

export function howText(rules: Rules): string {
  return [
    "Pitcher is the name on the active roster.",
    "State is Available, Limited, or Down.",
    "Rest is the days of rest since the last counted appearance.",
    "Days of rest are the calendar dates between that appearance and the as-of date. Yesterday is 0.",
    "Last is the date of the last counted appearance.",
    "Pitches 3d sums pitches on the venue-local dates from 1 through 3 days before the as-of date.",
    "Pitches 7d uses that same window through 7 days.",
    "Batters 3d sums batters faced in the 3-day window.",
    "Batters 7d sums batters faced in the 7-day window.",
    "Reason is the rule text that fired. The first one is the driving rule.",
    "Confidence is low, medium, or high from appearances this season.",
    "Shrinkage pulls a platoon on-base rate toward the league mean. Prior weight is the plate appearances in that pull.",
    "Log loss scores a predicted on-base probability. Calibration compares the average prediction in a bin with the share that reached base.",
    "The matchup grid lists each reliever with an availability chip and each hitter. A cell shows the shrunk estimate, the PA count, and PA confidence.",
    "PA confidence is low under 20 plate appearances, medium from 20 to 99, and high at 100 or more.",
    "Back-to-back means an appearance on each of the previous consecutive days in the Down rule.",
    "Incomplete means a pitch count or batter count in the window is missing and the known sum has not crossed the cutoff. The cell says incomplete.",
    "On the live board, earlier today counts another game on the as-of date that started sooner.",
    "Short rest keeps a starter on the board.",
    "As-of date is the game's venue-local date, not the server clock.",
    "Scorecard compares the pre-game verdict with whether the pitcher appeared. Accuracy is hits divided by hits plus misses, and only Down calls are judged.",
    "Hit means Down, and the pitcher did not appear.",
    "Miss means Down, and the pitcher did appear.",
    "Unjudged means Available or Limited. Those calls are not right or wrong.",
    "More available means the state improved since the previous game. An expired rest is this case.",
    "Less available means the state got worse. The reason is the new rule.",
    "Roster change means the pitcher was added to or removed from the active roster, with the status text.",
    "Report stores the cell path, the value shown, and the time.",
    "The board reads stored games, appearances, and roster stints. It does not call the MLB Stats API while you look at it.",
    "The live board counts an unknown or equal same-day start as pitched today.",
    "The scorecard counts only a known, strictly earlier same-day start.",
    "A missing window count with a known sum under the cutoff is Limited. It does not lower the verdict.",
    ...Object.values(RULE_IDS).map((id) => reasonText(id, rules)),
    ...assumptionLines(rules),
  ].join("\n");
}
