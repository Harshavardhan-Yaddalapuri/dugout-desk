"use client";

import { useEffect } from "react";
import { beaconEvent } from "../lib/event";

export function BeaconOnMount({
  name,
  props = {},
}: {
  name: string;
  props?: Record<string, string>;
}) {
  const encoded = JSON.stringify(props);
  useEffect(() => {
    beaconEvent(name, JSON.parse(encoded) as Record<string, string>);
  }, [name, encoded]);
  return null;
}

export function DateLink({ day }: { day: string }) {
  return (
    <a href={`/?date=${day}`} onClick={() => beaconEvent("date_selected", { date: day })}>
      {day}
    </a>
  );
}

export function ExportCard({ date }: { date: string }) {
  return (
    <button type="button" onClick={() => beaconEvent("card_exported", { date })}>
      Export
    </button>
  );
}
