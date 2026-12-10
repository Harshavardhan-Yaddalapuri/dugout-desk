export function isStatementTimeout(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "57014"
  );
}

export function statementTimeoutResponse(requestId: string): {
  status: 503;
  body: { error: "statement timeout"; requestId: string };
} {
  return { status: 503, body: { error: "statement timeout", requestId } };
}
