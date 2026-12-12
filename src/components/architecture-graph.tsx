'use client';

import '@xyflow/react/dist/style.css';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import dagre from '@dagrejs/dagre';
import {
  ARCHITECTURE_EDGES,
  ARCHITECTURE_NODES,
  CATEGORY_META,
  GUIDED_PRESETS,
  ROOT_NODE_ID,
  type ArchCategory,
  type ArchIconKey,
  type ArchNodeDef,
} from '@/data/architectureData';
import {
  IconBank,
  IconBreak,
  IconChain,
  IconClose,
  IconDossier,
  IconLoupe,
  IconMinus,
  IconPlus,
  IconReset,
  IconStamp,
  IconStore,
  IconVerifiedSeal,
} from './icons';

const NODE_WIDTH = 304;
const NODE_HEIGHT = 122;

interface ArchFlowNodeData extends Record<string, unknown> {
  def: ArchNodeDef;
  isExpanded: boolean;
  isSelected: boolean;
  isDimmed: boolean;
  isInitialHint: boolean;
  onToggleExpand: (nodeId: string) => void;
}

type ArchFlowNode = Node<ArchFlowNodeData, 'archNode'>;

function renderNodeIcon(key: ArchIconKey, color: string) {
  const props = { size: 18, active: true, style: { color } };
  switch (key) {
    case 'store':
      return <IconStore {...props} />;
    case 'dossier':
      return <IconDossier {...props} />;
    case 'chain':
      return <IconChain {...props} />;
    case 'loupe':
      return <IconLoupe {...props} />;
    case 'stamp':
      return <IconStamp {...props} />;
    case 'break':
      return <IconBreak {...props} />;
    case 'bank':
      return <IconBank {...props} />;
    case 'verified':
      return <IconVerifiedSeal {...props} />;
  }
}

function ArchNodeCard({ data }: NodeProps<ArchFlowNode>) {
  const { def, isExpanded, isSelected, isDimmed, isInitialHint, onToggleExpand } = data;
  const meta = CATEGORY_META[def.category];
  const hasChildren = def.childrenIds.length > 0;

  return (
    <div
      className={`relative rounded-[16px] bg-[var(--surface)] transition-all duration-300 select-none cursor-pointer ${
        isSelected
          ? 'ring-2 ring-[var(--accent)] shadow-[var(--shadow-lift)]'
          : 'shadow-[var(--shadow-paper)] hover:shadow-[var(--shadow-lift)]'
      } ${isDimmed ? 'opacity-30' : 'opacity-100'}`}
      style={{
        width: NODE_WIDTH,
        minHeight: NODE_HEIGHT,
        border: `1px solid ${isSelected ? meta.accent : meta.border}`,
      }}
    >
      {isInitialHint && (
        <span
          className="pointer-events-none absolute -inset-1.5 rounded-[20px] border border-[var(--accent)] opacity-35 animate-pulse"
          aria-hidden="true"
        />
      )}

      <div
        className="h-1 w-full rounded-t-[15px]"
        style={{ background: meta.accent }}
        aria-hidden="true"
      />

      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !border-0 !bg-[var(--ink-3)] opacity-60"
      />

      <div className="p-4 flex flex-col justify-between gap-2.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
              style={{ background: meta.softBg, border: `1px solid ${meta.border}` }}
            >
              {renderNodeIcon(def.icon, meta.accent)}
            </div>
            <div className="min-w-0">
              <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[var(--ink-3)]">
                {def.layer}
              </div>
              <div className="font-serif text-[17.5px] leading-[1.15] text-[var(--ink)] mt-0.5">
                {def.title}
              </div>
              <div className="text-[11px] text-[var(--ink-2)] leading-snug mt-0.5">
                {def.subtitle}
              </div>
            </div>
          </div>

          {hasChildren && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand(def.id);
              }}
              className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md font-mono text-[10px] font-medium cursor-pointer transition-colors"
              style={{
                background: isExpanded ? 'var(--ink)' : meta.softBg,
                color: isExpanded ? 'var(--page)' : meta.accent,
                border: `1px solid ${isExpanded ? 'var(--ink)' : meta.border}`,
              }}
              title={isExpanded ? 'Collapse branch' : 'Expand children'}
              aria-label={isExpanded ? `Collapse ${def.title}` : `Expand ${def.title}`}
            >
              {isExpanded ? (
                <IconMinus size={11} />
              ) : (
                <>
                  <IconPlus size={11} />
                  <span>{def.childrenIds.length}</span>
                </>
              )}
            </button>
          )}
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-[var(--line)]">
          <span
            className="font-mono text-[9.5px] uppercase tracking-[0.14em]"
            style={{ color: meta.accent }}
          >
            {meta.label}
          </span>
          <span className="font-mono text-[10px] text-[var(--ink-3)]">
            {def.protocols[0] ?? 'Internal'}
          </span>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!w-2 !h-2 !border-0 !bg-[var(--accent)] opacity-75"
      />
    </div>
  );
}

