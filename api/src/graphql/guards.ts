import {
  type DocumentNode,
  type FieldNode,
  GraphQLError,
  Kind,
  parse,
  type SelectionNode,
  type SelectionSetNode,
} from "graphql";
import {
  GAMES_ROW_CAP,
  LEADERBOARD_ROW_CAP,
  MAX_QUERY_COST,
  MAX_QUERY_DEPTH,
  SEARCH_ROW_CAP,
} from "../config.js";

export const ErrorCode = {
  QueryDepthExceeded: "QUERY_DEPTH_EXCEEDED",
  QueryCostExceeded: "QUERY_COST_EXCEEDED",
  RowCapExceeded: "ROW_CAP_EXCEEDED",
  StatementTimeout: "STATEMENT_TIMEOUT",
  BadInput: "BAD_INPUT",
} as const;

export type ErrorCodeName = (typeof ErrorCode)[keyof typeof ErrorCode];

export function graphqlError(
  code: ErrorCodeName,
  message: string,
): GraphQLError {
  return new GraphQLError(message, { extensions: { code } });
}

function fragmentMap(document: DocumentNode): Map<string, SelectionSetNode> {
  const fragments = new Map<string, SelectionSetNode>();
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition.selectionSet);
    }
  }
  return fragments;
}

function walk(
  selections: readonly SelectionNode[],
  depth: number,
  fragments: Map<string, SelectionSetNode>,
  stack: string[],
  state: { depth: number; cost: number },
): void {
  for (const selection of selections) {
    if (selection.kind === Kind.FIELD) {
      state.depth = Math.max(state.depth, depth);
      state.cost += 1 + fieldLimitCost(selection);
      if (selection.selectionSet) {
        walk(
          selection.selectionSet.selections,
          depth + 1,
          fragments,
          stack,
          state,
        );
      }
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      walk(selection.selectionSet.selections, depth, fragments, stack, state);
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const name = selection.name.value;
      if (stack.includes(name)) {
        continue;
      }
      const fragment = fragments.get(name);
      if (fragment) {
        walk(fragment.selections, depth, fragments, [...stack, name], state);
      }
    } else {
      const never: never = selection;
      throw new Error(`unhandled selection ${String(never)}`);
    }
  }
}

function fieldLimitCost(field: FieldNode): number {
  for (const argument of field.arguments ?? []) {
    if (argument.name.value === "limit" && argument.value.kind === Kind.INT) {
      return Number(argument.value.value);
    }
  }
  return 0;
}

export function measureQuery(source: string): { depth: number; cost: number } {
  const document = parse(source);
  const state = { depth: 0, cost: 0 };
  const fragments = fragmentMap(document);
  for (const definition of document.definitions) {
    if (definition.kind === Kind.OPERATION_DEFINITION) {
      walk(definition.selectionSet.selections, 1, fragments, [], state);
    }
  }
  return state;
}

export function rejectOversizedQuery(source: string): GraphQLError | null {
  let measured: { depth: number; cost: number };
  try {
    measured = measureQuery(source);
  } catch {
    return null;
  }
  if (measured.depth > MAX_QUERY_DEPTH) {
    return graphqlError(
      ErrorCode.QueryDepthExceeded,
      `query depth ${measured.depth} exceeds ${MAX_QUERY_DEPTH}`,
    );
  }
  if (measured.cost > MAX_QUERY_COST) {
    return graphqlError(
      ErrorCode.QueryCostExceeded,
      `query cost ${measured.cost} exceeds ${MAX_QUERY_COST}`,
    );
  }
  return null;
}

export function capLimit(
  kind: "search" | "leaderboard" | "games",
  requested: number,
): number {
  const cap =
    kind === "search"
      ? SEARCH_ROW_CAP
      : kind === "leaderboard"
        ? LEADERBOARD_ROW_CAP
        : GAMES_ROW_CAP;
  if (requested > cap) {
    throw graphqlError(
      ErrorCode.RowCapExceeded,
      `${kind} limit ${requested} exceeds ${cap}`,
    );
  }
  if (requested < 1) {
    throw graphqlError(ErrorCode.BadInput, `${kind} limit must be at least 1`);
  }
  return requested;
}
