import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  advanceSync,
  analyze,
  defineFlow,
  FlowDefinitionError,
  FlowStuckError,
  nextSync,
  setInputs,
  start,
  terminals,
} from "../src/index.js";

const flow = defineFlow({
  start: "ask",
  steps: {
    ask: {
      fields: { pick: z.enum(["receipt", "forgotten", "hidden"]) },
      next: [
        { to: "forgotten", when: (v) => v.pick === "forgotten" },
        { to: "hidden", when: (v) => v.pick === "hidden" },
        { to: "receipt" },
      ],
    },
    forgotten: {},
    hidden: { visibleWhen: () => false },
    receipt: { end: true },
  },
});

const submit = (pick: string) => nextSync(flow, setInputs(flow, start(flow), { pick } as never));

describe("end steps", () => {
  it("finishes on a step that declares end", () => {
    const entered = submit("receipt");
    expect(entered.state).toMatchObject({ status: "active", current: "receipt" });
    expect(nextSync(flow, entered.state).state.status).toBe("complete");
  });

  it("gets stuck on a step without transitions that doesn't declare end", () => {
    const entered = submit("forgotten");
    expect(entered.state.current).toBe("forgotten");
    expect(() => nextSync(flow, entered.state)).toThrow(FlowStuckError);
    expect(() => submit("hidden")).toThrow(FlowStuckError);
    expect(() => advanceSync(flow, { from: "forgotten", answers: {} })).toThrow(FlowStuckError);
  });

  it("only counts end steps as terminals in the analysis", () => {
    expect(terminals(flow)).toEqual(["receipt"]);
    expect(analyze(flow)).toEqual([
      { kind: "dead-end", step: "forgotten" },
      { kind: "dead-end", step: "hidden" },
    ]);
  });

  it("rejects an end step with transitions", () => {
    expect(() => defineFlow({ start: "a", steps: { a: { end: true, next: "b" }, b: {} } })).toThrow(FlowDefinitionError);
  });
});
