export type Tri = "yes" | "no" | "unknown";

export type RosterStintView = {
  personId: number;
  name: string;
  statusCode: string | null;
  fromDate: string;
  rosterType: string;
};

export type RosterFact = {
  personId: number;
  name: string;
  il: Tri;
  earliestReturn: string | null;
  optioned: Tri;
  optionsRemaining: Tri;
  recallCandidate: Tri;
  recallEligibility: Tri;
  level: "Triple-A" | null;
};

const IL_DAYS: Record<string, number> = { D10: 10, D15: 15, D60: 60 };

export function rosterFact(stint: RosterStintView): RosterFact {
  const days = stint.statusCode === null ? undefined : IL_DAYS[stint.statusCode];
  const il: Tri =
    days !== undefined
      ? "yes"
      : stint.statusCode === "A" || stint.statusCode === "RM"
        ? "no"
        : "unknown";
  const optioned: Tri =
    stint.statusCode === "RM" ? "yes" : stint.statusCode === "A" ? "no" : "unknown";
  const recallCandidate: Tri =
    stint.rosterType === "minors" || stint.statusCode === "RM"
      ? "yes"
      : stint.rosterType === "active" || stint.rosterType === "40Man"
        ? "no"
        : "unknown";
  return {
    personId: stint.personId,
    name: stint.name,
    il,
    earliestReturn: days === undefined ? null : addDays(stint.fromDate, days),
    optioned,
    optionsRemaining: "unknown",
    recallCandidate,
    recallEligibility: "unknown",
    level: stint.rosterType === "Triple-A" || stint.rosterType === "AAA" ? "Triple-A" : null,
  };
}

export function renderRoster(fact: RosterFact): string {
  const il =
    fact.il === "yes"
      ? `IL yes, earliest return ${fact.earliestReturn} computed, not confirmed`
      : `IL ${fact.il}`;
  const option =
    fact.optioned === "unknown"
      ? "option status unknown"
      : `optioned ${fact.optioned}, options remaining unknown`;
  const recall =
    fact.recallCandidate === "yes"
      ? `${fact.level === "Triple-A" ? "Triple-A recall candidate" : "minors (level not confirmed)"}, recall eligibility: not confirmed`
      : fact.recallCandidate === "unknown"
        ? "recall eligibility: not confirmed"
        : "not a recall candidate";
  return `${fact.name}. ${il}. ${option}. ${recall}.`;
}

function addDays(iso: string, days: number): string {
  const utc = new Date(`${iso}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}
