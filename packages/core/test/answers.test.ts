import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import {
  advance,
  advanceSync,
  type Answers,
  conditional,
  defineFlow,
  type DroppedAnswer,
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
      dropped: [],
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

  describe("answers that don't parse", () => {
    const quote = defineFlow({
      start: "size",
      steps: {
        size: { fields: { area: z.number(), floors: z.number(), garage: z.boolean() }, next: "extras" },
        extras: {
          fields: { solar: z.boolean(), kw: z.number() },
          next: [
            { to: "large", when: (_, all) => (all.size?.area ?? 0) > 100 },
            { to: "garage", when: (_, all) => all.size?.garage === true },
            { to: "done" },
          ],
        },
        large: {},
        garage: {},
        done: {},
      },
    });
    // Stored answers come from browsers, imports and older versions, so they needn't match the input types.
    const stored = (answers: Record<string, Record<string, unknown>>) => answers as Answers<typeof quote>;

    it("keeps the other answers of an earlier step and counts the bad one as unanswered", () => {
      const outcome = advanceSync(quote, {
        from: "extras",
        answers: stored({ size: { area: 150, floors: "two", garage: true }, extras: { solar: true, kw: 5 } }),
      });
      expect(outcome).toEqual({
        ok: true,
        step: "large",
        status: "active",
        values: { size: { area: 150, garage: true }, extras: { solar: true, kw: 5 } },
        dropped: [{ step: "size", field: "floors", issues: [expect.any(String)] }],
      });
    });

    it("doesn't report fields of an earlier step that were never answered", () => {
      expect(advanceSync(quote, { from: "extras", answers: { size: { garage: true }, extras: { solar: true, kw: 5 } } })).toMatchObject({
        step: "garage",
        values: { size: { garage: true } },
        dropped: [],
      });
    });

    it("drops the fields an earlier step's validate rejects", () => {
      const flow = defineFlow({
        start: "a",
        steps: {
          a: {
            fields: { min: z.number(), max: z.number(), label: z.string() },
            validate: (v) => (v.max < v.min ? { max: ["Below min"] } : {}),
            next: "b",
          },
          b: { fields: { ok: z.boolean() }, next: [{ to: "labelled", when: (_, all) => all.a?.label === "x" }, { to: "done" }] },
          labelled: {},
          done: {},
        },
      });

      expect(advanceSync(flow, { from: "b", answers: { a: { min: 5, max: 1, label: "x" }, b: { ok: true } } })).toMatchObject({
        step: "labelled",
        values: { a: { min: 5, label: "x" } },
        dropped: [{ step: "a", field: "max", issues: ["Below min"] }],
      });
    });

    it("rejects them on the step it advances from by default", () => {
      const answers = stored({ size: { area: 150, floors: 2, garage: true }, extras: { solar: "on", kw: 5 } });
      expect(advanceSync(quote, { from: "extras", answers })).toEqual({ ok: false, issues: { solar: [expect.any(String)] } });
      expect(advanceSync(quote, { from: "extras", answers, invalid: "reject" })).toMatchObject({ ok: false });
    });

    it("counts them as unanswered on the step it advances from when asked to, and reports them", async () => {
      const answers = stored({ size: { area: "12,5", floors: 2, garage: "on" }, extras: { solar: "on", kw: 5 } });
      const expected = {
        ok: true,
        step: "done",
        status: "active",
        values: { size: { floors: 2 }, extras: { kw: 5 } },
        dropped: [
          { step: "size", field: "area", issues: [expect.any(String)] },
          { step: "size", field: "garage", issues: [expect.any(String)] },
          { step: "extras", field: "solar", issues: [expect.any(String)] },
        ],
      };

      expect(advanceSync(quote, { from: "extras", answers, invalid: "unanswered" })).toEqual(expected);
      expect(await advance(quote, { from: "extras", answers, invalid: "unanswered" })).toEqual(expected);
    });

    it("types what was dropped", () => {
      const outcome = advanceSync(quote, { from: "extras", answers: {}, invalid: "unanswered" });
      if (outcome.ok) expectTypeOf(outcome.dropped).toEqualTypeOf<readonly DroppedAnswer<typeof quote>[]>();
      expectTypeOf<DroppedAnswer<typeof quote>>().toEqualTypeOf<{
        readonly step: "size" | "extras" | "large" | "garage" | "done";
        readonly field: string;
        readonly issues: readonly string[];
      }>();
    });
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
