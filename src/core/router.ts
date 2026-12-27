import {
  EdgeSpec,
  PlacedGroup,
  PlacedNode,
  PlacedPort,
  Point,
  PortSide,
  RoutedEdge,
} from './types';
import { estimateTextWidth } from './layout';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ResolvedEndpoint {
  node: PlacedNode;
  port: PlacedPort;
  isAutoSpreadCandidate: boolean;
  otherCenter: Point;
}

interface PreparedEdge {
  spec: EdgeSpec;
  from: ResolvedEndpoint;
  to: ResolvedEndpoint;
}

const STUB_LEN = 18;
const OBSTACLE_PAD = 7;

function nodeCenter(n: PlacedNode): Point {
  return { x: n.x + n.width / 2, y: n.y + n.height / 2 };
}

function chooseAutoSides(src: PlacedNode, dst: PlacedNode): [PortSide, PortSide] {
  const sc = nodeCenter(src);
  const dc = nodeCenter(dst);
  const dx = dc.x - sc.x;
  const dy = dc.y - sc.y;

  // Same horizontal band -> connect horizontally
  if (Math.abs(dy) < Math.min(src.height, dst.height) * 0.55) {
    return dx >= 0 ? ['right', 'left'] : ['left', 'right'];
  }
  if (dy >= 0) {
    return ['bottom', 'top'];
  }
  return ['top', 'bottom'];
}

function resolvePort(node: PlacedNode, portName: string | undefined, fallbackSide: PortSide): PlacedPort {
  if (portName) {
    const exact = node.ports.get(portName);
    if (exact) return exact;
    const lower = node.ports.get(portName.toLowerCase());
    if (lower) return lower;
  }
  return node.ports.get(fallbackSide)!;
}

