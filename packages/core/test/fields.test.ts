import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  builtInSchema,
  checkDefinition,
  definitionJsonSchema,
  type FlowDefinition,
  FlowDefinitionError,
  fromDefinition,
  nextSync,
  runSync,
  setInputs,
  start,
  type BuiltInField,
} from "../src/index.js";

const parse = (field: BuiltInField, value: unknown) => {
  const result = builtInSchema(field)["~standard"].validate(value);
  if (result instanceof Promise) throw new Error("built-in schemas are synchronous");
  return result.issues ? { issues: result.issues.map((i) => i.message) } : { value: result.value };
};

describe("built-in field kinds", () => {
  it("decode typed answers and the same answers as strings alike", () => {
    expect(parse({ kind: "text" }, "  Kim ")).toEqual({ value: "Kim" });
    expect(parse({ kind: "text" }, 42)).toEqual({ value: "42" });
    expect(parse({ kind: "number" }, 18)).toEqual({ value: 18 });
    expect(parse({ kind: "number" }, " 18 ")).toEqual({ value: 18 });
    expect(parse({ kind: "number" }, "18 years")).toEqual({ issues: ["Expected a number"] });
    expect(parse({ kind: "boolean" }, "true")).toEqual({ value: true });
    expect(parse({ kind: "boolean" }, "false")).toEqual({ value: false });
    expect(parse({ kind: "choice", options: ["a", "b"] }, "b")).toEqual({ value: "b" });
    expect(parse({ kind: "choice", options: ["a", "b"] }, "c")).toEqual({ issues: ["Expected one of a, b"] });
    expect(parse({ kind: "multi", options: ["a", "b"] }, ["a", "b"])).toEqual({ value: ["a", "b"] });
    expect(parse({ kind: "multi", options: ["a", "b"] }, "a")).toEqual({ value: ["a"] });
  });

  it("treat blank answers as unanswered, which required rejects", () => {
    expect(parse({ kind: "text" }, "   ")).toEqual({ value: undefined });
    expect(parse({ kind: "number" }, "")).toEqual({ value: undefined });
    expect(parse({ kind: "boolean" }, undefined)).toEqual({ value: false });
    expect(parse({ kind: "multi", options: ["a"] }, null)).toEqual({ value: [] });
    expect(parse({ kind: "text", required: true }, " ")).toEqual({ issues: ["Required"] });
    expect(parse({ kind: "boolean", required: true }, false)).toEqual({ issues: ["Required"] });
    expect(parse({ kind: "multi", options: ["a"], required: true }, [])).toEqual({ issues: ["Required"] });
  });

  it("reject malformed descriptions", () => {
    expect(() => builtInSchema({ kind: "slider" } as never)).toThrow('unknown kind "slider"');
    expect(() => builtInSchema({ kind: "choice" } as never)).toThrow("a choice needs options");
  });
});

const definition: FlowDefinition<BuiltInField> = {
  start: "about",
  steps: {
    about: {
      fields: { age: { kind: "number", required: true }, newsletter: { kind: "boolean" } },
      next: [{ to: "adult", when: [{ step: "about", field: "age", op: "greaterThan", value: "18" }] }, { to: "child" }],
    },
    adult: {},
    child: {},
  },
};

