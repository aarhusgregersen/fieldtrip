import {
  Background,
  Controls,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  Handle,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  useReactFlow,
} from "@xyflow/react";
import { useEffect, useMemo } from "react";
import type { FlowGraph, Highlight, Severity, StepNode } from "../../playground/graph";
import { arrowHead, type Box, type Direction, edgePath, fieldsSummary, type Layout, labelOf, type Point } from "../../playground/layout";

type Emphasis = "active" | "dimmed" | "none";

type StepFlowNode = Node<
  {
    step: StepNode;
    severity: Severity | undefined;
    emphasis: Emphasis;
    selected: boolean;
    direction: Direction;
  },
  "step"
>;

type TransitionFlowEdge = Edge<
  { points: readonly Point[]; label: string | undefined; labelBox: Box | undefined; otherwise: boolean; emphasis: Emphasis },
  "transition"
>;

const tagsOf = (step: StepNode) =>
  [step.start && "start", step.terminal && "end", step.hideable && "visibleWhen", step.missing && "missing"].filter(
    (tag): tag is string => typeof tag === "string",
  );

function StepNodeView({ data }: NodeProps<StepFlowNode>) {
  const { step, severity, emphasis, selected, direction } = data;
  const tags = tagsOf(step);
  const fields = fieldsSummary(step);
  const vertical = direction === "TB";
  return (
    <>
      <Handle type="target" position={vertical ? Position.Top : Position.Left} isConnectable={false} />
      <button
        type="button"
        className="ftp-node"
        data-start={step.start || undefined}
        data-terminal={step.terminal || undefined}
        data-missing={step.missing || undefined}
        data-severity={severity}
        data-emphasis={emphasis}
        aria-pressed={selected}
        aria-label={`Step ${step.id}${tags.length ? ` (${tags.join(", ")})` : ""}${severity ? `, has ${severity}s` : ""}`}
      >
        {tags.length > 0 && (
          <span className="ftp-node-tags">
            {tags.map((tag) => (
              <span key={tag} className="ftp-tag" data-tag={tag}>
                {tag}
              </span>
            ))}
          </span>
        )}
        <span className="ftp-node-name">{step.id}</span>
        {step.missing ? (
          <span className="ftp-node-fields">not in steps</span>
        ) : (
          fields && <span className="ftp-node-fields">{fields}</span>
        )}
      </button>
      <Handle type="source" position={vertical ? Position.Bottom : Position.Right} isConnectable={false} />
    </>
  );
}

function TransitionEdgeView({ data }: EdgeProps<TransitionFlowEdge>) {
  if (!data) return null;
  const { points, label, labelBox, otherwise, emphasis } = data;
  return (
    <>
      <path className="ftp-edge" data-emphasis={emphasis} data-otherwise={otherwise || undefined} d={edgePath(points)} />
      <path className="ftp-arrow" data-emphasis={emphasis} d={arrowHead(points)} />
      {label && labelBox && (
        <EdgeLabelRenderer>
          <div
            className="ftp-edge-label"
            data-emphasis={emphasis}
            data-otherwise={otherwise || undefined}
            style={{
              width: labelBox.width,
              height: labelBox.height,
              transform: `translate(-50%, -50%) translate(${labelBox.x}px, ${labelBox.y}px)`,
            }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const nodeTypes = { step: StepNodeView };
const fitOptions = { padding: "24px" } as const;
const edgeTypes = { transition: TransitionEdgeView };

const emphasisOf = (highlight: Highlight | undefined, set: "steps" | "edges", id: string): Emphasis =>
  !highlight ? "none" : highlight[set].has(id) ? "active" : "dimmed";

export interface FlowGraphViewProps {
  readonly graph: FlowGraph;
  readonly layout: Layout;
  readonly direction: Direction;
  readonly severities: ReadonlyMap<string, Severity>;
  readonly highlight: Highlight | undefined;
  readonly selectedStep: string | undefined;
  readonly onSelectStep: (step: string) => void;
  readonly onClear: () => void;
}

export function FlowGraphView({ graph, layout, direction, severities, highlight, selectedStep, onSelectStep, onClear }: FlowGraphViewProps) {
  const nodes = useMemo(
    () =>
      graph.nodes.flatMap((step): StepFlowNode[] => {
        const box = layout.nodes.get(step.id);
        if (!box) return [];
        return [
          {
            id: step.id,
            type: "step",
            position: { x: box.x, y: box.y },
            width: box.width,
            height: box.height,
            style: { width: box.width, height: box.height },
            data: {
              step,
              severity: severities.get(step.id),
              emphasis: emphasisOf(highlight, "steps", step.id),
              selected: selectedStep === step.id,
              direction,
            },
          },
        ];
      }),
    [graph, layout, severities, highlight, selectedStep, direction],
  );

  const edges = useMemo(
    () =>
      graph.edges.map((edge): TransitionFlowEdge => {
        const laid = layout.edges.get(edge.id);
        const emphasis = emphasisOf(highlight, "edges", edge.id);
        return {
          id: edge.id,
          type: "transition",
          source: edge.from,
          target: edge.to,
          zIndex: emphasis === "active" ? 1 : 0,
          data: { points: laid?.points ?? [], label: labelOf(edge), labelBox: laid?.label, otherwise: edge.otherwise, emphasis },
        };
      }),
    [graph, layout, highlight],
  );

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      nodesDraggable={false}
      nodesConnectable={false}
      nodesFocusable={false}
      edgesFocusable={false}
      elementsSelectable={false}
      fitView
      fitViewOptions={fitOptions}
      minZoom={0.15}
      maxZoom={2}
      onNodeClick={(_, node) => onSelectStep(node.id)}
      onPaneClick={onClear}
      aria-label="Flow graph"
    >
      <FitOnChange structure={`${direction}|${graph.nodes.map((n) => n.id).join("|")}`} />
      <Background gap={18} size={1} />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}

function FitOnChange({ structure }: { structure: string }) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    const frame = requestAnimationFrame(() => void fitView({ ...fitOptions, duration: 200 }));
    return () => cancelAnimationFrame(frame);
  }, [structure, fitView]);
  return null;
}
