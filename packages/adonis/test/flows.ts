import { defineFlow } from "@fieldtripjs/core";
import vine from "@vinejs/vine";
import { z } from "zod";
import { vineFields } from "../src/vine.js";

export const onboarding = defineFlow({
  id: "onboarding",
  start: "company",
  steps: {
    company: {
      fields: vineFields({ name: vine.string().trim(), employees: vine.number().min(1) }),
      next: [{ to: "enterprise", when: (v) => v.employees > 20 }, { to: "useCase" }],
    },
    enterprise: { fields: vineFields({ seats: vine.number() }), next: "done" },
    useCase: {
      fields: { useCase: z.enum(["personal", "team"]), newsletter: z.literal("on").optional() },
      next: "done",
    },
    done: {},
  },
});

export const broken = defineFlow({
  id: "broken",
  start: "a",
  steps: {
    a: { fields: { x: z.string() }, next: [{ to: "b", when: (v) => v.x === "b" }] },
    b: {},
    orphan: {},
  },
});
