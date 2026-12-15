# fieldtrip

State machines for human input. Define multi-step flows — onboarding, applications, eligibility checks — as typed, testable, analyzable data instead of `if (step === ...)` scattered across components.

**[Documentation](https://aarhusgregersen.github.io/fieldtrip/)** · [Getting started](https://aarhusgregersen.github.io/fieldtrip/getting-started/) · [Playground](https://aarhusgregersen.github.io/fieldtrip/playground/) · [Example](examples/react-onboarding)

```sh
pnpm add @fieldtripjs/core zod
```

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
- **Testable without a browser.** `run(flow, answers)` plays answers through the flow, so every branch is a plain unit test. → [Testing](https://aarhusgregersen.github.io/fieldtrip/guides/testing/)
- **Analyzable.** `paths(flow)` lists every route; `analyze(flow)` finds unreachable steps and dead ends. → [Analysis](https://aarhusgregersen.github.io/fieldtrip/guides/analysis/)
- **Back means back.** `back()` follows the branch the user took, and answers from abandoned branches never leak into the result. → [Running a flow](https://aarhusgregersen.github.io/fieldtrip/guides/running/)
- **Headless.** State is plain JSON; bring your own UI, storage and validator (any [Standard Schema](https://standardschema.dev)). Core has zero dependencies. → [React](https://aarhusgregersen.github.io/fieldtrip/guides/react/) · [AdonisJS](https://aarhusgregersen.github.io/fieldtrip/guides/adonis/)
- **Flows from JSON.** Build flows in a form builder or with an LLM, and check them with located issues. → [Flows from JSON](https://aarhusgregersen.github.io/fieldtrip/runtime/definitions/)

## Packages

| Package | |
|---|---|
| [`@fieldtripjs/core`](packages/core) | The engine. Zero dependencies. |
| [`@fieldtripjs/react`](packages/react) | Headless React bindings: `useFlow`, `createFlowContext`. |
| [`@fieldtripjs/adonis`](packages/adonis) | AdonisJS integration: `ctx.flow()`, VineJS fields, `make:flow` and `flow:check`. |

## Example

[`examples/react-onboarding`](examples/react-onboarding) is a small branching onboarding app with tests. [Open it in StackBlitz](https://stackblitz.com/github/aarhusgregersen/fieldtrip/tree/main/examples/react-onboarding).

## Status

v0.6, used in production. See [Status and roadmap](https://aarhusgregersen.github.io/fieldtrip/reference/status/) for what isn't supported yet.

## Contributing

```sh
pnpm install
pnpm test                               # packages
pnpm --filter @fieldtripjs/docs dev     # docs at localhost:4321/fieldtrip
```

Docs live in `apps/docs`. Code examples are type-checked against the packages' source when the docs build, so an example that stops compiling fails CI.
