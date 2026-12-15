import type { StandardSchemaV1 } from "@fieldtripjs/core";
import vine, { type symbols } from "@vinejs/vine";
import type { SchemaTypes } from "@vinejs/vine/types";

type VineValidator = ReturnType<typeof vine.create>;
type InputKey = typeof symbols.ITYPE;
type OutputKey = typeof symbols.OTYPE;

// Any VineJS schema. Structural, because `SchemaTypes` rejects `.optional()` under exactOptionalPropertyTypes.
export type VineSchema = { readonly [K in InputKey | OutputKey]: unknown };

export type VineField<S extends VineSchema> = StandardSchemaV1<S[InputKey], S[OutputKey]>;

export type VineFields<F extends Readonly<Record<string, VineSchema>>> = { readonly [K in keyof F]: VineField<F[K]> };

// Turns VineJS schemas into fieldtrip fields:
//   fields: vineFields({ name: vine.string().trim(), employees: vine.number().min(1) })
// Each field is validated as a property of an object, so messages name it ("The employees field must be
// at least 1") and use the labels and messages of `vine.messagesProvider`. Validators are created on first use,
// so settings made at boot, like `vine.convertEmptyStringsToNull`, apply.
export function vineFields<const F extends Readonly<Record<string, VineSchema>>>(fields: F): VineFields<F> {
  return Object.fromEntries(Object.entries(fields).map(([name, schema]) => [name, vineField(name, schema)])) as VineFields<F>;
}

export function vineField<S extends VineSchema>(name: string, schema: S): VineField<S> {
  let validator: VineValidator | undefined;
  return {
    "~standard": {
      version: 1,
      vendor: "fieldtrip-vine",
      async validate(value) {
        validator ??= vine.create(vine.object({ [name]: schema as unknown as SchemaTypes }));
        const [error, output] = await validator.tryValidate({ [name]: value });
        if (error) {
          return { issues: error.messages.map((m: { message: string }) => ({ message: m.message, path: [] })) };
        }
        return { value: (output as Record<string, S[OutputKey]>)[name] };
      },
    },
  };
}
