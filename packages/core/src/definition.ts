import { analyze, closure, type Diagnostic } from "./analyze.js";
import { compileStep, type Fields, type Flow, FlowDefinitionError, type Transition, validateFlow } from "./define.js";
import { type BuiltInField, builtInSchema, isBuiltInField, parseNumber } from "./fields.js";
import type { StandardSchemaV1 } from "./standard-schema.js";

export const operators = [
  "equals",
  "notEquals",
  "contains",
  "greaterThan",
  "lessThan",
  "isChecked",
  "isNotChecked",
  "isEmpty",
  "isNotEmpty",
] as const;

export type Operator = (typeof operators)[number];

const comparing: ReadonlySet<string> = new Set<Operator>(["equals", "notEquals", "contains", "greaterThan", "lessThan"]);
const numeric: ReadonlySet<string> = new Set<Operator>(["greaterThan", "lessThan"]);

export interface ConditionDefinition {
  readonly step: string;
  readonly field: string;
  readonly op: Operator;
  readonly value?: unknown;
}

export interface TransitionDefinition {
  // Comes back in issues, so a consumer can find its own rule after reordering `next`.
  readonly id?: string;
  readonly to: string;
  // All conditions must hold; express OR as separate transitions.
  readonly when?: readonly ConditionDefinition[];
}

export interface StepDefinition<FD> {
  readonly fields?: Readonly<Record<string, FD>>;
  readonly visibleWhen?: readonly ConditionDefinition[];
  readonly fieldsVisibleWhen?: Readonly<Record<string, readonly ConditionDefinition[]>>;
  readonly next?: string | readonly TransitionDefinition[];
  // Once any step sets `end`, a step without `next` that doesn't is a dead end instead of a finish.
  readonly end?: boolean;
}

export interface FlowDefinition<FD> {
  readonly id?: string;
  readonly start: string;
  readonly steps: Readonly<Record<string, StepDefinition<FD>>>;
}

export interface FromDefinitionOptions<FD> {
  readonly schema: (field: FD, at: { readonly step: string; readonly field: string }) => StandardSchemaV1;
}

export type DefinitionIssueKind =
  | "unknown-start"
  | "unknown-target"
  | "unknown-step"
  | "unknown-field"
  | "invalid-field"
  | "unknown-operator"
  | "invalid-value"
  | "never-answered"
  | "maybe-unanswered"
  | "impossible-value"
  | "end-with-next"
  | Diagnostic["kind"];

// Errors stop `fromDefinition`; warnings compile but probably don't do what was meant.
export interface DefinitionIssue {
  readonly severity: "error" | "warning";
  readonly kind: DefinitionIssueKind;
  readonly path: readonly (string | number)[];
  readonly message: string;
  // What the issue is about, so a consumer can describe it without parsing `path`.
  readonly step?: string;
  readonly transition?: { readonly index: number; readonly to: string; readonly id?: string };
  // The field a `fieldsVisibleWhen` rule or field definition is for; the field a condition reads is `condition.field`.
  readonly field?: string;
  readonly condition?: ConditionDefinition;
  // How a condition behaves despite what it says: for never-answered and impossible-value.
  readonly outcome?: "always" | "never";
}

type About = Omit<DefinitionIssue, "severity" | "kind" | "path" | "message">;

// Without `schema`, every field must be a built-in kind; with it, `schema` maps every field and can call `builtInSchema`.
export function fromDefinition(
  definition: FlowDefinition<BuiltInField>,
  options?: Partial<FromDefinitionOptions<BuiltInField>>,
): Flow;
export function fromDefinition<FD>(definition: FlowDefinition<FD>, options: FromDefinitionOptions<FD>): Flow;
export function fromDefinition<FD>(definition: FlowDefinition<FD>, options: Partial<FromDefinitionOptions<FD>> = {}): Flow {
  const fields = compileFields(definition, options.schema ?? ((fd) => builtInSchema(fd as BuiltInField)));
  const error = [...structuralIssues(definition, fields.schemas), ...fields.issues].find((i) => i.severity === "error");
  if (error) throw new FlowDefinitionError(error.message);
  return compile(definition, fields.schemas);
}

