import { describe, expect, it } from "vitest";
import { fromDefinition, paths } from "@fieldtripjs/core";
import { type Definition, evaluate, pathLimit, routesOf, shapeErrorOf } from "../src/playground/definition";
import { presets, presetText } from "../src/playground/presets";

const evaluated = (definition: unknown) => {
  const result = evaluate(JSON.stringify(definition));
  if (!result.ok) throw new Error(result.message);
  return result.value;
};

describe("evaluate", () => {
  it("reports invalid JSON instead of throwing", () => {
    const result = evaluate('{ "start": ');
    expect(result.ok).toBe(false);
  });

  it.each([
    [[], "A definition is an object"],
    [{ steps: {} }, '"start" must be'],
    [{ start: "a", steps: [] }, '"steps" must be'],
    [{ start: "a", steps: { a: 1 } }, "steps.a must be an object"],
    [{ start: "a", steps: { a: { fields: { x: "text" } } } }, "steps.a.fields.x must be an object"],
    [{ start: "a", steps: { a: { next: 3 } } }, "steps.a.next must be"],
    [{ start: "a", steps: { a: { next: [{ when: [] }] } } }, "steps.a.next[0] must be"],
    [{ start: "a", steps: { a: { next: [{ to: "a", when: {} }] } } }, "steps.a.next[0].when must be a list"],
    [{ start: "a", steps: { a: { visibleWhen: [{ step: "a" }] } } }, "steps.a.visibleWhen[0] must be a condition"],
    [{ start: "a", steps: { a: { fieldsVisibleWhen: { x: [null] } } } }, "steps.a.fieldsVisibleWhen.x[0] must be"],
    [{ start: "a", steps: { a: { end: "yes" } } }, "steps.a.end must be true or false"],
  ])("explains a definition of the wrong shape: %j", (json, message) => {
    expect(shapeErrorOf(json)).toContain(message);
  });

  it("finds paths even while a field or condition is broken", () => {
    const value = evaluated({
      start: "a",
      steps: {
        a: { fields: { x: { kind: "choice" } }, next: [{ to: "b", when: [{ step: "a", field: "y", op: "equals", value: 1 }] }, { to: "c" }] },
        b: { next: "c" },
        c: {},
      },
    });
    expect(value.issues.map((i) => i.kind)).toEqual(["unknown-field", "invalid-field"]);
    expect(value.routes?.routes).toEqual([
      ["a", "b", "c"],
      ["a", "c"],
    ]);
  });

  it("has no paths while a transition points nowhere", () => {
    const value = evaluated({ start: "a", steps: { a: { next: "nowhere" } } });
    expect(value.routes).toBeUndefined();
    expect(value.issues.map((i) => i.kind)).toEqual(["unknown-target"]);
  });

  it("caps the number of paths", () => {
    const steps: Record<string, unknown> = { end: {} };
    for (let i = 0; i < 8; i++) {
      const next = i === 7 ? "end" : `s${i + 1}`;
      steps[`s${i}`] = { fields: { x: { kind: "boolean" } }, next: [{ to: next, when: [{ step: `s${i}`, field: "x", op: "isChecked" }] }, { to: `t${i}` }] };
      steps[`t${i}`] = { next };
    }
    const value = evaluated({ start: "s0", steps });
    expect(value.routes?.routes).toHaveLength(pathLimit);
    expect(value.routes?.more).toBe(true);
  });
});

describe("presets", () => {
  const byId = (id: string) => {
    const preset = presets.find((p) => p.id === id);
    if (!preset) throw new Error(id);
    return evaluated(preset.definition);
  };

  it("round-trip through their editor text", () => {
    for (const preset of presets) expect(JSON.parse(presetText(preset))).toEqual(preset.definition);
  });

  it("keeps the clean presets free of issues", () => {
    expect(byId("onboarding").issues).toEqual([]);
    expect(byId("insurance").issues).toEqual([]);
    expect(byId("insurance").routes?.routes.length).toBeGreaterThan(10);
  });

  it("shows every kind of problem in the problem preset", () => {
    expect(new Set(byId("support").issues.map((i) => i.kind))).toEqual(
      new Set(["unknown-field", "unreachable", "no-fallback", "cannot-finish", "never-answered", "impossible-value"]),
    );
  });
});

const structureOf = (definition: Definition): Definition => ({
  start: definition.start,
  steps: Object.fromEntries(
    Object.entries(definition.steps).map(([name, step]) => [
      name,
      { ...(step.next === undefined ? {} : { next: typeof step.next === "string" ? step.next : step.next.map((t) => ({ to: t.to })) }), ...(step.end ? { end: true } : {}) },
    ]),
  ),
});

describe("routesOf", () => {
  const complete = (size: number, end: boolean): Definition => {
    const names = Array.from({ length: size }, (_, i) => `s${i}`);
    const targets = (name: string) => [...names.filter((n) => n !== name), ...(end ? ["done"] : [])].map((to) => ({ to }));
    return { start: "s0", steps: { ...Object.fromEntries(names.map((name) => [name, { next: targets(name) }])), done: {} } };
  };

  it.each([
    ...presets.map((p) => [p.id, p.definition] as const),
    ["complete graph that can finish", complete(5, true)],
    ["dead end without end: true", { start: "a", steps: { a: { next: ["b", "c"].map((to) => ({ to })) }, b: {}, c: { end: true } } }],
  ] as const)("lists the same routes as core's paths for %s", (_, definition) => {
    const flow = fromDefinition(structureOf(definition as Definition));
    expect(routesOf(definition as Definition, 1000)).toEqual({ routes: paths(flow), more: false });
  });

  it("stops at the limit like core's paths", () => {
    const definition = complete(6, true);
    const routes = routesOf(definition, 7);
    expect(routes.routes).toEqual(paths(fromDefinition(definition), { limit: 7 }));
    expect(routes.more).toBe(true);
  });

  it("stays fast when no route can finish", () => {
    const started = performance.now();
    expect(routesOf(complete(30, false), pathLimit)).toEqual({ routes: [], more: false });
    expect(evaluated(complete(30, false)).routes).toEqual({ routes: [], more: false });
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("leaves out routes into dead ends once the flow marks its end steps", () => {
    const definition: Definition = { start: "a", steps: { a: { next: [{ to: "b" }, { to: "c" }] }, b: {}, c: { end: true } } };
    expect(routesOf(definition, pathLimit).routes).toEqual([["a", "c"]]);
  });
});

describe("hostile step names", () => {
  it.each(["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"])("checks a flow with a step named %s", (name) => {
    const value = evaluate(`{ "start": ${JSON.stringify(name)}, "steps": { ${JSON.stringify(name)}: { "next": "innerText" }, "innerText": {} } }`);
    expect(value.ok && value.value.routes?.routes).toEqual([[name, "innerText"]]);
    expect(Object.prototype).not.toHaveProperty("innerText");
  });
});
