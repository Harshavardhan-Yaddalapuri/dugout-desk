import type { HeaderView } from "@dugout-desk/api/rules";
import styles from "./header.module.css";

export function GameHeader({ view }: { view: HeaderView }) {
  switch (view.kind) {
    case "no-game":
      return <p className={styles.line}>No game today</p>;
    case "doubleheader":
      return (
        <section className={styles.header}>
          <h1>Doubleheader</h1>
          <p>gamePk {view.games[0].gamePk}</p>
          <p>gamePk {view.games[1].gamePk}</p>
          <p>{view.games[0].venueName}</p>
        </section>
      );
    case "tbd":
      return (
        <section className={styles.header}>
          <h1>vs {view.opponent}</h1>
          <p>{view.game.venueName}</p>
          <p>{view.firstPitch}</p>
          <p>Starter TBD</p>
        </section>
      );
    case "postponed":
      return (
        <section className={styles.header}>
          <h1>Postponed</h1>
          <p>vs {view.opponent}</p>
          <p>{view.game.venueName}</p>
        </section>
      );
    case "scheduled":
      return (
        <section className={styles.header}>
          <h1>vs {view.opponent}</h1>
          <p>{view.game.venueName}</p>
          <p>{view.firstPitch}</p>
          <p>
            {view.game.homeAbbrev} {view.game.homeProbable}
          </p>
          <p>
            {view.game.awayAbbrev} {view.game.awayProbable}
          </p>
        </section>
      );
    default: {
      const never: never = view;
      return never;
    }
  }
}
