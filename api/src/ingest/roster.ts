import type { Person, Team } from "../domain/types.js";
import type { CacheStore, MlbClient } from "../mlb/client.js";
import { personUrl, rosterUrl } from "../mlb/endpoints.js";
import { assertSeasonDate } from "../mlb/record.js";
import type { StatsWriter } from "../repository/writer.js";
import { parsePeople, parseRoster } from "./parse.js";

export async function syncTeamRoster(input: {
  date: string;
  rosterType: "active" | "40Man";
  team: Team;
  client: MlbClient;
  cache: CacheStore;
  writer: StatsWriter;
}): Promise<void> {
  assertSeasonDate(input.date);
  const roster = await input.client.get(rosterUrl(input.team.id, input.date, input.rosterType));
  const players = parseRoster(roster.body);
  const people = new Map<number, Person>();
  for (const player of players) {
    const cached = await input.cache.get(personUrl(player.personId));
    const fromPeople = cached ? parsePeople(cached.body)[0] : undefined;
    people.set(player.personId, {
      id: player.personId,
      fullName: fromPeople?.fullName ?? player.fullName,
      bats: fromPeople?.bats ?? player.bats,
      throws: fromPeople?.throws ?? player.throws,
      primaryPosition: fromPeople?.primaryPosition ?? player.primaryPosition,
      debut: fromPeople?.debut ?? player.debut,
    });
  }
  await input.writer.syncRoster({
    team: input.team,
    people: [...people.values()],
    snapshot: {
      teamId: input.team.id,
      rosterType: input.rosterType,
      date: input.date,
      players: players.map((player) => ({
        personId: player.personId,
        position: player.position,
        statusCode: player.statusCode,
        statusDescription: player.statusDescription,
      })),
    },
  });
}
