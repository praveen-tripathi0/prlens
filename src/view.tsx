import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ReactFlow,
  Background,
  Controls,
  Position,
  MarkerType,
} from "@xyflow/react";
import * as dagre from "@dagrejs/dagre";
import "@xyflow/react/dist/style.css";
import "./view.css";
import type { Report } from "./render";
const r: Report = JSON.parse(document.getElementById("data")!.textContent!);
const roots = r.changed.map((c) => c.file);
const paths = new Map(r.impacts.map((i) => [i.file, i]));
const impacted = [...roots, ...paths.keys()];
const nodeWidth = 156;
const nodeHeight = 48;
const nodeFontSize = 12;
const labelMetrics = document.createElement("canvas").getContext("2d");
if (labelMetrics)
  labelMetrics.font = `600 ${nodeFontSize}px ${getComputedStyle(document.body).fontFamily}`;

function graphLabels(files: string[]) {
  const suffixCounts = new Map<string, number>();
  const suffixesByFile = new Map<string, string[]>();
  for (const file of files) {
    const parts = file.split("/");
    const suffixes = parts.map((_, i) => parts.slice(i).join("/")).reverse();
    suffixesByFile.set(file, suffixes);
    for (const suffix of suffixes)
      suffixCounts.set(suffix, (suffixCounts.get(suffix) ?? 0) + 1);
  }
  return new Map(
    [...suffixesByFile].map(([file, suffixes]) => {
      const label =
        suffixes.find((suffix) => suffixCounts.get(suffix) === 1) ?? file;
      const width =
        label === suffixes[0] || !labelMetrics
          ? nodeWidth
          : Math.max(
              nodeWidth,
              Math.ceil(labelMetrics.measureText(label).width) + 48,
            );
      return [file, { label, width }];
    }),
  );
}
const colors = {
  Changed: "#ab5323",
  Dependent: "#365bcc",
  Test: "#087c68",
  Module: "#586477",
};
const kind = (f: string) =>
  roots.includes(f)
    ? "Changed"
    : r.tests.includes(f)
      ? "Test"
      : paths.has(f)
        ? "Dependent"
        : "Module";
