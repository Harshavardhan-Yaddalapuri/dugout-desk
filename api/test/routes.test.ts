import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ROUTE_TEMPLATES, routeTemplate } from "../src/observe/text.js";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/app");

function templatesFromApp(dir: string, prefix: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      const segment =
        name.startsWith("(") && name.endsWith(")")
          ? ""
          : `/${name.startsWith("[") ? `:${name.slice(1, -1)}` : name}`;
      found.push(...templatesFromApp(full, `${prefix}${segment}`));
      continue;
    }
    if (name === "page.tsx" || name === "route.ts" || name === "page.ts" || name === "route.tsx") {
      found.push(prefix === "" ? "/" : prefix);
    }
  }
  return found;
}

describe("route templates", () => {
  it("matches the pages and route handlers on disk", () => {
    expect([...ROUTE_TEMPLATES].sort()).toEqual(templatesFromApp(appDir, "").sort());
  });

  it("stores an email path as other", () => {
    expect(routeTemplate("user@example.com?x=1")).toBe("other");
  });

  it("keeps the real templates and nothing else", () => {
    expect(routeTemplate("/board?date=2024-06-18")).toBe("/board");
    expect(routeTemplate("/game/618?x=1")).toBe("/game/:gamePk");
    expect(routeTemplate("/scorecard/game/618")).toBe("/scorecard/game/:gamePk");
    expect(routeTemplate("/game/618/extra")).toBe("other");
    const allowed = new Set<string>([...ROUTE_TEMPLATES, "other"]);
    fc.assert(
      fc.property(fc.string(), (value) => {
        return allowed.has(routeTemplate(value));
      }),
    );
  });
});
