import {
  DiagramSpec,
  LayoutItem,
  LayoutResult,
  LegendPosition,
  NodeSpec,
  PlacedBus,
  PlacedBusLane,
  PlacedGroup,
  PlacedLegend,
  PlacedNode,
  PlacedPort,
  PortSide,
  RenderOptions,
  RoutedEdge,
  RoutedTrunk,
  TrunkSpec,
} from './types';
import { routeDiagram } from './router';

const ROW_GAP = 72;
const COL_GAP = 84;
const DENSE_ROW_COL_GAP = 40;
const COMPACT_ROW_GAP = 16;
const COMPACT_COL_GAP = 16;
const COMPACT_GROUP_PAD_TOP = 42;
const COMPACT_GROUP_PAD_X = 20;
const COMPACT_GROUP_PAD_BOTTOM = 18;
const BUS_LANE_GAP = 14;
const BUS_MARGIN_Y = 20;
const BUS_INNER_PAD = 6;
const GROUP_PAD_TOP = 56;
const GROUP_PAD_X = 34;
const GROUP_PAD_BOTTOM = 28;
const CANVAS_PAD = 56;
const TITLE_HEIGHT = 44;
const DEFAULT_SPACER_W = 128;
const DEFAULT_SPACER_H = 48;

interface Size {
  width: number;
  height: number;
}

interface NodeTextLayout {
  lines: string[];
  fontSize: number;
  maxTextW?: number;
  naturalWidth: number;
  naturalHeight: number;
}

interface NodeMetrics {
  width: number;
  height: number;
  lines: string[];
  fontSize: number;
  maxTextW?: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function estimateTextWidth(text: string, fontSize = 14): number {
  let width = 0;
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      width += fontSize * 1.02;
    } else if (ch === ' ') {
      width += fontSize * 0.35;
    } else if (/[A-Z]/.test(ch)) {
      width += fontSize * 0.68;
    } else {
      width += fontSize * 0.58;
    }
  }
  return Math.ceil(width);
}

function countImplicitConnections(spec: DiagramSpec): Map<string, number> {
  const counts = new Map<string, number>();
  const bump = (nodeId: string, port?: string) => {
    if (port && !['top', 'bottom', 'left', 'right', 't', 'b', 'l', 'r'].includes(port.toLowerCase())) {
      return;
    }
    counts.set(nodeId, (counts.get(nodeId) ?? 0) + 1);
  };
  for (const e of spec.edges) {
    bump(e.from.nodeId, e.from.port);
    bump(e.to.nodeId, e.to.port);
  }
  for (const t of spec.trunks) {
    for (const ep of t.from) bump(ep.nodeId, ep.port);
    for (const ep of t.to) bump(ep.nodeId, ep.port);
  }
  return counts;
}

function isCjkChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3000 && code <= 0x303f) ||
    (code >= 0xff00 && code <= 0xffef)
  );
}

interface TextAtom {
  text: string;
  isSpace: boolean;
  isAscii: boolean;
  isSep: boolean;
}

function tokenizeForWrap(text: string): TextAtom[] {
  const atoms: TextAtom[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      while (i < text.length && /\s/.test(text[i])) i++;
      atoms.push({ text: ' ', isSpace: true, isAscii: false, isSep: true });
    } else if (/[A-Za-z0-9._+]/.test(ch)) {
      let j = i;
      while (j < text.length && /[A-Za-z0-9._+]/.test(text[j])) j++;
      atoms.push({
        text: text.slice(i, j),
        isSpace: false,
        isAscii: true,
        isSep: false,
      });
      i = j;
    } else if (/[/\-、，,·]/.test(ch)) {
      atoms.push({ text: ch, isSpace: false, isAscii: false, isSep: true });
      i++;
    } else {
      atoms.push({
        text: ch,
        isSpace: false,
        isAscii: !isCjkChar(ch),
        isSep: false,
      });
      i++;
    }
  }
  return atoms;
}

