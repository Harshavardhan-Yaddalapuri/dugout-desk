import { CLUB_TEAM_ID } from "@dugout-desk/api/config";
import { firstPitchLabel, type HeaderGame, type HeaderView } from "@dugout-desk/api/rules";
import styles from "./header.module.css";

export function GameHeader({ view }: { view: HeaderView }) {
  switch (view.kind) {
    case "no-game":
      return (
        <p className={styles.line}>{view.date ? `No games on ${view.date}` : "No game today"}</p>
      );
    case "doubleheader":
      return (
        <section className={styles.header}>
          <h1>Doubleheader</h1>
          {view.games.map((game) => {
            const title = legTitle(game);
            return (
              <article key={game.gamePk}>
                <h2>{title ?? `vs ${opponentOf(game)}`}</h2>
                {title ? <p>vs {opponentOf(game)}</p> : null}
                <p>{game.venueName}</p>
                <p>{pitch(game.startTimeUtc)}</p>
                <p>
                  {game.homeAbbrev} {game.homeProbable ?? "TBD"}
                </p>
                <p>
                  {game.awayAbbrev} {game.awayProbable ?? "TBD"}
                </p>
                <p>gamePk {game.gamePk}</p>
              </article>
            );
          })}
        </section>
      );
    case "tbd":
      return (
        <section className={styles.header}>
          <h1>vs {view.opponent}</h1>
          <p>{view.game.venueName}</p>
          <p>{view.firstPitch}</p>
          <p>
            {view.game.homeAbbrev} {view.game.homeProbable ?? "TBD"}
          </p>
          <p>
            {view.game.awayAbbrev} {view.game.awayProbable ?? "TBD"}
          </p>
        </section>
      );
    case "postponed":
      return (
        <section className={styles.header}>
          <h1>Postponed</h1>
          {view.games.map((game) => (
            <article key={game.gamePk}>
              <h2>{legTitle(game) ?? "Postponed"}</h2>
              <p>vs {opponentOf(game)}</p>
              <p>{game.venueName}</p>
              <p>gamePk {game.gamePk}</p>
            </article>
          ))}
        </section>
      );
    case "scheduled":
      return (
        <section className={styles.header}>
          <h1>vs {view.opponent}</h1>
          <p>{view.game.venueName}</p>
          <p>{view.firstPitch}</p>
          <p>
            {view.game.homeAbbrev} {view.game.homeProbable ?? "TBD"}
          </p>
          <p>
            {view.game.awayAbbrev} {view.game.awayProbable ?? "TBD"}
          </p>
        </section>
      );
    default: {
      const never: never = view;
      return never;
    }
  }
}

function opponentOf(game: HeaderGame): string {
  return game.homeTeamId === CLUB_TEAM_ID ? game.awayAbbrev : game.homeAbbrev;
}

function legTitle(game: HeaderGame): string | null {
  const status = game.status.toLowerCase();
  if (status.includes("postpon")) {
    return "Postponed";
  }
  if (status.includes("cancel")) {
    return "Cancelled";
  }
  return null;
}

function pitch(startTimeUtc: string | null): string {
  return firstPitchLabel(startTimeUtc) ?? "First pitch TBD";
}