// Collects every problem instead of throwing on the first, so a form builder or an agent can fix them in one go.
// Without `schema`, fields with a `kind` are checked as built-in kinds and other fields aren't checked.
export function checkDefinition<FD>(
  definition: FlowDefinition<FD>,
  options: Partial<FromDefinitionOptions<FD>> = {},
): DefinitionIssue[] {
  const fields = compileFields(
    definition,
    options.schema ?? ((fd) => (isBuiltInField(fd) ? builtInSchema(fd as BuiltInField) : undefined)),
  );
  const issues = [...structuralIssues(definition, fields.schemas), ...fields.issues];
  const compilable = !issues.some((i) => uncompilable.has(i.kind));
  if (!compilable) return issues;
  return [...issues, ...analysisIssues(definition, compile(definition, {})), ...answerIssues(definition, fields.schemas)];
}

const uncompilable: ReadonlySet<DefinitionIssueKind> = new Set(["unknown-start", "unknown-target", "end-with-next"]);

function compile<FD>(definition: FlowDefinition<FD>, schemas: Schemas): Flow {
  const steps = Object.fromEntries(
    Object.entries(definition.steps).map(([name, s]) => {
      const fields: Fields = Object.fromEntries(
        Object.keys(s.fields ?? {}).map((field) => [field, schemas[name]?.[field] ?? unvalidated]),
      );
      const parsed = (conditions: readonly ConditionDefinition[]) => conditions.map((c) => ({ ...c, value: expected(c, schemas) }));
      const transitions: Transition[] = transitionsOf(s).map((t) => {
        if (!t.when?.length) return { to: t.to };
        const when = parsed(t.when);
        return { to: t.to, when: (_: unknown, all: AllValues) => matchesAll(when, all) };
      });
      const visible = s.visibleWhen?.length ? parsed(s.visibleWhen) : undefined;
      const visibleWhen = visible ? (all: AllValues) => matchesAll(visible, all) : undefined;
      const fieldsVisibleWhen = Object.fromEntries(
        Object.entries(s.fieldsVisibleWhen ?? {}).map(([field, conditions]) => {
          const when = parsed(conditions);
          return [field, (_: unknown, all: AllValues) => matchesAll(when, all)];
        }),
      );
      return [name, compileStep({ fields, transitions, visibleWhen, fieldsVisibleWhen, end: s.end })];
    }),
  );
  return validateFlow({ id: definition.id, start: definition.start, steps });
}

const parsing: ReadonlySet<string> = new Set<Operator>(["equals", "notEquals", "greaterThan", "lessThan"]);

// Answers are parsed by their field's schema, so the compared value is too: "18" against a number field means 18.
// `contains` compares one item or substring, which the field's schema doesn't describe.
function expected(c: ConditionDefinition, schemas: Schemas): unknown {
  const schema = schemas[c.step]?.[c.field];
  if (!schema || c.value === undefined || !parsing.has(c.op)) return c.value;
  const result = schema["~standard"].validate(c.value);
  if (result instanceof Promise) {
    result.catch(() => {});
    return c.value;
  }
  return result.issues ? c.value : result.value;
}

function transitionsOf<FD>(step: StepDefinition<FD>): readonly TransitionDefinition[] {
  const next = step.next ?? [];
  return typeof next === "string" ? [{ to: next }] : next;
}

type AllValues = Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>>;

export function matchesAll(conditions: readonly ConditionDefinition[], all: AllValues): boolean {
  return conditions.every((c) => matches(c, all[c.step]?.[c.field]));
}

export function matches(condition: ConditionDefinition, actual: unknown): boolean {
  const expected = condition.value;
  switch (condition.op) {
    case "equals":
      return isEqual(actual, expected);
    case "notEquals":
      return !isEqual(actual, expected);
    case "contains":
      if (Array.isArray(actual)) return actual.some((item) => isEqual(item, expected));
      return typeof actual === "string" && typeof expected === "string" && actual.includes(expected);
    case "greaterThan":
    case "lessThan": {
      const [a, b] = [parseNumber(actual), parseNumber(expected)];
      if (a === undefined || b === undefined) return false;
      return condition.op === "greaterThan" ? a > b : a < b;
    }
    case "isChecked":
      return actual === true;
    case "isNotChecked":
      return actual !== true;
    case "isEmpty":
      return isEmpty(actual);
    case "isNotEmpty":
      return !isEmpty(actual);
  }
}

function isEqual(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => isEqual(x, b[i]));
  return Object.is(a, b);
}

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

const unvalidated: StandardSchemaV1 = { "~standard": { version: 1, vendor: "fieldtrip", validate: (value) => ({ value }) } };

const has = (record: object | undefined, key: string) => record !== undefined && Object.hasOwn(record, key);

