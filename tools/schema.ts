// Writes dashboard.schema.json from the zod schema, and .env.example from the
// keys each widget and feature lists. Run `npm run schema` after changing a
// widget's fields or keys; a test fails while either file is stale.
import { writeFileSync } from "node:fs";
import { envExample } from "../src/server/env-example.ts";
import { schemaText } from "../src/shared/json-schema.ts";
import { providers } from "../src/widgets/providers.ts";

writeFileSync(new URL("../dashboard.schema.json", import.meta.url), schemaText());
writeFileSync(new URL("../.env.example", import.meta.url), envExample(providers));
console.log("Wrote dashboard.schema.json and .env.example");
