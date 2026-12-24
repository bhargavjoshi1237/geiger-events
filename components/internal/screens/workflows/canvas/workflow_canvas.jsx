"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Panel,
  addEdge,
  useNodesState,
  useEdgesState,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useTheme } from "next-themes";
import { GripVertical, Zap } from "lucide-react";

import { nodeTypes } from "./workflow_nodes";
import { ZoomControls } from "./zoom_controls";
import { stepsToGraph, graphToSteps } from "@/lib/workflows/graph";
import {
  CANVAS_FIT_VIEW,
  SNAP_SIZES,
  CONDITION_CATALOG,
  ACTION_CATALOG,
  catalogEntry,
  defaultConfig,
  groupByGroup,
} from "../constants";
import { StepFields } from "../step_fields";

const DND_MIME = "application/geiger-workflow";

// Round dots for an active workflow's edges. The dash pattern sums to 5 so it
// tiles evenly across React Flow's 10px dashdraw keyframe and loops seamlessly.
const LIVE_EDGE_STYLE = { strokeDasharray: "2 3", strokeLinecap: "round", strokeWidth: 1.5 };

const newNodeId = () =>
  `step_${
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2)
  }`;

// Draggable palette of conditions + actions. Drag a chip onto the canvas to add
// a node at the drop point.
function Palette() {
  const onDragStart = (kind, type) => (event) => {
    event.dataTransfer.setData(DND_MIME, JSON.stringify({ kind, type }));
    event.dataTransfer.effectAllowed = "move";
  };

  const groups = [
    { group: "Conditions", items: CONDITION_CATALOG, kind: "condition" },
    ...groupByGroup(ACTION_CATALOG).map((g) => ({ ...g, kind: "action" })),
  ];

  return (
    <Panel position="top-right">
      <div className="w-52 rounded-xl border border-border bg-surface-card/90 p-2 shadow-xl backdrop-blur-md">
        <div className="max-h-[52vh] space-y-2 overflow-y-auto">
          {groups.map((group) => (
            <div key={group.group}>
              <p className="px-1 py-0.5 text-[11px] font-medium uppercase tracking-wider text-text-tertiary">
                {group.group}
              </p>
              {group.items.map((item) => {
                const Icon = item.icon || Zap;
                return (
                  <div
                    key={item.key}
                    draggable
                    onDragStart={onDragStart(group.kind, item.key)}
                    className="group flex cursor-grab items-center gap-1.5 rounded-md px-1.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground active:cursor-grabbing"
                  >
                    {/* The grip is the affordance — it replaces a "drag to add" caption. */}
                    <GripVertical className="h-3.5 w-3.5 shrink-0 text-text-tertiary transition-colors group-hover:text-text-secondary" />
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
}

function CanvasInner({ steps, graph, active, onChange, setup }) {
  const { resolvedTheme } = useTheme();
  const { screenToFlowPosition } = useReactFlow();

  // Canvas prefs (view-only, not persisted with the workflow).
  const [snap, setSnap] = useState(false);
  const [snapSize, setSnapSize] = useState(SNAP_SIZES[1]);
  const [locked, setLocked] = useState(false);

  // Seed once on mount from the canonical steps (the builder remounts the canvas
  // when the view toggles, so this always reflects the latest steps).
  const seeded = useMemo(() => stepsToGraph(steps, graph), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [nodes, setNodes, onNodesChange] = useNodesState(seeded.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(seeded.edges);

  // Reconcile canvas → canonical steps after the first render. The builder does
  // not re-seed this component, so emitting up never loops back into a re-seed.
  const firstRun = useRef(true);
  const stepsRef = useRef(steps);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const nextGraph = { nodes, edges, viewport: graph?.viewport };
    const nextSteps = graphToSteps(nextGraph, stepsRef.current);
    stepsRef.current = nextSteps;
    onChange({ steps: nextSteps, graph: nextGraph });
  }, [nodes, edges]); // eslint-disable-line react-hooks/exhaustive-deps

  // A live workflow shows its path as marching dots. Derived at render so the
  // decoration never lands in the persisted graph.
  const renderedEdges = useMemo(
    () => (active ? edges.map((e) => ({ ...e, animated: true, style: LIVE_EDGE_STYLE })) : edges),
    [edges, active],
  );

  const onConnect = useCallback(
    (connection) =>
      setEdges((eds) => addEdge({ ...connection, type: "smoothstep" }, eds)),
    [setEdges],
  );

  const onDragOver = useCallback((event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  const onDrop = useCallback(
    (event) => {
      event.preventDefault();
      const raw = event.dataTransfer.getData(DND_MIME);
      if (!raw) return;
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        return;
      }
      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      const entry = catalogEntry(payload.type);
      const node = {
        id: newNodeId(),
        type: payload.kind,
        position,
        data: { type: payload.type, config: defaultConfig(entry), kind: payload.kind },
        width: 300,
      };
      // A new step joins the end of the chain, so what you drop is what runs.
      const tail = graphToSteps({ nodes, edges }, stepsRef.current).filter((s) => !s.detached).at(-1);
      setNodes((nds) => nds.map((n) => ({ ...n, selected: false })).concat({ ...node, selected: true }));
      if (tail) setEdges((eds) => addEdge({ source: tail.id, target: node.id, type: "smoothstep" }, eds));
    },
    [screenToFlowPosition, setNodes, setEdges, nodes, edges],
  );

  const chosen = nodes.filter((n) => n.selected);
  const editing = chosen.length === 1 ? chosen[0] : null;
  const entry = catalogEntry(editing?.data.type);

  return (
    <ReactFlow
      nodes={nodes}
      edges={renderedEdges}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      onDrop={onDrop}
      onDragOver={onDragOver}
      nodeTypes={nodeTypes}
      colorMode={resolvedTheme === "light" ? "light" : "dark"}
      defaultViewport={seeded.viewport}
      proOptions={{ hideAttribution: true }}
      snapToGrid={snap}
      snapGrid={[snapSize, snapSize]}
      nodesDraggable={!locked}
      nodesConnectable={!locked}
      elementsSelectable={!locked}
      minZoom={0.2}
      maxZoom={2}
      fitView
      fitViewOptions={CANVAS_FIT_VIEW}
      deleteKeyCode={["Backspace", "Delete"]}
      className="bg-background"
    >
      {/* Dots follow the snap grid so the snapping step is visible. */}
      <Background
        color="var(--canvas-dots)"
        gap={snap ? snapSize : 12}
        size={1}
        variant="dots"
      />
      <ZoomControls
        snap={snap}
        onSnapChange={setSnap}
        snapSize={snapSize}
        onSnapSizeChange={setSnapSize}
        locked={locked}
        onLockedChange={setLocked}
      />
      <Palette />
      {editing && entry?.fields?.length ? (
        <Panel position="top-left">
          <div className="nodrag nowheel max-h-[60vh] w-72 overflow-y-auto rounded-xl border border-border bg-surface-card p-3 shadow-xl">
            <p className="text-sm font-medium text-foreground">{entry.label}</p>
            <p className="mb-3 text-xs text-text-secondary">{entry.description}</p>
            <StepFields key={editing.id} step={{ type: editing.data.type, config: editing.data.config }} setup={setup} onChange={(config) => setNodes((nds) => nds.map((n) => (n.id === editing.id ? { ...n, data: { ...n.data, config } } : n)))} />
          </div>
        </Panel>
      ) : null}
    </ReactFlow>
  );
}

// Drag-drop node canvas view of a workflow. `steps` is canonical; this view
// adds positions + connectors and reconciles edits back via onChange. `active`
// animates the edges to show the workflow is live.
export function WorkflowCanvas({ steps, graph, active, onChange, setup }) {
  return (
    <div className="h-[70vh] w-full overflow-hidden rounded-xl border border-border bg-background">
      <ReactFlowProvider>
        <CanvasInner steps={steps} graph={graph} active={active} onChange={onChange} setup={setup} />
      </ReactFlowProvider>
    </div>
  );
}

export default WorkflowCanvas;
