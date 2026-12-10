type Entry<T> = { key: string; value: T };

let cached: Entry<unknown> | null = null;
let flight: { key: string; promise: Promise<unknown> } | null = null;

export function resetBoardCache(): void {
  cached = null;
  flight = null;
}

export function boardCacheKey(refreshedAt: string | null | undefined): string {
  return refreshedAt ?? "";
}

export async function loadCached<T extends { key: string }>(
  preview: string,
  load: () => Promise<T>,
): Promise<T> {
  if (preview.length === 0) {
    return load();
  }
  if (cached?.key === preview) {
    return cached.value as T;
  }
  if (flight?.key === preview) {
    return flight.promise as Promise<T>;
  }
  const promise = load()
    .then((value) => {
      cached = { key: value.key, value };
      return value;
    })
    .finally(() => {
      if (flight?.promise === promise) {
        flight = null;
      }
    });
  flight = { key: preview, promise };
  return promise as Promise<T>;
}
