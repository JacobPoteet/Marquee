// Writes dashboard.schema.json from the zod schema. Run `npm run schema`
// after changing a widget's fields; a test fails while the file is stale.
import { writeFileSync } from "node:fs";
import { schemaText } from "../src/shared/json-schema.ts";

writeFileSync(new URL("../dashboard.schema.json", import.meta.url), schemaText());
console.log("Wrote dashboard.schema.json");
