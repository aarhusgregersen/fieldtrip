import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  checkDefinition,
  definitionJsonSchema,
  type FlowDefinition,
  FlowDefinitionError,
  fromDefinition,
} from "../src/index.js";

type FieldDef = { type: "text" | "number" | "choice"; options?: string[] };

const schema = (field: FieldDef) => {
  if (field.type === "choice" && !field.options?.length) throw new Error("a choice needs options");
  return { text: z.string(), number: z.coerce.number(), choice: z.enum((field.options ?? []) as [string]) }[field.type];
};

const fieldJsonSchema = {
  type: "object",
  required: ["type"],
  additionalProperties: false,
  properties: {
    type: { enum: ["text", "number", "choice"] },
    options: { type: "array", items: { type: "string" } },
  },
};

const valid: FlowDefinition<FieldDef> = {
  start: "customer",
  steps: {
    customer: {
      fields: { kind: { type: "choice", options: ["person", "company"] }, size: { type: "number" } },
      next: [
        { to: "vat", when: [{ step: "customer", field: "kind", op: "equals", value: "company" }] },
        { to: "done" },
      ],
    },
    vat: { fields: { cvr: { type: "text" } }, next: "done" },
    done: {},
  },
};

describe("checkDefinition", () => {
  it("finds nothing in a sound definition", () => {
    expect(checkDefinition(valid, { schema })).toEqual([]);
  });

  it("reports every broken reference at once, each with its location", () => {
    const broken: FlowDefinition<FieldDef> = {
      start: "begin",
      steps: {
        customer: {
          fields: { kind: { type: "text" } },
          fieldsVisibleWhen: { gone: [] },
          next: [
            { to: "vat", when: [{ step: "nowhere", field: "x", op: "isChecked" }] },
            { to: "done", when: [{ step: "customer", field: "typo", op: "isEmpty" }] },
            { to: "missing" },
          ],
        },
        done: {},
      },
    };

    expect(checkDefinition(broken).map(({ kind, path }) => ({ kind, path }))).toEqual([
      { kind: "unknown-start", path: ["start"] },
      { kind: "unknown-target", path: ["steps", "customer", "next", 0, "to"] },
      { kind: "unknown-step", path: ["steps", "customer", "next", 0, "when", 0, "step"] },
      { kind: "unknown-field", path: ["steps", "customer", "next", 1, "when", 0, "field"] },
      { kind: "unknown-target", path: ["steps", "customer", "next", 2, "to"] },
      { kind: "unknown-field", path: ["steps", "customer", "fieldsVisibleWhen", "gone"] },
    ]);
  });

  it("doesn't mistake inherited object keys for steps", () => {
    const issues = checkDefinition({ start: "toString", steps: { a: { next: "constructor" } } });
    expect(issues.map((i) => i.kind)).toEqual(["unknown-start", "unknown-target"]);
  });

  it("reports fields the schema mapper rejects", () => {
    const definition: FlowDefinition<FieldDef> = { start: "a", steps: { a: { fields: { pick: { type: "choice" } } } } };
    expect(checkDefinition(definition, { schema })).toEqual([
      {
        severity: "error",
        kind: "invalid-field",
        path: ["steps", "a", "fields", "pick"],
        message: 'Field "a.pick" is invalid: a choice needs options',
        step: "a",
        field: "pick",
      },
    ]);
  });

  it("warns about conditions that can never match", () => {
    const at = (op: string, value?: unknown) => ({
      start: "a",
      steps: { a: { fields: { n: { type: "number" } }, next: [{ to: "b", when: [{ step: "a", field: "n", op, value }] }, { to: "b" }] }, b: {} },
    }) as FlowDefinition<FieldDef>;

    const warnings = (op: string, value?: unknown) =>
      checkDefinition(at(op, value)).map(({ severity, kind, path }) => ({ severity, kind, path: path.at(-1) }));

    expect(warnings("in", [1])).toEqual([{ severity: "warning", kind: "unknown-operator", path: "op" }]);
    expect(warnings("equals")).toEqual([{ severity: "warning", kind: "invalid-value", path: "value" }]);
    expect(warnings("greaterThan", "ten")).toEqual([{ severity: "warning", kind: "invalid-value", path: "value" }]);
    expect(warnings("lessThan", "")).toEqual([{ severity: "warning", kind: "invalid-value", path: "value" }]);
    expect(warnings("greaterThan", "12,5")).toEqual([{ severity: "warning", kind: "invalid-value", path: "value" }]);
    expect(warnings("greaterThan", "10")).toEqual([]);
    expect(warnings("greaterThan", 10)).toEqual([]);
    expect(warnings("isEmpty")).toEqual([]);
  });

  it("includes the flow analysis, pointing at the offending transition", () => {
    const definition: FlowDefinition<FieldDef> = {
      start: "a",
      steps: {
        a: {
          fields: { x: { type: "text" } },
          next: [{ to: "b" }, { to: "c", when: [{ step: "a", field: "x", op: "isEmpty" }] }, { to: "d" }],
        },
        b: { fields: { y: { type: "text" } }, next: [{ to: "end", when: [{ step: "b", field: "y", op: "isEmpty" }] }] },
        c: { next: "c" },
        d: {},
        end: {},
        orphan: {},
      },
    };

    expect(checkDefinition(definition).map(({ kind, path }) => ({ kind, path }))).toEqual([
      { kind: "dead-transition", path: ["steps", "a", "next", 1] },
      { kind: "dead-transition", path: ["steps", "a", "next", 2] },
      { kind: "no-fallback", path: ["steps", "b", "next"] },
      { kind: "cannot-finish", path: ["steps", "c"] },
      { kind: "unreachable", path: ["steps", "orphan"] },
    ]);
  });

  it("skips the analysis when the graph itself is broken", () => {
    const issues = checkDefinition({ start: "a", steps: { a: { next: "nope" }, orphan: {} } });
    expect(issues.map((i) => i.kind)).toEqual(["unknown-target"]);
  });
});

