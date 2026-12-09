import { describe, expect, it } from "vitest";
import { evaluate, pathLimit, shapeErrorOf } from "../src/playground/definition";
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
    expect(value.paths).toEqual([
      ["a", "b", "c"],
      ["a", "c"],
    ]);
  });

  it("has no paths while a transition points nowhere", () => {
    const value = evaluated({ start: "a", steps: { a: { next: "nowhere" } } });
    expect(value.paths).toBeUndefined();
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
    expect(value.paths).toHaveLength(pathLimit);
    expect(value.morePaths).toBe(true);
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
    expect(byId("insurance").paths?.length).toBeGreaterThan(10);
  });

  it("shows every kind of problem in the problem preset", () => {
    expect(new Set(byId("support").issues.map((i) => i.kind))).toEqual(
      new Set(["unknown-field", "unreachable", "no-fallback", "cannot-finish", "never-answered", "impossible-value"]),
    );
  });
});
