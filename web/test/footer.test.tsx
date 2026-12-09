import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Footer } from "../app/footer";
import { readNotice } from "../lib/files";

describe("footer", () => {
  it("uses the MLB notice byte for byte and a 44px glossary link", () => {
    const notice = readFileSync(
      path.join(process.cwd(), "../fixtures/evidence/copyright.txt"),
      "utf8",
    );
    expect(readNotice()).toBe(notice);
    const html = renderToStaticMarkup(
      <Footer lines={["These are dugout-desk defaults, not MLB rules."]} notice={notice} />,
    );
    const decoded = html
      .replaceAll("&quot;", '"')
      .replaceAll("&amp;", "&")
      .replaceAll("&#x27;", "'");
    expect(decoded).toContain(notice.trim());
    const css = readFileSync(path.join(process.cwd(), "app/footer.module.css"), "utf8");
    expect(css).toMatch(/min-height:\s*44px/);
    expect(css).toContain("color: #111");
    expect(css).toContain("background: #fff");
  });
});
