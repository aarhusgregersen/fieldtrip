import { back, type FlowState, forecast, fromDefinition, nextSync, path, result, setInputs, start } from "@fieldtripjs/core";
import { useMemo, useState } from "react";
import type { Definition } from "../../playground/definition";
import type { FlowGraph } from "../../playground/graph";
import { arrowHead, type Box, edgePath, fieldsSummary, labelOf, type Point } from "../../playground/layout";

type Status = "taken" | "current" | "ahead" | "idle";

export interface LaidOutGraph {
  readonly graph: FlowGraph;
  readonly nodes: Readonly<Record<string, Box>>;
  readonly edges: Readonly<Record<string, { readonly points: readonly Point[]; readonly label: Box | undefined }>>;
  readonly width: number;
  readonly height: number;
}

export interface LiveFlowProps {
  readonly definition: Definition;
  readonly questions: Readonly<Record<string, string>>;
  readonly laidOut: LaidOutGraph;
}

const pairsOf = (route: readonly string[]) => new Set(route.slice(1).map((to, i) => `${route[i]}>${to}`));

export default function LiveFlow({ definition, questions, laidOut }: LiveFlowProps) {
  const flow = useMemo(() => fromDefinition(definition), [definition]);
  const [state, setState] = useState<FlowState>(() => start(flow));

  const taken = path(state);
  const complete = state.status === "complete";
  const ahead = complete ? [] : forecast(flow, state).slice(taken.length - 1);
  const takenPairs = pairsOf(taken);
  const aheadPairs = pairsOf(ahead);

  const stepStatus = (id: string): Status => {
    if (id === state.current) return complete ? "taken" : "current";
    if (taken.includes(id)) return "taken";
    if (ahead.includes(id)) return "ahead";
    return "idle";
  };
  const edgeStatus = (from: string, to: string): Status =>
    takenPairs.has(`${from}>${to}`) ? "taken" : aheadPairs.has(`${from}>${to}`) ? "ahead" : "idle";

  // A step without fields has nothing to ask, so the demo passes through it in both directions.
  const fieldless = (s: FlowState) => Object.keys(definition.steps[s.current]?.fields ?? {}).length === 0;

  const choose = (field: string, option: string) => {
    let moved = nextSync(flow, setInputs(flow, state, { [field]: option })).state;
    while (moved.status === "active" && fieldless(moved)) moved = nextSync(flow, moved).state;
    setState(moved);
  };

  const goBack = () => {
    let previous = back(flow, state);
    while (fieldless(previous) && previous.history.length > 0) previous = back(flow, previous);
    setState(previous);
  };

  const fields = Object.entries(definition.steps[state.current]?.fields ?? {});
  const answers = state.inputs[state.current] ?? {};

  return (
    <div className="home-live">
      <div className="home-live-panel" aria-live="polite">
        <ol className="home-live-trail" aria-label="Steps taken">
          {taken.map((step) => (
            <li key={step} data-status={stepStatus(step)}>
              {step}
            </li>
          ))}
        </ol>

        {complete ? (
          <div className="home-live-card">
            <p className="home-live-question">Done. This is the result:</p>
            <pre className="home-live-result">{JSON.stringify(result(flow, state), null, 2)}</pre>
            <p className="home-live-hint">Go back and change an answer: the abandoned branch never leaks into the result.</p>
          </div>
        ) : (
          <div className="home-live-card" key={state.current}>
            {fields.map(([field, spec]) => (
              <fieldset key={field} className="home-live-field">
                <legend className="home-live-question">{questions[state.current] ?? field}</legend>
                <div className="home-live-options">
                  {"options" in spec &&
                    spec.options.map((option) => (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={answers[field] === option}
                        onClick={() => choose(field, option)}
                      >
                        {option}
                      </button>
                    ))}
                </div>
              </fieldset>
            ))}
          </div>
        )}

        <div className="home-live-controls">
          <button type="button" onClick={goBack} disabled={taken.length === 1 && !complete}>
            ← Back
          </button>
          <button type="button" onClick={() => setState(start(flow))} disabled={taken.length === 1 && !complete}>
            Start over
          </button>
        </div>
      </div>

      <svg
        className="home-live-graph"
        viewBox={`0 0 ${laidOut.width} ${laidOut.height}`}
        role="img"
        aria-label={`Flow graph. Path so far: ${taken.join(", ")}`}
      >
        {laidOut.graph.edges.map((edge) => {
          const laid = laidOut.edges[edge.id];
          if (!laid) return null;
          const status = edgeStatus(edge.from, edge.to);
          return (
            <g key={edge.id} className="home-edge" data-status={status}>
              <path className="home-edge-line" d={edgePath(laid.points)} />
              <path className="home-edge-arrow" d={arrowHead(laid.points)} />
            </g>
          );
        })}
        {laidOut.graph.edges.map((edge) => {
          const box = laidOut.edges[edge.id]?.label;
          const label = labelOf(edge);
          if (!box || !label) return null;
          return (
            <g key={edge.id} className="home-edge-label" data-status={edgeStatus(edge.from, edge.to)}>
              <rect x={box.x - box.width / 2} y={box.y - box.height / 2} width={box.width} height={box.height} rx={4} />
              <text x={box.x} y={box.y} dominantBaseline="central" textAnchor="middle">
                {label}
              </text>
            </g>
          );
        })}
        {laidOut.graph.nodes.map((step) => {
          const box = laidOut.nodes[step.id];
          if (!box) return null;
          const fields = fieldsSummary(step);
          return (
            <g key={step.id} className="home-node" data-status={stepStatus(step.id)}>
              <rect x={box.x} y={box.y} width={box.width} height={box.height} rx={10} />
              <text className="home-node-name" x={box.x + box.width / 2} y={box.y + (fields ? 24 : box.height / 2)} dominantBaseline="central" textAnchor="middle">
                {step.id}
              </text>
              {fields && (
                <text className="home-node-fields" x={box.x + box.width / 2} y={box.y + 44} dominantBaseline="central" textAnchor="middle">
                  {fields}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
