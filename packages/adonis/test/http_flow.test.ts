import type { HttpContext } from "@adonisjs/core/http";
import { start } from "@fieldtripjs/core";
import { describe, expect, it } from "vitest";
import { FlowStepException, FlowValidationException } from "../src/errors.js";
import { HttpFlow } from "../src/http_flow.js";
import { stores } from "../src/stores.js";
import { onboarding } from "./flows.js";

const ctx = {} as HttpContext;

async function open(factory = stores.memory()) {
  return { factory, flow: await HttpFlow.load(onboarding, "onboarding", factory(ctx)) };
}

describe("HttpFlow", () => {
  it("starts a flow that isn't stored yet", async () => {
    const { flow } = await open();
    expect(flow.current).toBe("company");
    expect(flow.status).toBe("active");
    expect(flow.path).toEqual(["company"]);
  });

  it("submits a step, moves on and stores the state", async () => {
    const { factory, flow } = await open();
    await flow.submit({ name: " Acme ", employees: "50", _csrf: "token" });
    expect(flow.current).toBe("enterprise");
    expect(flow.result()).toEqual({ company: { name: "Acme", employees: 50 } });
    expect(flow.state.inputs.company).toEqual({ name: " Acme ", employees: "50" });

    const reloaded = await HttpFlow.load(onboarding, "onboarding", factory(ctx));
    expect(reloaded.state).toEqual(flow.state);
  });

  it("throws E_VALIDATION_ERROR with messages and keeps the inputs", async () => {
    const { factory, flow } = await open();
    const error = await flow.submit({ name: "Acme", employees: "0" }).catch((e) => e);
    expect(error).toBeInstanceOf(FlowValidationException);
    expect(error.code).toBe("E_VALIDATION_ERROR");
    expect(error.status).toBe(422);
    expect(error.messages).toEqual([
      { field: "employees", message: "The employees field must be at least 1", rule: "fieldtrip", meta: { step: "company" } },
    ]);
    expect(flow.current).toBe("company");

    const reloaded = await HttpFlow.load(onboarding, "onboarding", factory(ctx));
    expect(reloaded.inputs).toEqual({ name: "Acme", employees: "0" });
  });

  it("trySubmit returns the issues instead", async () => {
    const { flow } = await open();
    expect(await flow.trySubmit({ name: "Acme" })).toEqual({
      ok: false,
      issues: { employees: ["The employees field must be defined"] },
    });
    expect(await flow.trySubmit({ name: "Acme", employees: "5" })).toEqual({ ok: true });
    expect(flow.current).toBe("useCase");
  });

  it("treats a field missing from a submitted form as cleared", async () => {
    const { flow } = await open();
    await flow.submit({ name: "Acme", employees: "5" });
    await flow.submit({ useCase: "team", newsletter: "on" });
    await flow.back();
    await flow.submit({ useCase: "team" });
    expect(flow.result().useCase).toEqual({ useCase: "team" });
  });

  it("goes back to the step a stale form was rendered for", async () => {
    const { flow } = await open();
    await flow.submit({ name: "Acme", employees: "50" });
    await flow.submit({ seats: "40" });
    await flow.submit({});
    expect(flow.isComplete).toBe(true);

    await flow.submit({ name: "Acme", employees: "5" }, { step: "company" });
    expect(flow.path).toEqual(["company", "useCase"]);
    // The abandoned branch's answers stay in inputs but not in the result.
    expect(flow.state.inputs.enterprise).toEqual({ seats: "40" });
    expect(flow.result()).toEqual({ company: { name: "Acme", employees: 5 } });
  });

  it("refuses a form for a step that isn't on the path", async () => {
    const { flow } = await open();
    await flow.submit({ name: "Acme", employees: "5" });
    const error = await flow.submit({ seats: "3" }, { step: "enterprise" }).catch((e) => e);
    expect(error).toBeInstanceOf(FlowStepException);
    expect(error.status).toBe(409);
    expect(flow.current).toBe("useCase");
  });

  it("set saves a draft without validating", async () => {
    const { flow } = await open();
    await flow.set({ name: "Acme", unknown: "x" });
    await flow.set({ employees: "abc" });
    expect(flow.inputs).toEqual({ name: "Acme", employees: "abc" });
    expect(flow.current).toBe("company");
  });

  it("goTo, reset and clear", async () => {
    const { factory, flow } = await open();
    await flow.submit({ name: "Acme", employees: "5" });
    await flow.submit({ useCase: "personal" });
    await flow.goTo("company");
    expect(flow.current).toBe("company");
    expect(flow.inputs).toEqual({ name: "Acme", employees: "5" });

    await flow.reset();
    expect(flow.state).toEqual(start(onboarding));

    await flow.submit({ name: "Acme", employees: "5" });
    await flow.clear();
    expect(factory.states.size).toBe(0);
    expect(flow.current).toBe("company");
  });

  it("starts over when the stored state doesn't fit the flow", async () => {
    const factory = stores.memory();
    await factory(ctx).set("onboarding", { ...start(onboarding), current: "removedStep" as never });
    const { flow } = await open(factory);
    expect(flow.current).toBe("company");
  });

  it("serializes to a snapshot for views", async () => {
    const { flow } = await open();
    await flow.set({ name: "Acme" });
    expect(JSON.parse(JSON.stringify(flow))).toEqual({
      key: "onboarding",
      current: "company",
      status: "active",
      path: ["company"],
      forecast: ["company", "useCase", "done"],
      visibleFields: ["name", "employees"],
      inputs: { name: "Acme" },
      state: flow.state,
    });
  });
});