const counts = (x: Report) => [
  x.changed.length,
  x.impacts.filter((i) => !i.test).length,
  x.tests.length,
];
function App() {
  const [mode, setMode] = useState("Impact");
  const [selected, select] = useState(roots[0] || r.files[0] || "");
  const [query, search] = useState("");
  const [old, compare] = useState<Report>();
  const [error, warn] = useState("");
  const arch = mode === "Architecture";
  const files = arch ? r.files : impacted;
  const current = paths.get(selected);
  const route = current?.path || [];
  const links = arch
    ? r.graph
    : r.impacts.map((i) => i.path[i.path.length - 1]);
  const fileSet = new Set(files);
  const matches = files.filter((f) =>
    f.toLowerCase().includes(query.toLowerCase()),
  );
  const focus = query ? matches[0] : selected;
  const nearby = links.filter((e) => e.from === focus || e.to === focus);
  const visible = [
    ...new Set([
      ...(focus ? [focus] : []),
      ...(!arch && !query ? route.flatMap((e) => [e.to, e.from]) : []),
      ...nearby.flatMap((e) => [e.to, e.from]),
      ...matches,
    ]),
  ]
    .filter((f) => fileSet.has(f))
    .slice(0, 80)
    .sort();
  const graph = new dagre.graphlib.Graph()
    .setGraph({ rankdir: "LR", nodesep: 24, ranksep: 55 })
    .setDefaultEdgeLabel(() => ({}));
  const id = (f: string) => "f" + visible.indexOf(f);
  const labels = graphLabels(visible);
  visible.forEach((f) =>
    graph.setNode(id(f), { width: labels.get(f)!.width, height: nodeHeight }),
  );
  const edges = new Map<string, any>();
  for (const e of links) {
    if (!visible.includes(e.to) || !visible.includes(e.from)) continue;
    const source = id(e.to),
      target = id(e.from),
      key = source + "-" + target;
    const active = arch
      ? nearby.includes(e)
      : route.some((v) => v.to === e.to && v.from === e.from);
    const color = active ? "#4365df" : "#a6b4cb";
    graph.setEdge(source, target);
    edges.set(key, {
      id: key,
      source,
      target,
      style: { stroke: color, strokeWidth: active ? 2.6 : 1.5 },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
    });
  }
  dagre.layout(graph);
  const nodes = visible.map((f) => {
    const { x, y } = graph.node(id(f)),
      tone = colors[kind(f)];
    const { label, width } = labels.get(f)!;
    return {
      id: id(f),
      position: { x: x - width / 2, y: y - nodeHeight / 2 },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      data: {
        file: f,
        label: (
          <span title={f}>
            <strong style={{ color: tone }}>
              {/\.tsx?$/.test(f) ? "TS" : "◆"}
            </strong>
            {label}
          </span>
        ),
      },
      style: {
        width,
        height: nodeHeight,
        fontSize: nodeFontSize,
        borderColor: tone,
        background: tone + "0b",
        boxShadow: selected === f ? "0 0 0 3px " + tone + "38" : "none",
      },
    };
  });
  function pick(f: string) {
    select(f);
    search("");
  }
  return (
    <>
      <header>
        <div className="brand">
          <i>◉</i> PRLens
        </div>
        <code>
          {r.head === "demo"
            ? "SAMPLE REPOSITORY"
            : r.base.slice(0, 8) + " → " + r.head.slice(0, 8)}
        </code>
      </header>
      <main>
        <div className="row">
          <h1>
            {r.head === "demo"
              ? "Update authentication logic"
              : "Pull request impact"}
          </h1>
          <mark>
            {r.reasons.length ? "Review recommended" : "No review flags"}
          </mark>
        </div>
        {r.impacts.length > 0 && (
          <p>
            {r.impacts.filter((i) => i.path.length === 1).length} direct callers
            and {r.impacts.filter((i) => i.path.length > 1).length} indirect
            callers may be affected. The longest reported path spans{" "}
            {r.impacts.reduce((n, i) => Math.max(n, i.path.length), 0)} import
            hops.
          </p>
        )}
        <section>
          {counts(r).map((n, i) => (
            <article key={i}>
              <b>{n}</b>
              {["Changed files", "Dependent modules", "Relevant tests"][i]}
              {old && <small>Previously {counts(old)[i]}</small>}
            </article>
          ))}
        </section>
        <div className="workspace">
          <div className="box">
            <nav>
              {["Impact", "Architecture"].map((m) => (
                <button
                  key={m}
                  className={mode === m ? "active" : ""}
                  onClick={() => {
                    setMode(m);
                    pick((m === "Impact" ? impacted : r.files)[0] || "");
                  }}
                >
                  {m}
                </button>
              ))}
              <input
                placeholder="Find a file…"
                aria-label="Find a file"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </nav>
            {query && (
              <div className="results">
                {matches.slice(0, 30).map((f) => (
                  <button key={f} onClick={() => pick(f)}>
                    {f}
                  </button>
                ))}
                {!matches.length && "No matches"}
              </div>
            )}
            <div className="canvas">
              {visible.length ? (
                <ReactFlow
                  key={JSON.stringify([mode, visible])}
                  nodes={nodes}
                  edges={[...edges.values()]}
                  onNodeClick={(_, n) => pick(n.data.file)}
                  nodesDraggable={false}
                  nodesConnectable={false}
                  fitView
                  fitViewOptions={{ padding: 0.12, maxZoom: 1.2 }}
                  minZoom={0.03}
                >
                  <Background gap={18} color="#ccd5e6" />
                  <Controls showInteractive={false} />
                </ReactFlow>
              ) : (
                "No files to display"
              )}
            </div>
            <footer>
              {Object.entries(colors).map(([name, c]) => (
                <span key={name} style={{ color: c }}>
                  ● {name}
                </span>
              ))}{" "}
              {visible.length} / {files.length} files
            </footer>
          </div>
          <aside className="box">
            <label>FILE INSPECTOR</label>
            <h3>{selected || "No file selected"}</h3>
            {selected && (
              <small>
                {r.changed.find((c) => c.file === selected)?.status ||
                  kind(selected)}{" "}
                · {arch ? "head" : current?.snapshot || "change"}
              </small>
            )}
            <h4>
              {arch
                ? "Direct connections"
                : current
                  ? "Evidence from the change"
                  : "Direct callers"}
            </h4>
            {(arch
              ? nearby
              : current
                ? route
                : nearby.filter((e) => e.to === selected)
            )
              .filter(
                (e, i, a) =>
                  a.findIndex((v) => v.from === e.from && v.line === e.line) ===
                  i,
              )
              .map((e, i) => (
                <div className="step" key={i}>
                  <button onClick={() => pick(e.from)}>
                    {e.from}:{e.line}
                  </button>{" "}
                  imports <code>{e.specifier}</code>
                  <br />
                  Resolved to <button onClick={() => pick(e.to)}>{e.to}</button>
                </div>
              ))}
            {!nearby.length && !route.length && <p>No recorded connections.</p>}
            <h4>Recommended tests</h4>
            {r.tests.map((f) => (
              <button
                className="test"
                key={f}
                onClick={() => {
                  setMode("Impact");
                  pick(f);
                }}
              >
                ◇ {f}
              </button>
            ))}
            {!r.tests.length && "None found"}
          </aside>
        </div>
        <div className="bottom">
          <details open>
            <summary>Review signals ({r.reasons.length})</summary>
            {r.reasons.map((s) => (
              <p key={s}>{s}</p>
            ))}
            {r.warnings.map((s, i) => (
              <p key={i}>Unresolved · {s}</p>
            ))}
          </details>
          <div>
            <label>COMPARE EARLIER IMPACT.JSON</label>
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const data = JSON.parse(await file.text());
                  if (
                    ![data.changed, data.impacts, data.tests].every(
                      Array.isArray,
                    )
                  )
                    throw Error();
                  counts(data);
                  compare(data);
                  warn("");
                } catch {
                  compare(undefined);
                  warn("Choose a PRLens impact.json file.");
                }
              }}
            />
            {error}
          </div>
        </div>
        <p>
          Arrows point from dependencies to callers. Impact shows selected
          shortest paths. Architecture shows head imports. Search to explore
          beyond 80 files. Static evidence cannot prove a regression.
        </p>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
