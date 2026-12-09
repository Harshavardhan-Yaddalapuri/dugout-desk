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
  bytesAfterEachGame: readonly number[];
  seasonGames: number | null;
  pitchesIncluded: boolean;
}): SizeEstimate {
  const series = input.bytesAfterEachGame.filter((value) => Number.isFinite(value));
  const sampleGames = series.length;
  const sampleBytes = series[series.length - 1] ?? 0;
  const first = series[0] ?? 0;
  const marginals: number[] = [];
  for (let index = 1; index < series.length; index += 1) {
    marginals.push((series[index] ?? 0) - (series[index - 1] ?? 0));
  }
  const bytesPerGame =
    marginals.length === 0
      ? 0
      : marginals.reduce((sum, value) => sum + value, 0) / marginals.length;
  if (input.seasonGames === null || sampleGames === 0) {
    return {
      sampleGames,
      sampleBytes,
      bytesPerGame,
      seasonGames: input.seasonGames,
      estimatedBytes: input.seasonGames === null ? null : first,
      percentOf1Gb: input.seasonGames === null ? null : (first / NEON_FREE_BYTES) * 100,
      pitchesIncluded: input.pitchesIncluded,
    };
  }
  const estimatedBytes = first + bytesPerGame * Math.max(input.seasonGames - 1, 0);
  return {
    sampleGames,
    sampleBytes,
    bytesPerGame,
    seasonGames: input.seasonGames,
    estimatedBytes,
    percentOf1Gb: (estimatedBytes / NEON_FREE_BYTES) * 100,
    pitchesIncluded: input.pitchesIncluded,
  };
}
