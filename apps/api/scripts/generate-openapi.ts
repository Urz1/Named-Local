/** Writes apps/api/openapi.json from the route definitions. `pnpm --filter @named-local/api openapi` */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { API_INFO, app } from "../src/app";

const doc = app.getOpenAPI31Document({ openapi: "3.1.0", info: API_INFO });
writeFileSync(resolve(import.meta.dirname, "../openapi.json"), `${JSON.stringify(doc, null, 2)}\n`);
console.log(`openapi.json: ${Object.keys(doc.paths ?? {}).length} paths`);