describe("fromDefinition", () => {
  it("throws on errors but compiles despite warnings", () => {
    expect(() => fromDefinition({ ...valid, start: "nope" }, { schema })).toThrow(FlowDefinitionError);
    expect(() => fromDefinition({ start: "a", steps: { a: { next: "a" }, orphan: {} } }, { schema })).not.toThrow();
  });

  it("lets errors from the schema mapper through unchanged", () => {
    const definition: FlowDefinition<FieldDef> = { start: "a", steps: { a: { fields: { pick: { type: "choice" } } } } };
    expect(() => fromDefinition(definition, { schema })).toThrow("a choice needs options");
  });
});

describe("definitionJsonSchema", () => {
  const validate = new Ajv2020({ strict: false }).compile(definitionJsonSchema(fieldJsonSchema));

  it("accepts a sound definition", () => {
    expect(validate(valid)).toBe(true);
  });

  it("accepts end steps and transition ids", () => {
    expect(validate({ start: "a", steps: { a: { next: [{ id: "r1", to: "b" }] }, b: { end: true } } })).toBe(true);
  });

  it("rejects malformed shapes", () => {
    expect(validate({ start: "a", steps: { a: { next: 42 } } })).toBe(false);
    expect(validate({ start: "a", steps: { a: { fields: { f: { type: "slider" } } } } })).toBe(false);
    expect(validate({ start: "a", steps: { a: { next: [{ to: "a", when: [{ step: "a", field: "f", op: "in" }] }] } } })).toBe(
      false,
    );
    expect(validate({ start: "a", steps: {}, extra: true })).toBe(false);
  });
});

