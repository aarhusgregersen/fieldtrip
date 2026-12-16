import vine, { SimpleMessagesProvider } from "@vinejs/vine";
import { afterEach, describe, expect, expectTypeOf, it } from "vitest";
import { vineFields } from "../src/vine.js";

const validate = (schema: { "~standard": { validate: (v: unknown) => unknown } }, value: unknown) =>
  schema["~standard"].validate(value);

describe("vineFields", () => {
  const original = vine.messagesProvider;
  afterEach(() => {
    vine.messagesProvider = original;
  });

  it("names the field in messages", async () => {
    const { employees } = vineFields({ employees: vine.number().min(1) });
    expect(await validate(employees, "0")).toEqual({
      issues: [{ message: "The employees field must be at least 1", path: [] }],
    });
    expect(await validate(employees, undefined)).toEqual({
      issues: [{ message: "The employees field must be defined", path: [] }],
    });
  });

  it("keeps falsy values", async () => {
    const fields = vineFields({ count: vine.number(), agree: vine.boolean(), note: vine.string().optional() });
    expect(await validate(fields.count, "0")).toEqual({ value: 0 });
    expect(await validate(fields.agree, "false")).toEqual({ value: false });
    expect(await validate(fields.note, undefined)).toEqual({ value: undefined });
  });

  it("uses the messages provider set at boot", async () => {
    const { employees } = vineFields({ employees: vine.number() });
    vine.messagesProvider = new SimpleMessagesProvider({ required: "Fill in {{ field }}" }, { employees: "employee count" });
    expect(await validate(employees, undefined)).toEqual({ issues: [{ message: "Fill in employee count", path: [] }] });
  });

  it("infers input and output types", () => {
    const fields = vineFields({ employees: vine.number(), name: vine.string().optional() });
    expectTypeOf<NonNullable<(typeof fields.employees)["~standard"]["types"]>["output"]>().toEqualTypeOf<number>();
    expectTypeOf<NonNullable<(typeof fields.name)["~standard"]["types"]>["output"]>().toEqualTypeOf<
      string | undefined
    >();
  });
});
