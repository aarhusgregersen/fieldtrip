import "@xyflow/react/dist/style.css";
import "./playground.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Evaluation, evaluate, located, pathLimit } from "../../playground/definition";
import { formatJson } from "../../playground/format";
import {
  type FlowGraph,
  graphOf,
  type Highlight,
  issueHighlight,
  issuesAbout,
  routeHighlight,
  severityByStep,
  stepHighlight,
} from "../../playground/graph";
import { type Direction, type Layout, tryLayout } from "../../playground/layout";
import { presets, presetText } from "../../playground/presets";
import { decodeShare, encodeShare, type Shared } from "../../playground/share";
import { FlowGraphView } from "./FlowGraph";

type Focus =
  | { readonly kind: "issue"; readonly index: number }
  | { readonly kind: "step"; readonly step: string }
  | { readonly kind: "route"; readonly index: number };

const debounceMs = 250;
const [defaultPreset] = presets;
const texts = new Map(presets.map((p) => [p.id, presetText(p)]));
const presetOf = (text: string) => presets.find((p) => texts.get(p.id) === text);

const sameFocus = (a: Focus | undefined, b: Focus) => JSON.stringify(a) === JSON.stringify(b);

async function textFromHash(): Promise<{ text: string; notice?: string }> {
  const fallback = texts.get(defaultPreset?.id ?? "") ?? "";
  if (!location.hash) return { text: fallback };
  const shared = await decodeShare(location.hash);
  if (shared && "text" in shared) return { text: shared.text };
  const preset = shared && texts.get(shared.preset);
  if (preset) return { text: preset };
  return { text: fallback, notice: "The link's flow couldn't be read, so this is the default example." };
}

const shareOf = (text: string): Shared => {
  const preset = presetOf(text);
  return preset ? { preset: preset.id } : { text };
};

interface View {
  readonly evaluation: Evaluation;
  readonly graph: FlowGraph;
  readonly layout: Layout;
  readonly direction: Direction;
}

type Problem = { readonly kind: "parse" | "layout"; readonly message: string };

