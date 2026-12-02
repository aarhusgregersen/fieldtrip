import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import {
  advance,
  advanceSync,
  conditional,
  defineFlow,
  FlowAsyncError,
  FlowStateError,
  next,
  pathInputs,
  setInputs,
  start,
  stepAnswers,
} from "../src/index.js";
import { onboarding } from "./onboarding.js";

describe("advance", () => {
  it("decides where a step leads from stored answers, like next would", async () => {
    const answers = { company: { name: "Acme", employees: "3" }, useCase: { useCase: "ecommerce" as const } };

    expect(await advance(onboarding, { from: "useCase", answers })).toEqual({
      ok: true,
      step: "shopify",
      status: "active",
      values: { company: { name: "Acme", employees: 3 }, useCase: { useCase: "ecommerce" } },
    });
    expect(advanceSync(onboarding, { from: "company", answers: { company: { name: "Acme", employees: 300 } } })).toMatchObject({
      ok: true,
      step: "sales",
    });
  });

  it("reports when the end is reached", () => {
    const outcome = advanceSync(onboarding, { from: "sales", answers: { sales: { phone: "12345678" } } });
    expect(outcome).toMatchObject({ ok: true, step: "done", status: "active" });
  });

  it("returns the issues of the step it advances from", () => {
    const outcome = advanceSync(onboarding, { from: "company", answers: { company: { name: "", employees: 3 } } });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(Object.keys(outcome.issues)).toEqual(["name"]);
  });

  it("needs no route: unanswered optional steps and cycles don't matter", () => {
    const flow = defineFlow({
      start: "a",
      steps: {
        a: { fields: { x: z.number() }, next: "b" },
        b: { fields: { y: z.string() }, next: [{ to: "a", when: (v) => v.y === "again" }, { to: "end", when: (_, all) => all.c?.z === true }, { to: "c" }] },
        c: { fields: { z: z.boolean() }, next: "a" },
        end: {},
      },
    });

    expect(advanceSync(flow, { from: "b", answers: { b: { y: "again" } } })).toMatchObject({ step: "a" });
    expect(advanceSync(flow, { from: "b", answers: { b: { y: "done" }, c: { z: true } } })).toMatchObject({ step: "end" });
  });

  it("applies visibility to other answered steps, whatever order they come in", () => {
    const flow = defineFlow({
      start: "billing",
      steps: {
        billing: {
          fields: { vat: conditional(z.string()) },
          fieldsVisibleWhen: { vat: (_, all) => all.details?.isCompany === true },
          next: "details",
        },
        details: { fields: { isCompany: z.boolean() }, next: "confirm" },
        confirm: { fields: { ok: z.boolean() }, next: [{ to: "invoice", when: (_, all) => all.billing?.vat !== undefined }, { to: "done" }] },
        invoice: {},
        done: {},
      },
    });
    const answers = (isCompany: boolean) => ({ billing: { vat: "DK1" }, details: { isCompany }, confirm: { ok: true } });

    expect(advanceSync(flow, { from: "confirm", answers: answers(true) })).toMatchObject({ step: "invoice" });
    expect(advanceSync(flow, { from: "confirm", answers: answers(false) })).toMatchObject({
      step: "done",
      values: { billing: {}, details: { isCompany: false }, confirm: { ok: true } },
    });
  });

  it("validates async fields that are visible", async () => {
    const code = z.string().refine(async (v) => v === "ok", "Wrong code");
    const flow = defineFlow({
      start: "a",
      steps: {
        a: { fields: { show: z.boolean(), code: conditional(code) }, fieldsVisibleWhen: { code: (v) => v.show === true }, next: "b" },
        b: {},
      },
    });

    expect(await advance(flow, { from: "a", answers: { a: { show: false, code: "nope" } } })).toMatchObject({ step: "b" });
    expect(await advance(flow, { from: "a", answers: { a: { show: true, code: "nope" } } })).toEqual({
      ok: false,
      issues: { code: ["Wrong code"] },
    });
    expect(() => advanceSync(flow, { from: "a", answers: { a: { show: true, code: "ok" } } })).toThrow(FlowAsyncError);
  });

  it("rejects unknown steps", () => {
    expect(() => advanceSync(onboarding, { from: "nope" as never, answers: {} })).toThrow(FlowStateError);
    expect(() => advanceSync(onboarding, { from: "company", answers: { nope: {} } as never })).toThrow(FlowStateError);
  });
});

const lead = defineFlow({
  start: "details",
  steps: {
    details: {
      fields: { name: z.string(), isCompany: z.boolean(), company: conditional(z.string()) },
      fieldsVisibleWhen: { company: (v) => v.isCompany === true },
      next: "contact",
    },
    contact: {
      fields: { email: z.email(), vat: conditional(z.string()) },
      fieldsVisibleWhen: { vat: (_, all) => all.details?.isCompany === true },
      next: "done",
    },
    done: {},
  },
});

describe("stepAnswers", () => {
  it("returns visible inputs to save and hidden fields still holding a value to clear", () => {
    let state = setInputs(lead, start(lead), { name: "Kim", isCompany: true, company: "Acme" });
    expect(stepAnswers(lead, state)).toEqual({ set: { name: "Kim", isCompany: true, company: "Acme" }, cleared: [] });

    state = setInputs(lead, state, { isCompany: false });
    expect(stepAnswers(lead, state)).toEqual({ set: { name: "Kim", isCompany: false }, cleared: ["company"] });
    expectTypeOf(stepAnswers(lead, state, "details").cleared).toEqualTypeOf<readonly ("name" | "isCompany" | "company")[]>();
  });

  it("judges another step's visibility by the answers before it", async () => {
    let state = setInputs(lead, start(lead), { name: "Kim", isCompany: false });
    state = setInputs(lead, state, { email: "kim@example.com", vat: "DK1" }, "contact");
    state = (await next(lead, state)).state;

    expect(stepAnswers(lead, state, "contact")).toEqual({ set: { email: "kim@example.com" }, cleared: ["vat"] });
    expect(pathInputs(lead, state)).toEqual({
      details: { name: "Kim", isCompany: false },
      contact: { email: "kim@example.com" },
    });
  });
});