function wrapBalancedLines(
  text: string,
  maxW: number,
  fontSize: number
): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [''];
  if (estimateTextWidth(trimmed, fontSize) <= maxW) return [trimmed];

  const atoms = tokenizeForWrap(trimmed);
  const n = atoms.length;
  if (n <= 1) return [trimmed];

  const sliceText = (l: number, r: number): string => {
    let s = '';
    for (let i = l; i < r; i++) s += atoms[i].text;
    return s.trim();
  };

  // 1. Greedy pass to find minimal feasible number of lines K
  let minLines = 1;
  let lineStart = 0;
  for (let i = 0; i < n; i++) {
    const candidate = sliceText(lineStart, i + 1);
    if (i > lineStart && estimateTextWidth(candidate, fontSize) > maxW) {
      minLines += 1;
      lineStart = atoms[i].isSpace ? i + 1 : i;
    }
  }
  const K = Math.max(2, minLines);

  if (n > 60) {
    const out: string[] = [];
    let sIdx = 0;
    for (let i = 0; i < n; i++) {
      const cand = sliceText(sIdx, i + 1);
      if (i > sIdx && estimateTextWidth(cand, fontSize) > maxW) {
        out.push(sliceText(sIdx, i));
        sIdx = atoms[i].isSpace ? i + 1 : i;
      }
    }
    if (sIdx < n) {
      const tail = sliceText(sIdx, n);
      if (tail) out.push(tail);
    }
    return out.length > 0 ? out : [trimmed];
  }

  // 2. Exact balanced DP over K lines with semantic boundary bonuses
  const totalW = estimateTextWidth(trimmed, fontSize);
  const idealW = totalW / K;

  const dp: number[][] = Array.from({ length: K + 1 }, () =>
    new Array<number>(n + 1).fill(Infinity)
  );
  const prevCut: number[][] = Array.from({ length: K + 1 }, () =>
    new Array<number>(n + 1).fill(-1)
  );
  dp[0][0] = 0;

  const breakBonus = (cutIdx: number): number => {
    if (cutIdx <= 0 || cutIdx >= n) return 0;
    const left = atoms[cutIdx - 1];
    const right = atoms[cutIdx];
    if (left.isSpace || right.isSpace) return -450;
    if (left.isSep) return -320;
    if (left.isAscii !== right.isAscii) return -380; // e.g. `EDR` | `终端防护`
    return 0;
  };

  for (let k = 1; k <= K; k++) {
    for (let j = k; j <= n; j++) {
      for (let i = k - 1; i < j; i++) {
        if (!Number.isFinite(dp[k - 1][i])) continue;
        const lineStr = sliceText(i, j);
        if (!lineStr) continue;
        const w = estimateTextWidth(lineStr, fontSize);
        const tokenCount = j - i;
        const overflow =
          w > maxW + 1 && tokenCount > 1 ? 100000 + (w - maxW) * 500 : 0;
        const diff = w - idealW;
        const pyramidBias = k === 1 && w > idealW ? 12 : 0;
        const cost =
          dp[k - 1][i] +
          diff * diff +
          overflow +
          pyramidBias +
          (k < K ? breakBonus(j) : 0);
        if (cost < dp[k][j]) {
          dp[k][j] = cost;
          prevCut[k][j] = i;
        }
      }
    }
  }

  if (!Number.isFinite(dp[K][n])) {
    return [trimmed];
  }

  const lines: string[] = [];
  let cur = n;
  for (let k = K; k >= 1; k--) {
    const start = prevCut[k][cur];
    const seg = sliceText(start, cur);
    if (seg) lines.push(seg);
    cur = start;
  }
  lines.reverse();
  return lines.length > 0 ? lines : [trimmed];
}

function layoutNodeText(
  label: string,
  fixedWidth: number | undefined,
  compact: boolean
): NodeTextLayout {
  const paragraphs = label.split('\n');

  if (fixedWidth === undefined) {
    const fontSize = 14;
    const maxLineW = Math.max(
      0,
      ...paragraphs.map((p) => estimateTextWidth(p, fontSize))
    );
    const padX = compact ? 24 : 38;
    const minW = compact ? 94 : 118;
    const naturalHeight =
      paragraphs.length === 1
        ? compact
          ? 38
          : 48
        : paragraphs.length * 18 + 18;
    return {
      lines: paragraphs,
      fontSize,
      naturalWidth: Math.max(minW, maxLineW + padX),
      naturalHeight,
    };
  }

  const maxTextW = Math.max(32, fixedWidth - 16);

  if (paragraphs.length === 1) {
    const single = paragraphs[0];
    const w14 = estimateTextWidth(single, 14);
    if (w14 <= maxTextW) {
      return {
        lines: [single],
        fontSize: 14,
        maxTextW,
        naturalWidth: fixedWidth,
        naturalHeight: 38,
      };
    }
    if (w14 <= maxTextW * 1.18) {
      const fs = estimateTextWidth(single, 12) <= maxTextW ? 12 : 11.5;
      return {
        lines: [single],
        fontSize: fs,
        maxTextW,
        naturalWidth: fixedWidth,
        naturalHeight: 38,
      };
    }
    const lines = wrapBalancedLines(single, maxTextW, 12);
    return {
      lines,
      fontSize: 12,
      maxTextW,
      naturalWidth: fixedWidth,
      naturalHeight: Math.max(38, lines.length * 15 + 14),
    };
  }

  const lines: string[] = [];
  for (const p of paragraphs) {
    lines.push(...wrapBalancedLines(p, maxTextW, 12));
  }
  return {
    lines,
    fontSize: 12,
    maxTextW,
    naturalWidth: fixedWidth,
    naturalHeight: Math.max(38, lines.length * 15 + 14),
  };
}

function collectCompactNodes(
  items: LayoutItem[],
  inCompact: boolean,
  out: Set<string>
): void {
  for (const item of items) {
    if (item.kind === 'node') {
      if (inCompact) out.add(item.nodeId);
    } else if (item.kind === 'group') {
      collectCompactNodes(
        item.items,
        inCompact || Boolean(item.compact || item.grid),
        out
      );
    } else if (item.kind === 'row' || item.kind === 'col') {
      collectCompactNodes(item.items, inCompact, out);
    }
  }
}

