import { readFile } from "node:fs/promises";
import { parse, YAMLParseError } from "yaml";
import { configSchema, type DashboardConfig } from "../shared/schema.ts";
import type { Providers } from "../widgets/provider.ts";
import { providers as registeredProviders } from "../widgets/providers.ts";

// `config` is the whole file, for the server. `clientConfig` is what a screen
// may see: every ${NAME} value and every key a provider marks secret removed.
export type ParseResult =
  | { ok: true; config: DashboardConfig; clientConfig: DashboardConfig }
  | { ok: false; errors: string[] };

type Env = Record<string, string | undefined>;

const ENV_REF = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const HAS_ENV_REF = /\$\{[A-Za-z_][A-Za-z0-9_]*\}/;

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

export function parseConfig(text: string, env: Env, providers: Providers = registeredProviders): ParseResult {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (error) {
    if (error instanceof YAMLParseError) return { ok: false, errors: [`YAML: ${yamlProblem(error.message)}`] };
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
  return { ok: true, config: result.data, clientConfig: redact(raw, result.data, providers) };
}

// Copies the config without the values a browser must not see. A string that
// named an environment variable in the file is a secret wherever it sits, so
// the walk compares the parsed config with the file as written.
export function redact(raw: unknown, config: DashboardConfig, providers: Providers): DashboardConfig {
  const copy = structuredClone(config);
  stripPlaceholders(raw, copy);
  for (const page of copy.pages) {
    for (const widget of page.widgets) {
      const secret = providers[widget.type]?.secret ?? [];
      for (const path of secret) deletePath(widget, path.split("."));
    }
  }
  return copy;
}

// Deletes `sonarr.key` style paths; `*` steps into every item of a list, as
// in `clients.*.password`. A missing step means nothing to delete.
function deletePath(target: unknown, path: string[]): void {
  const [head, ...rest] = path;
  if (head === undefined || target === null || typeof target !== "object") return;
  if (head === "*") {
    for (const item of Object.values(target)) deletePath(item, rest);
    return;
  }
  const record = target as Record<string, unknown>;
  if (rest.length === 0) delete record[head];
  else deletePath(record[head], rest);
}

function stripPlaceholders(raw: unknown, out: unknown): void {
  if (Array.isArray(raw) && Array.isArray(out)) {
    raw.forEach((item, i) => {
      if (typeof item === "string" && HAS_ENV_REF.test(item)) out[i] = blank(out[i]);
      else stripPlaceholders(item, out[i]);
    });
    return;
  }
  if (raw === null || typeof raw !== "object" || out === null || typeof out !== "object") return;
  const target = out as Record<string, unknown>;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string" && HAS_ENV_REF.test(value)) delete target[key];
    else stripPlaceholders(value, target[key]);
  }
}

// A list item that named an environment variable. Its place stays, so the
// list keeps its order, but no string from it does: a schema may have turned
// it into an object, as a news feed URL becomes { url, name, top }.
function blank(value: unknown): unknown {
  if (typeof value === "string") return "";
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([, field]) => typeof field !== "string"));
}

// The library's message ends with the offending line quoted, and some quote
// the token they stopped at. Errors reach every screen, so keep only what went
// wrong and where: "Unexpected scalar at node end at line 3, column 5".
export function yamlProblem(message: string): string {
  return message.split("\n")[0]!.replace(/: ".*"(?= at line)/, "").replace(/:\s*$/, "");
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
