import glossary from "../../docs/glossary.md?raw";
import notice from "../../fixtures/evidence/copyright.txt?raw";

export function readNotice(): string {
  return notice;
}

export function readGlossary(): string {
  return glossary;
}
