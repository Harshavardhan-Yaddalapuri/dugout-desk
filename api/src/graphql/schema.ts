import SchemaBuilder from "@pothos/core";
import { GAMES_ROW_CAP } from "../config.js";
import type { Game, Team } from "../domain/types.js";
import { assertCalendarDate, SeasonWindowError } from "../mlb/window.js";
import type { StatsRepository } from "../repository/stats.js";
import { ErrorCode, graphqlError } from "./guards.js";

export type GraphContext = { repo: StatsRepository };

type BuilderTypes = {
  Context: GraphContext;
  Defaults: "v4";
  DefaultFieldNullability: false;
};

const builder = new SchemaBuilder<BuilderTypes>({
  defaults: "v4",
  defaultFieldNullability: false,
});

const HealthRef = builder
  .objectRef<{ status: string; dataVersion: string | null }>("Health")
  .implement({
    fields: (t) => ({
      status: t.exposeString("status"),
      dataVersion: t.string({
        nullable: true,
        resolve: (row) => row.dataVersion,
      }),
    }),
  });

const TeamRef = builder.objectRef<Team>("Team").implement({
  fields: (t) => ({
    id: t.exposeInt("id"),
    abbreviation: t.exposeString("abbreviation"),
    league: t.exposeString("league"),
    division: t.exposeString("division"),
  }),
});

const GameRef = builder.objectRef<Game>("Game").implement({
  fields: (t) => ({
    gamePk: t.exposeInt("gamePk"),
    officialDate: t.exposeString("officialDate"),
    season: t.exposeInt("season"),
    gameType: t.exposeString("gameType"),
    homeTeamId: t.exposeInt("homeTeamId"),
    awayTeamId: t.exposeInt("awayTeamId"),
    startTimeUtc: t.string({
      nullable: true,
      resolve: (row) => row.startTimeUtc,
    }),
    venueId: t.int({ nullable: true, resolve: (row) => row.venueId }),
    status: t.exposeString("status"),
    doubleheaderFlag: t.exposeString("doubleheaderFlag"),
    resumedFromPk: t.int({
      nullable: true,
      resolve: (row) => row.resumedFromPk,
    }),
    homeTeam: t.field({
      type: TeamRef,
      resolve: (row, _args, ctx) => teamById(ctx.repo, row.homeTeamId),
    }),
    awayTeam: t.field({
      type: TeamRef,
      resolve: (row, _args, ctx) => teamById(ctx.repo, row.awayTeamId),
    }),
  }),
});

async function teamById(repo: StatsRepository, id: number): Promise<Team> {
  const teams = await repo.listTeams();
  const team = teams.find((row) => row.id === id);
  if (!team) {
    throw graphqlError(ErrorCode.BadInput, `unknown team ${id}`);
  }
  return team;
}

builder.queryType({
  fields: (t) => ({
    health: t.field({
      type: HealthRef,
      resolve: async (_root, _args, ctx) => ({
        status: await ctx.repo.ping(),
        dataVersion: await ctx.repo.dataVersion(),
      }),
    }),
    dataVersion: t.string({
      nullable: true,
      resolve: (_root, _args, ctx) => ctx.repo.dataVersion(),
    }),
    teams: t.field({
      type: [TeamRef],
      resolve: (_root, _args, ctx) => ctx.repo.listTeams(),
    }),
    game: t.field({
      type: GameRef,
      nullable: true,
      args: { gamePk: t.arg.int({ required: true }) },
      resolve: (_root, args, ctx) => ctx.repo.getGame(args.gamePk),
    }),
    games: t.field({
      type: [GameRef],
      args: { date: t.arg.string({ required: true }) },
      resolve: async (_root, args, ctx) => {
        try {
          assertCalendarDate(args.date);
        } catch (error) {
          if (error instanceof SeasonWindowError) {
            throw graphqlError(ErrorCode.BadInput, error.message);
          }
          throw error;
        }
        const rows = await ctx.repo.listGamesByDate(args.date);
        if (rows.length > GAMES_ROW_CAP) {
          throw graphqlError(
            ErrorCode.RowCapExceeded,
            `games on ${args.date} exceed ${GAMES_ROW_CAP}`,
          );
        }
        return rows;
      },
    }),
  }),
});

export const schema = builder.toSchema();
