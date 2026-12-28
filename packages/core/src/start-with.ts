import { type AnyFlow, stepOf } from "./define.js";
import { type Answers, checkAnswers } from "./run.js";
import { type FlowState, next, type NextResult, nextSync, start } from "./session.js";

// Starts a flow for a user whose answers are partly known: at the first step that still needs them.
export async function startWith<FL extends AnyFlow>(flow: FL, answers: Answers<FL>): Promise<FlowState<FL>> {
  const walker = walk(flow, answers);
  for (let step = walker.next(); ; ) {
    if (step.done) return step.value;
    step = walker.next(await next(flow, step.value));
  }
}

// Same as startWith, for flows whose schemas are all synchronous; throws FlowAsyncError otherwise.
export function startWithSync<FL extends AnyFlow>(flow: FL, answers: Answers<FL>): FlowState<FL> {
  const walker = walk(flow, answers);
  for (let step = walker.next(); ; ) {
    if (step.done) return step.value;
    step = walker.next(nextSync(flow, step.value));
  }
}

function* walk<FL extends AnyFlow>(
  flow: FL,
  answers: Answers<FL>,
): Generator<FlowState<FL>, FlowState<FL>, NextResult<FL>> {
  checkAnswers(flow, answers);
  const inputs = Object.fromEntries(
    Object.entries<Record<string, unknown> | undefined>(answers).flatMap(([step, given]) =>
      given ? [[step, { ...given }] as const] : [],
    ),
  );
  let state: FlowState<FL> = { ...start(flow), inputs };
  if (state.status === "complete") return state;

  // Known answers never finish a flow: the user submits the last step that asks for something.
  let lastAsked = state;
  while (state.status === "active") {
    // Back at a step it already passed, only the user can tell whether to go round again.
    if (state.history.includes(state.current)) return state;

    if (Object.keys(stepOf(flow, state.current).fields).length > 0) {
      if (!inputs[state.current]) return state;
      lastAsked = state;
    }
    const outcome = yield state;
    if (!outcome.ok) return state;
    state = outcome.state;
  }
  return lastAsked;
}
