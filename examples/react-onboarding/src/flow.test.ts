import { analyze, paths, run } from "@fieldtripjs/core";
import { describe, expect, it } from "vitest";
import { onboarding } from "./flow";

describe("onboarding", () => {
  it("has no unreachable steps or dead ends", () => {
    expect(analyze(onboarding)).toEqual([]);
  });

  it("sends large companies to sales", async () => {
    const outcome = await run(onboarding, { company: { name: "Acme", employees: "50" }, sales: { phone: "12345678" } });
    expect(outcome.status).toBe("complete");
    expect(outcome.path).toEqual(["company", "sales", "done"]);
  });

  it("asks e-commerce companies for their store", async () => {
    const outcome = await run(onboarding, {
      company: { name: "Acme", employees: "5" },
      useCase: { useCase: "ecommerce" },
      shopify: { storeUrl: "https://acme.shop" },
      invite: {},
    });
    expect(outcome.path).toEqual(["company", "useCase", "shopify", "invite", "done"]);
    expect(outcome.values.company).toEqual({ name: "Acme", employees: 5 });
  });

  it("skips the store for everyone else", async () => {
    const outcome = await run(onboarding, {
      company: { name: "Acme", employees: "5" },
      useCase: { useCase: "agency" },
      invite: { email: "kim@acme.dev" },
    });
    expect(outcome.path).toEqual(["company", "useCase", "invite", "done"]);
  });

  it("covers every path", () => {
    expect(paths(onboarding)).toHaveLength(3);
  });
});
