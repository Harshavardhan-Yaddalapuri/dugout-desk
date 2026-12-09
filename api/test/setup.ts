const blockedFetch: typeof fetch = () => {
  throw new Error("network disabled during tests (fetch)");
};

globalThis.fetch = blockedFetch;
