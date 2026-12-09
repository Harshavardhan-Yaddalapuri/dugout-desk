const OPTION_BY_CODE = {
  A: "active",
  RM: "reassigned-to-minors",
  D10: "injured-list",
  D15: "injured-list",
  D60: "injured-list",
} as const;

export type OptionState = (typeof OPTION_BY_CODE)[keyof typeof OPTION_BY_CODE] | "unknown";

export function optionState(code: string | null | undefined): OptionState {
  if (code === undefined || code === null || !(code in OPTION_BY_CODE)) {
    return "unknown";
  }
  return OPTION_BY_CODE[code as keyof typeof OPTION_BY_CODE];
}
