---
title: "@fieldtripjs/core"
description: Every export of @fieldtripjs/core, with links to the guides that explain it.
---

`FL` stands for a flow's type, `typeof myFlow`.

## Defining

| Export | Signature | Guide |
|---|---|---|
| `defineFlow` | `(config: { id?, start, steps }) → Flow` | [Defining flows](/fieldtrip/guides/defining-flows/) |
| `conditional` | `(schema) → schema` — marks a field that can be hidden | [Hidden fields](/fieldtrip/guides/visibility/) |
| `fromDefinition` | `(definition, options?: { schema }) → Flow` | [Flows from JSON](/fieldtrip/runtime/definitions/) |
| `checkDefinition` | `(definition, options?: { schema }) → DefinitionIssue[]` | [Checking definitions](/fieldtrip/runtime/checking/) |
| `definitionJsonSchema` | `(fieldSchema?) → JsonSchema` | [Checking definitions](/fieldtrip/runtime/checking/#generating-definitions-with-an-llm) |
| `builtInSchema` | `(field: BuiltInField) → StandardSchemaV1` | [Field kinds](/fieldtrip/runtime/definitions/#field-kinds) |
| `fieldKinds`, `builtInFieldJsonSchema` | The built-in kinds, and their JSON Schema | [Field kinds](/fieldtrip/runtime/definitions/#field-kinds) |
| `operators`, `matches`, `matchesAll` | The condition operators, and how a condition is evaluated against an answer | [Conditions](/fieldtrip/runtime/definitions/#conditions) |

## Running

| Export | Signature | Guide |
|---|---|---|
| `start` | `(flow) → FlowState` | [Running a flow](/fieldtrip/guides/running/) |
| `startWith`, `startWithSync` | `(flow, answers) → FlowState` — start at the first step that still needs the user | [Starting with known answers](/fieldtrip/guides/running/#starting-with-known-answers) |
| `setInputs` | `(flow, state, inputs, step?) → FlowState` | [Running a flow](/fieldtrip/guides/running/) |
| `next`, `nextSync` | `(flow, state) → { ok: true, state } \| { ok: false, state, issues }` | [Running a flow](/fieldtrip/guides/running/) |
| `back` | `(flow, state) → FlowState` | [Going back](/fieldtrip/guides/running/#going-back) |
| `validateStep`, `validateStepSync` | `(flow, state) → { ok: true, values } \| { ok: false, issues }` — validate without moving | |
| `path` | `(state) → StepName[]` | [Expected route](/fieldtrip/guides/running/#expected-route) |
| `forecast` | `(flow, state) → StepName[]` | [Expected route](/fieldtrip/guides/running/#expected-route) |
| `result` | `(flow, state) → FlowValues` | [The result](/fieldtrip/guides/running/#the-result) |
| `visibleFields` | `(flow, state) → string[]` | [Hidden fields](/fieldtrip/guides/visibility/) |
| `draftValues` | `(flow, state) → Record<string, unknown>` — the current step's inputs, as far as they parse | |
| `restore` | `(flow, json) → FlowState` | [Saving and resuming](/fieldtrip/guides/running/#saving-and-resuming) |

## Testing and servers

| Export | Signature | Guide |
|---|---|---|
| `run`, `runSync` | `(flow, answers) → { status, path, values, state }`, plus `issues` when `status` is `"invalid"` | [Testing](/fieldtrip/guides/testing/) |
| `stepAnswers` | `(flow, state, step?) → { set, cleared }` | [Saving answers on a server](/fieldtrip/guides/server/) |
| `pathInputs` | `(flow, state) → inputs per step on the path` | [Saving answers on a server](/fieldtrip/guides/server/) |
| `advance`, `advanceSync` | `(flow, { from, answers, invalid? }) → { ok: true, step, status, values, dropped } \| { ok: false, issues }` | [Saving answers on a server](/fieldtrip/guides/server/#deciding-where-a-step-leads) |

## Analysis

| Export | Signature | Guide |
|---|---|---|
| `paths` | `(flow, { limit = 1000 }?) → StepName[][]` | [Analysis](/fieldtrip/guides/analysis/) |
| `analyze` | `(flow) → Diagnostic[]` | [Analysis](/fieldtrip/guides/analysis/#problems) |
| `edges` | `(flow) → { from, to, conditional }[]` | [Analysis](/fieldtrip/guides/analysis/#limits) |
| `terminals` | `(flow) → StepName[]` — the steps that end the flow | [Analysis](/fieldtrip/guides/analysis/#limits) |

## Errors

| Class | Thrown when |
|---|---|
| `FlowDefinitionError` | A flow or definition is invalid, including a step with both `end` and `next` |
| `FlowStuckError` | No transition matches, a hidden step can't be skipped, or a dead end is reached |
| `FlowStateError` | `restore` gets a state that doesn't fit the flow, or `startWith`/`run`/`advance` get answers for unknown steps or fields |
| `FlowAsyncError` | A `…Sync` function meets an async schema |

## Types

| Type | What it is |
|---|---|
| `Flow`, `AnyFlow` | A compiled flow, and any flow |
| `FlowState<FL>` | One user's position in a flow |
| `StepName<FL>`, `FieldName<FL>` | Union of a flow's step names, or field names |
| `StepValues<FL, K>`, `FlowValues<FL>` | Parsed values of one step, or of every step (each optional) |
| `StepInputs<FL, K>` | Raw inputs of one step |
| `FieldIssues` | Issues per field name |
| `NextResult<FL>`, `RunResult<FL>` | What `next` and `run` return |
| `AdvanceInput<FL>`, `AdvanceResult<FL>`, `DroppedAnswer<FL>` | What `advance` takes and returns, and an answer it left out |
| `Diagnostic<FL>`, `Edge<FL>` | What `analyze` and `edges` return |
| `FlowDefinition`, `StepDefinition`, `TransitionDefinition`, `ConditionDefinition`, `Operator` | The JSON definition format |
| `DefinitionIssue`, `DefinitionIssueKind` | What `checkDefinition` returns |
| `BuiltInField`, `FieldKind` | Built-in field descriptions |
| `StandardSchemaV1` | The [Standard Schema](https://standardschema.dev) interface fields implement |
