import type { BoardPitcher } from "./board.js";

export type TraceHit = {
  id: number;
  gamePk: number;
  date: string;
  pitches: number | null;
  battersFaced: number | null;
  gamedayUrl: string;
  appUrl: string;
};

export function traceAppearances(pitcher: BoardPitcher, ids: readonly number[]): TraceHit[] {
  return ids.map((id) => {
    const appearance = pitcher.appearances.find((row) => row.id === id);
    if (!appearance) {
      throw new Error(`appearance ${id} is not stored for person ${pitcher.personId}`);
    }
    return {
      id: appearance.id,
      gamePk: appearance.gamePk,
      date: appearance.date,
      pitches: appearance.pitches,
      battersFaced: appearance.battersFaced,
      gamedayUrl: `https://www.mlb.com/gameday/${appearance.gamePk}`,
      appUrl: `/game/${appearance.gamePk}`,
    };
  });
}
