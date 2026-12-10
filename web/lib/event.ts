export function beaconEvent(name: string, props: Record<string, string> = {}): void {
  try {
    navigator.sendBeacon(
      "/api/event",
      new Blob([JSON.stringify({ name, props })], { type: "application/json" }),
    );
  } catch {
    /* the beacon must not block the page */
  }
}
