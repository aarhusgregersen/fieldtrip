import type { ConditionDefinition, DefinitionIssue } from "@fieldtripjs/core";
import { type Definition, isCondition, transitionsOf } from "./definition";

export interface StepNode {
  readonly id: string;
  readonly fields: readonly string[];
  readonly start: boolean;
  readonly terminal: boolean;
  readonly hideable: boolean;
  readonly missing: boolean;
}

export interface TransitionEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string | undefined;
  readonly otherwise: boolean;
}

export interface FlowGraph {
  readonly nodes: readonly StepNode[];
  readonly edges: readonly TransitionEdge[];
}

export const edgeId = (from: string, index: number) => `${from}#${index}`;

export function graphOf(definition: Definition): FlowGraph {
  const steps = Object.entries(definition.steps);
  const endsDeclared = steps.some(([, step]) => step.end === true);
  const nodes: StepNode[] = steps.map(([id, step]) => ({
    id,
    fields: Object.keys(step.fields ?? {}),
    start: id === definition.start,
    terminal: transitionsOf(step).length === 0 && (step.end === true || !endsDeclared),
    hideable: (step.visibleWhen?.length ?? 0) > 0,
    missing: false,
  }));

  const edges = steps.flatMap(([from, step]) => {
    const transitions = transitionsOf(step);
    const branching = transitions.some((t) => t.when?.length);
    return transitions.map((t, index): TransitionEdge => {
      const conditional = (t.when?.length ?? 0) > 0;
      return {
        id: edgeId(from, index),
        from,
        to: t.to,
        label: conditional ? t.when?.map((c) => conditionLabel(c, from)).join("\nand ") : undefined,
        otherwise: branching && !conditional,
      };
    });
  });

  const known = new Set(nodes.map((n) => n.id));
  const missing = [...new Set(edges.map((e) => e.to).filter((to) => !known.has(to)))];
  for (const id of missing) {
    nodes.push({ id, fields: [], start: false, terminal: false, hideable: false, missing: true });
  }
  return { nodes, edges };
}

const symbols: ReadonlyMap<string, string> = new Map([
  ["equals", "="],
  ["notEquals", "≠"],
  ["greaterThan", ">"],
  ["lessThan", "<"],
  ["contains", "contains"],
]);

const unary: ReadonlyMap<string, string> = new Map([
  ["isChecked", "checked"],
  ["isNotChecked", "not checked"],
  ["isEmpty", "empty"],
  ["isNotEmpty", "not empty"],
]);

const maxValueLength = 24;

export function conditionLabel(condition: ConditionDefinition, from: string): string {
  const subject = condition.step === from ? condition.field : `${condition.step}.${condition.field}`;
  const state = unary.get(condition.op);
  if (state) return `${subject} ${state}`;
  return `${subject} ${symbols.get(condition.op) ?? condition.op} ${valueLabel(condition.value)}`;
}

function valueLabel(value: unknown): string {
  const text = typeof value === "string" && value.trim() === value && value !== "" ? value : JSON.stringify(value) ?? "?";
  return text.length > maxValueLength ? `${text.slice(0, maxValueLength - 1)}…` : text;
}

export interface Highlight {
  readonly steps: ReadonlySet<string>;
  readonly edges: ReadonlySet<string>;
}

export function issueHighlight(issue: DefinitionIssue, definition: Definition, graph: FlowGraph): Highlight {
  const [root, step, section, index] = issue.path;
  if (root !== "steps" || typeof step !== "string") return { steps: new Set(), edges: new Set() };

  const steps = new Set([step]);
  const referenced = conditionAt(definition, issue.path);
  if (referenced && Object.hasOwn(definition.steps, referenced.step)) steps.add(referenced.step);

  const outgoing = graph.edges.filter((e) => e.from === step);
  const edges =
    section !== "next" ? [] : typeof index === "number" ? outgoing.filter((e) => e.id === edgeId(step, index)) : outgoing;
  for (const edge of edges) if (!Object.hasOwn(definition.steps, edge.to)) steps.add(edge.to);
  return { steps, edges: new Set(edges.map((e) => e.id)) };
}

function conditionAt(definition: Definition, path: DefinitionIssue["path"]): ConditionDefinition | undefined {
  let node: unknown = definition;
  let found: ConditionDefinition | undefined;
  for (const segment of path) {
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, segment)) break;
    node = (node as Record<string | number, unknown>)[segment];
    if (isCondition(node)) found = node;
  }
  return found;
}

export function routeHighlight(route: readonly string[], graph: FlowGraph): Highlight {
  const hops = new Set(route.slice(1).map((to, i) => `${route[i]}\u0000${to}`));
  return {
    steps: new Set(route),
    edges: new Set(graph.edges.filter((e) => hops.has(`${e.from}\u0000${e.to}`)).map((e) => e.id)),
  };
}

export function stepHighlight(step: string, graph: FlowGraph): Highlight {
  const touching = graph.edges.filter((e) => e.from === step || e.to === step);
  return { steps: new Set([step]), edges: new Set(touching.map((e) => e.id)) };
}

export type Severity = DefinitionIssue["severity"];

export function severityByStep(issues: readonly DefinitionIssue[]): ReadonlyMap<string, Severity> {
  const severities = new Map<string, Severity>();
  for (const issue of issues) {
    const [root, step] = issue.path;
    if (root !== "steps" || typeof step !== "string") continue;
    if (severities.get(step) !== "error") severities.set(step, issue.severity);
  }
  return severities;
}

export function issuesAbout(step: string, issues: readonly DefinitionIssue[], definition: Definition, graph: FlowGraph): number[] {
  return issues.flatMap((issue, index) => (issueHighlight(issue, definition, graph).steps.has(step) ? [index] : []));
}
