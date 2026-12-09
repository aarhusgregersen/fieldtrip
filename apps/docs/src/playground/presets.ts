import type { Definition } from "./definition";
import { formatJson } from "./format";

export interface Preset {
  readonly id: string;
  readonly label: string;
  readonly definition: Definition;
}

const onboarding: Definition = {
  start: "account",
  steps: {
    account: {
      fields: {
        email: { kind: "text", required: true },
        newsletter: { kind: "boolean" },
        frequency: { kind: "choice", options: ["weekly", "monthly"] },
      },
      fieldsVisibleWhen: { frequency: [{ step: "account", field: "newsletter", op: "isChecked" }] },
      next: "customer",
    },
    customer: {
      fields: { kind: { kind: "choice", options: ["person", "company"], required: true } },
      next: [{ to: "company", when: [{ step: "customer", field: "kind", op: "equals", value: "company" }] }, { to: "interests" }],
    },
    company: {
      fields: { name: { kind: "text", required: true }, employees: { kind: "number", required: true } },
      next: [{ to: "sales", when: [{ step: "company", field: "employees", op: "greaterThan", value: "50" }] }, { to: "interests" }],
    },
    sales: { fields: { phone: { kind: "text", required: true } }, next: "done" },
    interests: { fields: { topics: { kind: "multi", options: ["billing", "scheduling", "reports"] } }, next: "done" },
    done: {},
  },
};

const support: Definition = {
  start: "contact",
  steps: {
    contact: {
      fields: {
        name: { kind: "text", required: true },
        customerType: { kind: "choice", options: ["person", "company"], required: true },
      },
      next: [
        { to: "bug", when: [{ step: "topic", field: "topic", op: "equals", value: "bug" }] },
        { to: "company", when: [{ step: "contact", field: "customerType", op: "equals", value: "compnay" }] },
        { to: "topic" },
      ],
    },
    company: { fields: { cvr: { kind: "text", required: true } }, next: "topic" },
    topic: {
      fields: { topic: { kind: "choice", options: ["billing", "bug", "other"], required: true } },
      next: [
        { to: "billing", when: [{ step: "topic", field: "topic", op: "equals", value: "billing" }] },
        { to: "bug", when: [{ step: "topic", field: "topic", op: "equals", value: "bug" }] },
      ],
    },
    billing: {
      fields: { question: { kind: "text", required: true }, invoice: { kind: "text" } },
      fieldsVisibleWhen: { invoice: [{ step: "contact", field: "custmerType", op: "equals", value: "company" }] },
      next: "done",
    },
    bug: {
      fields: { severity: { kind: "choice", options: ["low", "high"], required: true }, details: { kind: "text" } },
      next: [{ to: "escalate", when: [{ step: "bug", field: "severity", op: "equals", value: "high" }] }, { to: "done" }],
    },
    escalate: { fields: { phone: { kind: "text", required: true } }, next: "callback" },
    callback: { fields: { slot: { kind: "choice", options: ["morning", "afternoon"] } }, next: "escalate" },
    legacyForm: { fields: { message: { kind: "text" } }, next: "done" },
    done: {},
  },
};

const insurance: Definition = {
  id: "insurance-eligibility",
  start: "applicant",
  steps: {
    applicant: {
      fields: {
        age: { kind: "number", required: true },
        country: { kind: "choice", options: ["DK", "SE", "NO", "other"], required: true },
      },
      next: [
        { to: "declined", when: [{ step: "applicant", field: "age", op: "lessThan", value: "18" }] },
        { to: "declined", when: [{ step: "applicant", field: "country", op: "equals", value: "other" }] },
        { to: "coverage" },
      ],
    },
    coverage: {
      fields: { type: { kind: "choice", options: ["home", "car", "travel"], required: true } },
      next: [
        { to: "property", when: [{ step: "coverage", field: "type", op: "equals", value: "home" }] },
        { to: "vehicle", when: [{ step: "coverage", field: "type", op: "equals", value: "car" }] },
        { to: "trip" },
      ],
    },
    property: {
      fields: {
        squareMeters: { kind: "number", required: true },
        built: { kind: "number", required: true },
        thatchedRoof: { kind: "boolean" },
      },
      next: [
        { to: "manualReview", when: [{ step: "property", field: "thatchedRoof", op: "isChecked" }] },
        { to: "manualReview", when: [{ step: "property", field: "built", op: "lessThan", value: "1900" }] },
        { to: "history" },
      ],
    },
    vehicle: {
      fields: {
        value: { kind: "number", required: true },
        usage: { kind: "choice", options: ["private", "commercial"], required: true },
      },
      next: [
        { to: "manualReview", when: [{ step: "vehicle", field: "value", op: "greaterThan", value: "500000" }] },
        { to: "manualReview", when: [{ step: "vehicle", field: "usage", op: "equals", value: "commercial" }] },
        { to: "history" },
      ],
    },
    trip: {
      fields: {
        days: { kind: "number", required: true },
        region: { kind: "choice", options: ["europe", "world"], required: true },
      },
      next: "history",
    },
    history: {
      fields: { claims: { kind: "number", required: true }, fraud: { kind: "boolean" } },
      next: [
        { to: "declined", when: [{ step: "history", field: "fraud", op: "isChecked" }] },
        { to: "manualReview", when: [{ step: "history", field: "claims", op: "greaterThan", value: "2" }] },
        { to: "quote" },
      ],
    },
    quote: {
      fields: { decision: { kind: "choice", options: ["accept", "change"], required: true } },
      next: [{ to: "coverage", when: [{ step: "quote", field: "decision", op: "equals", value: "change" }] }, { to: "student" }],
    },
    student: {
      visibleWhen: [{ step: "applicant", field: "age", op: "lessThan", value: "27" }],
      fields: { enrolled: { kind: "boolean" }, school: { kind: "text" } },
      fieldsVisibleWhen: { school: [{ step: "student", field: "enrolled", op: "isChecked" }] },
      next: "contact",
    },
    contact: {
      fields: { email: { kind: "text", required: true }, phone: { kind: "text" } },
      next: "approved",
    },
    manualReview: {
      fields: { phone: { kind: "text", required: true }, notes: { kind: "text" } },
      next: "pendingReview",
    },
    approved: {},
    pendingReview: {},
    declined: {},
  },
};

export const presets: readonly Preset[] = [
  { id: "onboarding", label: "Onboarding (clean)", definition: onboarding },
  { id: "support", label: "Support request (with problems)", definition: support },
  { id: "insurance", label: "Insurance eligibility (larger)", definition: insurance },
];

export const presetText = (preset: Preset) => `${formatJson(preset.definition)}\n`;
