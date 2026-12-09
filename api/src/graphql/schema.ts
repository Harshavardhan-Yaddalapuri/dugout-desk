import SchemaBuilder from "@pothos/core";
import type { Database } from "../db/client.js";
import {
  type GameRecord,
  getPlayer,
  leaderboard,
  listGames,
  listRunExpectancy,
  listSeasons,
  type PlayerRecord,
  resolveSubject,
  searchPlayers,
  splitStats,
} from "./queries.js";

export type GraphContext = { db: Database };

type BuilderTypes = {
  Context: GraphContext;
  Defaults: "v4";
  DefaultFieldNullability: false;
};

const builder = new SchemaBuilder<BuilderTypes>({
  defaults: "v4",
  defaultFieldNullability: false,
});

const RoleEnum = builder.enumType("Role", {
  values: ["BATTER", "PITCHER"] as const,
});
const HandEnum = builder.enumType("Hand", { values: ["L", "R"] as const });
const BasesEnum = builder.enumType("BasesFilter", {
  values: ["EMPTY", "RISP", "LOADED", "FIRST", "SECOND", "THIRD"] as const,
});
const HomeAwayEnum = builder.enumType("HomeAway", {
  values: ["HOME", "AWAY"] as const,
});
const SampleWarningEnum = builder.enumType("SampleWarning", {
  values: ["LOW_PA"] as const,
});
const LeaderMetricEnum = builder.enumType("LeaderMetric", {
  values: ["AVG", "OPS", "HR", "WOBA", "RE_RUNS"] as const,
});

const PlayerRef = builder.objectRef<PlayerRecord>("Player").implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    first: t.exposeString("first"),
    last: t.exposeString("last"),
    bats: t.string({ nullable: true, resolve: (row) => row.bats }),
    throws: t.string({ nullable: true, resolve: (row) => row.throws }),
  }),
});

const TeamRef = builder.objectRef<{ id: string }>("Team").implement({
  fields: (t) => ({
    id: t.exposeID("id"),
  }),
});

const ParkRef = builder.objectRef<{ id: string }>("Park").implement({
  fields: (t) => ({
    id: t.exposeID("id"),
  }),
});

const GameRef = builder.objectRef<GameRecord>("Game").implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    date: t.exposeString("date"),
    gameSeq: t.exposeInt("gameSeq"),
    season: t.exposeInt("season"),
    homeRuns: t.exposeInt("homeRuns"),
    awayRuns: t.exposeInt("awayRuns"),
    homeTeam: t.field({
      type: TeamRef,
      resolve: (row) => ({ id: row.homeTeam }),
    }),
    awayTeam: t.field({
      type: TeamRef,
      resolve: (row) => ({ id: row.awayTeam }),
    }),
    park: t.field({ type: ParkRef, resolve: (row) => ({ id: row.parkId }) }),
  }),
});

const SeasonRef = builder.objectRef<{ year: number }>("Season").implement({
  fields: (t) => ({
    year: t.exposeInt("year"),
  }),
});

const ProvenanceRef = builder
  .objectRef<{
    sourceCommit: string;
    queryHash: string;
    rowCount: number;
    ms: number;
  }>("Provenance")
  .implement({
    fields: (t) => ({
      sourceCommit: t.exposeString("sourceCommit"),
      queryHash: t.exposeString("queryHash"),
      rowCount: t.exposeInt("rowCount"),
      ms: t.exposeInt("ms"),
    }),
  });

const SplitResultRef = builder
  .objectRef<{
    pa: number;
    ab: number;
    h: number;
    hr: number;
    bb: number;
    so: number;
    avg: number | null;
    obp: number | null;
    slg: number | null;
    ops: number | null;
    woba: number | null;
    reRuns: number;
    sampleWarning: "LOW_PA" | null;
    provenance: {
      sourceCommit: string;
      queryHash: string;
      rowCount: number;
      ms: number;
    };
  }>("SplitResult")
  .implement({
    fields: (t) => ({
      pa: t.exposeInt("pa"),
      ab: t.exposeInt("ab"),
      h: t.exposeInt("h"),
      hr: t.exposeInt("hr"),
      bb: t.exposeInt("bb"),
      so: t.exposeInt("so"),
      avg: t.float({ nullable: true, resolve: (row) => row.avg }),
      obp: t.float({ nullable: true, resolve: (row) => row.obp }),
      slg: t.float({ nullable: true, resolve: (row) => row.slg }),
      ops: t.float({ nullable: true, resolve: (row) => row.ops }),
      woba: t.float({ nullable: true, resolve: (row) => row.woba }),
      reRuns: t.exposeFloat("reRuns"),
      sampleWarning: t.field({
        type: SampleWarningEnum,
        nullable: true,
        resolve: (row) => row.sampleWarning,
      }),
      provenance: t.field({
        type: ProvenanceRef,
        resolve: (row) => row.provenance,
      }),
    }),
  });

