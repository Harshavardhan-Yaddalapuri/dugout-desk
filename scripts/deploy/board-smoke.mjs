import { readFileSync } from "node:fs";

const file = process.argv[2];
if (!file) {
  console.error("board smoke: missing html path");
  process.exit(1);
}

const html = readFileSync(file, "utf8");
const match = html.match(/data-metric="[^"]+"[^>]*>([^<]*)</);
if (!match || match[1].trim() === "") {
  console.error("board smoke: data-metric value missing");
  process.exit(1);
}
