import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  back,
  defineFlow,
  FlowAsyncError,
  FlowStateError,
  nextSync,
  path,
  restore,
  result,
  setInputs,
  start,
  startWith,
  startWithSync,
} from "../src/index.js";
import { onboarding } from "./onboarding.js";

const company = { name: "Acme", employees: 3 };

describe("startWith", () => {
  it("starts at the first step without answers", async () => {
    const state = await startWith(onboarding, { company, useCase: { useCase: "ecommerce" } });

    expect(state.status).toBe("active");
    expect(path(state)).toEqual(["company", "useCase", "shopify"]);
    expect(result(onboarding, state)).toEqual({ company, useCase: { useCase: "ecommerce" } });
    expect(startWithSync(onboarding, { company, useCase: { useCase: "ecommerce" } })).toEqual(state);
  });

  it("is a plain start without answers", () => {
    expect(startWithSync(onboarding, {})).toEqual(start(onboarding));
    expect(startWithSync(onboarding, { company: undefined } as never)).toEqual(start(onboarding));
  });

  it("keeps answers to steps after the one it stops at", () => {
    const state = startWithSync(onboarding, { company, shopify: { storeUrl: "https://acme.shop" } });
    expect(state.current).toBe("useCase");
    expect(result(onboarding, state)).toEqual({ company });

    const onward = nextSync(onboarding, setInputs(onboarding, state, { useCase: "ecommerce" })).state;
    expect(onward.current).toBe("shopify");
    expect(onward.inputs.shopify).toEqual({ storeUrl: "https://acme.shop" });
  });

  it("stops at an invalid answer and keeps it for the user to correct", () => {
    const state = startWithSync(onboarding, { company: { name: "Acme", employees: -1 }, invite: {} });

    expect(state.current).toBe("company");
    expect(state.inputs.company).toEqual({ name: "Acme", employees: -1 });
  });

  it("lets the user go back and change a known answer", () => {
    let state = back(onboarding, startWithSync(onboarding, { company }));
    expect(state.current).toBe("company");

    state = nextSync(onboarding, setInputs(onboarding, state, { employees: 300 })).state;
    expect(state.current).toBe("sales");
  });

  it("leaves submitting the last step that has fields to the user when everything is known", () => {
    const state = startWithSync(onboarding, { company, useCase: { useCase: "saas" }, invite: {} });

    expect(state.status).toBe("active");
    expect(path(state)).toEqual(["company", "useCase", "invite"]);
    expect(nextSync(onboarding, state).state.current).toBe("done");
  });

  it("passes steps without fields and hidden steps on the way", () => {
    const flow = defineFlow({
      start: "welcome",
      steps: {
        welcome: { next: "kind" },
        kind: { fields: { kind: z.enum(["person", "company"]) }, next: "vat" },
        vat: { visibleWhen: (all) => all.kind?.kind === "company", fields: { vat: z.string() }, next: "email" },
        email: { fields: { email: z.string() } },
      },
    });

    expect(path(startWithSync(flow, { kind: { kind: "person" } }))).toEqual(["welcome", "kind", "email"]);
    expect(startWithSync(flow, { kind: { kind: "company" } }).current).toBe("vat");
    expect(startWithSync(flow, {}).current).toBe("kind");
  });

  it("stops when the answers lead back to a step it already passed", () => {
    const cycle = defineFlow({
      start: "a",
      steps: {
        a: { fields: { x: z.number() }, next: "b" },
        b: { fields: { y: z.string() }, next: [{ to: "a", when: (v) => v.y === "again" }, { to: "end" }] },
        end: {},
      },
    });

    expect(path(startWithSync(cycle, { a: { x: 1 }, b: { y: "again" } }))).toEqual(["a", "b", "a"]);
  });

  it("returns a state that can be saved and restored", () => {
    const state = startWithSync(onboarding, { company });
    expect(restore(onboarding, JSON.stringify(state))).toEqual(state);
  });

  it("rejects answers for unknown steps and fields", async () => {
    const unknownStep: Record<string, Record<string, unknown>> = { compnay: {} };
    await expect(startWith(onboarding, unknownStep)).rejects.toThrow(FlowStateError);
    expect(() => startWithSync(onboarding, { company: { nmae: "Acme" } as never })).toThrow(FlowStateError);
  });

  it("supports async schemas, which the sync version rejects", async () => {
    const flow = defineFlow({
      start: "a",
      steps: { a: { fields: { x: z.string().refine(async () => true) }, next: "b" }, b: { fields: { y: z.string() } } },
    });

    expect((await startWith(flow, { a: { x: "1" } })).current).toBe("b");
    expect(() => startWithSync(flow, { a: { x: "1" } })).toThrow(FlowAsyncError);
  });
});
