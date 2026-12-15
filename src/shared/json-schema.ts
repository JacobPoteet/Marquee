import { z } from "zod";
import { configSchema } from "./schema.ts";

// The JSON Schema for dashboard.yaml, written to dashboard.schema.json by
// `npm run schema` so editors can autocomplete and check the file. It
// describes what you may write, so fields with a default are optional.
// Marquee ignores keys it does not know, which hides a typo; the schema
// flags them instead.
export function dashboardJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(configSchema, { io: "input", target: "draft-7" }) as Record<string, unknown>;
  closeObjects(schema);
  return {
    $schema: schema.$schema,
    $id: "https://github.com/JacobPoteet/Marquee/blob/main/dashboard.schema.json",
    title: "Marquee dashboard.yaml",
    ...Object.fromEntries(Object.entries(schema).filter(([key]) => key !== "$schema")),
  };
}

function closeObjects(node: unknown): void {
  if (Array.isArray(node)) {
    for (const item of node) closeObjects(item);
    return;
  }
  if (!node || typeof node !== "object") return;
  const object = node as Record<string, unknown>;
  if (object.type === "object" && object.properties && object.additionalProperties === undefined) object.additionalProperties = false;
  for (const value of Object.values(object)) closeObjects(value);
}

export const schemaText = () => `${JSON.stringify(dashboardJsonSchema(), null, 2)}\n`;
