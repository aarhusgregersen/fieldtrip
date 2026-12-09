import { describe, expect, it } from "vitest";
import type { Definition } from "../src/playground/definition";
import { graphOf } from "../src/playground/graph";
import { arrowHead, type Box, edgePath, labelSize, layoutGraph, tryLayout } from "../src/playground/layout";
import { presets } from "../src/playground/presets";

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe("layoutGraph", () => {
  for (const preset of presets) {
    for (const direction of ["TB", "LR"] as const) {
      it(`places ${preset.id} (${direction}) without overlapping nodes or labels`, () => {
        const graph = graphOf(preset.definition);
        const layout = layoutGraph(graph, direction);
        const boxes = [
          ...layout.nodes.values(),
          ...[...layout.edges.values()].flatMap((e) => (e.label ? [{ ...e.label, x: e.label.x - e.label.width / 2, y: e.label.y - e.label.height / 2 }] : [])),
        ];
        expect(layout.nodes.size).toBe(graph.nodes.length);
        for (const [i, a] of boxes.entries()) {
          for (const b of boxes.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
        }
        for (const edge of graph.edges) expect(layout.edges.get(edge.id)?.points.length).toBeGreaterThanOrEqual(2);
      });
    }
  }

  it("lays out cycles, self-loops and parallel transitions", () => {
    const graph = graphOf({
      start: "a",
      steps: {
        a: {
          fields: { x: { kind: "boolean" } },
          next: [
            { to: "a", when: [{ step: "a", field: "x", op: "isChecked" }] },
            { to: "b", when: [{ step: "a", field: "x", op: "isNotChecked" }] },
            { to: "b" },
          ],
        },
        b: { next: "a" },
      },
    });
    const layout = layoutGraph(graph, "TB");
    expect([...layout.edges.keys()]).toEqual(["a#0", "a#1", "a#2", "b#0"]);
    for (const edge of layout.edges.values()) expect(edge.points.length).toBeGreaterThanOrEqual(2);
  });
});

describe("edgePath", () => {
  it("draws a straight line between two points", () => {
    expect(edgePath([{ x: 0, y: 0 }, { x: 10, y: 20 }])).toBe("M 0 0 L 10 20");
  });

  it("rounds the corner at each bend", () => {
    expect(edgePath([{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }])).toBe("M 0 0 L 0 5 Q 0 10 5 10 L 10 10");
  });

  it("draws nothing without points", () => {
    expect(edgePath([])).toBe("");
    expect(arrowHead([{ x: 1, y: 1 }])).toBe("");
  });
});

describe("arrowHead", () => {
  it("points along the last segment", () => {
    expect(arrowHead([{ x: 0, y: 0 }, { x: 0, y: 10 }], 10)).toBe("M 0 10 L 4.3 1 L -4.3 1 Z");
  });
});

describe("labelSize", () => {
  it("fits the longest line and every line", () => {
    const one = labelSize("kind = company");
    const two = labelSize("kind = company\nand age > 18");
    expect(two.width).toBe(one.width);
    expect(two.height).toBeGreaterThan(one.height);
  });
});

describe("hostile step names", () => {
  it.each(["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"])("lays out a step named %s", (name) => {
    const definition = JSON.parse(
      `{ "start": ${JSON.stringify(name)}, "steps": { ${JSON.stringify(name)}: { "next": "innerText" }, "innerText": {} } }`,
    );
    const layout = layoutGraph(graphOf(definition), "TB");
    expect([...layout.nodes.keys()]).toEqual([name, "innerText"]);
    expect(layout.edges.get(`${name}#0`)?.points.length).toBeGreaterThanOrEqual(2);
    expect(Object.prototype).not.toHaveProperty("innerText");
    expect(({} as Record<string, unknown>).width).toBeUndefined();
  });
});

describe("tryLayout", () => {
  it("reports a layout that fails instead of throwing", () => {
    const names = Array.from({ length: 2000 }, (_, i) => `s${i}`);
    const definition: Definition = {
      start: "s0",
      steps: Object.fromEntries(names.map((name, i) => [name, { next: names.slice(i + 1, i + 2).map((to) => ({ to })) }])),
    };
    const result = tryLayout(graphOf(definition), "TB");
    if (result.ok) expect(result.layout.nodes.size).toBe(2000);
    else expect(result.message).not.toBe("");
  });

  it("returns the layout when it succeeds", () => {
    const result = tryLayout(graphOf({ start: "a", steps: { a: {} } }), "LR");
    expect(result.ok && result.layout.nodes.size).toBe(1);
  });
});
