import { readFileSync } from "node:fs";
import { Ajv } from "ajv";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { exampleWithWidget } from "../widgets/example.ts";
import { widgetSchema } from "../widgets/schemas.ts";
import { schemaText } from "./json-schema.ts";

const committed = readFileSync(new URL("../../dashboard.schema.json", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const validate = new Ajv({ allErrors: true, strict: false }).compile(JSON.parse(committed));
const example = readFileSync(new URL("../../config.example/dashboard.yaml", import.meta.url), "utf8");

// Every widget type, so each commented block in the example is checked too.
const types = widgetSchema.options.map((option) => option.shape.type.value);

describe("dashboard.schema.json", () => {
  it("matches the zod schema; run npm run schema after changing a widget's fields", () => {
    expect(committed).toBe(schemaText());
  });

  it("accepts the example, and the example with each commented widget turned on", () => {
    expect(validate(parse(example)), JSON.stringify(validate.errors)).toBe(true);
    for (const type of types) {
      let text: string;
      try {
        text = exampleWithWidget(type);
      } catch {
        continue; // This type ships uncommented.
      }
      expect(validate(parse(text)), `${type}: ${JSON.stringify(validate.errors)}`).toBe(true);
    }
  });

  it("flags an unknown widget type, a bad size and a misspelt field", () => {
    const page = (widget: string) => parse(`pages: [{ name: Home, widgets: [${widget}] }]`);
    expect(validate(page("{ type: clock }"))).toBe(true);
    expect(validate(page("{ type: calendar }"))).toBe(false);
    expect(validate(page("{ type: clock, size: huge }"))).toBe(false);
    expect(validate(page("{ type: clock, formatt: 24h }"))).toBe(false);
  });

  it("is referenced from the example, so an editor finds it", () => {
    expect(example.split(/\r?\n/)[0]).toBe("# yaml-language-server: $schema=../dashboard.schema.json");
  });
});
