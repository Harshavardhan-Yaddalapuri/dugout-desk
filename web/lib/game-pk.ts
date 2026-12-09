export function parseGamePk(value: string): number | null {
  if (!/^[1-9]\d*$/.test(value)) {
    return null;
  }
  const pk = Number(value);
  if (!Number.isSafeInteger(pk)) {
    return null;
  }
  return pk;
}