function measureNode(
  node: NodeSpec,
  implicitCount: number,
  compact = false,
  overrideWidth?: number
): NodeMetrics {
  const explicitFixedW = node.width ?? overrideWidth;
  const textLayout = layoutNodeText(node.label, explicitFixedW, compact);

  const topPorts = node.ports.top.length;
  const bottomPorts = node.ports.bottom.length;
  const leftPorts = node.ports.left.length;
  const rightPorts = node.ports.right.length;

  const maxHPorts = Math.max(topPorts, bottomPorts);
  const maxVPorts = Math.max(leftPorts, rightPorts);

  const longestHPortLabel = Math.max(
    0,
    ...node.ports.top.filter((p) => p !== '_').map((p) => estimateTextWidth(p, 11)),
    ...node.ports.bottom.filter((p) => p !== '_').map((p) => estimateTextWidth(p, 11))
  );
  const hPortSlot = Math.max(54, longestHPortLabel + 24);
  const minPortWidth = maxHPorts > 0 ? maxHPorts * hPortSlot + 36 : 0;
  const minPortHeight = maxVPorts > 0 ? maxVPorts * 34 + 28 : 0;
  const minImplicitWidth =
    explicitFixedW === undefined && implicitCount >= 5
      ? Math.min(184, implicitCount * 16 + 24)
      : 0;

  let width = Math.max(textLayout.naturalWidth, minPortWidth, minImplicitWidth);
  let height = Math.max(textLayout.naturalHeight, minPortHeight);

  if (explicitFixedW === undefined) {
    const maxLineW = Math.max(
      0,
      ...textLayout.lines.map((l) => estimateTextWidth(l, textLayout.fontSize))
    );
    switch (node.shape) {
      case 'pill':
        width = Math.max(
          compact ? 100 : 122,
          maxLineW + (compact ? 30 : 48),
          minPortWidth,
          minImplicitWidth
        );
        height = Math.max(textLayout.naturalHeight, compact ? 36 : 44, minPortHeight);
        break;
      case 'diamond':
        width = Math.max(138, Math.ceil(maxLineW * 1.32) + 54, minPortWidth);
        height = Math.max(66, Math.ceil(Math.min(92, width * 0.44)), minPortHeight);
        break;
      case 'cylinder':
        width = Math.max(
          compact ? 104 : 128,
          maxLineW + (compact ? 26 : 40),
          minPortWidth,
          minImplicitWidth
        );
        height = Math.max(textLayout.naturalHeight + 10, compact ? 50 : 60, minPortHeight + 12);
        break;
      case 'cloud':
        width = Math.max(140, maxLineW + 56, minPortWidth, minImplicitWidth);
        height = Math.max(textLayout.naturalHeight + 8, 58, minPortHeight + 8);
        break;
      case 'rect':
      default: {
        const extraTop = topPorts > 0 ? 15 : 0;
        const extraBottom = bottomPorts > 0 ? 15 : 0;
        const extraSideW = (leftPorts > 0 ? 34 : 0) + (rightPorts > 0 ? 34 : 0);
        width = Math.max(
          width,
          maxLineW + (compact ? 24 : 40) + extraSideW,
          minPortWidth,
          minImplicitWidth
        );
        height = Math.max(
          height,
          textLayout.naturalHeight + extraTop + extraBottom,
          minPortHeight
        );
        break;
      }
    }
  } else {
    const extraTop = topPorts > 0 ? 15 : 0;
    const extraBottom = bottomPorts > 0 ? 15 : 0;
    height = Math.max(height, textLayout.naturalHeight + extraTop + extraBottom);
    if (node.shape === 'cylinder') height += 8;
  }

  if (node.height !== undefined) {
    height = Math.max(node.height, textLayout.naturalHeight);
  }

  return {
    width: Math.round(width),
    height: Math.round(height),
    lines: textLayout.lines,
    fontSize: textLayout.fontSize,
    maxTextW: textLayout.maxTextW,
  };
}

function getSideNormal(side: PortSide): { dx: number; dy: number } {
  switch (side) {
    case 'top':
      return { dx: 0, dy: -1 };
    case 'bottom':
      return { dx: 0, dy: 1 };
    case 'left':
      return { dx: -1, dy: 0 };
    case 'right':
      return { dx: 1, dy: 0 };
  }
}

function buildNodePorts(
  node: NodeSpec,
  x: number,
  y: number,
  width: number,
  height: number
): { ports: Map<string, PlacedPort>; explicitPorts: PlacedPort[] } {
  const ports = new Map<string, PlacedPort>();
  const explicitPorts: PlacedPort[] = [];

  // Default 4 cardinal anchors
  const defaults: Record<PortSide, { x: number; y: number }> = {
    top: { x: x + width / 2, y },
    bottom: { x: x + width / 2, y: y + height },
    left: { x, y: y + height / 2 },
    right: { x: x + width, y: y + height / 2 },
  };

  for (const side of ['top', 'bottom', 'left', 'right'] as PortSide[]) {
    const n = getSideNormal(side);
    const pt: PlacedPort = {
      name: side,
      side,
      x: defaults[side].x,
      y: defaults[side].y,
      dx: n.dx,
      dy: n.dy,
      isExplicit: false,
    };
    ports.set(side, pt);
    ports.set(side[0], pt); // short alias: t, b, l, r
  }

  // Explicit named multi-ports along each side
  const placeSidePorts = (side: PortSide, names: string[]) => {
    const count = names.length;
    if (count === 0) return;
    const n = getSideNormal(side);
    const insetX = Math.min(20, width * 0.14);
    const insetY = Math.min(14, height * 0.16);

    for (let i = 0; i < count; i++) {
      // `_` acts as an invisible positional port slot spacer (consistent with `row: _, a, _`)
      if (names[i] === '_') continue;
      // (i + 0.5) / count gives wide breathing room: 1->50%, 2->25%/75%, 3->16.7%/50%/83.3%
      const ratio = (i + 0.5) / count;
      let px = x + width / 2;
      let py = y + height / 2;

      if (side === 'top') {
        px = x + insetX + (width - insetX * 2) * ratio;
        py = y;
      } else if (side === 'bottom') {
        px = x + insetX + (width - insetX * 2) * ratio;
        py = y + height;
      } else if (side === 'left') {
        px = x;
        py = y + insetY + (height - insetY * 2) * ratio;
      } else if (side === 'right') {
        px = x + width;
        py = y + insetY + (height - insetY * 2) * ratio;
      }

      const placedPort: PlacedPort = {
        name: names[i],
        side,
        x: Math.round(px * 10) / 10,
        y: Math.round(py * 10) / 10,
        dx: n.dx,
        dy: n.dy,
        isExplicit: true,
        isConnected: false,
      };
      ports.set(names[i], placedPort);
      explicitPorts.push(placedPort);
    }
  };

  placeSidePorts('top', node.ports.top);
  placeSidePorts('bottom', node.ports.bottom);
  placeSidePorts('left', node.ports.left);
  placeSidePorts('right', node.ports.right);

  return { ports, explicitPorts };
}