const nodeTypes = { archNode: ArchNodeCard };

function computeVisibleIds(expandedIds: Set<string>): Set<string> {
  const visible = new Set<string>([ROOT_NODE_ID]);
  const queue = [ROOT_NODE_ID];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    if (!expandedIds.has(currentId)) continue;
    const def = ARCHITECTURE_NODES[currentId];
    if (!def) continue;
    for (const childId of def.childrenIds) {
      if (!visible.has(childId)) {
        visible.add(childId);
        queue.push(childId);
      }
    }
  }
  return visible;
}

function getDescendants(nodeId: string): Set<string> {
  const descendants = new Set<string>();
  const stack = [...(ARCHITECTURE_NODES[nodeId]?.childrenIds ?? [])];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (descendants.has(id)) continue;
    descendants.add(id);
    for (const child of ARCHITECTURE_NODES[id]?.childrenIds ?? []) {
      stack.push(child);
    }
  }
  return descendants;
}

function layoutGraph(nodes: ArchFlowNode[], edges: Edge[]): ArchFlowNode[] {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'LR', nodesep: 50, ranksep: 120, marginx: 40, marginy: 40 });

  for (const n of nodes) {
    g.setNode(n.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const e of edges) {
    g.setEdge(e.source, e.target);
  }

  dagre.layout(g);

  return nodes.map((n) => {
    const pos = g.node(n.id);
    return {
      ...n,
      position: {
        x: pos.x - NODE_WIDTH / 2,
        y: pos.y - NODE_HEIGHT / 2,
      },
    };
  });
}