const ReStateRef = builder
  .objectRef<{ basesState: number; outs: number; re: number }>("ReState")
  .implement({
    fields: (t) => ({
      basesState: t.exposeInt("basesState"),
      outs: t.exposeInt("outs"),
      re: t.exposeFloat("re"),
    }),
  });

const LeaderRowRef = builder
  .objectRef<{
    rank: number;
    player: PlayerRecord;
    pa: number;
    value: number | null;
  }>("LeaderRow")
  .implement({
    fields: (t) => ({
      rank: t.exposeInt("rank"),
      pa: t.exposeInt("pa"),
      value: t.float({ nullable: true, resolve: (row) => row.value }),
      player: t.field({ type: PlayerRef, resolve: (row) => row.player }),
    }),
  });

const IntRange = builder.inputType("IntRange", {
  fields: (t) => ({
    from: t.int({ required: false }),
    to: t.int({ required: false }),
  }),
});

const SplitInput = builder.inputType("SplitInput", {
  fields: (t) => ({
    role: t.field({ type: RoleEnum, required: true }),
    subjectId: t.id({ required: false }),
    seasons: t.intList({ required: true }),
    batterHand: t.field({ type: HandEnum, required: false }),
    pitcherHand: t.field({ type: HandEnum, required: false }),
    basesState: t.field({ type: BasesEnum, required: false }),
    outs: t.intList({ required: false }),
    inning: t.field({ type: IntRange, required: false }),
    homeAway: t.field({ type: HomeAwayEnum, required: false }),
    parkId: t.id({ required: false }),
  }),
});

const LeaderboardInput = builder.inputType("LeaderboardInput", {
  fields: (t) => ({
    role: t.field({ type: RoleEnum, required: true }),
    season: t.int({ required: true }),
    metric: t.field({ type: LeaderMetricEnum, required: true }),
    limit: t.int({ required: false, defaultValue: 25 }),
    minPa: t.int({ required: false, defaultValue: 0 }),
  }),
});

builder.queryType({
  fields: (t) => ({
    seasons: t.field({
      type: [SeasonRef],
      resolve: async (_root, _args, ctx) =>
        (await listSeasons(ctx.db)).map((year) => ({ year })),
    }),
    player: t.field({
      type: PlayerRef,
      nullable: true,
      args: { id: t.arg.id({ required: true }) },
      resolve: (_root, args, ctx) => getPlayer(ctx.db, args.id),
    }),
    searchPlayers: t.field({
      type: [PlayerRef],
      args: {
        q: t.arg.string({ required: true }),
        limit: t.arg.int({ required: false, defaultValue: 10 }),
      },
      resolve: (_root, args, ctx) =>
        searchPlayers(ctx.db, args.q, args.limit ?? 10),
    }),
    splits: t.field({
      type: SplitResultRef,
      args: { input: t.arg({ type: SplitInput, required: true }) },
      resolve: async (_root, args, ctx) => {
        const input = args.input;
        const subject = await resolveSubject(ctx.db, input.subjectId);
        return splitStats(ctx.db, {
          role: input.role,
          subject,
          seasons: input.seasons,
          batterHand: input.batterHand ?? null,
          pitcherHand: input.pitcherHand ?? null,
          basesState: input.basesState ?? null,
          outs: input.outs ?? null,
          inningFrom: input.inning?.from ?? null,
          inningTo: input.inning?.to ?? null,
          homeAway: input.homeAway ?? null,
          parkId: input.parkId ?? null,
        });
      },
    }),
    leaderboard: t.field({
      type: [LeaderRowRef],
      args: { input: t.arg({ type: LeaderboardInput, required: true }) },
      resolve: (_root, args, ctx) =>
        leaderboard(ctx.db, {
          role: args.input.role,
          season: args.input.season,
          metric: args.input.metric,
          limit: args.input.limit ?? 25,
          minPa: args.input.minPa ?? 0,
        }),
    }),
    games: t.field({
      type: [GameRef],
      args: {
        teamId: t.arg.id({ required: true }),
        season: t.arg.int({ required: true }),
      },
      resolve: (_root, args, ctx) =>
        listGames(ctx.db, args.teamId, args.season),
    }),
    runExpectancy: t.field({
      type: [ReStateRef],
      args: { season: t.arg.int({ required: true }) },
      resolve: (_root, args, ctx) => listRunExpectancy(ctx.db, args.season),
    }),
  }),
});

export const schema = builder.toSchema();
