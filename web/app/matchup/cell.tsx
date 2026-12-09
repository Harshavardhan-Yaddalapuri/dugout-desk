"use client";

import { useState } from "react";
import styles from "./matchup.module.css";

export function MatchupCell({
  text,
  pa,
  confidence,
  tooltip,
}: {
  text: string;
  pa: number;
  confidence: string;
  tooltip: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.cell}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <span>{text}</span>
        <span>
          {pa} PA {confidence}
        </span>
      </button>
      {open ? (
        <p role="tooltip" className={styles.tip}>
          {tooltip}
        </p>
      ) : null}
    </div>
  );
}
