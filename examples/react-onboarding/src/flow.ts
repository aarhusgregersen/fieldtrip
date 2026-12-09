import { defineFlow } from "@fieldtripjs/core";
import { z } from "zod";

export const onboarding = defineFlow({
  start: "company",
  steps: {
    company: {
      fields: {
        name: z.string("Enter your company name").trim().min(1, "Enter your company name"),
        employees: z.coerce.number("Enter a number").int().positive("Enter a number above 0"),
      },
      next: [{ to: "sales", when: (v) => v.employees > 20 }, { to: "useCase" }],
    },
    useCase: {
      fields: { useCase: z.enum(["ecommerce", "agency", "saas"], "Pick one") },
      next: [{ to: "shopify", when: (v) => v.useCase === "ecommerce" }, { to: "invite" }],
    },
    shopify: { fields: { storeUrl: z.url("Enter your store's URL, starting with https://") }, next: "invite" },
    sales: { fields: { phone: z.string("Enter a phone number").trim().min(8, "Enter a phone number") }, next: "done" },
    invite: { fields: { email: z.union([z.literal(""), z.email("Enter an email or leave it empty")]).default("") }, next: "done" },
    done: { end: true },
  },
});
