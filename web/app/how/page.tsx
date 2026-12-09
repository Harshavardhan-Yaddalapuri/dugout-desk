import { defaultRules, howText } from "@dugout-desk/api/rules";

export const dynamic = "force-dynamic";

export default function HowPage() {
  const lines = howText(defaultRules).split("\n");
  return (
    <main>
      <h1>How this is computed</h1>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <p>
        <a href="/board">Bullpen board</a>
      </p>
    </main>
  );
}
