---
title: "@fieldtripjs/react"
description: Every export of @fieldtripjs/react.
---

| Export | Signature | Guide |
|---|---|---|
| `useFlow` | `(flow, { initialState?, onChange? }?) → FlowController` | [React](/fieldtrip/guides/react/) |
| `createFlowContext` | `(flow) → { FlowProvider, useFlowContext }` | [React](/fieldtrip/guides/react/#one-component-per-step) |

`FlowProvider` takes the same options as `useFlow` as props. `useFlowContext` throws outside its provider.

See [the controller](/fieldtrip/guides/react/#the-controller) for every property of `FlowController`.

Types: `FlowController<FL>`, `FieldProps<N>`, `UseFlowOptions<FL>`, `FlowContext<FL>`.