function collectSubtreeNodes(item: LayoutItem, cache: WeakMap<LayoutItem, Set<string>>): Set<string> {
  const hit = cache.get(item);
  if (hit) return hit;
  const set = new Set<string>();
  if (item.kind === 'node') {
    set.add(item.nodeId);
  } else if (item.kind === 'row' || item.kind === 'col' || item.kind === 'group') {
    for (const child of item.items) {
      for (const id of collectSubtreeNodes(child, cache)) {
        set.add(id);
      }
    }
  }
  cache.set(item, set);
  return set;
}

function directEdgesBetween(
  a: LayoutItem,
  b: LayoutItem,
  edges: DiagramSpec['edges'],
  cache: WeakMap<LayoutItem, Set<string>>
): { count: number; hasLabel: boolean } {
  if (edges.length === 0) return { count: 0, hasLabel: false };
  const setA = collectSubtreeNodes(a, cache);
  const setB = collectSubtreeNodes(b, cache);
  if (setA.size === 0 || setB.size === 0) return { count: 0, hasLabel: false };

  let count = 0;
  let hasLabel = false;
  for (const e of edges) {
    const ab = setA.has(e.from.nodeId) && setB.has(e.to.nodeId);
    const ba = setB.has(e.from.nodeId) && setA.has(e.to.nodeId);
    if (ab || ba) {
      count += 1;
      if (e.label) hasLabel = true;
    }
  }
  return { count, hasLabel };
}

function hasBottomUTurnEdge(
  items: LayoutItem[],
  edges: DiagramSpec['edges'],
  cache: WeakMap<LayoutItem, Set<string>>
): { found: boolean; hasLabel: boolean } {
  // Check the bottom-most non-bus child of a group for bottom-to-bottom U-turn edges
  const lastContent = [...items].reverse().find((it) => it.kind !== 'bus' && it.kind !== 'spacer');
  if (!lastContent) return { found: false, hasLabel: false };
  const bottomNodes = collectSubtreeNodes(lastContent, cache);
  if (bottomNodes.size < 2) return { found: false, hasLabel: false };

  const isBottom = (p?: string) => {
    const k = p?.toLowerCase();
    return k === 'bottom' || k === 'b';
  };

  let found = false;
  let hasLabel = false;
  for (const e of edges) {
    if (
      bottomNodes.has(e.from.nodeId) &&
      bottomNodes.has(e.to.nodeId) &&
      isBottom(e.from.port) &&
      isBottom(e.to.port)
    ) {
      found = true;
      if (e.label) hasLabel = true;
    }
  }
  return { found, hasLabel };
}

function countBridgingTrunks(
  a: LayoutItem,
  b: LayoutItem,
  trunks: TrunkSpec[],
  cache: WeakMap<LayoutItem, Set<string>>
): number {
  if (trunks.length === 0) return 0;
  const setA = collectSubtreeNodes(a, cache);
  const setB = collectSubtreeNodes(b, cache);
  if (setA.size === 0 || setB.size === 0) return 0;

  let count = 0;
  for (const t of trunks) {
    const fromInA = t.from.some((ep) => setA.has(ep.nodeId));
    const toInB = t.to.some((ep) => setB.has(ep.nodeId));
    const fromInB = t.from.some((ep) => setB.has(ep.nodeId));
    const toInA = t.to.some((ep) => setA.has(ep.nodeId));
    if ((fromInA && toInB) || (fromInB && toInA)) {
      count += 1;
    }
  }
  return count;
}

function boxesOverlap(a: Box, b: Box, pad = 0): boolean {
  return (
    a.x - pad < b.x + b.w &&
    a.x + a.w + pad > b.x &&
    a.y - pad < b.y + b.h &&
    a.y + a.h + pad > b.y
  );
}

function shiftEverything(
  shiftX: number,
  shiftY: number,
  placedNodes: Map<string, PlacedNode>,
  placedGroups: PlacedGroup[],
  placedBuses: PlacedBus[],
  routedEdges: RoutedEdge[],
  routedTrunks: RoutedTrunk[]
): void {
  if (shiftX === 0 && shiftY === 0) return;

  for (const node of placedNodes.values()) {
    node.x += shiftX;
    node.y += shiftY;
    const seen = new Set<PlacedPort>();
    for (const port of node.ports.values()) {
      if (seen.has(port)) continue;
      seen.add(port);
      port.x += shiftX;
      port.y += shiftY;
    }
  }
  for (const group of placedGroups) {
    group.x += shiftX;
    group.y += shiftY;
  }
  for (const bus of placedBuses) {
    bus.x += shiftX;
    bus.y += shiftY;
    for (const lane of bus.lanes) {
      lane.y += shiftY;
    }
  }
  for (const edge of routedEdges) {
    edge.fromPort = {
      ...edge.fromPort,
      x: edge.fromPort.x + shiftX,
      y: edge.fromPort.y + shiftY,
    };
    edge.toPort = {
      ...edge.toPort,
      x: edge.toPort.x + shiftX,
      y: edge.toPort.y + shiftY,
    };
    edge.points = edge.points.map((p) => ({
      x: p.x + shiftX,
      y: p.y + shiftY,
    }));
    if (edge.labelPos) {
      edge.labelPos = {
        x: edge.labelPos.x + shiftX,
        y: edge.labelPos.y + shiftY,
      };
    }
  }
  for (const trunk of routedTrunks) {
    trunk.barStart = {
      x: trunk.barStart.x + shiftX,
      y: trunk.barStart.y + shiftY,
    };
    trunk.barEnd = {
      x: trunk.barEnd.x + shiftX,
      y: trunk.barEnd.y + shiftY,
    };
    for (const drop of trunk.drops) {
      drop.port = {
        ...drop.port,
        x: drop.port.x + shiftX,
        y: drop.port.y + shiftY,
      };
      drop.busPoint = {
        x: drop.busPoint.x + shiftX,
        y: drop.busPoint.y + shiftY,
      };
    }
    if (trunk.labelPos) {
      trunk.labelPos = {
        x: trunk.labelPos.x + shiftX,
        y: trunk.labelPos.y + shiftY,
      };
    }
  }
}

