import {
  type BuiltInField,
  checkDefinition,
  type ConditionDefinition,
  type DefinitionIssue,
  type FlowDefinition,
  type StepDefinition,
  type TransitionDefinition,
} from "@fieldtripjs/core";

export type Definition = FlowDefinition<BuiltInField>;

export const pathLimit = 50;
export const routeBudget = 50_000;

export interface Evaluation {
  readonly definition: Definition;
  readonly issues: readonly DefinitionIssue[];
  readonly routes: Routes | undefined;
}

export type EvaluationResult = { readonly ok: true; readonly value: Evaluation } | { readonly ok: false; readonly message: string };

export function evaluate(text: string): EvaluationResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
  const shapeError = shapeErrorOf(json);
  if (shapeError) return { ok: false, message: shapeError };
  const definition = json as Definition;
  const issues = checkDefinition(definition);
  const routes = routable(issues) ? routesOf(definition, { limit: pathLimit, budget: routeBudget }) : undefined;
  return { ok: true, value: { definition, issues, routes } };
}

export function transitionsOf(step: StepDefinition<unknown>): readonly TransitionDefinition[] {
  const next = step.next ?? [];
  return typeof next === "string" ? [{ to: next }] : next;
}

const routable = (issues: readonly DefinitionIssue[]) =>
  !issues.some((i) => i.kind === "unknown-start" || i.kind === "unknown-target");

export interface Routes {
  readonly routes: readonly (readonly string[])[];
  readonly more: boolean;
  readonly exhausted: boolean;
}

// Same routes, in the same order, as core's `paths`, but with a work budget: `paths` only stops after
// `limit` finished routes, and routes that never finish can take exponential time to rule out.
export function routesOf(definition: Definition, { limit, budget }: { limit: number; budget: number }): Routes {
  const steps = new Map(Object.entries(definition.steps));
  const targets = (name: string) => [...new Set(transitionsOf(steps.get(name) ?? {}).map((t) => t.to))];
  const routes: string[][] = [];
  let expansions = 0;

  const stack: { route: string[]; next: Iterator<string> }[] = [];
  const enter = (route: string[]) => {
    expansions++;
    const name = route.at(-1)!;
    if (transitionsOf(steps.get(name) ?? {}).length === 0) routes.push(route);
    else stack.push({ route, next: targets(name).values() });
  };

  enter([definition.start]);
  while (stack.length > 0) {
    if (routes.length > limit) return { routes: routes.slice(0, limit), more: true, exhausted: false };
    if (expansions > budget) return { routes: [], more: false, exhausted: true };
    const top = stack.at(-1)!;
    const step = top.next.next();
    if (step.done) stack.pop();
    else if (!top.route.includes(step.value) && steps.has(step.value)) enter([...top.route, step.value]);
  }
  return { routes: routes.slice(0, limit), more: routes.length > limit, exhausted: false };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const located = (path: readonly (string | number)[]) =>
  path.map((p, i) => (typeof p === "number" ? `[${p}]` : i === 0 ? p : `.${p}`)).join("");

// checkDefinition trusts the definition's shape, so anything typed into the editor is checked against it first.
export function shapeErrorOf(json: unknown): string | undefined {
  if (!isRecord(json)) return "A definition is an object with \"start\" and \"steps\"";
  if (typeof json.start !== "string") return "\"start\" must be the name of a step";
  if (!isRecord(json.steps)) return "\"steps\" must be an object of steps keyed by name";

  for (const [name, step] of Object.entries(json.steps)) {
    const at = ["steps", name];
    if (!isRecord(step)) return `${located(at)} must be an object`;
    if (step.end !== undefined && typeof step.end !== "boolean") return `${located([...at, "end"])} must be true or false`;
    if (step.fields !== undefined) {
      if (!isRecord(step.fields)) return `${located([...at, "fields"])} must be an object of fields keyed by name`;
      for (const [field, value] of Object.entries(step.fields)) {
        if (!isRecord(value)) return `${located([...at, "fields", field])} must be an object like { "kind": "text" }`;
      }
    }
    if (step.next !== undefined && typeof step.next !== "string") {
      if (!Array.isArray(step.next)) return `${located([...at, "next"])} must be a step name or a list of transitions`;
      for (const [i, t] of step.next.entries()) {
        if (!isRecord(t) || typeof t.to !== "string") return `${located([...at, "next", i])} must be an object with "to"`;
        const error = conditionsError(t.when, [...at, "next", i, "when"]);
        if (error) return error;
      }
    }
    const visibleError = conditionsError(step.visibleWhen, [...at, "visibleWhen"]);
    if (visibleError) return visibleError;
    if (step.fieldsVisibleWhen !== undefined) {
      if (!isRecord(step.fieldsVisibleWhen)) return `${located([...at, "fieldsVisibleWhen"])} must be an object keyed by field`;
      for (const [field, list] of Object.entries(step.fieldsVisibleWhen)) {
        const error = conditionsError(list, [...at, "fieldsVisibleWhen", field]);
        if (error) return error;
      }
    }
  }
  return undefined;
}

function conditionsError(list: unknown, path: readonly (string | number)[]): string | undefined {
  if (list === undefined) return undefined;
  if (!Array.isArray(list)) return `${located(path)} must be a list of conditions`;
  for (const [i, c] of list.entries()) {
    if (!isCondition(c)) return `${located([...path, i])} must be a condition like { "step", "field", "op", "value" }`;
  }
  return undefined;
}

export function isCondition(value: unknown): value is ConditionDefinition {
  return isRecord(value) && typeof value.step === "string" && typeof value.field === "string" && typeof value.op === "string";
}
