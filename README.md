# fieldtrip

State machines for human input. Define multi-step flows — onboarding, applications, eligibility checks — as typed, testable, analyzable data instead of `if (step === ...)` scattered across components.

## The problem

Every multi-step wizard starts as a few `if` statements and ends as business logic tangled into UI, routing and state:

```tsx
if (state.companySize > 10 && state.country !== "US" && state.hasCRM && state.crm !== "salesforce") {
  return <IntegrationStep />;
}
```

Nobody can answer "which paths exist?", "can this step ever be reached?", or "why did this user end up here?" without reading every component.

## The idea

```ts
import { z } from "zod";
import { defineFlow } from "@fieldtripjs/core";

const checkout = defineFlow({
  start: "country",
  steps: {
    country: { fields: { code: z.enum(["DK", "SE", "US"]) }, next: "customer" },
    customer: {
      fields: { kind: z.enum(["person", "company"]) },
      next: [
        { to: "vat", when: (v, all) => v.kind === "company" && all.country?.code === "DK" },
        { to: "done" },
      ],
    },
    vat: { fields: { cvr: z.string().length(8) }, next: "done" },
    done: {},
  },
});
```

- **Typed end to end.** `v` is typed from the step's own fields, `all` from every step in the flow. `all.country?.code === "DKK"` and `to: "vatt"` are compile errors.
- **`all` is honest.** Every step in it is optional, because only steps on the path the user actually took have values.
- **Bring your own validator.** Fields are any [Standard Schema](https://standardschema.dev) (Zod, Valibot, ArkType…). Core has zero dependencies.
- **Targets are explicit.** Conditions are functions, but *where* they can lead is data — which is what makes the analysis below possible.

## Hidden fields and steps

```ts
contact: {
  fields: {
    method: z.enum(["email", "phone"]),
    phone: conditional(z.string().min(8)),
  },
  fieldsVisibleWhen: { phone: (v) => v.method === "phone" },
  next: "company",
},
company: {
  visibleWhen: (all) => all.business?.isCompany === true,
  fields: { cvr: z.string().length(8) },
  next: "done",
},
```

- A hidden field isn't validated and isn't part of the result, so "required" means "required *when visible*". Its input is kept, so showing it again restores what the user typed.
- `conditional()` marks a field that can be hidden, so its value is typed `string | undefined` everywhere. Visibility rules for unmarked fields are a type error.
- Field visibility reacts while the user types: it sees the step's values as far as they currently parse.
- A hidden step is skipped by following its unconditional transition. It never enters history, so `back()` skips it too.

## Rules across fields and steps

A field's schema is fixed, so it can't depend on an earlier answer. `validate` runs once every visible field parses, sees the step's values and every earlier step, and returns issues per field:

```ts
frequency: {
  fields: { every: z.enum(["week", "month", "daily"]) },
  validate: (v, all) =>
    v.every === "daily" && all.audience?.kind !== "business" ? { every: ["Only for businesses"] } : undefined,
  next: "done",
},
```

This keeps one step shared between branches instead of a copy per branch.

## Running a flow

State is a plain JSON object. Every operation is `(flow, state) → state`, with no UI or framework assumptions.

```ts
import { start, setInputs, next, back, result } from "@fieldtripjs/core";

let state = start(onboarding);
state = setInputs(onboarding, state, { name: "Acme", employees: "5" });

const outcome = await next(onboarding, state); // validates, then picks the first matching transition
if (!outcome.ok) outcome.issues; // { employees: ["..."] }
```

- `back()` follows the branch actually taken. Inputs are kept, so going back and forth never loses what the user typed.
- `result()` only contains values from steps on the current path — answers from an abandoned branch never leak into the submission.
- `JSON.stringify(state)` / `restore(flow, json)` to resume later.
- `setInputs(flow, state, inputs, "shipping")` writes to another step, e.g. to prefill it from a lookup. Writing to an earlier step only changes its inputs: the result changes once the user goes back and submits it again.

### Synchronous

`next`, `validateStep` and `run` are async because a schema may be. When all of a flow's schemas are synchronous, `nextSync`, `validateStepSync` and `runSync` do the same without a promise, for render and `useState` initializers. They throw `FlowAsyncError` on an async schema.

### Expected route

`path(state)` is where the user has been. `forecast(flow, state)` adds where they are expected to go — for a progress bar or "step 3 of 7":

```ts
forecast(onboarding, state); // ["company", "useCase", "invite", "done"]
```

It moves forward from the current step using inputs that already parse (including inputs kept on later steps after going back), and takes the unconditional transition where a step isn't answered yet. Hidden steps are skipped against what is known so far. It is synchronous; async fields count as unanswered. It stops early where every transition is conditional and the step is unanswered.

## Testing without a browser

```ts
const outcome = await run(onboarding, {
  company: { name: "Acme", employees: 3 },
  useCase: { useCase: "ecommerce" },
  shopify: { storeUrl: "https://acme.shop" },
  invite: {},
});

expect(outcome.path).toEqual(["company", "useCase", "shopify", "invite", "done"]);
```

- A step counts as unanswered only when its answers are `undefined`. If your UI treats `""`, `[]` or `false` as empty, leave such steps out when building answers, so the status is `"unanswered"` rather than `"invalid"`.
- Answers for unknown steps or fields throw, since answers built with dynamic keys typecheck loosely and a typo would otherwise be ignored.
- `runSync` is the synchronous version.
- Answers that go round a cycle forever (e.g. "edit again?" answered yes) stop with status `"looped"` instead of hanging. A step may be visited more than once: it's a loop only once a step is reached with the same answers known as on an earlier visit, so `path` shows the repeated lap.

## Saving answers per step on a server

An app that saves each page to a server as the user submits it has two problems the client doesn't: the server must forget answers to fields that got hidden, and it must route without knowing the path the user took.

`stepAnswers(flow, state, step?)` is what to save for a step (the current one by default): the inputs of its visible fields, and the hidden fields that still hold a value. Inputs of hidden fields stay in `state` so they come back if the field is shown again, but the server should clear them or it keeps routing on a stale answer.

```ts
stepAnswers(flow, state); // { set: { name: "Kim", isCompany: false }, cleared: ["company"] }
pathInputs(flow, state);  // { details: { name: "Kim", isCompany: false }, contact: { email: "…" } } — visible inputs per step on the path
```

`advance(flow, { from, answers })` decides where a step leads, given the answers stored per step:

```ts
await advance(flow, { from: "details", answers: { about: { … }, details: { … } } });
// { ok: true, step: "ending", status: "active", values } | { ok: false, issues }
```

- `from` is validated like `next` does, and its transitions are evaluated the same way.
- Every other answered step counts as known, parsed by its schemas with hidden fields left out. There's no route to replay, so unanswered optional steps and cycles don't matter, unlike `run`.
- Answers from an abandoned branch count too: clear them (that's what `cleared` is for) or leave them out.
- `advanceSync` is the synchronous version.


```ts
paths(onboarding);
// [["company", "sales", "done"],
//  ["company", "useCase", "shopify", "invite", "done"],
//  ["company", "useCase", "invite", "done"]]

analyze(flow);
// [{ kind: "unreachable", step: "orphan" },
//  { kind: "no-fallback", step: "a" },        // every transition is conditional — user can get stuck
//  { kind: "dead-transition", step: "b", ... } // listed after an unconditional one, never taken
//  { kind: "cannot-finish", step: "c" }]       // no route to a terminal step
```

By default every step without `next` ends the flow. When only some of them should (a receipt page, not a page someone forgot to connect), mark those with `end: true`. Once any step does, a step with neither `next` nor `end` is a `dead-end` in the analysis, `cannot-finish` only counts `end` steps, and submitting a dead end throws `FlowStuckError` instead of completing. A step can't have both `end` and `next`.

Analysis is structural: conditions are opaque, so every conditional edge is assumed takeable. That includes edges out of a step whose `visibleWhen` is always false. If a flow factory hides a step to lock a branch, point its transitions only at the branch it locks, so the other branch shows up as `unreachable`.

## Flows defined at runtime

When end users build flows (a form builder, a CMS), the definition lives in a database and conditions must be data. `fromDefinition` compiles that into the same `Flow`, so everything above — sessions, `run`, analysis — works unchanged.

```ts
const flow = fromDefinition({
  start: "customer",
  steps: {
    customer: {
      fields: { kind: { kind: "choice", options: ["person", "company"], required: true } },
      next: [{ to: "vat", when: [{ step: "customer", field: "kind", op: "equals", value: "company" }] }, { to: "done" }],
    },
    vat: { fields: { cvr: { kind: "text", required: true } }, next: "done" },
    done: {},
  },
});
```

### Field kinds

With built-in field kinds, a definition is self-contained: the browser and the server run the same JSON and decode answers identically, with no schema code to keep in sync between them.

| Kind | Accepts | Blank means |
|---|---|---|
| `text` | a string (trimmed), or a number/boolean as text | unanswered |
| `number` | a number or numeric string (`"18"`) | unanswered |
| `boolean` | `true`/`"true"`, `false`/`"false"` | `false` |
| `choice` | one of `options` | unanswered |
| `multi` | any of `options`, as a list or a single value | `[]` |

Answers arrive typed from a UI and as strings from a database or form post, so every kind accepts both. `required: true` rejects an unanswered field (for `boolean`: it must be `true`).

For your own field types, pass a `schema` callback. It maps every field, so delegate the built-in ones to `builtInSchema`:

```ts
fromDefinition(definition, {
  schema: (field) => (field.kind === "signature" ? signatureSchema : builtInSchema(field)),
});
```

Definitions support the same visibility rules as data: `visibleWhen: [conditions]` on a step and `fieldsVisibleWhen: { field: [conditions] }`.

Operators: `equals`, `notEquals`, `contains`, `greaterThan`, `lessThan`, `isChecked`, `isNotChecked`, `isEmpty`, `isNotEmpty`. Conditions in one transition are ANDed; OR is separate transitions.

A condition compares against the parsed answer, so its `value` is parsed by the same field schema: `greaterThan "18"` on a `number` field compares with `18`, which is what a builder UI or a database storing everything as text means. This applies to `equals`, `notEquals`, `greaterThan` and `lessThan`. A value the schema rejects (or an async schema) is compared as written; `contains` is always compared as written, since it's one item or substring rather than a whole answer.

`greaterThan` and `lessThan` compare numbers. A string answer, or a string `value`, is read exactly like the `number` kind reads it: trimmed, then `Number(...)`, and it must be finite. So `greaterThan 10` matches a `text` or `choice` answer of `"50"` or `" 50 "`. A blank string is never `0`, and `"12,5"` or `"abc"` isn't a number, so the condition doesn't match. A `number` field compares exactly as before.

This applies only to `greaterThan` and `lessThan`. `equals` and `notEquals` don't convert anything: they compare the answer with the `value` as the field's schema parses it, so on a `text` field `equals 50` is `equals "50"`, but on a field whose schema keeps strings as strings, `"50"` and `50` are different.

> **Behaviour change:** before this, `greaterThan` and `lessThan` only matched when the answer was already a number, so on a `text` or `choice` field they never matched. Rules like that now match when the answer is numeric. Check them with `checkDefinition` before upgrading: a `greaterThan "10"` on a field without a number schema no longer warns, because `"10"` is now a number.

### Checking a definition

`fromDefinition` throws on the first problem. `checkDefinition` collects all of them, each with its location, and adds the analysis — for a form builder showing errors next to what caused them, or an LLM writing definitions:

```ts
checkDefinition(definition);
// [{ severity: "error", kind: "unknown-field", path: ["steps", "customer", "next", 0, "when", 0, "field"],
//    message: 'Condition on step "customer" refers to unknown field "customer.knd"' },
//  { severity: "warning", kind: "no-fallback", path: ["steps", "vat", "next"], message: "..." }]
```

Besides `path` and an English `message`, each issue says what it is about, so a builder can word it for its own users without parsing the path:

| Field | Set when |
|---|---|
| `step` | the issue is on a step |
| `transition` | `{ index, to, id }`: it is on a transition, or on a condition in one. `id` is the transition's own `id`, if you gave it one, to find your rule after reordering `next` |
| `field` | it is on a field definition or a `fieldsVisibleWhen` rule |
| `condition` | it is on a condition, as written in the definition. The field the condition reads is `condition.field` |
| `outcome` | `"always"` or `"never"`: a condition that matches regardless of the answer (`never-answered`, `impossible-value`, unparseable `greaterThan`/`lessThan` values, unknown operators) |

- **Errors** are what `fromDefinition` rejects: unknown steps and fields, malformed built-in fields (`choice` without `options`), and fields your `schema` mapper throws on. Without `schema`, fields that don't have a `kind` aren't checked.
- **Warnings** compile but probably don't do what was meant: the analysis above, unknown operators, and comparisons that can never match (`greaterThan` against `"ten"`, `""` or `"12,5"`).
- The analysis is skipped while the start step or a transition target doesn't exist.

Because conditions are data, `checkDefinition` also checks them against the routes through the flow. A condition only sees answers from steps the user has already submitted on their way there; anything else is missing:

| Kind | Example |
|---|---|
| `never-answered` | A condition on a step that comes later, or a step's `visibleWhen` reading its own fields. The answer is always missing. |
| `maybe-unanswered` | `company.type notEquals "ngo"` on a step that people who never saw `company` also reach. `notEquals`, `isNotChecked` and `isEmpty` match a missing answer, so it is true for all of them. Also reported when the step can be skipped or the field hidden. |
| `impossible-value` | `equals "compnay"` on a choice of `person`/`company`. The value is run through the field's schema; if the schema rejects it, no answer can ever equal it. |

`impossible-value` needs built-in fields or the `schema` option, and runs each compared value through its field's schema. An async schema is called too (its result is ignored), so avoid schemas with side effects there.

`definitionJsonSchema()` describes the definition format as JSON Schema, with the built-in field kinds; pass your own field schema (`definitionJsonSchema(fieldSchema)`) if you use the `schema` option. Use it as a tool's input schema, to validate input before `checkDefinition`, or to tell an LLM what to produce. Steps and fields are maps keyed by name, which strict structured-output modes don't accept, so validate the output rather than relying on the model to follow it.

Together they make a loop:

```ts
let definition = await llm.generate({ prompt, schema: definitionJsonSchema() });
for (let attempt = 0; attempt < 3; attempt++) {
  const issues = checkDefinition(definition);
  if (issues.length === 0) break;
  definition = await llm.generate({ prompt, previous: definition, fix: issues });
}
```

## React

`@fieldtripjs/react` is headless: state and navigation, your components.

```tsx
const { FlowProvider, useFlowContext } = createFlowContext(checkout);

function CvrStep() {
  const { field } = useFlowContext();
  const cvr = field("cvr"); // { name, value, issues, onChange } — "cvrr" is a type error
  return <Input value={cvr.value} onChange={(e) => cvr.onChange(e.target.value)} error={cvr.issues[0]} />;
}
```

`useFlow(flow, { initialState, onChange })` is the same thing without context. Both expose `path` and `forecast`.

- `canAdvance` is whether the current step validates right now, e.g. to disable a "Next" button. It doesn't touch `issues`: those still appear only after `next()`, so the user sees no errors before trying. A field whose schema turns async counts as passing, and `next()` decides.
- `setInputs({ squareMeters: "120" }, "sqm")` writes to any step without moving the flow, e.g. to prefill later steps from an address lookup. Without a step it writes several fields to the current step at once. Only the current step's issues are cleared, and only for the fields written. Fields from another step are a type error.
- Writing to a step the user has already passed changes its inputs, not its values: `values` and `forecast` pick up the change once the user goes back and submits that step again.

## ESM and CommonJS

Both packages ship ESM and CommonJS builds with their own type declarations, so `import` and `require` both work, including TypeScript projects on `"module": "commonjs"` with node10 resolution (the default in TypeScript 5 and older, e.g. NestJS) and test runners like ts-jest.

If one app ends up loading both builds (say ESM in one place, CommonJS in another), it gets two copies of the library, and `instanceof` checks against the error classes (`FlowStuckError`, `FlowStateError`, …) fail across them. Stick to one module format per app, or check `error.name` instead.

## Status

v0.5. Not yet: flow versioning/migration of in-flight state, live validation (`validateOn`), and using what `checkDefinition` knows about conditions to drop never-matching transitions from `analyze`.