describe("fromDefinition with built-in kinds", () => {
  it("needs no schema callback", () => {
    const flow = fromDefinition(definition);

    expect(runSync(flow, { about: { age: "30" } }).path).toEqual(["about", "adult"]);
    expect(runSync(flow, { about: { age: 12 } }).path).toEqual(["about", "child"]);
  });

  it("rejects fields that aren't built-in kinds when there's no schema callback", () => {
    const custom = { start: "a", steps: { a: { fields: { x: { type: "slider" } } } } } as unknown as FlowDefinition<BuiltInField>;
    expect(() => fromDefinition(custom)).toThrow(FlowDefinitionError);
    expect(() => fromDefinition(custom)).toThrow('Field "a.x" is invalid: unknown kind undefined');
  });

  it("lets a schema callback handle custom fields and delegate the rest", () => {
    type Field = BuiltInField | { kind: "email" };
    const flow = fromDefinition<Field>(
      { start: "a", steps: { a: { fields: { email: { kind: "email" }, name: { kind: "text" } } } } },
      { schema: (field) => (field.kind === "email" ? z.email() : builtInSchema(field)) },
    );

    expect(runSync(flow, { a: { email: "nope", name: " Kim " } }).status).toBe("invalid");
    expect(runSync(flow, { a: { email: "kim@example.com", name: " Kim " } }).values).toEqual({
      a: { email: "kim@example.com", name: "Kim" },
    });
  });

  it("checks built-in fields without a schema callback", () => {
    const broken = {
      start: "a",
      steps: {
        a: {
          fields: { pick: { kind: "choice" }, n: { kind: "number" } },
          next: [{ to: "b", when: [{ step: "a", field: "n", op: "equals", value: "lots" }] }, { to: "b" }],
        },
        b: {},
      },
    } as unknown as FlowDefinition<BuiltInField>;

    expect(checkDefinition(broken).map(({ kind, path }) => ({ kind, path }))).toEqual([
      { kind: "invalid-field", path: ["steps", "a", "fields", "pick"] },
      { kind: "impossible-value", path: ["steps", "a", "next", 0, "when", 0, "value"] },
    ]);
    expect(checkDefinition(definition)).toEqual([]);
  });

  it("describes built-in fields in the JSON Schema by default", () => {
    const validate = new Ajv2020({ strict: false }).compile(definitionJsonSchema());

    expect(validate(definition)).toBe(true);
    expect(validate({ start: "a", steps: { a: { fields: { x: { kind: "choice" } } } } })).toBe(false);
    expect(validate({ start: "a", steps: { a: { fields: { x: { kind: "slider" } } } } })).toBe(false);
  });
});

describe("greaterThan and lessThan on text fields", () => {
  const scored = (op: "greaterThan" | "lessThan", value: unknown): FlowDefinition<BuiltInField> => ({
    start: "a",
    steps: {
      a: { fields: { score: { kind: "text" } }, next: [{ to: "match", when: [{ step: "a", field: "score", op, value }] }, { to: "other" }] },
      match: {},
      other: {},
    },
  });
  const route = (op: "greaterThan" | "lessThan", value: unknown, score: unknown) =>
    runSync(fromDefinition(scored(op, value)), { a: { score } }).path.at(-1);

  it("read numeric answers as numbers", () => {
    expect(route("greaterThan", 10, "50")).toBe("match");
    expect(route("greaterThan", 10, " 50 ")).toBe("match");
    expect(route("greaterThan", 10, "5")).toBe("other");
    expect(route("lessThan", 10, "5")).toBe("match");
    expect(route("greaterThan", "10", "50")).toBe("match");
    expect(route("lessThan", "10", "50")).toBe("other");
  });

  it("don't match answers that aren't numbers", () => {
    expect(route("lessThan", 10, "")).toBe("other");
    expect(route("greaterThan", 10, "12,5")).toBe("other");
    expect(route("greaterThan", 10, "abc")).toBe("other");
  });

  it("aren't flagged by checkDefinition, unless the value isn't a number", () => {
    expect(checkDefinition(scored("greaterThan", 10))).toEqual([]);
    expect(checkDefinition(scored("greaterThan", "10"))).toEqual([]);
    expect(checkDefinition(scored("greaterThan", "ten")).map(({ kind, outcome }) => ({ kind, outcome }))).toEqual([
      { kind: "invalid-value", outcome: "never" },
    ]);
  });
});

describe("condition values", () => {
  it("are parsed by the referenced field's schema", () => {
    const loose = {
      start: "a",
      steps: {
        a: {
          fields: { age: "slider" },
          next: [{ to: "b", when: [{ step: "a", field: "age", op: "greaterThan", value: "18" }] }, { to: "c" }],
        },
        b: {},
        c: {},
      },
    } as const;
    const flow = fromDefinition(loose, { schema: () => z.coerce.number() });

    expect(nextSync(flow, setInputs(flow, start(flow), { age: 30 })).state.current).toBe("b");
    expect(checkDefinition(loose, { schema: () => z.coerce.number() })).toEqual([]);
  });

  it("stay as written when the schema rejects them", () => {
    const flow = fromDefinition(
      {
        start: "a",
        steps: {
          a: {
            fields: { kind: { kind: "choice", options: ["person", "company"] } },
            next: [{ to: "b", when: [{ step: "a", field: "kind", op: "notEquals", value: "ngo" }] }, { to: "c" }],
          },
          b: {},
          c: {},
        },
      },
    );

    expect(runSync(flow, { a: { kind: "person" } }).path).toEqual(["a", "b"]);
  });
});
