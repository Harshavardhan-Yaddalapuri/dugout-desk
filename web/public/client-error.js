window.onerror = (message) => {
  try {
    navigator.sendBeacon(
      "/api/client-error",
      new Blob(
        [JSON.stringify({ message: String(message).slice(0, 200), route: location.pathname })],
        { type: "application/json" },
      ),
    );
  } catch {
    /* the beacon must not break the page */
  }
};

window.onunhandledrejection = (event) => {
  try {
    navigator.sendBeacon(
      "/api/client-error",
      new Blob(
        [JSON.stringify({ message: String(event.reason).slice(0, 200), route: location.pathname })],
        { type: "application/json" },
      ),
    );
  } catch {
    /* the beacon must not break the page */
  }
};