export function layoutDiagram(
  spec: DiagramSpec,
  options: RenderOptions = {}
): LayoutResult {
  const implicitCounts = countImplicitConnections(spec);
  const compactNodes = new Set<string>();
  collectCompactNodes(spec.layout, false, compactNodes);

  const nodeMetrics = new Map<string, NodeMetrics>();
  for (const [id, node] of spec.nodes) {
    nodeMetrics.set(
      id,
      measureNode(node, implicitCounts.get(id) ?? 0, compactNodes.has(id))
    );
  }

  // Apply `grid:` policies to any group (supports arbitrary row/col combinations: 3x3, 3+3+2, 4+2, _, etc.)
  const groupGridWidths = new WeakMap<LayoutItem, number>();
  const collectDirectGridRows = (
    items: LayoutItem[],
    outRows: string[][]
  ): void => {
    for (const item of items) {
      if (item.kind === 'node') {
        outRows.push([item.nodeId]);
      } else if (item.kind === 'row') {
        const rowIds: string[] = [];
        const collectRowNodes = (children: LayoutItem[]) => {
          for (const c of children) {
            if (c.kind === 'node') rowIds.push(c.nodeId);
            else if (c.kind === 'row' || c.kind === 'col') collectRowNodes(c.items);
          }
        };
        collectRowNodes(item.items);
        if (rowIds.length > 0) outRows.push(rowIds);
      } else if (item.kind === 'col') {
        collectDirectGridRows(item.items, outRows);
      }
    }
  };

  const applyGridPolicies = (items: LayoutItem[]): void => {
    for (const item of items) {
      if (item.kind === 'row' || item.kind === 'col') {
        applyGridPolicies(item.items);
      } else if (item.kind === 'group') {
        if (item.grid) {
          const rows: string[][] = [];
          collectDirectGridRows(item.items, rows);
          const allIds = rows.flat();
          if (allIds.length > 0) {
            let cellW = item.grid.cellWidth;
            if (cellW === undefined) {
              cellW = Math.max(
                94,
                ...allIds.map((id) => nodeMetrics.get(id)?.width ?? 94)
              );
            }
            groupGridWidths.set(item, cellW);

            for (const id of allIds) {
              const ns = spec.nodes.get(id);
              if (!ns) continue;
              nodeMetrics.set(
                id,
                measureNode(ns, implicitCounts.get(id) ?? 0, true, cellW)
              );
            }

            const rowMaxHeights = rows.map((r) =>
              Math.max(...r.map((id) => nodeMetrics.get(id)?.height ?? 38))
            );
            const minRowH = Math.min(...rowMaxHeights);
            const maxRowH = Math.max(...rowMaxHeights);
            const unifyWholeGrid = maxRowH - minRowH <= 16;

            for (let rIdx = 0; rIdx < rows.length; rIdx++) {
              const targetH = unifyWholeGrid ? maxRowH : rowMaxHeights[rIdx];
              for (const id of rows[rIdx]) {
                const ns = spec.nodes.get(id);
                const m = nodeMetrics.get(id);
                if (!m || ns?.height !== undefined) continue;
                m.height = Math.max(m.height, targetH);
              }
            }
          }
        }
        applyGridPolicies(item.items);
      }
    }
  };
  applyGridPolicies(spec.layout);

  const itemSizes = new WeakMap<LayoutItem, Size>();
  const subtreeCache = new WeakMap<LayoutItem, Set<string>>();

  const verticalGapBetween = (
    prev: LayoutItem,
    next: LayoutItem,
    inCompact: boolean
  ): number => {
    if (prev.kind === 'bus' || next.kind === 'bus') {
      return BUS_MARGIN_Y;
    }
    let baseGap = inCompact ? COMPACT_ROW_GAP : ROW_GAP;
    if (inCompact) {
      const direct = directEdgesBetween(prev, next, spec.edges, subtreeCache);
      if (direct.count > 0) {
        baseGap = direct.hasLabel ? 46 : 36;
      }
    }
    const bridges = countBridgingTrunks(prev, next, spec.trunks, subtreeCache);
    if (bridges >= 2) {
      return Math.max(baseGap, 46 + (bridges - 1) * BUS_LANE_GAP);
    }
    return baseGap;
  };

  const horizontalGapBetween = (
    prev: LayoutItem,
    next: LayoutItem,
    siblingCount: number,
    inCompact: boolean,
    inGrid = false
  ): number => {
    let baseGap = inCompact
      ? COMPACT_COL_GAP
      : siblingCount >= 5
        ? DENSE_ROW_COL_GAP
        : COL_GAP;
    if (inCompact) {
      const direct = directEdgesBetween(prev, next, spec.edges, subtreeCache);
      // Inside explicit `grid:`, preserve strict uniform column alignment unless a labeled edge needs room
      if (direct.count > 0 && (!inGrid || direct.hasLabel)) {
        baseGap = direct.hasLabel ? 64 : 36;
      }
    }
    const bridges = countBridgingTrunks(prev, next, spec.trunks, subtreeCache);
    if (bridges >= 2) {
      return Math.max(baseGap, 52 + (bridges - 1) * BUS_LANE_GAP);
    }
    return baseGap;
  };

  const measureItem = (
    item: LayoutItem,
    inCompact = false,
    gridCellW?: number
  ): Size => {
    if (item.kind === 'node') {
      const m = nodeMetrics.get(item.nodeId);
      const sz = m ? { width: m.width, height: m.height } : { width: 120, height: 48 };
      itemSizes.set(item, sz);
      return sz;
    }
    if (item.kind === 'spacer') {
      const sz = {
        width: gridCellW ?? DEFAULT_SPACER_W,
        height: DEFAULT_SPACER_H,
      };
      itemSizes.set(item, sz);
      return sz;
    }
    if (item.kind === 'bus') {
      const h = Math.max(
        20,
        (item.lanes.length - 1) * BUS_LANE_GAP + BUS_INNER_PAD * 2
      );
      const sz = { width: 0, height: h };
      itemSizes.set(item, sz);
      return sz;
    }
    if (item.kind === 'row') {
      const n = item.items.length;
      if (n === 0) {
        const sz = { width: 0, height: 0 };
        itemSizes.set(item, sz);
        return sz;
      }
      const childSizes: (Size | null)[] = item.items.map((child) =>
        child.kind === 'spacer' ? null : measureItem(child, inCompact, gridCellW)
      );
      for (let i = 0; i < n; i++) {
        if (childSizes[i] === null) {
          const mirror = childSizes[n - 1 - i];
          const sz = mirror
            ? { width: mirror.width, height: 0 }
            : { width: gridCellW ?? DEFAULT_SPACER_W, height: 0 };
          childSizes[i] = sz;
          itemSizes.set(item.items[i], sz);
        }
      }
      let totalW = 0;
      let maxH = 0;
      const inGrid = gridCellW !== undefined;
      for (let i = 0; i < n; i++) {
        const c = childSizes[i]!;
        totalW += c.width;
        if (i > 0) {
          let gap = horizontalGapBetween(
            item.items[i - 1],
            item.items[i],
            n,
            inCompact,
            inGrid
          );
          // Keep symmetric spacer rows (e.g. `row: sslvpn, fw, _`) dead-centered even in compact mode
          if (item.items[i].kind === 'spacer' || item.items[i - 1].kind === 'spacer') {
            const mirrorIdx = n - i;
            if (mirrorIdx >= 1 && mirrorIdx < n) {
              gap = Math.max(
                gap,
                horizontalGapBetween(
                  item.items[mirrorIdx - 1],
                  item.items[mirrorIdx],
                  n,
                  inCompact,
                  inGrid
                )
              );
            }
          }
          totalW += gap;
        }
        maxH = Math.max(maxH, c.height);
      }
      const sz = { width: totalW, height: maxH };
      itemSizes.set(item, sz);
      return sz;
    }
    if (item.kind === 'col') {
      const n = item.items.length;
      if (n === 0) {
        const sz = { width: 0, height: 0 };
        itemSizes.set(item, sz);
        return sz;
      }
      const childSizes: (Size | null)[] = item.items.map((child) =>
        child.kind === 'spacer' ? null : measureItem(child, inCompact, gridCellW)
      );
      for (let i = 0; i < n; i++) {
        if (childSizes[i] === null) {
          const mirror = childSizes[n - 1 - i];
          const sz = mirror
            ? { width: 0, height: mirror.height }
            : { width: 0, height: DEFAULT_SPACER_H };
          childSizes[i] = sz;
          itemSizes.set(item.items[i], sz);
        }
      }
      let maxW = 0;
      let totalH = 0;
      for (let i = 0; i < n; i++) {
        const c = childSizes[i]!;
        maxW = Math.max(maxW, c.width);
        totalH += c.height;
        if (i > 0) {
          totalH += verticalGapBetween(
            item.items[i - 1],
            item.items[i],
            inCompact
          );
        }
      }
      const sz = { width: maxW, height: totalH };
      itemSizes.set(item, sz);
      return sz;
    }
    // group
    const groupCompact = inCompact || Boolean(item.compact || item.grid);
    const nextGridW = groupGridWidths.get(item) ?? gridCellW;
    const padX = groupCompact ? COMPACT_GROUP_PAD_X : GROUP_PAD_X;
    const padTop = groupCompact ? COMPACT_GROUP_PAD_TOP : GROUP_PAD_TOP;
    const uturn = hasBottomUTurnEdge(item.items, spec.edges, subtreeCache);
    const uturnExtra = uturn.found ? (uturn.hasLabel ? 34 : 24) : 0;
    const padBottom =
      (groupCompact ? COMPACT_GROUP_PAD_BOTTOM : GROUP_PAD_BOTTOM) + uturnExtra;
    const innerCol: LayoutItem = { kind: 'col', items: item.items };
    const innerSz = measureItem(innerCol, groupCompact, nextGridW);
    const titleMinW = estimateTextWidth(item.title, 13) + 40;
    const sz = {
      width: Math.max(innerSz.width + padX * 2, titleMinW),
      height: innerSz.height + padTop + padBottom,
    };
    itemSizes.set(item, sz);
    return sz;
  };

  const rootCol: LayoutItem = { kind: 'col', items: spec.layout };
  const rootSize = measureItem(rootCol, false);

  const placedNodes = new Map<string, PlacedNode>();
  const placedGroups: PlacedGroup[] = [];
  const placedBuses: PlacedBus[] = [];
  const defaultShowPorts = options.showPorts ?? spec.showPorts ?? true;

  const placeItem = (
    item: LayoutItem,
    x: number,
    y: number,
    allocatedW: number,
    allocatedH: number,
    depth: number,
    currentGroupId?: string,
    inCompact = false,
    inGrid = false
  ): void => {
    const sz = itemSizes.get(item) ?? { width: allocatedW, height: allocatedH };

    if (item.kind === 'spacer') return;

    if (item.kind === 'bus') {
      const lanes: PlacedBusLane[] = item.lanes.map((linkType, idx) => ({
        linkType,
        y: Math.round(y + BUS_INNER_PAD + idx * BUS_LANE_GAP),
      }));
      placedBuses.push({
        id: item.id,
        x: Math.round(x),
        y: Math.round(y),
        width: Math.round(allocatedW),
        height: Math.round(sz.height),
        lanes,
        groupId: currentGroupId,
      });
      return;
    }

    if (item.kind === 'node') {
      const nodeSpec = spec.nodes.get(item.nodeId);
      if (!nodeSpec) return;
      const m = nodeMetrics.get(nodeSpec.id);
      const nx = Math.round(x + (allocatedW - sz.width) / 2);
      const ny = Math.round(y + (allocatedH - sz.height) / 2);
      const { ports, explicitPorts } = buildNodePorts(
        nodeSpec,
        nx,
        ny,
        sz.width,
        sz.height
      );
      placedNodes.set(nodeSpec.id, {
        id: nodeSpec.id,
        label: nodeSpec.label,
        labelLines: m?.lines,
        labelFontSize: m?.fontSize,
        labelMaxWidth: m?.maxTextW,
        shape: nodeSpec.shape,
        tone: nodeSpec.tone,
        x: nx,
        y: ny,
        width: sz.width,
        height: sz.height,
        ports,
        explicitPorts,
        showPorts: nodeSpec.showPorts ?? defaultShowPorts,
      });
      return;
    }

    if (item.kind === 'row') {
      let curX = x + (allocatedW - sz.width) / 2;
      const rowY = y + (allocatedH - sz.height) / 2;
      const n = item.items.length;
      for (let i = 0; i < n; i++) {
        const child = item.items[i];
        const cSz = itemSizes.get(child) ?? { width: 0, height: 0 };
        placeItem(
          child,
          curX,
          rowY,
          cSz.width,
          sz.height,
          depth,
          currentGroupId,
          inCompact,
          inGrid
        );
        if (i < n - 1) {
          let gap = horizontalGapBetween(
            child,
            item.items[i + 1],
            n,
            inCompact,
            inGrid
          );
          if (child.kind === 'spacer' || item.items[i + 1].kind === 'spacer') {
            const mirrorLeft = n - 2 - i;
            if (mirrorLeft >= 0 && mirrorLeft < n - 1) {
              gap = Math.max(
                gap,
                horizontalGapBetween(
                  item.items[mirrorLeft],
                  item.items[mirrorLeft + 1],
                  n,
                  inCompact,
                  inGrid
                )
              );
            }
          }
          curX += cSz.width + gap;
        }
      }
      return;
    }

    if (item.kind === 'col') {
      const colX = x + (allocatedW - sz.width) / 2;
      let curY = y;
      const n = item.items.length;
      for (let i = 0; i < n; i++) {
        const child = item.items[i];
        const cSz = itemSizes.get(child) ?? { width: 0, height: 0 };
        placeItem(
          child,
          colX,
          curY,
          sz.width,
          cSz.height,
          depth,
          currentGroupId,
          inCompact,
          inGrid
        );
        if (i < n - 1) {
          curY +=
            cSz.height +
            verticalGapBetween(child, item.items[i + 1], inCompact);
        }
      }
      return;
    }

    // group
    const groupCompact = inCompact || Boolean(item.compact || item.grid);
    const groupInGrid = inGrid || Boolean(item.grid);
    const padX = groupCompact ? COMPACT_GROUP_PAD_X : GROUP_PAD_X;
    const padTop = groupCompact ? COMPACT_GROUP_PAD_TOP : GROUP_PAD_TOP;
    const gx = Math.round(x + (allocatedW - sz.width) / 2);
    const gy = Math.round(y);
    placedGroups.push({
      id: item.id,
      title: item.title,
      tone: item.tone,
      x: gx,
      y: gy,
      width: sz.width,
      height: sz.height,
      depth,
    });

    const contentW = sz.width - padX * 2;
    let curY = gy + padTop;
    const n = item.items.length;
    for (let i = 0; i < n; i++) {
      const child = item.items[i];
      const cSz = itemSizes.get(child) ?? { width: 0, height: 0 };
      placeItem(
        child,
        gx + padX,
        curY,
        contentW,
        cSz.height,
        depth + 1,
        item.id,
        groupCompact,
        groupInGrid
      );
      if (i < n - 1) {
        curY +=
          cSz.height +
          verticalGapBetween(child, item.items[i + 1], groupCompact);
      }
    }
  };

  const topOffset = CANVAS_PAD + (spec.title ? TITLE_HEIGHT : 0);
  placeItem(rootCol, CANVAS_PAD, topOffset, rootSize.width, rootSize.height, 0);

  const baseWidth = Math.max(320, rootSize.width + CANVAS_PAD * 2);
  const baseHeight = Math.max(200, rootSize.height + topOffset + CANVAS_PAD);

  // Route trunks (parallel bus lanes) and orthogonal edges
  const { edges: routedEdges, trunks: routedTrunks } = routeDiagram(
    spec.edges,
    spec.trunks,
    placedNodes,
    placedGroups,
    placedBuses,
    { width: baseWidth, height: baseHeight }
  );

  // Mark explicit ports that actually have at least one connected edge or trunk drop
  const markConnected = (nodeId: string, port: PlacedPort) => {
    if (!port.isExplicit) return;
    const node = placedNodes.get(nodeId);
    const target = node?.ports.get(port.name);
    if (target) target.isConnected = true;
  };
  for (const edge of routedEdges) {
    markConnected(edge.spec.from.nodeId, edge.fromPort);
    markConnected(edge.spec.to.nodeId, edge.toPort);
  }
  for (const trunk of routedTrunks) {
    for (const drop of trunk.drops) {
      markConnected(drop.nodeId, drop.port);
    }
  }

  // Expand canvas bounds if outer bypass routes extend beyond initial padding
  let minX = 0;
  let minY = 0;
  let maxX = baseWidth;
  let maxY = baseHeight;

  for (const edge of routedEdges) {
    for (const pt of edge.points) {
      minX = Math.min(minX, pt.x - 36);
      minY = Math.min(minY, pt.y - 36);
      maxX = Math.max(maxX, pt.x + 36);
      maxY = Math.max(maxY, pt.y + 36);
    }
    if (edge.labelPos && edge.spec.label) {
      const lines = edge.spec.label.split('\n');
      const lw = Math.max(0, ...lines.map((l) => estimateTextWidth(l, 12))) + 20;
      const lh = lines.length === 1 ? 24 : lines.length * 15 + 14;
      minX = Math.min(minX, edge.labelPos.x - lw / 2 - 12);
      maxX = Math.max(maxX, edge.labelPos.x + lw / 2 + 12);
      minY = Math.min(minY, edge.labelPos.y - lh / 2 - 12);
      maxY = Math.max(maxY, edge.labelPos.y + lh / 2 + 12);
    }
  }

  for (const trunk of routedTrunks) {
    for (const pt of [trunk.barStart, trunk.barEnd]) {
      minX = Math.min(minX, pt.x - 36);
      minY = Math.min(minY, pt.y - 36);
      maxX = Math.max(maxX, pt.x + 36);
      maxY = Math.max(maxY, pt.y + 36);
    }
    if (trunk.labelPos && trunk.spec.label) {
      const lines = trunk.spec.label.split('\n');
      const lw = Math.max(0, ...lines.map((l) => estimateTextWidth(l, 12))) + 20;
      minX = Math.min(minX, trunk.labelPos.x - lw / 2 - 12);
      maxX = Math.max(maxX, trunk.labelPos.x + lw / 2 + 12);
    }
  }

  const shiftX = minX < 0 ? Math.ceil(-minX) : 0;
  const shiftY = minY < 0 ? Math.ceil(-minY) : 0;
  shiftEverything(
    shiftX,
    shiftY,
    placedNodes,
    placedGroups,
    placedBuses,
    routedEdges,
    routedTrunks
  );

  let finalWidth = Math.ceil(maxX + shiftX);
  let finalHeight = Math.ceil(maxY + shiftY);

  // Auto-place Legend when custom `link` definitions exist and legend is not hidden
  let placedLegend: PlacedLegend | undefined;
  const legendMode: LegendPosition = spec.legend ?? 'auto';
  if (spec.links.size > 0 && legendMode !== 'hide') {
    const items = Array.from(spec.links.values());
    const maxLabelW = Math.max(
      60,
      ...items.map((l) => estimateTextWidth(l.label, 11.5))
    );
    const legendW = Math.ceil(Math.max(148, 28 + 10 + maxLabelW + 28));
    const legendH = Math.ceil(30 + items.length * 22 + 10);
    const pos = legendMode === 'auto' ? 'top-left' : legendMode;
    const legendTopY = (spec.title ? TITLE_HEIGHT + 16 : 24);
    const pad = 24;

    const occupied: Box[] = [];
    for (const n of placedNodes.values()) {
      occupied.push({ x: n.x, y: n.y, w: n.width, h: n.height });
    }
    for (const g of placedGroups) {
      occupied.push({ x: g.x, y: g.y, w: g.width, h: g.height });
    }
    for (const e of routedEdges) {
      for (let i = 0; i < e.points.length - 1; i++) {
        const a = e.points[i];
        const b = e.points[i + 1];
        occupied.push({
          x: Math.min(a.x, b.x) - 4,
          y: Math.min(a.y, b.y) - 4,
          w: Math.abs(b.x - a.x) + 8,
          h: Math.abs(b.y - a.y) + 8,
        });
      }
    }

    let candidate: Box;
    if (pos === 'top-left') {
      candidate = { x: pad, y: legendTopY, w: legendW, h: legendH };
    } else if (pos === 'top-right') {
      candidate = {
        x: finalWidth - pad - legendW,
        y: legendTopY,
        w: legendW,
        h: legendH,
      };
    } else if (pos === 'bottom-left') {
      candidate = {
        x: pad,
        y: Math.max(legendTopY, finalHeight - pad - legendH),
        w: legendW,
        h: legendH,
      };
    } else {
      candidate = {
        x: finalWidth - pad - legendW,
        y: Math.max(legendTopY, finalHeight - pad - legendH),
        w: legendW,
        h: legendH,
      };
    }

    const collides = occupied.some((b) => boxesOverlap(candidate, b, 14));
    if (collides) {
      const gutter = legendW + 32;
      if (pos === 'top-left' || pos === 'bottom-left') {
        shiftEverything(
          gutter,
          0,
          placedNodes,
          placedGroups,
          placedBuses,
          routedEdges,
          routedTrunks
        );
        finalWidth += gutter;
        candidate.x = pad;
      } else {
        candidate.x = finalWidth + 8;
        finalWidth += gutter;
      }
      finalHeight = Math.max(finalHeight, candidate.y + legendH + pad);
    }

    placedLegend = {
      x: Math.round(candidate.x),
      y: Math.round(candidate.y),
      width: legendW,
      height: legendH,
      items,
    };
  }

  return {
    title: spec.title,
    width: finalWidth,
    height: finalHeight,
    links: spec.links,
    nodes: placedNodes,
    groups: placedGroups,
    buses: placedBuses,
    edges: routedEdges,
    trunks: routedTrunks,
    legend: placedLegend,
  };
}
