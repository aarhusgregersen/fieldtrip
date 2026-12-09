import { type AnyFlow, type FlowValues, type StepInputs, type StepName, stepOf } from "./define.js";
import { type Answers, checkAnswers } from "./run.js";
import {
  enter,
  type FieldIssues,
  finish,
  FlowAsyncError,
  type FlowState,
  FlowStateError,
  FlowStuckError,
  path,
  pathValues,
  settle,
  type StepRecords,
  validateSync,
  visibleAt,
} from "./session.js";
import type { StandardSchemaV1 } from "./standard-schema.js";

export type AdvanceResult<FL extends AnyFlow> =
  | {
      readonly ok: true;
      readonly step: StepName<FL>;
      readonly status: "active" | "complete";
      readonly values: FlowValues<FL>;
      readonly dropped: readonly DroppedAnswer<FL>[];
    }
  | { readonly ok: false; readonly issues: FieldIssues };

// A stored answer left out of `values` because its schema or its step's `validate` rejected it.
export interface DroppedAnswer<FL extends AnyFlow> {
  readonly step: StepName<FL>;
  readonly field: string;
  readonly issues: readonly string[];
}

export interface AdvanceInput<FL extends AnyFlow> {
  readonly from: StepName<FL>;
  readonly answers: Answers<FL>;
  // What invalid answers to `from` do; those of other steps always count as unanswered.
  readonly invalid?: "reject" | "unanswered";
}

type Result = StandardSchemaV1.Result<unknown>;
type Lookup = (step: string, field: string) => Result | undefined;

// For a server that stores answers per step but not the route: decides where `from` leads, the way `next` would,
// treating every other answered step as known.
export async function advance<FL extends AnyFlow>(flow: FL, input: AdvanceInput<FL>): Promise<AdvanceResult<FL>> {
  checkInput(flow, input);
  const results = new Map<string, Result>();
  // Re-deciding is cheap; validating a field may not be, so each is validated once and only when it is visible.
  for (;;) {
    const pending = new Map<string, readonly [string, string]>();
    const decision = decide(flow, input, (step, field) => {
      const key = JSON.stringify([step, field]);
      if (!results.has(key)) pending.set(key, [step, field]);
      return results.get(key);
    });
    if (pending.size === 0) return decision;
    await Promise.all(
      [...pending].map(async ([key, [step, field]]) => {
        results.set(key, await stepOf(flow, step).fields[field]!["~standard"].validate(answerOf(input, step, field)));
      }),
    );
  }
}

// Same as advance, for flows whose schemas are all synchronous; throws FlowAsyncError otherwise.
export function advanceSync<FL extends AnyFlow>(flow: FL, input: AdvanceInput<FL>): AdvanceResult<FL> {
  checkInput(flow, input);
  return decide(flow, input, (step, field) => {
    const result = validateSync(stepOf(flow, step).fields[field]!, answerOf(input, step, field));
    if (!result) throw new FlowAsyncError(`Field "${step}.${field}" has an async schema; use advance`);
    return result;
  });
}

function checkInput(flow: AnyFlow, { from, answers }: AdvanceInput<AnyFlow>) {
  if (!Object.hasOwn(flow.steps, from)) throw new FlowStateError(`Unknown step "${from}"`);
  checkAnswers(flow, answers);
}

const inputsOf = (input: AdvanceInput<AnyFlow>, step: string): Readonly<Record<string, unknown>> =>
  (input.answers as Record<string, Record<string, unknown> | undefined>)[step] ?? {};

const answerOf = (input: AdvanceInput<AnyFlow>, step: string, field: string) => inputsOf(input, step)[field];

interface Parsed {
  readonly values: Readonly<Record<string, unknown>>;
  readonly issues: FieldIssues;
}

