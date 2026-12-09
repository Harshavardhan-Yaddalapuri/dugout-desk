const NEON_FREE_BYTES = 1024 * 1024 * 1024;

export type SizeEstimate = {
  sampleGames: number;
  sampleBytes: number;
  bytesPerGame: number;
  seasonGames: number | null;
  estimatedBytes: number | null;
  percentOf1Gb: number | null;
  pitchesIncluded: boolean;
};

export function estimateSize(input: {
  sampleGames: number;
  sampleBytes: number;
  seasonGames: number | null;
  pitchesIncluded: boolean;
}): SizeEstimate {
  if (input.sampleGames <= 0) {
    return {
      sampleGames: 0,
      sampleBytes: input.sampleBytes,
      bytesPerGame: 0,
      seasonGames: input.seasonGames,
      estimatedBytes: input.seasonGames === null ? null : 0,
      percentOf1Gb: input.seasonGames === null ? null : 0,
      pitchesIncluded: input.pitchesIncluded,
    };
  }
  const bytesPerGame = input.sampleBytes / input.sampleGames;
  if (input.seasonGames === null) {
    return {
      sampleGames: input.sampleGames,
      sampleBytes: input.sampleBytes,
      bytesPerGame,
      seasonGames: null,
      estimatedBytes: null,
      percentOf1Gb: null,
      pitchesIncluded: input.pitchesIncluded,
    };
  }
  const estimatedBytes = bytesPerGame * input.seasonGames;
  return {
    sampleGames: input.sampleGames,
    sampleBytes: input.sampleBytes,
    bytesPerGame,
    seasonGames: input.seasonGames,
    estimatedBytes,
    percentOf1Gb: (estimatedBytes / NEON_FREE_BYTES) * 100,
    pitchesIncluded: input.pitchesIncluded,
  };
}
