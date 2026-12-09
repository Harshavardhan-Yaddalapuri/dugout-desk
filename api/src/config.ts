export const LOW_PA_THRESHOLD = 100;
export const MAX_QUERY_DEPTH = 6;
export const MAX_QUERY_COST = 80;
export const SEARCH_ROW_CAP = 50;
export const LEADERBOARD_ROW_CAP = 100;
export const GAMES_ROW_CAP = 200;
export const STATEMENT_TIMEOUT_MS = 3000;
export const DEFAULT_PORT = 4000;

export const WOBA_WEIGHTS = {
  ubb: 0.69,
  hbp: 0.722,
  single: 0.888,
  double: 1.271,
  triple: 1.616,
  hr: 2.101,
} as const;

export const WOBA_WEIGHT_SOURCE =
  "https://library.fangraphs.com/offense/woba/ (2013 season formula)";