function issue(severity: DefinitionIssue["severity"]) {
  return (kind: DefinitionIssueKind, path: DefinitionIssue["path"], message: string, about: About = {}): DefinitionIssue => ({
    severity,
    kind,
    path,
    message,
    ...about,
  });
}

function aboutTransition(t: TransitionDefinition, index: number): NonNullable<About["transition"]> {
  return t.id === undefined ? { index, to: t.to } : { index, to: t.to, id: t.id };
}

// Where a list of conditions sits: its path, and what an issue in it is about.
interface Site {
  readonly path: DefinitionIssue["path"];
  readonly about: About;
}

const transitionSite = (step: string, t: TransitionDefinition, i: number): Site => ({
  path: ["steps", step, "next", i, "when"],
  about: { step, transition: aboutTransition(t, i) },
});
const visibleSite = (step: string): Site => ({ path: ["steps", step, "visibleWhen"], about: { step } });
const fieldSite = (step: string, field: string): Site => ({
  path: ["steps", step, "fieldsVisibleWhen", field],
  about: { step, field },
});

const conditionAt = (site: Site, c: ConditionDefinition, i: number, ...rest: string[]) => ({
  path: [...site.path, i, ...rest],
  about: { ...site.about, condition: c },
});

const error = issue("error");
const warning = issue("warning");

// Definitions come from a database or an LLM, so the type system can't catch references to missing steps or fields.
function structuralIssues<FD>(definition: FlowDefinition<FD>, schemas: Schemas): DefinitionIssue[] {
  const issues: DefinitionIssue[] = [];

  if (!has(definition.steps, definition.start)) {
    issues.push(error("unknown-start", ["start"], `Start step "${definition.start}" does not exist`));
  }

  for (const [name, step] of Object.entries(definition.steps)) {
    const path = ["steps", name];
    const conditions = (site: Site, list: readonly ConditionDefinition[] | undefined) =>
      list?.forEach((c, i) => issues.push(...conditionIssues(definition, schemas, name, c, site, i)));

    if (typeof step.next === "string") {
      if (!has(definition.steps, step.next)) {
        issues.push(
          error("unknown-target", [...path, "next"], `Step "${name}" transitions to unknown step "${step.next}"`, {
            step: name,
            transition: { index: 0, to: step.next },
          }),
        );
      }
    } else {
      step.next?.forEach((t, i) => {
        if (!has(definition.steps, t.to)) {
          issues.push(
            error("unknown-target", [...path, "next", i, "to"], `Step "${name}" transitions to unknown step "${t.to}"`, {
              step: name,
              transition: aboutTransition(t, i),
            }),
          );
        }
        conditions(transitionSite(name, t, i), t.when);
      });
    }

    conditions(visibleSite(name), step.visibleWhen);

    for (const [field, list] of Object.entries(step.fieldsVisibleWhen ?? {})) {
      if (!has(step.fields, field)) {
        issues.push(
          error(
            "unknown-field",
            [...path, "fieldsVisibleWhen", field],
            `Visibility rule on step "${name}" refers to unknown field "${field}"`,
            { step: name, field },
          ),
        );
      }
      conditions(fieldSite(name, field), list);
    }

    if (step.end && transitionsOf(step).length > 0) {
      issues.push(error("end-with-next", [...path, "end"], `Step "${name}" ends the flow but has transitions`, { step: name }));
    }
  }
  return issues;
}

function conditionIssues<FD>(
  definition: FlowDefinition<FD>,
  schemas: Schemas,
  step: string,
  c: ConditionDefinition,
  site: Site,
  i: number,
): DefinitionIssue[] {
  const issues: DefinitionIssue[] = [];
  const of = (part: string) => conditionAt(site, c, i, part);
  const target = definition.steps[c.step];
  if (!has(definition.steps, c.step)) {
    const { path, about } = of("step");
    issues.push(error("unknown-step", path, `Condition on step "${step}" refers to unknown step "${c.step}"`, about));
  } else if (!has(target?.fields, c.field)) {
    const { path, about } = of("field");
    issues.push(error("unknown-field", path, `Condition on step "${step}" refers to unknown field "${c.step}.${c.field}"`, about));
  }

  if (!(operators as readonly string[]).includes(c.op)) {
    const { path, about } = of("op");
    issues.push(
      warning("unknown-operator", path, `Unknown operator "${c.op}" never matches; use one of ${operators.join(", ")}`, {
        ...about,
        outcome: "never",
      }),
    );
  } else if (comparing.has(c.op) && c.value === undefined) {
    const { path, about } = of("value");
    issues.push(warning("invalid-value", path, `Operator "${c.op}" needs a value to compare with`, about));
  } else if (numeric.has(c.op) && parseNumber(expected(c, schemas)) === undefined) {
    const { path, about } = of("value");
    issues.push(
      warning(
        "invalid-value",
        path,
        `Operator "${c.op}" compares numbers, and ${JSON.stringify(c.value)} doesn't parse as one, so it never matches`,
        { ...about, outcome: "never" },
      ),
    );
  }
  return issues;
}