export default function Playground() {
  const [text, setText] = useState<string>();
  const [view, setView] = useState<View>();
  const [problem, setProblem] = useState<Problem>();
  const [direction, setDirection] = useState<Direction>("TB");
  const directionRef = useRef(direction);
  directionRef.current = direction;
  const [selected, setSelected] = useState<Focus>();
  const [hovered, setHovered] = useState<Focus>();
  const [notice, setNotice] = useState<string>();
  const writtenHash = useRef<string | undefined>(undefined);
  const checkedOnce = useRef(false);

  useEffect(() => {
    const load = () => {
      if (location.hash === writtenHash.current) return;
      void textFromHash().then((loaded) => {
        setText(loaded.text);
        setNotice(loaded.notice);
      });
    };
    load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, []);

  const show = useCallback((evaluation: Evaluation, direction: Direction) => {
    const graph = graphOf(evaluation.definition);
    const laid = tryLayout(graph, direction);
    if (!laid.ok) {
      setProblem({ kind: "layout", message: laid.message });
      return;
    }
    setView({ evaluation, graph, layout: laid.layout, direction });
    setProblem(undefined);
  }, []);

  useEffect(() => {
    if (view && view.direction !== direction) show(view.evaluation, direction);
  }, [view, direction, show]);

  useEffect(() => {
    if (text === undefined) return;
    let cancelled = false;
    const timer = setTimeout(
      () => {
        const result = evaluate(text);
        if (result.ok) {
          show(result.value, directionRef.current);
          setSelected(undefined);
          setHovered(undefined);
        } else {
          setProblem({ kind: "parse", message: result.message });
        }
        void encodeShare(shareOf(text)).then((hash) => {
          if (cancelled || location.hash === hash) return;
          writtenHash.current = hash;
          history.replaceState(history.state, "", hash);
        });
      },
      checkedOnce.current ? debounceMs : 0,
    );
    checkedOnce.current = true;
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [text, show]);

  const evaluation = view?.evaluation;
  const routes = evaluation?.routes;
  const graph = view?.graph;
  const severities = useMemo(() => severityByStep(evaluation?.issues ?? []), [evaluation]);
  const ordered = useMemo(
    () =>
      (evaluation?.issues ?? [])
        .map((issue, index) => ({ issue, index }))
        .sort((a, b) => Number(a.issue.severity === "warning") - Number(b.issue.severity === "warning")),
    [evaluation],
  );

  const focus = hovered ?? selected;
  const highlight = useMemo((): Highlight | undefined => {
    if (!focus || !evaluation || !graph) return undefined;
    if (focus.kind === "step") return stepHighlight(focus.step, graph);
    if (focus.kind === "route") {
      const route = evaluation.routes?.routes[focus.index];
      return route && routeHighlight(route, graph);
    }
    const issue = evaluation.issues[focus.index];
    return issue && issueHighlight(issue, evaluation.definition, graph);
  }, [focus, evaluation, graph]);

  const linkedIssues = useMemo(
    () =>
      new Set(
        focus?.kind === "step" && evaluation && graph ? issuesAbout(focus.step, evaluation.issues, evaluation.definition, graph) : [],
      ),
    [focus, evaluation, graph],
  );

  const toggle = useCallback((next: Focus) => setSelected((current) => (sameFocus(current, next) ? undefined : next)), []);
  const selectStep = useCallback((step: string) => toggle({ kind: "step", step }), [toggle]);
  const clear = useCallback(() => setSelected(undefined), []);
  const hover = (next: Focus | undefined) => () => setHovered(next);

  const choosePreset = (id: string) => {
    const preset = texts.get(id);
    if (preset !== undefined) setText(preset);
  };

  const format = () => {
    if (text === undefined) return;
    try {
      setText(`${formatJson(JSON.parse(text))}\n`);
    } catch {
      setNotice("Fix the JSON first, then format it.");
    }
  };

  const copyLink = async () => {
    if (text === undefined) return;
    const hash = await encodeShare(shareOf(text));
    writtenHash.current = hash;
    history.replaceState(history.state, "", hash);
    try {
      await navigator.clipboard.writeText(location.href);
      setNotice("Link copied.");
    } catch {
      setNotice("Copy the address bar to share this flow.");
    }
  };

  const errors = evaluation?.issues.filter((i) => i.severity === "error").length ?? 0;
  const warnings = (evaluation?.issues.length ?? 0) - errors;
  const currentPreset = text === undefined ? undefined : presetOf(text);
  const selectedStep = selected?.kind === "step" ? selected.step : undefined;

  return (
    <div className="ftp not-content">
      <div className="ftp-toolbar">
        <label className="ftp-field">
          <span>Example</span>
          <select value={currentPreset?.id ?? "custom"} onChange={(e) => choosePreset(e.target.value)}>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            {!currentPreset && <option value="custom">Your edits</option>}
          </select>
        </label>
        <div className="ftp-buttons">
          <div className="ftp-segmented" role="group" aria-label="Graph direction">
            <button type="button" aria-pressed={direction === "TB"} onClick={() => setDirection("TB")}>
              Top-down
            </button>
            <button type="button" aria-pressed={direction === "LR"} onClick={() => setDirection("LR")}>
              Left-right
            </button>
          </div>
          <button type="button" onClick={format}>
            Format
          </button>
          <button type="button" onClick={() => void copyLink()}>
            Copy link
          </button>
        </div>
      </div>

      <p className="ftp-notice" role="status">
        {notice}
      </p>

      <div className="ftp-main">
        <div className="ftp-editor">
          <label htmlFor="ftp-definition" className="ftp-label">
            Definition <span>(JSON for <code>fromDefinition</code>)</span>
          </label>
          <textarea
            id="ftp-definition"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={text ?? ""}
            onChange={(e) => {
              setText(e.target.value);
              setNotice(undefined);
            }}
            aria-invalid={problem?.kind === "parse"}
            aria-describedby="ftp-parse-error"
          />
          <p id="ftp-parse-error" className="ftp-parse-error" role="alert">
            {problem && (
              <>
                <strong>{problem.kind === "parse" ? "Not a definition yet:" : "Couldn't draw this flow:"}</strong> {problem.message}.
                The graph shows the last version that {problem.kind === "parse" ? "was" : "could be drawn"}.
              </>
            )}
          </p>
        </div>

        <div className="ftp-graph" data-stale={problem !== undefined || undefined}>
          {view ? (
            <FlowGraphView
              graph={view.graph}
              layout={view.layout}
              direction={view.direction}
              severities={severities}
              highlight={highlight}
              selectedStep={selectedStep}
              onSelectStep={selectStep}
              onClear={clear}
            />
          ) : (
            <p className="ftp-empty">{problem ? "Fix the definition to see the graph." : "Loading…"}</p>
          )}
        </div>
      </div>

      <div className="ftp-panels">
        <section aria-labelledby="ftp-issues-title">
          <h2 id="ftp-issues-title">
            checkDefinition
            <span className="ftp-count" aria-live="polite">
              {evaluation &&
                (evaluation.issues.length === 0
                  ? "no problems found"
                  : [errors && `${errors} error${errors === 1 ? "" : "s"}`, warnings && `${warnings} warning${warnings === 1 ? "" : "s"}`]
                      .filter(Boolean)
                      .join(", "))}
            </span>
          </h2>
          {evaluation && evaluation.issues.length === 0 && (
            <p className="ftp-muted">Every step is reachable, every route can finish, and every condition can match.</p>
          )}
          <ul className="ftp-list">
            {ordered.map(({ issue, index }) => {
              const focusOf: Focus = { kind: "issue", index };
              return (
                <li key={index}>
                  <button
                    type="button"
                    className="ftp-issue"
                    data-severity={issue.severity}
                    data-linked={linkedIssues.has(index) || undefined}
                    aria-pressed={sameFocus(selected, focusOf)}
                    onClick={() => toggle(focusOf)}
                    onMouseEnter={hover(focusOf)}
                    onMouseLeave={hover(undefined)}
                    onFocus={hover(focusOf)}
                    onBlur={hover(undefined)}
                  >
                    <span className="ftp-issue-head">
                      <span className="ftp-severity">{issue.severity}</span>
                      <code>{issue.kind}</code>
                      <span className="ftp-location">{located(issue.path)}</span>
                    </span>
                    <span className="ftp-message">{issue.message}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="ftp-paths-title">
          <h2 id="ftp-paths-title">
            paths
            <span className="ftp-count">
              {routes &&
                !routes.exhausted &&
                `${routes.routes.length}${routes.more ? "+" : ""} route${routes.routes.length === 1 ? "" : "s"} to an end`}
            </span>
          </h2>
          {evaluation && !routes && <p className="ftp-muted">Routes appear once every transition points at a step that exists.</p>}
          {routes?.exhausted && <p className="ftp-muted">Too many routes to list: the steps branch and loop into more combinations than is reasonable to walk.</p>}
          {routes && !routes.exhausted && routes.routes.length === 0 && (
            <p className="ftp-muted">No route from the start reaches a step that ends the flow.</p>
          )}
          <ol className="ftp-list">
            {routes?.routes.map((route, index) => {
              const focusOf: Focus = { kind: "route", index };
              return (
                <li key={index}>
                  <button
                    type="button"
                    className="ftp-route"
                    aria-pressed={sameFocus(selected, focusOf)}
                    onClick={() => toggle(focusOf)}
                    onMouseEnter={hover(focusOf)}
                    onMouseLeave={hover(undefined)}
                    onFocus={hover(focusOf)}
                    onBlur={hover(undefined)}
                  >
                    {route.join(" → ")}
                  </button>
                </li>
              );
            })}
          </ol>
          {routes?.more && <p className="ftp-muted">Showing the first {pathLimit}.</p>}
        </section>
      </div>
    </div>
  );
}
