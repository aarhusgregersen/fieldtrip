import type { JsonSchema } from "./json-schema.js";
import type { StandardSchemaV1 } from "./standard-schema.js";

export const fieldKinds = ["text", "number", "boolean", "choice", "multi"] as const;

export type FieldKind = (typeof fieldKinds)[number];

export type BuiltInField =
  | { readonly kind: "text" | "number" | "boolean"; readonly required?: boolean }
  | { readonly kind: "choice" | "multi"; readonly options: readonly string[]; readonly required?: boolean };

type Decoded = { value: unknown } | { issue: string };

const isBlank = (value: unknown) =>
  value === undefined || value === null || (typeof value === "string" && value.trim() === "");

// Shared with greaterThan/lessThan, so a condition reads a numeric answer the same way the number kind does.
export function parseNumber(value: unknown): number | undefined {
  if (isBlank(value)) return undefined;
  const number = typeof value === "string" ? Number(value.trim()) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : undefined;
}

const scalar = (value: unknown) => (typeof value === "number" || typeof value === "boolean" ? String(value) : value);

// Answers arrive typed from a UI and as strings from a database or form post, so every kind accepts both.
const decoders: Record<FieldKind, (value: unknown, options: readonly string[]) => Decoded> = {
  text: (value) => {
    if (isBlank(value)) return { value: undefined };
    const text = scalar(value);
    return typeof text === "string" ? { value: text.trim() } : { issue: "Expected text" };
  },
  number: (value) => {
    if (isBlank(value)) return { value: undefined };
    const number = parseNumber(value);
    return number === undefined ? { issue: "Expected a number" } : { value: number };
  },
  boolean: (value) => {
    if (value === true || value === "true") return { value: true };
    if (value === false || value === "false" || isBlank(value)) return { value: false };
    return { issue: "Expected true or false" };
  },
  choice: (value, options) => {
    if (isBlank(value)) return { value: undefined };
    const choice = scalar(value);
    return typeof choice === "string" && options.includes(choice.trim())
      ? { value: choice.trim() }
      : { issue: `Expected one of ${options.join(", ")}` };
  },
  multi: (value, options) => {
    if (isBlank(value)) return { value: [] };
    const items = (Array.isArray(value) ? value : [value]).map(scalar);
    if (items.every((item) => typeof item === "string" && options.includes(item.trim()))) {
      return { value: items.map((item) => (item as string).trim()) };
    }
    return { issue: `Expected any of ${options.join(", ")}` };
  },
};

const isAnswered = (value: unknown) => value !== undefined && value !== false && !(Array.isArray(value) && value.length === 0);

// Throws on a malformed description, which `fromDefinition` and `checkDefinition` report as an invalid field.
export function builtInSchema(field: BuiltInField): StandardSchemaV1 {
  if (typeof field !== "object" || field === null || !(fieldKinds as readonly unknown[]).includes(field.kind)) {
    const kind = (field as { kind?: unknown } | null)?.kind;
    throw new Error(`unknown kind ${JSON.stringify(kind)}; use one of ${fieldKinds.join(", ")}`);
  }
  const options = "options" in field ? field.options : [];
  if ((field.kind === "choice" || field.kind === "multi") && (!Array.isArray(options) || options.length === 0)) {
    throw new Error(`a ${field.kind} needs options`);
  }
  const decode = decoders[field.kind];
  return {
    "~standard": {
      version: 1,
      vendor: "fieldtrip",
      validate: (input) => {
        const decoded = decode(input, options);
        if ("issue" in decoded) return { issues: [{ message: decoded.issue }] };
        if (field.required && !isAnswered(decoded.value)) return { issues: [{ message: "Required" }] };
        return { value: decoded.value };
      },
    },
  };
}

export function isBuiltInField(field: unknown): boolean {
  return typeof field === "object" && field !== null && "kind" in field;
}

export const builtInFieldJsonSchema: JsonSchema = {
  type: "object",
  description:
    "text: trimmed string. number: a number or numeric string. boolean: true or \"true\"; anything blank is false. choice: one of `options`. multi: any of `options`, as a list. Blank answers count as unanswered; `required` rejects them (for boolean: must be true).",
  required: ["kind"],
  additionalProperties: false,
  if: { properties: { kind: { enum: ["choice", "multi"] } } },
  then: { required: ["options"] },
  properties: {
    kind: { enum: fieldKinds },
    required: { type: "boolean" },
    options: { type: "array", items: { type: "string" }, minItems: 1, description: "Required for choice and multi." },
  },
};
