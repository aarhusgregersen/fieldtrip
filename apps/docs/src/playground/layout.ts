import dagre, { type EdgeLabel, type GraphLabel, type NodeLabel } from "@dagrejs/dagre";
import type { FlowGraph, StepNode, TransitionEdge } from "./graph";

export type Direction = "TB" | "LR";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Box extends Point {
  readonly width: number;
  readonly height: number;
}

export interface Layout {
  readonly nodes: ReadonlyMap<string, Box>;
  readonly edges: ReadonlyMap<string, { readonly points: readonly Point[]; readonly label: Box | undefined }>;
}

// Graph text is monospace, so its size follows from character counts without measuring the DOM.
const charWidth = { node: 8, fields: 6.6, label: 6.6 };
const lineHeight = 15;
const maxFieldsLength = 30;

export function fieldsSummary(node: StepNode): string {
  const text = node.fields.join(", ");
  return text.length > maxFieldsLength ? `${text.slice(0, maxFieldsLength - 1)}…` : text;
}

export function nodeSize(node: StepNode): { width: number; height: number } {
  const textWidth = Math.max(node.id.length * charWidth.node, fieldsSummary(node).length * charWidth.fields);
  return { width: Math.max(110, Math.ceil(textWidth) + 28), height: node.fields.length > 0 || node.missing ? 62 : 46 };
}

export function labelSize(label: string): { width: number; height: number } {
  const lines = label.split("\n");
  return {
    width: Math.ceil(Math.max(...lines.map((l) => l.length)) * charWidth.label) + 14,
    height: lines.length * lineHeight + 8,
  };
}

export function labelOf(edge: TransitionEdge): string | undefined {
  return edge.label ?? (edge.otherwise ? "otherwise" : undefined);
}

// dagre keys plain objects by these, so a step named "__proto__" or "constructor" must not reach it as is.
const nodeKey = (id: string) => `s:${id}`;
const edgeKey = (id: string) => `e:${id}`;

export function layoutGraph(graph: FlowGraph, direction: Direction): Layout {
  const g = new dagre.graphlib.Graph<GraphLabel, NodeLabel, EdgeLabel>({ multigraph: true });
  g.setGraph({ rankdir: direction, nodesep: 36, ranksep: 56, edgesep: 16, marginx: 16, marginy: 16 });
  g.setDefaultEdgeLabel(() => ({}));

  for (const node of graph.nodes) g.setNode(nodeKey(node.id), nodeSize(node));
  for (const edge of graph.edges) {
    const label = labelOf(edge);
    g.setEdge(nodeKey(edge.from), nodeKey(edge.to), label ? { ...labelSize(label), labelpos: "c" } : {}, edgeKey(edge.id));
  }
  dagre.layout(g);

  const nodes = new Map<string, Box>();
  for (const node of graph.nodes) {
    const { x = 0, y = 0, width, height } = g.node(nodeKey(node.id));
    nodes.set(node.id, { x: x - width / 2, y: y - height / 2, width, height });
  }

  const edges = new Map<string, { points: readonly Point[]; label: Box | undefined }>();
  for (const edge of graph.edges) {
    const laid = g.edge(nodeKey(edge.from), nodeKey(edge.to), edgeKey(edge.id));
    const hasLabel = labelOf(edge) !== undefined && laid.x !== undefined && laid.y !== undefined;
    edges.set(edge.id, {
      points: laid.points ?? [],
      label: hasLabel ? { x: laid.x ?? 0, y: laid.y ?? 0, width: laid.width ?? 0, height: laid.height ?? 0 } : undefined,
    });
  }
  return { nodes, edges };
}

export type LayoutResult = { readonly ok: true; readonly layout: Layout } | { readonly ok: false; readonly message: string };

// dagre recurses per rank, so a long enough chain overflows the stack; that must not take the page down.
export function tryLayout(graph: FlowGraph, direction: Direction): LayoutResult {
  try {
    return { ok: true, layout: layoutGraph(graph, direction) };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

const round = (n: number) => Math.round(n * 10) / 10;

// Straight runs with rounded corners: smooth like a spline, but never bulging into neighbouring nodes.
export function edgePath(points: readonly Point[]): string {
  const [first, ...rest] = points;
  if (!first) return "";
  const last = rest.at(-1);
  if (!last) return `M ${round(first.x)} ${round(first.y)}`;
  const midpoint = (a: Point, b: Point) => `${round((a.x + b.x) / 2)} ${round((a.y + b.y) / 2)}`;
  const corners = points
    .slice(1, -1)
    .map((p, i) => `L ${midpoint(points[i]!, p)} Q ${round(p.x)} ${round(p.y)} ${midpoint(p, points[i + 2]!)}`);
  return [`M ${round(first.x)} ${round(first.y)}`, ...corners, `L ${round(last.x)} ${round(last.y)}`].join(" ");
}

export function arrowHead(points: readonly Point[], size = 7): string {
  const tip = points.at(-1);
  const from = points.at(-2);
  if (!tip || !from) return "";
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const corner = (offset: number) =>
    `${round(tip.x - size * Math.cos(angle + offset))} ${round(tip.y - size * Math.sin(angle + offset))}`;
  return `M ${round(tip.x)} ${round(tip.y)} L ${corner(0.45)} L ${corner(-0.45)} Z`;
}
