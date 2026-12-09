import { operators } from "./definition.js";
import { builtInFieldJsonSchema } from "./fields.js";

export type JsonSchema = { readonly [keyword: string]: unknown };

// Pass your own field schema when you map fields with the `schema` option.
export function definitionJsonSchema(field: JsonSchema = builtInFieldJsonSchema): JsonSchema {
  const map = (value: JsonSchema, description: string) => ({ type: "object", description, additionalProperties: value });
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "FlowDefinition",
    description:
      "A multi-step flow. The user starts at `start`, fills in each step's fields, and moves on along the first transition whose conditions all hold. A step without `next` ends the flow, unless some step sets `end`: then only steps with `end` do.",
    type: "object",
    required: ["start", "steps"],
    additionalProperties: false,
    properties: {
      id: { type: "string" },
      start: { type: "string", description: "Name of the first step. Must be a key of `steps`." },
      steps: map({ $ref: "#/$defs/step" }, "Steps by name."),
    },
    $defs: {
      field,
      condition: {
        type: "object",
        description:
          "Compares an answer from a step against `value`. Only answers from steps already submitted on the user's path are known; anything else is undefined. For equals, notEquals, greaterThan and lessThan, `value` is read like an answer to the field, so \"18\" against a number field means 18. greaterThan and lessThan then read a string answer or value as a number, like the number kind does (\"50\" is 50; \"\", \"12,5\" and \"abc\" aren't numbers and never match), so they work on text and choice fields too.",
        required: ["step", "field", "op"],
        additionalProperties: false,
        properties: {
          step: { type: "string", description: "Name of the step whose answer is compared." },
          field: { type: "string", description: "Name of a field on that step." },
          op: { enum: operators },
          value: {
            description:
              "Required for equals, notEquals, contains, greaterThan and lessThan; greaterThan and lessThan need a number or a numeric string such as \"10\". Ignored by the other operators.",
          },
        },
      },
      conditions: {
        type: "array",
        description: "All conditions must hold. Express OR as separate transitions.",
        items: { $ref: "#/$defs/condition" },
      },
      transition: {
        type: "object",
        required: ["to"],
        additionalProperties: false,
        properties: {
          id: { type: "string", description: "Your own id for the transition, returned with issues about it." },
          to: { type: "string", description: "Name of the step to go to." },
          when: { $ref: "#/$defs/conditions" },
        },
      },
      step: {
        type: "object",
        additionalProperties: false,
        properties: {
          fields: map({ $ref: "#/$defs/field" }, "Fields by name."),
          visibleWhen: {
            $ref: "#/$defs/conditions",
            description: "When these don't hold, the step is skipped by following its transition without conditions.",
          },
          fieldsVisibleWhen: map(
            { $ref: "#/$defs/conditions" },
            "Conditions per field name. A hidden field isn't validated and isn't part of the result.",
          ),
          next: {
            description:
              "A step name, or transitions tried in order where the first match wins. End with a transition without `when`, or a user who matches none gets stuck.",
            anyOf: [{ type: "string" }, { type: "array", items: { $ref: "#/$defs/transition" } }],
          },
          end: {
            type: "boolean",
            description:
              "Marks a step that ends the flow; it can't have `next`. Once any step sets it, a step without `next` or `end` is a dead end where the user gets stuck.",
          },
        },
      },
    },
  };
}
