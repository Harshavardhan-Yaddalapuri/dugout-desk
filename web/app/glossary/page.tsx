import { readGlossary } from "../../lib/files";

export default function GlossaryPage() {
  return (
    <main>
      <h1>Glossary</h1>
      <pre>{readGlossary()}</pre>
    </main>
  );
}