describe("checkDefinition on conditions", () => {
  const kinds = (definition: FlowDefinition<FieldDef>) =>
    checkDefinition(definition, { schema }).map(({ kind, path, message }) => ({ kind, path, message }));

  it("warns about answers from steps that can't have been answered yet", () => {
    const definition: FlowDefinition<FieldDef> = {
      start: "a",
      steps: {
        a: { next: [{ to: "b", when: [{ step: "b", field: "x", op: "equals", value: "yes" }] }, { to: "b" }] },
        b: {
          fields: { x: { type: "text" } },
          visibleWhen: [{ step: "b", field: "x", op: "isEmpty" }],
          next: "done",
        },
        done: {},
      },
    };

    expect(kinds(definition)).toEqual([
      {
        kind: "never-answered",
        path: ["steps", "a", "next", 0, "when", 0],
        message: 'Step "b" is never answered before step "a", so "b.x" is always missing and equals never matches',
      },
      {
        kind: "never-answered",
        path: ["steps", "b", "visibleWhen", 0],
        message: 'Step "b" is never answered before step "b", so "b.x" is always missing and isEmpty always matches',
      },
    ]);
  });

  it("warns when a branch skips the step and the operator matches a missing answer", () => {
    const at = (op: "notEquals" | "equals"): FlowDefinition<FieldDef> => ({
      start: "kind",
      steps: {
        kind: {
          fields: { kind: { type: "choice", options: ["person", "company"] } },
          next: [{ to: "company", when: [{ step: "kind", field: "kind", op: "equals", value: "company" }] }, { to: "person" }],
        },
        company: { fields: { type: { type: "choice", options: ["ngo", "ltd"] } }, next: "summary" },
        person: { next: "summary" },
        summary: { next: [{ to: "done", when: [{ step: "company", field: "type", op, value: "ngo" }] }, { to: "done" }] },
        done: {},
      },
    });

    expect(kinds(at("notEquals"))).toEqual([
      {
        kind: "maybe-unanswered",
        path: ["steps", "summary", "next", 0, "when", 0],
        message: 'Some routes reach step "summary" without passing step "company", and notEquals matches a missing answer',
      },
    ]);
    expect(kinds(at("equals"))).toEqual([]);
  });

  it("treats skipped steps and hidden fields as possibly missing", () => {
    const definition: FlowDefinition<FieldDef> = {
      start: "a",
      steps: {
        a: {
          fields: { x: { type: "text" }, y: { type: "text" } },
          fieldsVisibleWhen: { y: [{ step: "a", field: "x", op: "isEmpty" }] },
          next: [{ to: "b", when: [{ step: "a", field: "y", op: "isEmpty" }] }, { to: "b" }],
        },
        b: { fields: { z: { type: "text" } }, visibleWhen: [{ step: "a", field: "x", op: "isNotEmpty" }], next: "c" },
        c: { next: [{ to: "done", when: [{ step: "b", field: "z", op: "isEmpty" }] }, { to: "done" }] },
        done: {},
      },
    };

    expect(kinds(definition)).toEqual([
      {
        kind: "maybe-unanswered",
        path: ["steps", "a", "next", 0, "when", 0],
        message: '"a.y" can be hidden, and isEmpty matches a missing answer',
      },
      {
        kind: "maybe-unanswered",
        path: ["steps", "c", "next", 0, "when", 0],
        message: 'Step "b" is skipped when its visibleWhen doesn\'t hold, and isEmpty matches a missing answer',
      },
    ]);
  });

  it("checks comparison values against the field's schema", () => {
    const at = (op: "equals" | "notEquals", field: "kind" | "size", value: unknown): FlowDefinition<FieldDef> => ({
      ...valid,
      steps: {
        ...valid.steps,
        customer: { ...valid.steps.customer!, next: [{ to: "vat", when: [{ step: "customer", field, op, value }] }, { to: "done" }] },
      },
    });

    expect(kinds(at("equals", "kind", "compnay"))).toEqual([
      {
        kind: "impossible-value",
        path: ["steps", "customer", "next", 0, "when", 0, "value"],
        message: '"compnay" is never an answer to "customer.kind", so equals never matches',
      },
    ]);
    expect(kinds(at("notEquals", "kind", "compnay")).map((i) => i.message)).toEqual([
      '"compnay" is never an answer to "customer.kind", so notEquals always matches',
    ]);
    expect(kinds(at("equals", "size", "five")).map((i) => i.kind)).toEqual(["impossible-value"]);
    expect(kinds(at("equals", "size", "5"))).toEqual([]);
    expect(kinds(at("equals", "size", 5))).toEqual([]);
    expect(checkDefinition(at("equals", "kind", "compnay"))).toEqual([]);
  });
});