function ArchitectureGraphInner() {
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<ArchCategory | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement>(null);

  const visibleIds = useMemo(() => computeVisibleIds(expandedIds), [expandedIds]);

  const toggleExpand = useCallback((nodeId: string) => {
    const def = ARCHITECTURE_NODES[nodeId];
    if (!def || def.childrenIds.length === 0) return;

    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
        for (const desc of getDescendants(nodeId)) {
          next.delete(desc);
        }
      } else {
        next.add(nodeId);
      }
      return next;
    });
  }, []);

  const { flowNodes, flowEdges } = useMemo(() => {
    const rawEdges: Edge[] = ARCHITECTURE_EDGES.filter(
      (e) => visibleIds.has(e.source) && visibleIds.has(e.target) && expandedIds.has(e.source)
    ).map((e) => {
      const targetDef = ARCHITECTURE_NODES[e.target];
      const dimmed = Boolean(activeCategory && targetDef?.category !== activeCategory);
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        label: e.label,
        labelStyle: {
          fill: dimmed ? 'rgba(24,26,29,0.28)' : '#4A4E54',
          fontSize: 10,
          fontFamily: 'var(--font-mono), monospace',
        },
        labelBgStyle: {
          fill: '#FAF7F0',
          fillOpacity: dimmed ? 0.5 : 0.92,
        },
        labelBgPadding: [6, 3] as [number, number],
        labelBgBorderRadius: 6,
        type: 'smoothstep',
        animated: !dimmed,
        style: {
          stroke: dimmed ? 'rgba(24, 26, 29, 0.14)' : '#B83B28',
          strokeWidth: dimmed ? 1.2 : 1.7,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: dimmed ? 'rgba(24, 26, 29, 0.2)' : '#B83B28',
          width: 15,
          height: 15,
        },
      };
    });

    const isInitial = expandedIds.size === 0;
    const rawNodes: ArchFlowNode[] = Array.from(visibleIds).map((id) => {
      const def = ARCHITECTURE_NODES[id];
      return {
        id,
        type: 'archNode',
        position: { x: 0, y: 0 },
        data: {
          def,
          isExpanded: expandedIds.has(id),
          isSelected: selectedId === id,
          isDimmed: Boolean(activeCategory && def.category !== activeCategory),
          isInitialHint: isInitial && id === ROOT_NODE_ID,
          onToggleExpand: toggleExpand,
        },
      };
    });

    return {
      flowNodes: layoutGraph(rawNodes, rawEdges),
      flowEdges: rawEdges,
    };
  }, [visibleIds, expandedIds, selectedId, activeCategory, toggleExpand]);

  // Smoothly re-fit diagram whenever nodes expand/collapse or side panel opens/closes
  useEffect(() => {
    const timer = setTimeout(() => {
      fitView({ padding: 0.22, duration: 420, maxZoom: 1.05 });
    }, 60);
    return () => clearTimeout(timer);
  }, [expandedIds, selectedId, fitView]);

  // Also re-fit if canvas container resizes
  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      fitView({ padding: 0.22, duration: 280, maxZoom: 1.05 });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitView]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Clicking a collapsed node expands it & opens inspector; clicking an expanded node inspects it without collapsing
  const handleNodeClick = useCallback(
    (_: React.MouseEvent, node: ArchFlowNode) => {
      const def = ARCHITECTURE_NODES[node.id];
      if (!def) return;

      setSelectedId(node.id);

      if (def.childrenIds.length > 0 && !expandedIds.has(node.id)) {
        setExpandedIds((prev) => {
          const next = new Set(prev);
          next.add(node.id);
          return next;
        });
      }
    },
    [expandedIds]
  );

  const handleExpandAll = () => {
    const allExpandable = Object.values(ARCHITECTURE_NODES)
      .filter((n) => n.childrenIds.length > 0)
      .map((n) => n.id);
    setExpandedIds(new Set(allExpandable));
  };

  const handleReset = () => {
    setExpandedIds(new Set());
    setSelectedId(null);
    setActiveCategory(null);
  };

  const selectedDef = selectedId ? ARCHITECTURE_NODES[selectedId] : null;
  const totalNodes = Object.keys(ARCHITECTURE_NODES).length;

  return (
    <div className="w-full rounded-[24px] border border-[var(--line-strong)] bg-[var(--surface)] shadow-[var(--shadow-paper)] overflow-hidden flex flex-col">
      {/* Docked Top Control Bar (never overlaps graph or inspector) */}
      <div className="px-4 py-3 border-b border-[var(--line)] bg-[var(--surface)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleExpandAll}
            className="px-3 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--page)] text-xs font-medium hover:bg-[var(--accent)] transition-colors cursor-pointer"
          >
            Expand All ({totalNodes})
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-2)] text-xs font-mono text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors cursor-pointer"
          >
            <IconReset size={13} />
            <span>Reset</span>
          </button>

          <span className="hidden lg:inline-block h-4 w-px bg-[var(--line)] mx-1" />

          <div className="hidden lg:flex items-center gap-1.5">
            {GUIDED_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setExpandedIds(new Set(preset.expandedIds));
                  setSelectedId(null);
                  setActiveCategory(null);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--page)] font-mono text-[11px] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent-ink)] transition-colors cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <span className="hidden sm:inline-block h-4 w-px bg-[var(--line)] mx-1" />

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => zoomIn({ duration: 250 })}
              className="w-7 h-7 rounded-lg border border-[var(--line)] bg-[var(--page)] flex items-center justify-center text-[var(--ink)] hover:border-[var(--ink)] cursor-pointer"
              aria-label="Zoom in"
              title="Zoom in"
            >
              <IconPlus size={14} />
            </button>
            <button
              type="button"
              onClick={() => zoomOut({ duration: 250 })}
              className="w-7 h-7 rounded-lg border border-[var(--line)] bg-[var(--page)] flex items-center justify-center text-[var(--ink)] hover:border-[var(--ink)] cursor-pointer"
              aria-label="Zoom out"
              title="Zoom out"
            >
              <IconMinus size={14} />
            </button>
            <button
              type="button"
              onClick={() => fitView({ padding: 0.22, duration: 380, maxZoom: 1.05 })}
              className="px-2.5 h-7 rounded-lg border border-[var(--line)] bg-[var(--page)] font-mono text-[11px] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
            >
              Fit
            </button>
          </div>
        </div>

        {/* Category Legend / Filter */}
        <div className="hidden xl:flex items-center gap-1">
          {(Object.keys(CATEGORY_META) as ArchCategory[]).map((cat) => {
            const meta = CATEGORY_META[cat];
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(active ? null : cat)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-mono text-[10.5px] transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--ink)] text-[var(--page)]'
                    : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ background: active ? 'var(--page)' : meta.accent }}
                />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split Workspace: Canvas Left + Non-Overlapping Inspector Right */}
      <div className="flex flex-col lg:flex-row h-[620px] sm:h-[680px]">
        <div ref={canvasWrapRef} className="relative flex-1 min-w-0 h-full bg-[#EFEAE0]">
          {/* Bottom Status / Helper Pill */}
          <div className="pointer-events-none absolute bottom-4 left-4 z-10 rounded-full glass-strong px-3.5 py-1.5 font-mono text-[11px] text-[var(--ink-2)]">
            {expandedIds.size === 0
              ? `Click the root node to expand · 1 of ${totalNodes} visible`
              : `${visibleIds.size} of ${totalNodes} visible · click node to inspect, +/− to toggle branch`}
          </div>

          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            onNodeClick={handleNodeClick}
            style={{ backgroundColor: '#EFEAE0' }}
            fitView
            fitViewOptions={{ padding: 0.28, maxZoom: 1 }}
            minZoom={0.25}
            maxZoom={1.6}
            nodesDraggable={false}
            nodesConnectable={false}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              bgColor="#EFEAE0"
              gap={24}
              size={1}
              color="rgba(24, 26, 29, 0.16)"
            />
            {visibleIds.size > 4 && (
              <MiniMap
                pannable
                zoomable
                nodeColor={(n) => {
                  const def = ARCHITECTURE_NODES[n.id];
                  return def ? CATEGORY_META[def.category].accent : '#181A1D';
                }}
                maskColor="rgba(239, 234, 224, 0.72)"
                style={{
                  backgroundColor: '#FAF7F0',
                  border: '1px solid rgba(24, 26, 29, 0.18)',
                  borderRadius: '12px',
                }}
              />
            )}
          </ReactFlow>
        </div>

        {/* Non-Overlapping Side Inspector Panel */}
        {selectedDef && (
          <aside
            aria-label="Component details"
            className="w-full lg:w-[390px] shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--line-strong)] bg-[var(--surface)] flex flex-col overflow-hidden max-h-[340px] lg:max-h-none"
          >
            <div className="px-5 py-4 border-b border-[var(--line)] bg-[var(--surface-2)] flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span
                  className="font-mono text-[10px] uppercase tracking-[0.16em]"
                  style={{ color: CATEGORY_META[selectedDef.category].accent }}
                >
                  {selectedDef.layer} · {CATEGORY_META[selectedDef.category].label}
                </span>
                <h2 className="font-serif text-2xl text-[var(--ink)] leading-tight mt-0.5">
                  {selectedDef.title}
                </h2>
                <p className="text-xs text-[var(--ink-2)] mt-0.5">{selectedDef.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="w-8 h-8 rounded-lg border border-[var(--line)] bg-[var(--surface)] flex items-center justify-center text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer shrink-0"
                aria-label="Close detail panel"
                title="Close (Esc)"
              >
                <IconClose size={15} />
              </button>
            </div>

            <div className="p-5 space-y-5 overflow-y-auto archival-scroll flex-1">
              <div className="rounded-xl px-3 py-2 bg-[var(--surface-2)] border border-[var(--line)] font-mono text-[11px] text-[var(--ink-2)] break-all">
                {selectedDef.modulePath}
              </div>

              <div className="space-y-1.5">
                <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)]">
                  Overview &amp; Responsibility
                </h3>
                <p className="text-sm text-[var(--ink)] leading-relaxed">{selectedDef.overview}</p>
              </div>

              <div className="space-y-2">
                <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)]">
                  Tech Stack
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {selectedDef.techStack.map((tech) => (
                    <span
                      key={tech}
                      className="px-2.5 py-1 rounded-md bg-[var(--surface-2)] border border-[var(--line)] font-mono text-[11px] text-[var(--ink)]"
                    >
                      {tech}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)]">
                  Protocols &amp; Interfaces
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {selectedDef.protocols.map((proto) => (
                    <span
                      key={proto}
                      className="px-2.5 py-1 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-border)] font-mono text-[11px] text-[var(--accent-ink)]"
                    >
                      {proto}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)]">
                  Key Data Flow Notes
                </h3>
                <ul className="space-y-2">
                  {selectedDef.dataFlowNotes.map((note, idx) => (
                    <li
                      key={idx}
                      className="text-xs text-[var(--ink-2)] leading-relaxed pl-3 border-l-2 border-[var(--line-strong)]"
                    >
                      {note}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[var(--line)] bg-[var(--surface-2)] flex items-center justify-between text-[11px] font-mono text-[var(--ink-3)]">
              <span>
                {selectedDef.childrenIds.length > 0
                  ? `${selectedDef.childrenIds.length} downstream node${selectedDef.childrenIds.length > 1 ? 's' : ''}`
                  : 'Leaf node'}
              </span>
              <span>Press Esc to close</span>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

export function ArchitectureGraph() {
  return (
    <ReactFlowProvider>
      <ArchitectureGraphInner />
    </ReactFlowProvider>
  );
}