function decide<FL extends AnyFlow>(flow: FL, input: AdvanceInput<FL>, lookup: Lookup): AdvanceResult<FL> {
  // `validate` only runs once every visible field parsed, since its values are typed as complete.
  const parse = (step: string, earlier: StepRecords): Parsed => {
    const visible = visibleAt(flow, step, inputsOf(input, step), earlier);
    const parsed = visible.flatMap((field) => {
      const result = lookup(step, field);
      return result ? [[field, result] as const] : [];
    });
    const settled = settle(flow, step, parsed, earlier);
    if (settled.ok) return { values: settled.values, issues: {} };
    const values = parsed.flatMap(([field, result]) =>
      result.issues || Object.hasOwn(settled.issues, field) ? [] : [[field, result.value] as const],
    );
    return { values: Object.fromEntries(values), issues: settled.issues };
  };
  const droppedOf = (step: string, issues: FieldIssues) =>
    Object.entries(issues)
      .filter(([field]) => answerOf(input, step, field) !== undefined)
      .map(([field, fieldIssues]) => ({ step: step as StepName<FL>, field, issues: fieldIssues }));

  const others = knownValues(Object.keys(input.answers).filter((s) => s !== input.from), parse);
  const known = Object.fromEntries(Object.entries(others).map(([step, parsed]) => [step, parsed.values]));
  const own = parse(input.from, known);
  if (Object.keys(own.issues).length > 0 && input.invalid !== "unanswered") return { ok: false, issues: own.issues };

  const values = { ...known, [input.from]: own.values };
  const dropped = [...Object.entries(others), [input.from, own] as const].flatMap(([step, parsed]) =>
    droppedOf(step, parsed.issues),
  );
  const step = stepOf(flow, input.from);
  const done = (to: string, status: "active" | "complete"): AdvanceResult<FL> => ({
    ok: true,
    step: to as StepName<FL>,
    status,
    values: values as FlowValues<FL>,
    dropped,
  });
  if (step.transitions.length === 0) {
    finish(flow, input.from);
    return done(input.from, "complete");
  }

  const transition = step.transitions.find((t) => t.when?.(own.values, values) ?? true);
  if (!transition) throw new FlowStuckError(`No transition from "${input.from}" matched the answers`);
  const entered = enter(flow, transition.to, values);
  return done(entered.step, entered.status);
}

// Hidden fields and validators can depend on other steps, whose values are what's being worked out,
// so parse until nothing changes. Each step sees every other known step as earlier.
function knownValues(
  steps: readonly string[],
  parse: (step: string, earlier: StepRecords) => Parsed,
): Readonly<Record<string, Parsed>> {
  let known: Record<string, Parsed> = {};
  for (let round = 0; round <= steps.length; round++) {
    const values = Object.fromEntries(Object.entries(known).map(([step, parsed]) => [step, parsed.values]));
    const next = Object.fromEntries(
      steps.map((step) => {
        const { [step]: _, ...earlier } = values;
        return [step, parse(step, earlier)] as const;
      }),
    );
    const settled = JSON.stringify(next) === JSON.stringify(known);
    known = next;
    if (settled) break;
  }
  return known;
}

export interface StepAnswers<FL extends AnyFlow, K extends StepName<FL>> {
  readonly set: Partial<StepInputs<FL, K>>;
  readonly cleared: readonly (keyof StepInputs<FL, K> & string)[];
}

// What to save for a step: inputs of visible fields, and hidden fields still holding a value, which a server
// that keeps answers per step must clear or it keeps routing on them.
export function stepAnswers<FL extends AnyFlow, K extends StepName<FL> = StepName<FL>>(
  flow: FL,
  state: FlowState<FL>,
  step: K = state.current as K,
): StepAnswers<FL, K> {
  const inputs = state.inputs[step] ?? {};
  const visible = visibleAt(flow, step, inputs, earlierThan(state, step));
  const set = Object.fromEntries(visible.filter((f) => Object.hasOwn(inputs, f)).map((f) => [f, inputs[f]]));
  const cleared = Object.keys(stepOf(flow, step).fields).filter((f) => !visible.includes(f) && holdsValue(inputs[f]));
  return { set, cleared } as unknown as StepAnswers<FL, K>;
}

// The visible inputs of every step on the path, e.g. to interpolate answers into text.
export function pathInputs<FL extends AnyFlow>(
  flow: FL,
  state: FlowState<FL>,
): { readonly [K in StepName<FL>]?: Partial<StepInputs<FL, K>> } {
  return Object.fromEntries(path(state).map((step) => [step, stepAnswers(flow, state, step).set])) as {
    [K in StepName<FL>]?: Partial<StepInputs<FL, K>>;
  };
}

function earlierThan<FL extends AnyFlow>(state: FlowState<FL>, step: string): StepRecords {
  const index = state.history.lastIndexOf(step);
  if (step === state.current || index === -1) return pathValues(state);
  return Object.fromEntries(
    state.history.slice(0, index).flatMap((s) => (state.values[s] ? [[s, state.values[s]] as const] : [])),
  );
}

const holdsValue = (value: unknown) =>
  value !== undefined && value !== null && value !== "" && !(Array.isArray(value) && value.length === 0);
