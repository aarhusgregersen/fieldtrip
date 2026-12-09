import { checkDefinition, type ConditionDefinition } from "@fieldtripjs/core";
import { describe, expect, it } from "vitest";
import type { Definition } from "../src/playground/definition";
import {
  conditionLabel,
  graphOf,
  issueHighlight,
  issuesAbout,
  routeHighlight,
  severityByStep,
  stepHighlight,
} from "../src/playground/graph";

const definition: Definition = {
  start: "customer",
  steps: {
    customer: {
      fields: { kind: { kind: "choice", options: ["person", "company"] } },
      next: [
        { to: "vat", when: [{ step: "customer", field: "kind", op: "equals", value: "company" }] },
        { to: "done", when: [{ step: "vat", field: "cvr", op: "isNotEmpty" }] },
        { to: "done" },
      ],
    },
    vat: { visibleWhen: [{ step: "customer", field: "kind", op: "equals", value: "compnay" }], fields: { cvr: { kind: "text" } }, next: "done" },
    orphan: { next: "ghost" },
    done: {},
  },
};

const sorted = (set: ReadonlySet<string>) => [...set].sort();

describe("graphOf", () => {
  const graph = graphOf(definition);

  it("marks the start, terminal, hideable and missing steps", () => {
    expect(graph.nodes).toEqual([
      { id: "customer", fields: ["kind"], start: true, terminal: false, hideable: false, missing: false },
      { id: "vat", fields: ["cvr"], start: false, terminal: false, hideable: true, missing: false },
      { id: "orphan", fields: [], start: false, terminal: false, hideable: false, missing: false },
      { id: "done", fields: [], start: false, terminal: true, hideable: false, missing: false },
      { id: "ghost", fields: [], start: false, terminal: false, hideable: false, missing: true },
    ]);
  });

  it("labels conditional transitions and the fallback next to them", () => {
    expect(graph.edges).toEqual([
      { id: "customer#0", from: "customer", to: "vat", label: "kind = company", otherwise: false },
      { id: "customer#1", from: "customer", to: "done", label: "vat.cvr not empty", otherwise: false },
      { id: "customer#2", from: "customer", to: "done", label: undefined, otherwise: true },
      { id: "vat#0", from: "vat", to: "done", label: undefined, otherwise: false },
      { id: "orphan#0", from: "orphan", to: "ghost", label: undefined, otherwise: false },
    ]);
  });
});

describe("end steps", () => {
  it("counts only end steps as finishing once a flow declares one", () => {
    const graph = graphOf({ start: "a", steps: { a: { next: [{ to: "b" }, { to: "c" }] }, b: {}, c: { end: true } } });
    expect(graph.nodes.map((n) => [n.id, n.terminal])).toEqual([
      ["a", false],
      ["b", false],
      ["c", true],
    ]);
  });
});

describe("conditionLabel", () => {
  const label = (c: Omit<ConditionDefinition, "step">, from = "s") => conditionLabel({ step: "s", ...c }, from);

  it.each([
    [{ field: "age", op: "greaterThan", value: "18" }, "age > 18"],
    [{ field: "age", op: "lessThan", value: 18 }, "age < 18"],
    [{ field: "kind", op: "notEquals", value: "ngo" }, "kind ≠ ngo"],
    [{ field: "tags", op: "contains", value: "vip" }, "tags contains vip"],
    [{ field: "consent", op: "isChecked" }, "consent checked"],
    [{ field: "consent", op: "isNotChecked" }, "consent not checked"],
    [{ field: "name", op: "isEmpty" }, "name empty"],
    [{ field: "name", op: "equals", value: "" }, 'name = ""'],
    [{ field: "name", op: "equals", value: " padded " }, 'name = " padded "'],
    [{ field: "flag", op: "equals", value: true }, "flag = true"],
    [{ field: "tags", op: "equals", value: ["a", "b"] }, 'tags = ["a","b"]'],
    [{ field: "x", op: "equals" }, "x = ?"],
    [{ field: "x", op: "matches" as "equals", value: "y" }, "x matches y"],
    [{ field: "x", op: "constructor" as "equals", value: "y" }, "x constructor y"],
    [{ field: "x", op: "toString" as "equals" }, "x toString ?"],
    [{ field: "note", op: "equals", value: "a very long value that keeps going" }, "note = a very long value that …"],
  ] as const)("%j reads as %s", (condition, expected) => {
    expect(label(condition)).toBe(expected);
  });

  it("names the step when the condition reads another step", () => {
    expect(label({ field: "kind", op: "equals", value: "company" }, "other")).toBe("s.kind = company");
  });

  it("puts each condition of a transition on its own line", () => {
    const graph = graphOf({
      start: "a",
      steps: {
        a: {
          fields: { x: { kind: "boolean" }, y: { kind: "number" } },
          next: [{ to: "b", when: [{ step: "a", field: "x", op: "isChecked" }, { step: "a", field: "y", op: "greaterThan", value: 2 }] }],
        },
        b: {},
      },
    });
    expect(graph.edges[0]?.label).toBe("x checked\nand y > 2");
  });
});

