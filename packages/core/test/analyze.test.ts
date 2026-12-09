import { describe, expect, it } from "vitest";
import { z } from "zod";
import { analyze, defineFlow, FlowDefinitionError, paths } from "../src/index.js";
import { onboarding } from "./onboarding.js";

describe("analyze", () => {
  it("enumerates every path through the flow", () => {
    expect(paths(onboarding)).toEqual([
      ["company", "sales", "done"],
      ["company", "useCase", "shopify", "invite", "done"],
      ["company", "useCase", "invite", "done"],
    ]);
  });

  it("leaves out routes into dead ends once a flow marks its end steps", () => {
    const flow = defineFlow({
      start: "a",
      steps: {
        a: { next: [{ to: "forgotten", when: () => false }, { to: "done" }] },
        forgotten: {},
        done: { end: true },
      },
    });
    expect(paths(flow)).toEqual([["a", "done"]]);
  });

  it("stays fast when no route can finish", () => {
    const names = Array.from({ length: 30 }, (_, i) => `s${i}`);
    const steps = Object.fromEntries(
      names.map((name) => [name, { next: names.filter((n) => n !== name).map((to) => ({ to, when: () => true })) }]),
    );
    const flow = defineFlow({ start: "s0", steps } as never);
    const started = performance.now();
    expect(paths(flow)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("only explores branches that can still reach an end", () => {
    const names = Array.from({ length: 30 }, (_, i) => `s${i}`);
    const steps: Record<string, unknown> = Object.fromEntries(
      names.map((name) => [name, { next: names.filter((n) => n !== name).map((to) => ({ to, when: () => true })) }]),
    );
    steps.s0 = { next: [{ to: "done", when: () => true }, ...names.slice(1).map((to) => ({ to, when: () => true }))] };
    steps.done = {};
    const flow = defineFlow({ start: "s0", steps } as never);
    const started = performance.now();
    expect(paths(flow)).toEqual([["s0", "done"]]);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("finds nothing wrong with a well-formed flow", () => {
    expect(analyze(onboarding)).toEqual([]);
  });

  it("flags definition smells", () => {
    const flow = defineFlow({
      start: "a",
      steps: {
        a: {
          fields: { n: z.number() },
          next: [{ to: "b", when: (v) => v.n > 1 }],
        },
        b: { next: [{ to: "c" }, { to: "end" }] },
        c: { next: "c" },
        end: {},
        orphan: { next: "end" },
      },
    });

    expect(analyze(flow)).toEqual([
      { kind: "no-fallback", step: "a" },
      { kind: "dead-transition", step: "b", to: "end" },
      { kind: "cannot-finish", step: "c" },
      { kind: "unreachable", step: "orphan" },
    ]);
  });

  it("rejects transitions to unknown steps at runtime too", () => {
    const untyped = { start: "a", steps: { a: { next: "ghost" } } } as never;
    expect(() => defineFlow(untyped)).toThrow(FlowDefinitionError);
  });
});