function spreadImplicitPorts(prepared: PreparedEdge[]): void {
  // Group implicit (non-explicit) attachments by (nodeId, side) and spread nicely when count > 1
  type Ref = {
    endpoint: ResolvedEndpoint;
    isSource: boolean;
  };
  const buckets = new Map<string, Ref[]>();

  const register = (ep: ResolvedEndpoint, isSource: boolean) => {
    if (!ep.isAutoSpreadCandidate) return;
    if (ep.node.shape === 'diamond') return; // Keep diamond arrows anchored cleanly at vertices
    const key = `${ep.node.id}:${ep.port.side}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push({ endpoint: ep, isSource });
  };

  for (const pe of prepared) {
    register(pe.from, true);
    register(pe.to, false);
  }

  for (const list of buckets.values()) {
    if (list.length <= 1) continue;
    const side = list[0].endpoint.port.side;
    const node = list[0].endpoint.node;
    const isHorizontal = side === 'top' || side === 'bottom';

    // Sort connections by opposite node coordinate to prevent wire crossings!
    list.sort((a, b) =>
      isHorizontal
        ? a.endpoint.otherCenter.x - b.endpoint.otherCenter.x
        : a.endpoint.otherCenter.y - b.endpoint.otherCenter.y
    );

    const count = list.length;
    const span = isHorizontal
      ? Math.min(node.width - 28, Math.max(44, (count - 1) * 28))
      : Math.min(node.height - 20, Math.max(28, (count - 1) * 20));

    const center = isHorizontal ? node.x + node.width / 2 : node.y + node.height / 2;
    const start = center - span / 2;

    for (let i = 0; i < count; i++) {
      const pos = count === 1 ? center : start + (span * i) / (count - 1);
      const orig = list[i].endpoint.port;
      list[i].endpoint.port = {
        ...orig,
        x: isHorizontal ? Math.round(pos * 10) / 10 : orig.x,
        y: isHorizontal ? orig.y : Math.round(pos * 10) / 10,
      };
    }
  }
}

function dedupeSorted(values: number[], minGap = 2.5, pinned = new Set<number>()): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const result: number[] = [];
  for (const v of sorted) {
    const r = Math.round(v * 10) / 10;
    const isPinned = pinned.has(r);
    if (result.length === 0) {
      result.push(r);
      continue;
    }
    const prev = result[result.length - 1];
    const diff = Math.abs(r - prev);
    if (diff < 0.05) {
      continue;
    }
    if (isPinned) {
      // Always keep exact stub coordinates; replace non-pinned neighbor if too close
      if (diff < minGap && !pinned.has(prev)) {
        result[result.length - 1] = r;
      } else {
        result.push(r);
      }
      continue;
    }
    if (diff < minGap) {
      continue;
    }
    result.push(r);
  }
  return result;
}

function segmentHitsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rect: Rect
): boolean {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  // Strict interior intersection so wires can skim right along clearance margins
  return (
    maxX > rect.x &&
    minX < rect.x + rect.w &&
    maxY > rect.y &&
    minY < rect.y + rect.h
  );
}

function pointInRect(x: number, y: number, rect: Rect): boolean {
  return x > rect.x && x < rect.x + rect.w && y > rect.y && y < rect.y + rect.h;
}

function simplifyOrthogonal(points: Point[]): Point[] {
  if (points.length <= 2) return points;
  const deduped: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = deduped[deduped.length - 1];
    if (Math.abs(points[i].x - prev.x) > 0.2 || Math.abs(points[i].y - prev.y) > 0.2) {
      deduped.push(points[i]);
    }
  }
  if (deduped.length <= 2) return deduped;

  const out: Point[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const a = out[out.length - 1];
    const b = deduped[i];
    const c = deduped[i + 1];
    const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
    const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
    if (!sameX && !sameY) {
      out.push(b);
    }
  }
  out.push(deduped[deduped.length - 1]);
  return out;
}

function nearestIndex(arr: number[], target: number): number {
  let best = 0;
  let bestDiff = Math.abs(arr[0] - target);
  for (let i = 1; i < arr.length; i++) {
    const d = Math.abs(arr[i] - target);
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  }
  return best;
}

class MinHeap<T> {
  private data: { priority: number; value: T }[] = [];

  get size(): number {
    return this.data.length;
  }

  push(priority: number, value: T): void {
    this.data.push({ priority, value });
    this.bubbleUp(this.data.length - 1);
  }

  pop(): T | undefined {
    if (this.data.length === 0) return undefined;
    const top = this.data[0].value;
    const last = this.data.pop()!;
    if (this.data.length > 0) {
      this.data[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  private bubbleUp(i: number): void {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.data[parent].priority <= this.data[i].priority) break;
      [this.data[parent], this.data[i]] = [this.data[i], this.data[parent]];
      i = parent;
    }
  }

  private sinkDown(i: number): void {
    const n = this.data.length;
    while (true) {
      let smallest = i;
      const l = i * 2 + 1;
      const r = i * 2 + 2;
      if (l < n && this.data[l].priority < this.data[smallest].priority) {
        smallest = l;
      }
      if (r < n && this.data[r].priority < this.data[smallest].priority) {
        smallest = r;
      }
      if (smallest === i) break;
      [this.data[i], this.data[smallest]] = [this.data[smallest], this.data[i]];
      i = smallest;
    }
  }
}

function segKey(ax: number, ay: number, bx: number, by: number): string {
  if (ax < bx || (ax === bx && ay < by)) {
    return `${ax},${ay}-${bx},${by}`;
  }
  return `${bx},${by}-${ax},${ay}`;
}

interface OrthoSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  horizontal: boolean;
}

function segmentsProperlyCross(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  existing: OrthoSeg
): boolean {
  const horiz = Math.abs(y1 - y2) < 0.5;
  if (horiz === existing.horizontal) return false;
  if (horiz) {
    // Candidate is horizontal at y1 from [minX, maxX]; existing is vertical at existing.x1
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(existing.y1, existing.y2);
    const maxY = Math.max(existing.y1, existing.y2);
    return (
      existing.x1 > minX + 1 &&
      existing.x1 < maxX - 1 &&
      y1 > minY + 1 &&
      y1 < maxY - 1
    );
  }
  // Candidate is vertical at x1; existing is horizontal at existing.y1
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const minX = Math.min(existing.x1, existing.x2);
  const maxX = Math.max(existing.x1, existing.x2);
  return (
    x1 > minX + 1 &&
    x1 < maxX - 1 &&
    existing.y1 > minY + 1 &&
    existing.y1 < maxY - 1
  );
}

function findPathAStar(
  xs: number[],
  ys: number[],
  startIx: number,
  startIy: number,
  endIx: number,
  endIy: number,
  startDir: { dx: number; dy: number },
  endInDir: { dx: number; dy: number },
  obstacles: Rect[],
  usedSegments: Map<string, number>,
  routedSegs: OrthoSeg[],
  groups: PlacedGroup[]
): Point[] | null {
  const W = xs.length;
  const H = ys.length;
  // dir state: 0 = East, 1 = West, 2 = South, 3 = North
  const DIRS = [
    { dx: 1, dy: 0 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: 1 },
    { dx: 0, dy: -1 },
  ];

  const dirIndex = (dx: number, dy: number): number => {
    if (dx > 0) return 0;
    if (dx < 0) return 1;
    if (dy > 0) return 2;
    return 3;
  };

  const preferredStart = dirIndex(startDir.dx, startDir.dy);
  const reverseStart = preferredStart ^ 1;
  const preferredEnd = dirIndex(endInDir.dx, endInDir.dy);

  const encode = (ix: number, iy: number, d: number) => ((iy * W + ix) << 2) | d;
  const totalStates = W * H * 4;
  const dist = new Float64Array(totalStates);
  dist.fill(Infinity);
  const parent = new Int32Array(totalStates);
  parent.fill(-1);

  const heap = new MinHeap<number>();
  const targetX = xs[endIx];
  const targetY = ys[endIy];

  const startState = encode(startIx, startIy, preferredStart);
  dist[startState] = 0;
  heap.push(
    Math.abs(xs[startIx] - targetX) + Math.abs(ys[startIy] - targetY),
    startState
  );

  // Check if moving from a to b crosses a group boundary
  const groupCrossCost = (x1: number, y1: number, x2: number, y2: number): number => {
    let cost = 0;
    for (const g of groups) {
      const in1 =
        x1 >= g.x && x1 <= g.x + g.width && y1 >= g.y && y1 <= g.y + g.height;
      const in2 =
        x2 >= g.x && x2 <= g.x + g.width && y2 >= g.y && y2 <= g.y + g.height;
      if (in1 !== in2) cost += 12;
    }
    return cost;
  };

  let bestEndState = -1;
  let bestEndCost = Infinity;

  while (heap.size > 0) {
    const state = heap.pop()!;
    const curCost = dist[state];
    if (curCost >= bestEndCost) break;

    const d = state & 3;
    const cell = state >> 2;
    const ix = cell % W;
    const iy = (cell - ix) / W;

    if (ix === endIx && iy === endIy) {
      const alignPenalty = d === preferredEnd ? 0 : 18;
      if (curCost + alignPenalty < bestEndCost) {
        bestEndCost = curCost + alignPenalty;
        bestEndState = state;
      }
      continue;
    }

    const x1 = xs[ix];
    const y1 = ys[iy];

    for (let nd = 0; nd < 4; nd++) {
      // Never do an immediate 180-degree reversal
      if (nd === (d ^ 1) && !(ix === startIx && iy === startIy)) continue;
      // Avoid going straight back into the source node from its stub
      if (ix === startIx && iy === startIy && nd === reverseStart) continue;

      const nix = ix + DIRS[nd].dx;
      const niy = iy + DIRS[nd].dy;
      if (nix < 0 || nix >= W || niy < 0 || niy >= H) continue;

      const x2 = xs[nix];
      const y2 = ys[niy];

      // Obstacle check
      let blocked = false;
      for (let o = 0; o < obstacles.length; o++) {
        if (segmentHitsRect(x1, y1, x2, y2, obstacles[o])) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const stepLen = Math.abs(x2 - x1) + Math.abs(y2 - y1);
      const turnPenalty = nd === d ? 0 : 48;
      const sKey = segKey(ix, iy, nix, niy);
      const congestion = (usedSegments.get(sKey) ?? 0) * 140;
      const gCost = groupCrossCost(x1, y1, x2, y2);

      let crossPenalty = 0;
      for (let k = 0; k < routedSegs.length; k++) {
        if (segmentsProperlyCross(x1, y1, x2, y2, routedSegs[k])) {
          crossPenalty += 220;
        }
      }

      const nextCost = curCost + stepLen + turnPenalty + congestion + gCost + crossPenalty;
      const nextState = encode(nix, niy, nd);

      if (nextCost < dist[nextState]) {
        dist[nextState] = nextCost;
        parent[nextState] = state;
        const h = Math.abs(x2 - targetX) + Math.abs(y2 - targetY);
        heap.push(nextCost + h, nextState);
      }
    }
  }

  if (bestEndState === -1) return null;

  // Reconstruct grid points & mark segment usage
  const revCoords: { ix: number; iy: number }[] = [];
  let cur = bestEndState;
  while (cur !== -1) {
    const cell = cur >> 2;
    const ix = cell % W;
    const iy = (cell - ix) / W;
    revCoords.push({ ix, iy });
    cur = parent[cur];
  }
  revCoords.reverse();

  for (let i = 0; i < revCoords.length - 1; i++) {
    const a = revCoords[i];
    const b = revCoords[i + 1];
    const key = segKey(a.ix, a.iy, b.ix, b.iy);
    usedSegments.set(key, (usedSegments.get(key) ?? 0) + 1);
  }

  return revCoords.map((c) => ({ x: xs[c.ix], y: ys[c.iy] }));
}

function fallbackRoute(from: PlacedPort, to: PlacedPort): Point[] {
  const s = { x: from.x + from.dx * STUB_LEN, y: from.y + from.dy * STUB_LEN };
  const e = { x: to.x + to.dx * STUB_LEN, y: to.y + to.dy * STUB_LEN };

  if (from.dx === 0 && to.dx === 0) {
    const midY = (s.y + e.y) / 2;
    return simplifyOrthogonal([
      { x: from.x, y: from.y },
      s,
      { x: s.x, y: midY },
      { x: e.x, y: midY },
      e,
      { x: to.x, y: to.y },
    ]);
  }
  if (from.dy === 0 && to.dy === 0) {
    const midX = (s.x + e.x) / 2;
    return simplifyOrthogonal([
      { x: from.x, y: from.y },
      s,
      { x: midX, y: s.y },
      { x: midX, y: e.y },
      e,
      { x: to.x, y: to.y },
    ]);
  }
  return simplifyOrthogonal([
    { x: from.x, y: from.y },
    s,
    { x: e.x, y: s.y },
    e,
    { x: to.x, y: to.y },
  ]);
}

function pickLabelPosition(
  points: Point[],
  fromNode: PlacedNode,
  obstacles: Rect[],
  existingLabels: Point[]
): Point | undefined {
  if (points.length < 2) return undefined;

  type Seg = { a: Point; b: Point; len: number; index: number };
  const segs: Seg[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (len >= 10) {
      segs.push({ a, b, len, index: i });
    }
  }
  if (segs.length === 0) {
    return {
      x: (points[0].x + points[points.length - 1].x) / 2,
      y: (points[0].y + points[points.length - 1].y) / 2,
    };
  }

  // For decision diamonds, prefer placing the Yes/No label near the first clean segment exiting the diamond
  if (fromNode.shape === 'diamond') {
    const firstLong = segs.find((s) => s.len >= 22);
    if (firstLong) {
      const candidate = {
        x: (firstLong.a.x + firstLong.b.x) / 2,
        y: (firstLong.a.y + firstLong.b.y) / 2,
      };
      if (!obstacles.some((r) => pointInRect(candidate.x, candidate.y, r))) {
        return candidate;
      }
    }
  }

  // Prefer the longest unobstructed segment; favor horizontal segments slightly for readability
  let bestPt: Point | null = null;
  let bestScore = -Infinity;

  for (const s of segs) {
    const mid = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
    const hitsObstacle = obstacles.some((r) => pointInRect(mid.x, mid.y, r));
    if (hitsObstacle) continue;

    const isHorizontal = Math.abs(s.a.y - s.b.y) < 1;
    let score = s.len + (isHorizontal ? 16 : 0);

    // Penalize crowding near another edge's label
    for (const prev of existingLabels) {
      const d = Math.hypot(prev.x - mid.x, prev.y - mid.y);
      if (d < 36) score -= 120;
    }

    if (score > bestScore) {
      bestScore = score;
      bestPt = mid;
    }
  }

  if (bestPt) return bestPt;
  const fallback = segs.sort((a, b) => b.len - a.len)[0];
  return {
    x: (fallback.a.x + fallback.b.x) / 2,
    y: (fallback.a.y + fallback.b.y) / 2,
  };
}

export function routeEdges(
  edges: EdgeSpec[],
  nodes: Map<string, PlacedNode>,
  groups: PlacedGroup[],
  bounds: { width: number; height: number }
): RoutedEdge[] {
  const prepared: PreparedEdge[] = [];

  for (const spec of edges) {
    const fromNode = nodes.get(spec.from.nodeId);
    const toNode = nodes.get(spec.to.nodeId);
    if (!fromNode || !toNode) continue;

    const [autoFromSide, autoToSide] = chooseAutoSides(fromNode, toNode);
    const fromPort = resolvePort(fromNode, spec.from.port, autoFromSide);
    const toPort = resolvePort(toNode, spec.to.port, autoToSide);

    prepared.push({
      spec,
      from: {
        node: fromNode,
        port: fromPort,
        isAutoSpreadCandidate: !fromPort.isExplicit,
        otherCenter: nodeCenter(toNode),
      },
      to: {
        node: toNode,
        port: toPort,
        isAutoSpreadCandidate: !toPort.isExplicit,
        otherCenter: nodeCenter(fromNode),
      },
    });
  }

  spreadImplicitPorts(prepared);

  // Build orthogonal visibility grid
  const rawXs: number[] = [];
  const rawYs: number[] = [];
  const pinnedX = new Set<number>();
  const pinnedY = new Set<number>();

  // Outer highway lanes (for crisp loopback routing around the entire diagram)
  rawXs.push(14, 32, bounds.width - 32, bounds.width - 14);
  rawYs.push(14, 32, bounds.height - 32, bounds.height - 14);

  const nodeList = Array.from(nodes.values());
  const obstacles: Rect[] = [];

  for (const n of nodeList) {
    obstacles.push({
      x: n.x - OBSTACLE_PAD,
      y: n.y - OBSTACLE_PAD,
      w: n.width + OBSTACLE_PAD * 2,
      h: n.height + OBSTACLE_PAD * 2,
    });
    rawXs.push(n.x - STUB_LEN, n.x + n.width + STUB_LEN);
    rawYs.push(n.y - STUB_LEN, n.y + n.height + STUB_LEN);
  }

  for (const g of groups) {
    // Protect group title badge from being cut through by edges!
    const badgeW = estimateTextWidth(g.title, 12) + 20;
    const badgeH = 22;
    obstacles.push({
      x: g.x + 8,
      y: g.y + 5,
      w: badgeW + 8,
      h: badgeH + 8,
    });
    rawXs.push(g.x - 16, g.x + 14, g.x + badgeW + 22, g.x + g.width - 14, g.x + g.width + 16);
    rawYs.push(g.y - 16, g.y + 38, g.y + g.height - 14, g.y + g.height + 16);
  }

  // Add clean central corridors between adjacent nodes
  for (let i = 0; i < nodeList.length; i++) {
    for (let j = i + 1; j < nodeList.length; j++) {
      const a = nodeList[i];
      const b = nodeList[j];
      if (a.x + a.width < b.x - 16) {
        rawXs.push((a.x + a.width + b.x) / 2);
      } else if (b.x + b.width < a.x - 16) {
        rawXs.push((b.x + b.width + a.x) / 2);
      }
      if (a.y + a.height < b.y - 16) {
        rawYs.push((a.y + a.height + b.y) / 2);
      } else if (b.y + b.height < a.y - 16) {
        rawYs.push((b.y + b.height + a.y) / 2);
      }
    }
  }

  // Add exact stub coordinates for every edge
  const stubs = prepared.map((pe) => {
    const s = {
      x: Math.round((pe.from.port.x + pe.from.port.dx * STUB_LEN) * 10) / 10,
      y: Math.round((pe.from.port.y + pe.from.port.dy * STUB_LEN) * 10) / 10,
    };
    const e = {
      x: Math.round((pe.to.port.x + pe.to.port.dx * STUB_LEN) * 10) / 10,
      y: Math.round((pe.to.port.y + pe.to.port.dy * STUB_LEN) * 10) / 10,
    };
    rawXs.push(s.x, e.x);
    rawYs.push(s.y, e.y);
    pinnedX.add(s.x);
    pinnedX.add(e.x);
    pinnedY.add(s.y);
    pinnedY.add(e.y);
    return { s, e };
  });

  const xs = dedupeSorted(rawXs, 2.5, pinnedX);
  const ys = dedupeSorted(rawYs, 2.5, pinnedY);

  // Route shorter edges first so main flow lines get straight lanes, and long loopbacks wrap cleanly around them
  const order = prepared.map((pe, idx) => ({
    idx,
    dist:
      Math.abs(pe.from.port.x - pe.to.port.x) +
      Math.abs(pe.from.port.y - pe.to.port.y),
  }));
  order.sort((a, b) => a.dist - b.dist);

  const usedSegments = new Map<string, number>();
  const routedSegs: OrthoSeg[] = [];
  const routedByIdx = new Array<RoutedEdge>(prepared.length);
  const labelPositions: Point[] = [];

  for (const { idx } of order) {
    const pe = prepared[idx];
    const { s, e } = stubs[idx];

    // Fast path: directly aligned straight line with zero obstacles!
    const alignedV =
      Math.abs(pe.from.port.x - pe.to.port.x) < 0.25 &&
      pe.from.port.dx === 0 &&
      pe.to.port.dx === 0 &&
      Math.sign(pe.to.port.y - pe.from.port.y) === pe.from.port.dy &&
      Math.sign(pe.from.port.y - pe.to.port.y) === pe.to.port.dy;
    const alignedH =
      Math.abs(pe.from.port.y - pe.to.port.y) < 0.25 &&
      pe.from.port.dy === 0 &&
      pe.to.port.dy === 0 &&
      Math.sign(pe.to.port.x - pe.from.port.x) === pe.from.port.dx &&
      Math.sign(pe.from.port.x - pe.to.port.x) === pe.to.port.dx;

    let points: Point[] | null = null;
    if (
      (alignedV || alignedH) &&
      !obstacles.some((r) => segmentHitsRect(s.x, s.y, e.x, e.y, r))
    ) {
      points = [
        { x: pe.from.port.x, y: pe.from.port.y },
        { x: pe.to.port.x, y: pe.to.port.y },
      ];
    } else {
      const startIx = nearestIndex(xs, s.x);
      const startIy = nearestIndex(ys, s.y);
      const endIx = nearestIndex(xs, e.x);
      const endIy = nearestIndex(ys, e.y);

      const gridPath = findPathAStar(
        xs,
        ys,
        startIx,
        startIy,
        endIx,
        endIy,
        { dx: pe.from.port.dx, dy: pe.from.port.dy },
        { dx: -pe.to.port.dx, dy: -pe.to.port.dy },
        obstacles,
        usedSegments,
        routedSegs,
        groups
      );

      if (gridPath) {
        points = simplifyOrthogonal([
          { x: pe.from.port.x, y: pe.from.port.y },
          s,
          ...gridPath,
          e,
          { x: pe.to.port.x, y: pe.to.port.y },
        ]);
      } else {
        points = fallbackRoute(pe.from.port, pe.to.port);
      }
    }

    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      routedSegs.push({
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        horizontal: Math.abs(a.y - b.y) < 0.5,
      });
    }

    const labelPos = pe.spec.label
      ? pickLabelPosition(points, pe.from.node, obstacles, labelPositions)
      : undefined;
    if (labelPos) labelPositions.push(labelPos);

    routedByIdx[idx] = {
      spec: pe.spec,
      fromPort: pe.from.port,
      toPort: pe.to.port,
      points,
      labelPos,
    };
  }

  return routedByIdx;
}
