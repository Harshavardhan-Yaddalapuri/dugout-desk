import { writeFileSync } from "node:fs";
import path from "node:path";
import { printSchema } from "graphql";
import { renderTypes } from "../graphql/render-types.js";
import { schema } from "../graphql/schema.js";
import { repoRoot } from "../paths.js";

const sdl = `${printSchema(schema)}\n`;
const root = repoRoot();
writeFileSync(path.join(root, "api", "schema.graphql"), sdl);
writeFileSync(path.join(root, "api", "src", "generated", "graphql.ts"), renderTypes(schema));