type Schemas = Readonly<Record<string, Readonly<Record<string, StandardSchemaV1>>>>;

function compileFields<FD>(
  definition: FlowDefinition<FD>,
  schema: (field: FD, at: { readonly step: string; readonly field: string }) => StandardSchemaV1 | undefined,
): { issues: DefinitionIssue[]; schemas: Schemas } {
  const issues: DefinitionIssue[] = [];
  const schemas: Record<string, Record<string, StandardSchemaV1>> = {};
  for (const [step, s] of Object.entries(definition.steps)) {
    schemas[step] = {};
    for (const [field, fd] of Object.entries(s.fields ?? {})) {
      try {
        const compiled = schema(fd, { step, field });
        if (compiled) schemas[step][field] = compiled;
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        issues.push(
          error("invalid-field", ["steps", step, "fields", field], `Field "${step}.${field}" is invalid: ${reason}`, { step, field }),
        );
      }
    }
  }
  return { issues, schemas };
}

function analysisIssues<FD>(definition: FlowDefinition<FD>, flow: Flow): DefinitionIssue[] {
  const deadSoFar = new Map<string, number>();
  return analyze(flow).map((d) => {
    const at = ["steps", d.step];
    const about = { step: d.step };
    switch (d.kind) {
      case "unreachable":
        return warning(d.kind, at, `Step "${d.step}" can't be reached from the start step "${definition.start}"`, about);
      case "cannot-finish":
        return warning(d.kind, at, `No route from step "${d.step}" reaches a step that ends the flow`, about);
      case "dead-end":
        return warning(
          d.kind,
          at,
          `Step "${d.step}" has no transitions and doesn't end the flow, so a user who gets there is stuck; add "next" or "end: true"`,
          about,
        );
      case "no-fallback":
        return warning(
          d.kind,
          [...at, "next"],
          `Every transition from step "${d.step}" has conditions, so a user who matches none gets stuck; add a last transition without "when"`,
          about,
        );
      case "dead-transition": {
        // `analyze` lists every transition after the first unconditional one, in order.
        const transitions = transitionsOf(definition.steps[d.step]!);
        const seen = deadSoFar.get(d.step) ?? 0;
        deadSoFar.set(d.step, seen + 1);
        const index = transitions.findIndex((t) => !t.when?.length) + 1 + seen;
        return warning(
          d.kind,
          [...at, "next", index],
          `Transition from step "${d.step}" to "${d.to}" comes after one without conditions, so it is never taken`,
          { ...about, transition: aboutTransition(transitions[index]!, index) },
        );
      }
    }
  });
}

// Where a condition sits decides which answers exist: transitions also see their own step, visibility rules don't.
type Place = "transition" | "visibleWhen" | "fieldsVisibleWhen";

function answerIssues<FD>(definition: FlowDefinition<FD>, schemas: Schemas): DefinitionIssue[] {
  const graph = graphOf(definition);
  const issues: DefinitionIssue[] = [];
  for (const [name, step] of Object.entries(definition.steps)) {
    if (!graph.reachable.has(name)) continue;
    const check = (place: Place, site: Site, list: readonly ConditionDefinition[] | undefined) =>
      list?.forEach((c, i) => issues.push(...answerIssuesOf(definition, schemas, graph, name, place, c, site, i)));

    if (typeof step.next !== "string") step.next?.forEach((t, i) => check("transition", transitionSite(name, t, i), t.when));
    check("visibleWhen", visibleSite(name), step.visibleWhen);
    for (const [field, list] of Object.entries(step.fieldsVisibleWhen ?? {})) check("fieldsVisibleWhen", fieldSite(name, field), list);
  }
  return issues;
}

