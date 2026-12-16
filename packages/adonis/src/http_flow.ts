import {
  type AnyFlow,
  back,
  type FieldIssues,
  type FlowState,
  type FlowValues,
  forecast,
  next,
  path,
  pathInputs,
  restore,
  result,
  setInputs,
  start,
  type StepName,
  visibleFields,
} from "@fieldtripjs/core";
import { FlowStepException, FlowValidationException } from "./errors.js";
import type { FlowStore } from "./types.js";

export type SubmitResult = { readonly ok: true } | { readonly ok: false; readonly issues: FieldIssues };

export interface SubmitOptions {
  // The step the submitted form was rendered for. If the user has since moved on (another tab, the browser's
  // back button), the flow goes back to that step first instead of applying the inputs to the wrong one.
  readonly step?: string | undefined;
}

// Everything a view needs to render the current step. Plain JSON, so it can go to Edge, Inertia or a JSON API.
export interface FlowSnapshot<FL extends AnyFlow> {
  readonly key: string;
  readonly current: StepName<FL>;
  readonly status: FlowState<FL>["status"];
  readonly path: readonly StepName<FL>[];
  readonly forecast: readonly StepName<FL>[];
  readonly visibleFields: readonly string[];
  readonly inputs: Readonly<Record<string, unknown>>;
  readonly state: FlowState<FL>;
}

type Inputs = Readonly<Record<string, unknown>>;

// One flow's state during one request. Every change is written to the store before the method returns.
export class HttpFlow<FL extends AnyFlow> {
  #state: FlowState<FL>;

  constructor(
    readonly flow: FL,
    readonly key: string,
    readonly store: FlowStore,
    state: FlowState<FL>,
  ) {
    this.#state = state;
  }

  // A stored state that no longer fits the flow (a step was renamed or removed) starts the flow over.
  static async load<FL extends AnyFlow>(flow: FL, key: string, store: FlowStore): Promise<HttpFlow<FL>> {
    const saved = await store.get(key);
    let state = start(flow);
    if (saved !== undefined && saved !== null) {
      try {
        state = restore(flow, saved);
      } catch (error) {
        // By name: the app may load a different build of core than this package.
        if (!(error instanceof Error) || !["FlowStateError", "SyntaxError"].includes(error.name)) throw error;
      }
    }
    return new HttpFlow(flow, key, store, state);
  }

  get state(): FlowState<FL> {
    return this.#state;
  }

  get current(): StepName<FL> {
    return this.#state.current;
  }

  get status(): FlowState<FL>["status"] {
    return this.#state.status;
  }

  get isComplete(): boolean {
    return this.#state.status === "complete";
  }

  get path(): readonly StepName<FL>[] {
    return path(this.#state);
  }

  // What the user has entered on the current step so far, e.g. to fill in the form again.
  get inputs(): Inputs {
    return this.#state.inputs[this.#state.current] ?? {};
  }

  forecast(): StepName<FL>[] {
    return forecast(this.flow, this.#state);
  }

  visibleFields(): string[] {
    return visibleFields(this.flow, this.#state);
  }

  // The parsed values of the steps on the path the user took.
  result(): FlowValues<FL> {
    return result(this.flow, this.#state);
  }

  pathInputs(): ReturnType<typeof pathInputs<FL>> {
    return pathInputs(this.flow, this.#state);
  }

  // Validates the current step's form and moves on. Throws FlowValidationException (E_VALIDATION_ERROR) when
  // the inputs don't validate; the inputs are kept either way.
  async submit(inputs: Inputs, options: SubmitOptions = {}): Promise<this> {
    const outcome = await this.trySubmit(inputs, options);
    if (!outcome.ok) throw new FlowValidationException(this.current, outcome.issues);
    return this;
  }

  // Same as submit, but returns the issues instead of throwing.
  async trySubmit(inputs: Inputs, { step }: SubmitOptions = {}): Promise<SubmitResult> {
    let state = step === undefined ? this.#state : this.#rewind(step);
    // A form posts all of its fields, so one that's missing was cleared, like an unchecked checkbox.
    state = setInputs(this.flow, state, this.#pick(inputs, state.current, true) as never);
    const outcome = await next(this.flow, state);
    await this.#save(outcome.state);
    return outcome.ok ? { ok: true } : { ok: false, issues: outcome.issues };
  }

  // Saves inputs without validating or moving on, e.g. to keep a draft. Only the given fields change.
  async set(inputs: Inputs, step: StepName<FL> = this.current): Promise<this> {
    await this.#save(setInputs(this.flow, this.#state, this.#pick(inputs, step, false) as never, step as never));
    return this;
  }

  // Back along the route the user took. Answers on later steps are kept for when they return.
  async back(): Promise<this> {
    await this.#save(back(this.flow, this.#state));
    return this;
  }

  // Back to an earlier step on the path, e.g. from an "Edit" link on a summary page.
  async goTo(step: StepName<FL>): Promise<this> {
    await this.#save(this.#rewind(step));
    return this;
  }

  // Starts over and forgets every answer.
  async reset(): Promise<this> {
    await this.#save(start(this.flow));
    return this;
  }

  // Removes the state from the store, e.g. once the result is saved. The handle starts over.
  async clear(): Promise<void> {
    await this.store.delete(this.key);
    this.#state = start(this.flow);
  }

  toJSON(): FlowSnapshot<FL> {
    return {
      key: this.key,
      current: this.current,
      status: this.status,
      path: this.path,
      forecast: this.forecast(),
      visibleFields: this.visibleFields(),
      inputs: this.inputs,
      state: this.#state,
    };
  }

  #pick(inputs: Inputs, step: string, all: boolean): Record<string, unknown> {
    const fields = Object.keys((this.flow.steps as Record<string, { fields: object }>)[step]?.fields ?? {});
    return Object.fromEntries(fields.filter((f) => all || Object.hasOwn(inputs, f)).map((f) => [f, inputs[f]]));
  }

  #rewind(step: string): FlowState<FL> {
    if (!path(this.#state).includes(step as StepName<FL>)) throw new FlowStepException(step, this.path);
    let state = this.#state;
    while (state.current !== step || state.status === "complete") {
      const previous = back(this.flow, state);
      if (previous === state) break;
      state = previous;
    }
    return state;
  }

  async #save(state: FlowState<FL>): Promise<void> {
    await this.store.set(this.key, state);
    this.#state = state;
  }
}
