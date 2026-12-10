export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }
  // Dynamic so the edge bundle can swap this module for a stub.
  const { boot } = await import("./ops-boot");
  boot();
}

export async function onRequestError(
  error: unknown,
  request: { path: string; headers: NodeJS.Dict<string | string[]> },
): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }
  try {
    const { capture } = await import("./ops-boot");
    await capture(error, request);
  } catch {
    // the response must still finish if recording fails
  }
}