function answerIssuesOf<FD>(
  definition: FlowDefinition<FD>,
  schemas: Schemas,
  graph: Graph,
  step: string,
  place: Place,
  c: ConditionDefinition,
  site: Site,
  i: number,
): DefinitionIssue[] {
  const { path, about } = conditionAt(site, c, i);
  const source = definition.steps[c.step];
  if (!source || !has(definition.steps, c.step) || !has(source.fields, c.field)) return [];

  const answer = `"${c.step}.${c.field}"`;
  const own = c.step === step && place !== "visibleWhen";
  if (!own && !graph.answeredBefore(c.step, step)) {
    const outcome = matches(c, undefined) ? "always" : "never";
    return [
      warning(
        "never-answered",
        path,
        `Step "${c.step}" is never answered before step "${step}", so ${answer} is always missing and ${c.op} ${outcome} matches`,
        { ...about, outcome },
      ),
    ];
  }

  const issues: DefinitionIssue[] = [];
  const missing = whyMissing(source, graph, step, place, c, own);
  if (missing && matches(c, undefined)) {
    issues.push(warning("maybe-unanswered", path, `${missing}, and ${c.op} matches a missing answer`, about));
  }

  const schema = schemas[c.step]?.[c.field];
  if (schema && (c.op === "equals" || c.op === "notEquals") && c.value !== undefined && !accepts(schema, c.value)) {
    const outcome = c.op === "equals" ? "never" : "always";
    issues.push(
      warning(
        "impossible-value",
        [...path, "value"],
        `${JSON.stringify(c.value)} is never an answer to ${answer}, so ${c.op} ${outcome} matches`,
        { ...about, outcome },
      ),
    );
  }
  return issues;
}

function whyMissing<FD>(
  source: StepDefinition<FD>,
  graph: Graph,
  step: string,
  place: Place,
  c: ConditionDefinition,
  own: boolean,
): string | undefined {
  // While typing, a step's own fields are missing until they parse; reacting to that is the point.
  if (own && place === "fieldsVisibleWhen") return undefined;
  if (has(source.fieldsVisibleWhen, c.field)) return `"${c.step}.${c.field}" can be hidden`;
  if (own) return undefined;
  if (source.visibleWhen?.length) return `Step "${c.step}" is skipped when its visibleWhen doesn't hold`;
  if (!graph.dominates(c.step, step)) return `Some routes reach step "${step}" without passing step "${c.step}"`;
  return undefined;
}

function accepts(schema: StandardSchemaV1, value: unknown): boolean {
  const result = schema["~standard"].validate(value);
  if (result instanceof Promise) {
    result.catch(() => {});
    return true;
  }
  return !result.issues;
}

interface Graph {
  readonly reachable: ReadonlySet<string>;
  readonly answeredBefore: (step: string, at: string) => boolean;
  readonly dominates: (step: string, at: string) => boolean;
}

function graphOf<FD>(definition: FlowDefinition<FD>): Graph {
  const successors = (s: string) => transitionsOf(definition.steps[s]!).map((t) => t.to);
  const reachable = closure([definition.start], successors);
  const dominators = dominatorsOf(definition.start, reachable, successors);
  const after = new Map<string, Set<string>>();
  const strictlyAfter = (s: string) => {
    if (!after.has(s)) after.set(s, closure(successors(s), successors));
    return after.get(s)!;
  };
  return {
    reachable,
    answeredBefore: (step, at) => reachable.has(step) && strictlyAfter(step).has(at),
    dominates: (step, at) => step !== at && (dominators.get(at)?.has(step) ?? false),
  };
}

// A step dominates another when every route from the start to the other passes through it.
function dominatorsOf(
  start: string,
  nodes: ReadonlySet<string>,
  successors: (s: string) => readonly string[],
): Map<string, Set<string>> {
  const predecessors = new Map([...nodes].map((n) => [n, [] as string[]]));
  for (const n of nodes) for (const s of successors(n)) predecessors.get(s)?.push(n);

  const dominators = new Map([...nodes].map((n) => [n, n === start ? new Set([start]) : new Set(nodes)]));
  for (let changed = true; changed; ) {
    changed = false;
    for (const n of nodes) {
      if (n === start) continue;
      const [first, ...rest] = predecessors.get(n)!.map((p) => dominators.get(p)!);
      const next = new Set([n, ...[...first!].filter((d) => rest.every((set) => set.has(d)))]);
      if (next.size !== dominators.get(n)!.size) {
        dominators.set(n, next);
        changed = true;
      }
    }
  }
  return dominators;
}
