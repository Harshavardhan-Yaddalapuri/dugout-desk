# Glossary

These words are the product's, not MLB's. The cutoffs are in `api/src/rules/defaults.ts`. A coach can read the same numbers in the footer once the board is on screen.

| Word | Meaning |
| --- | --- |
| Available | No Down rule and no Limited rule fired. |
| Limited | Worked yesterday under 30 pitches, or 75 or more pitches in 7 days, or 12 or more batters faced in 3 days, or a window count is missing and the known sum is under the cutoff. |
| Down | Worked each of the previous 2 calendar days, or 30 or more pitches yesterday, or worked earlier today, or 50 or more pitches in 3 days. |
| Days of rest | Calendar dates strictly between the last counted appearance and the as-of date. Yesterday is 0. |
| Back-to-back | An appearance on each of the previous 2 calendar days. |
| Pitches in 3 days | Pitch count on the venue-local dates from 1 through 3 days before the as-of date. |
| Pitches in 7 days | The same, through 7 days back. |
| Earlier today | An appearance in another game that started before the as-of game. The live board counts an unknown or equal same-day start as pitched today. The scorecard counts only a known, strictly earlier same-day start. On the board, a missing or equal start is still Down, with the reason that the start order is unknown. |
| Short rest | A starter whose last start was 3 or fewer days ago. |
| Confidence | Season appearances. Low is under 5, medium is 5 to 14, high is 15 or more. |
| PA confidence | Plate appearances behind a matchup cell. Low is under 20, medium is 20 to 99, high is 100 or more. |
| Incomplete | A pitch count or batter count in the window is missing and the known pitches do not already cross the cutoff. The cell says incomplete, not a total and not 0. |
| As-of date | The game's venue-local date, not the server clock. |
| Scorecard | The pre-game verdict for each listed pitcher in a final game, compared with whether that pitcher appeared. |
| Hit | A Down call, and the pitcher did not appear. |
| Miss | A Down call, and the pitcher did appear. |
| Unjudged | An Available or Limited call. It is recorded, and it is not a hit or a miss. |
| Driving rule | The first rule id on the verdict. Available has none. |
| More available | The state improved since the previous game. The reason is the rule that no longer applies. An expired rest is this bucket. |
| Less available | The state worsened since the previous game. The reason is the new rule. |
| Roster change | Added to or removed from the active roster between the two game dates, with the status text. |
| Report | A note that a board cell looks wrong. It stores the cell path, the value that was shown, and the time. |
| Shrinkage | A platoon on-base rate pulled toward the league mean. The pull is stronger when the plate appearance count is small. |
| Stuff | Mean velocity of the pitcher's primary fastball in an outing. The board shows the last five outings against the season baseline. |
| Pitch cap | A stored override that limits one arm. Under the cap the arm is Limited. At the cap the arm is Down. |
| Constraint | A per-pitcher override. It can only make the verdict stricter. |
| Usage cost | The next three days if this arm pitches tonight, and how the bullpen counts change. |
| Leverage | The live view of one game: inning, outs, score, runners, batter due up, and on deck. |
| Warm-up status | Not in the public feed. The page says so and does not guess who is warm. |
| Burned | A reliever who has already pitched in this game. He is left off the live ranking. |
| Injured list | A D10, D15, or D60 status. The earliest return is computed from the placement date and is not confirmed. |
| Options remaining | Shown only when a stored field states the number. Otherwise unknown. |
| Recall | A pitcher whose stint is with the minors. The page says Triple-A only when the stored roster type says so. Otherwise the level is not confirmed. Eligibility is not confirmed unless the feed states it. |
| Prior weight | The plate appearances of league-average performance mixed into a shrunk rate. It is fit per handedness pairing and kept between 20 and 100. |
| Log loss | The average penalty for a predicted on-base probability. A lower number is closer to the outcome. |
| Calibration | Ten bins of predicted probability. Each bin reports the average prediction, the share that reached base, and the count. |