describe("checkDefinition with end steps", () => {
  const definition = (extra: Partial<Record<"a" | "b" | "c", object>> = {}): FlowDefinition<FieldDef> => ({
    start: "a",
    steps: {
      a: {
        fields: { x: { type: "text" } },
        next: [{ to: "b", when: [{ step: "a", field: "x", op: "isEmpty" }] }, { to: "c" }],
        ...extra.a,
      },
      b: { ...extra.b },
      c: { end: true, ...extra.c },
    },
  });

  it("reports a step without transitions as a dead end once any step declares end", () => {
    expect(checkDefinition(definition()).map(({ kind, path, step }) => ({ kind, path, step }))).toEqual([
      { kind: "dead-end", path: ["steps", "b"], step: "b" },
    ]);
  });

  it("counts only end steps as finishes", () => {
    const issues = checkDefinition(definition({ a: { next: "b" } }));
    expect(issues.map(({ kind, step }) => ({ kind, step }))).toEqual([
      { kind: "cannot-finish", step: "a" },
      { kind: "dead-end", step: "b" },
      { kind: "unreachable", step: "c" },
    ]);
  });

  it("keeps treating every step without transitions as an end when no step declares it", () => {
    expect(checkDefinition(definition({ c: { end: undefined } }))).toEqual([]);
  });

  it("rejects an end step that has transitions", () => {
    const broken = definition({ c: { next: "b" } });
    expect(checkDefinition(broken)).toContainEqual(
      expect.objectContaining({ severity: "error", kind: "end-with-next", path: ["steps", "c", "end"], step: "c" }),
    );
    expect(() => fromDefinition(broken, { schema })).toThrow(FlowDefinitionError);
  });
});

describe("checkDefinition issue details", () => {
  it("says which step, transition, field and condition an issue is about", () => {
    const definition: FlowDefinition<FieldDef> = {
      start: "a",
      steps: {
        a: {
          fields: { x: { type: "choice", options: ["yes", "no"] }, y: { type: "text" } },
          fieldsVisibleWhen: { y: [{ step: "b", field: "z", op: "isEmpty" }] },
          next: [
            { id: "rule-1", to: "b", when: [{ step: "a", field: "x", op: "equals", value: "maybe" }] },
            { to: "b" },
            { id: "rule-3", to: "b" },
          ],
        },
        b: { fields: { z: { type: "text" } } },
      },
    };

    const details = checkDefinition(definition, { schema }).map(({ severity, path, message, ...rest }) => rest);
    expect(details).toEqual([
      { kind: "dead-transition", step: "a", transition: { index: 2, to: "b", id: "rule-3" } },
      {
        kind: "impossible-value",
        step: "a",
        transition: { index: 0, to: "b", id: "rule-1" },
        condition: { step: "a", field: "x", op: "equals", value: "maybe" },
        outcome: "never",
      },
      {
        kind: "never-answered",
        step: "a",
        field: "y",
        condition: { step: "b", field: "z", op: "isEmpty" },
        outcome: "always",
      },
    ]);
  });

  it("names the transition of an unknown target", () => {
    const issues = checkDefinition({ start: "a", steps: { a: { next: "nope" } } });
    expect(issues).toEqual([expect.objectContaining({ step: "a", transition: { index: 0, to: "nope" } })]);
  });
});
