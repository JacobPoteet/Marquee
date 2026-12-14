import { readFile } from "node:fs/promises";
import { parse, YAMLParseError } from "yaml";
import { configSchema, type DashboardConfig } from "../shared/schema.ts";

export type ParseResult =
  | { ok: true; config: DashboardConfig }
  | { ok: false; errors: string[] };

type Env = Record<string, string | undefined>;

const ENV_REF = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

// Replaces ${NAME} in every string value with the matching environment variable.
// A reference to an unset variable is an error, so a typo in .env fails loudly
// instead of sending an empty API key upstream.
export function substituteEnv(value: unknown, env: Env, missing: Set<string>): unknown {
  if (typeof value === "string") {
    return value.replace(ENV_REF, (_, name: string) => {
      const found = env[name];
      if (found === undefined) {
        missing.add(name);
        return "";
      }
      return found;
    });
  }
  if (Array.isArray(value)) return value.map((item) => substituteEnv(item, env, missing));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, substituteEnv(item, env, missing)]),
    );
  }
  return value;
}

export function parseConfig(text: string, env: Env): ParseResult {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (error) {
    if (error instanceof YAMLParseError) return { ok: false, errors: [`YAML: ${error.message}`] };
    throw error;
  }

  const missing = new Set<string>();
  const substituted = substituteEnv(raw, env, missing);
  if (missing.size > 0) {
    return {
      ok: false,
      errors: [...missing].map((name) => `\${${name}} is not set in the environment or .env`),
    };
  }

  const result = configSchema.safeParse(substituted);
  if (!result.success) {
    return {
      ok: false,
      errors: result.error.issues.map((issue) => {
        const where = issue.path.length > 0 ? issue.path.join(".") : "(root)";
        return `${where}: ${issue.message}`;
      }),
    };
  }
  return { ok: true, config: result.data };
}

export async function loadConfig(path: string, env: Env): Promise<ParseResult> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    return { ok: false, errors: [`Cannot read ${path}: ${(error as Error).message}`] };
  }
  return parseConfig(text, env);
}
