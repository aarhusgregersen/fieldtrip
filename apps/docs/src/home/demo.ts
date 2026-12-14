import type { Definition } from "../playground/definition";

const when = (step: string, field: string, value: string) => [{ step, field, op: "equals", value }] as const;

export const signup: Definition = {
  start: "customer",
  steps: {
    customer: {
      fields: { kind: { kind: "choice", options: ["person", "company"], required: true } },
      next: [{ to: "company", when: when("customer", "kind", "company") }, { to: "plan" }],
    },
    company: {
      fields: { employees: { kind: "choice", options: ["1-49", "50+"], required: true } },
      next: [{ to: "sales", when: when("company", "employees", "50+") }, { to: "plan" }],
    },
    sales: {
      fields: { call: { kind: "choice", options: ["this week", "next week"], required: true } },
      next: "done",
    },
    plan: {
      fields: { plan: { kind: "choice", options: ["free", "pro"], required: true } },
      next: [{ to: "payment", when: when("plan", "plan", "pro") }, { to: "done" }],
    },
    payment: {
      fields: { method: { kind: "choice", options: ["card", "invoice"], required: true } },
      next: "done",
    },
    done: {},
  },
};

export const questions: Readonly<Record<string, string>> = {
  customer: "Who is signing up?",
  company: "How many employees?",
  sales: "When suits a call with sales?",
  plan: "Which plan?",
  payment: "How will you pay?",
};