describe("highlights", () => {
  const graph = graphOf(definition);
  const issues = checkDefinition(definition);
  const routable: Definition = { ...definition, steps: { ...definition.steps, orphan: { next: "done" } } };
  const routableIssues = checkDefinition(routable);
  const issue = (kind: string) => {
    const found = [...issues, ...routableIssues].find((i) => i.kind === kind);
    if (!found) throw new Error(`no ${kind}`);
    return found;
  };

  it("highlights the transition an issue is about", () => {
    const highlight = issueHighlight(issue("never-answered"), routable, graphOf(routable));
    expect(sorted(highlight.steps)).toEqual(["customer", "vat"]);
    expect(sorted(highlight.edges)).toEqual(["customer#1"]);
  });

  it("highlights the step a visibility rule reads", () => {
    const highlight = issueHighlight(issue("impossible-value"), routable, graphOf(routable));
    expect(sorted(highlight.steps)).toEqual(["customer", "vat"]);
    expect(highlight.edges.size).toBe(0);
  });

  it("highlights a missing target with the transition to it", () => {
    const highlight = issueHighlight(issue("unknown-target"), definition, graph);
    expect(sorted(highlight.steps)).toEqual(["ghost", "orphan"]);
    expect(sorted(highlight.edges)).toEqual(["orphan#0"]);
  });

  it("highlights nothing for an issue outside the steps", () => {
    const highlight = issueHighlight({ severity: "error", kind: "unknown-start", path: ["start"], message: "" }, definition, graph);
    expect(highlight.steps.size + highlight.edges.size).toBe(0);
  });

  it("highlights every transition along a route", () => {
    const highlight = routeHighlight(["customer", "vat", "done"], graph);
    expect(sorted(highlight.steps)).toEqual(["customer", "done", "vat"]);
    expect(sorted(highlight.edges)).toEqual(["customer#0", "vat#0"]);
  });

  it("highlights a step with its transitions in and out", () => {
    expect(sorted(stepHighlight("vat", graph).edges)).toEqual(["customer#0", "vat#0"]);
  });

  it("finds the issues about a step", () => {
    expect(issuesAbout("orphan", issues, definition, graph).map((i) => issues[i]?.kind)).toEqual(["unknown-target"]);
  });

  it("colours a step by its worst issue", () => {
    const severities = severityByStep([
      { severity: "warning", kind: "no-fallback", path: ["steps", "a", "next"], message: "" },
      { severity: "error", kind: "unknown-field", path: ["steps", "a", "next", 0, "when", 0, "field"], message: "" },
      { severity: "warning", kind: "unreachable", path: ["steps", "a"], message: "" },
      { severity: "warning", kind: "unreachable", path: ["steps", "b"], message: "" },
    ]);
    expect(Object.fromEntries(severities)).toEqual({ a: "error", b: "warning" });
  });
});
