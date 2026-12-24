/** One tool argument. Without `optional` or a `default` the agent must send it. */
export interface Field {
  default?: number;
  description: string;
  optional?: boolean;
  type: "boolean" | "integer" | "number" | "string";
}

export type Input = Record<string, Field>;

export interface Issue {
  field: string;
  message: string;
}

export const isRequired = (field: Field): boolean =>
  !field.optional && field.default === undefined;

/**
 * The JSON Schema that `tools/list` sends. The key order and the integer
 * limits are what version 1.32.1 of the MCP SDK sent, so an agent still reads
 * the same bytes.
 */
export function jsonSchema(input: Input): Record<string, unknown> {
  const properties = Object.entries(input).map(([name, field]) => {
    const { description } = field;
    const type = {
      type: field.type,
      ...(field.type === "integer"
        ? { minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER }
        : {}),
    };
    if (isRequired(field)) return [name, { ...type, description }];
    const fallback =
      field.default === undefined ? {} : { default: field.default };
    return [name, { ...fallback, description, ...type }];
  });
  const required = Object.keys(input).filter((name) =>
    isRequired(input[name]!),
  );
  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    type: "object",
    properties: Object.fromEntries(properties) as unknown,
    ...(required.length > 0 ? { required } : {}),
  };
}

function kindOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number" && !Number.isFinite(value))
    return String(value);
  return typeof value;
}

/** What is wrong with a value, in the words zod used. */
function problem(type: Field["type"], value: unknown): string | undefined {
  const base = type === "integer" ? "number" : type;
  if (kindOf(value) !== base)
    return `Invalid input: expected ${base}, received ${kindOf(value)}`;
  if (type !== "integer") return undefined;
  if (!Number.isInteger(value))
    return "Invalid input: expected int, received number";
  if ((value as number) > Number.MAX_SAFE_INTEGER)
    return `Too big: expected int to be <=${Number.MAX_SAFE_INTEGER}`;
  if ((value as number) < Number.MIN_SAFE_INTEGER)
    return `Too small: expected int to be >=${Number.MIN_SAFE_INTEGER}`;
  return undefined;
}

/** Checks a call's arguments. Unknown ones are dropped and defaults filled in. */
export function checkInput(
  input: Input,
  args: Record<string, unknown>,
): { data: Record<string, unknown>; issues: Issue[] } {
  const data: Record<string, unknown> = {};
  const issues: Issue[] = [];
  for (const [name, field] of Object.entries(input)) {
    const value = args[name] === undefined ? field.default : args[name];
    if (value === undefined && field.optional) continue;
    const message = problem(field.type, value);
    if (message) issues.push({ field: name, message });
    else data[name] = value;
  }
  return { data, issues };
}
