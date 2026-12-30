import {
  EdgeEndpoint,
  EdgeSpec,
  PlacedBus,
  PlacedGroup,
  PlacedNode,
  PlacedPort,
  Point,
  PortSide,
  RoutedEdge,
  RoutedTrunk,
  TrunkDrop,
  TrunkSpec,
} from './types';
import { estimateTextWidth } from './layout';

export interface RouteDiagramResult {
  edges: RoutedEdge[];
  trunks: RoutedTrunk[];
}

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
  /** Optional trunk metadata for crossing-minimizing port sorting */
  trunkMeta?: {
    orientation: 'horizontal' | 'vertical';
    busCoord: number;
    otherMin: number;
    otherMax: number;
  };
}

interface PreparedEdge {
  spec: EdgeSpec;
  from: ResolvedEndpoint;
  to: ResolvedEndpoint;
}

interface PreparedTrunkDrop {
  endpoint: ResolvedEndpoint;
  isTarget: boolean;
}

interface PreparedTrunk {
  spec: TrunkSpec;
  orientation: 'horizontal' | 'vertical';
  corridorMin: number;
  corridorMax: number;
  spanMin: number;
  spanMax: number;
  busCoord: number;
  pinnedBus: boolean;
  drops: PreparedTrunkDrop[];
}

interface OrthoSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  horizontal: boolean;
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

function resolvePort(
  node: PlacedNode,
  portName: string | undefined,
  fallbackSide: PortSide
): PlacedPort {
  if (portName) {
    const exact = node.ports.get(portName);
    if (exact) return exact;
    const lower = node.ports.get(portName.toLowerCase());
    if (lower) return lower;
  }
  return node.ports.get(fallbackSide)!;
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

/**
 * Promote ordinary edges whose `linkType` matches an explicit `PlacedBus` lane
 * positioned cleanly between their endpoints, so 1-to-1 links (like `sw_cluster --[cluster]-- stor`)
 * sit cleanly on the exact same parallel bus band as multi-drop trunks.
 */
function promoteBusEdges(
  edges: EdgeSpec[],
  trunks: TrunkSpec[],
  nodes: Map<string, PlacedNode>,
  buses: PlacedBus[]
): { remainingEdges: EdgeSpec[]; allTrunks: TrunkSpec[] } {
  if (buses.length === 0) {
    return { remainingEdges: edges, allTrunks: [...trunks] };
  }

  const remainingEdges: EdgeSpec[] = [];
  const promotedGroups = new Map<
    string,
    {
      bus: PlacedBus;
      linkType: string;
      style: EdgeSpec['style'];
      arrowStart: boolean;
      arrowEnd: boolean;
      label?: string;
      line: number;
      from: EdgeEndpoint[];
      to: EdgeEndpoint[];
    }
  >();

  const findMatchingBus = (
    linkType: string,
    a: PlacedNode,
    b: PlacedNode
  ): PlacedBus | undefined => {
    const upper = a.y + a.height <= b.y ? a : b;
    const lower = upper === a ? b : a;
    if (upper.y + upper.height > lower.y - 6) return undefined;

    const acx = a.x + a.width / 2;
    const bcx = b.x + b.width / 2;

    for (const bus of buses) {
      if (!bus.lanes.some((l) => l.linkType === linkType)) continue;
      if (
        bus.y >= upper.y + upper.height - 4 &&
        bus.y + bus.height <= lower.y + 4 &&
        acx >= bus.x - 24 &&
        acx <= bus.x + bus.width + 24 &&
        bcx >= bus.x - 24 &&
        bcx <= bus.x + bus.width + 24
      ) {
        return bus;
      }
    }
    return undefined;
  };

  for (const edge of edges) {
    if (!edge.linkType) {
      remainingEdges.push(edge);
      continue;
    }
    const fromNode = nodes.get(edge.from.nodeId);
    const toNode = nodes.get(edge.to.nodeId);
    if (!fromNode || !toNode) {
      remainingEdges.push(edge);
      continue;
    }

    const bus = findMatchingBus(edge.linkType, fromNode, toNode);
    if (!bus) {
      remainingEdges.push(edge);
      continue;
    }

    const key = `${bus.id}|${edge.linkType}|${edge.arrowStart ? 1 : 0}|${edge.arrowEnd ? 1 : 0}`;
    let grp = promotedGroups.get(key);
    if (!grp) {
      grp = {
        bus,
        linkType: edge.linkType,
        style: edge.style,
        arrowStart: edge.arrowStart,
        arrowEnd: edge.arrowEnd,
        label: edge.label,
        line: edge.line,
        from: [],
        to: [],
      };
      promotedGroups.set(key, grp);
    }
    grp.from.push(edge.from);
    grp.to.push(edge.to);
    if (!grp.label && edge.label) grp.label = edge.label;
  }

  const allTrunks: TrunkSpec[] = [...trunks];
  let idx = 0;
  for (const grp of promotedGroups.values()) {
    // Deduplicate identical endpoints
    const dedupe = (eps: EdgeEndpoint[]) => {
      const seen = new Set<string>();
      const out: EdgeEndpoint[] = [];
      for (const ep of eps) {
        const k = `${ep.nodeId}:${ep.port ?? ''}`;
        if (!seen.has(k)) {
          seen.add(k);
          out.push(ep);
        }
      }
      return out;
    };
    allTrunks.push({
      id: `tb_${++idx}`,
      from: dedupe(grp.from),
      to: dedupe(grp.to),
      style: grp.style,
      linkType: grp.linkType,
      arrowStart: grp.arrowStart,
      arrowEnd: grp.arrowEnd,
      label: grp.label,
      line: grp.line,
    });
  }

  return { remainingEdges, allTrunks };
}

function classifyTrunks(
  trunks: TrunkSpec[],
  targets: Map<string, PlacedNode>,
  realNodes: Map<string, PlacedNode>,
  buses: PlacedBus[]
): { preparedTrunks: PreparedTrunk[]; fallbackEdges: EdgeSpec[] } {
  const preparedTrunks: PreparedTrunk[] = [];
  const fallbackEdges: EdgeSpec[] = [];
  const allNodes = Array.from(realNodes.values());

  const hasObstacleOnSegment = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    ignoreIds: Set<string>
  ): boolean => {
    for (const n of allNodes) {
      if (ignoreIds.has(n.id)) continue;
      const rect: Rect = {
        x: n.x - 4,
        y: n.y - 4,
        w: n.width + 8,
        h: n.height + 8,
      };
      if (segmentHitsRect(x1, y1, x2, y2, rect)) return true;
    }
    return false;
  };

  let fbCounter = 0;
  const expandToFallback = (t: TrunkSpec) => {
    for (const src of t.from) {
      for (const dst of t.to) {
        fallbackEdges.push({
          id: `${t.id}_fb_${++fbCounter}`,
          from: src,
          to: dst,
          style: t.style,
          linkType: t.linkType,
          arrowStart: t.arrowStart,
          arrowEnd: t.arrowEnd,
          label: t.label,
          line: t.line,
        });
      }
    }
  };

  for (const spec of trunks) {
    const fromEntries = spec.from
      .map((ep) => ({ ep, node: targets.get(ep.nodeId) }))
      .filter((x): x is { ep: EdgeEndpoint; node: PlacedNode } => Boolean(x.node));
    const toEntries = spec.to
      .map((ep) => ({ ep, node: targets.get(ep.nodeId) }))
      .filter((x): x is { ep: EdgeEndpoint; node: PlacedNode } => Boolean(x.node));

    if (fromEntries.length === 0 || toEntries.length === 0) continue;

    const involvedIds = new Set<string>([
      ...fromEntries.map((e) => e.node.id),
      ...toEntries.map((e) => e.node.id),
    ]);

    const maxFromBottom = Math.max(...fromEntries.map((e) => e.node.y + e.node.height));
    const minToTop = Math.min(...toEntries.map((e) => e.node.y));
    const maxToBottom = Math.max(...toEntries.map((e) => e.node.y + e.node.height));
    const minFromTop = Math.min(...fromEntries.map((e) => e.node.y));

    const maxFromRight = Math.max(...fromEntries.map((e) => e.node.x + e.node.width));
    const minToLeft = Math.min(...toEntries.map((e) => e.node.x));
    const maxToRight = Math.max(...toEntries.map((e) => e.node.x + e.node.width));
    const minFromLeft = Math.min(...fromEntries.map((e) => e.node.x));

    const allEntries = [...fromEntries, ...toEntries];

    // 1. Check horizontal corridor (top-to-bottom or bottom-to-top)
    const isTopToBottom = maxFromBottom + 8 <= minToTop;
    const isBottomToTop = maxToBottom + 8 <= minFromTop;

    if (isTopToBottom || isBottomToTop) {
      const corridorMin = isTopToBottom ? maxFromBottom : maxToBottom;
      const corridorMax = isTopToBottom ? minToTop : minFromTop;
      const fromSide: PortSide = isTopToBottom ? 'bottom' : 'top';
      const toSide: PortSide = isTopToBottom ? 'top' : 'bottom';

      const spanMin = Math.min(...allEntries.map((e) => e.node.x + e.node.width / 2));
      const spanMax = Math.max(...allEntries.map((e) => e.node.x + e.node.width / 2));
      const midY = (corridorMin + corridorMax) / 2;

      // Check if an explicit PlacedBus sits in this corridor and matches linkType
      let pinnedBus = false;
      let busCoord = midY;
      if (spec.linkType) {
        const matchedBus = buses.find(
          (b) =>
            b.y >= corridorMin - 4 &&
            b.y + b.height <= corridorMax + 4 &&
            spanMax >= b.x - 24 &&
            spanMin <= b.x + b.width + 24 &&
            b.lanes.some((l) => l.linkType === spec.linkType)
        );
        if (matchedBus) {
          const lane = matchedBus.lanes.find((l) => l.linkType === spec.linkType)!;
          busCoord = lane.y;
          pinnedBus = true;
        }
      }

      // Verify clean obstacle-free drops and bar
      const fromDrops = fromEntries.map(({ ep, node }) => {
        const port = resolvePort(node, ep.port, fromSide);
        return { ep, node, port, isTarget: false };
      });
      const toDrops = toEntries.map(({ ep, node }) => {
        const port = resolvePort(node, ep.port, toSide);
        return { ep, node, port, isTarget: true };
      });
      const allDrops = [...fromDrops, ...toDrops];

      // Ensure explicit ports point vertically (or compatible with horizontal trunk)
      const sidesOk = allDrops.every(
        (d) => d.port.side === 'top' || d.port.side === 'bottom'
      );
      const clearOfNodes =
        sidesOk &&
        !hasObstacleOnSegment(spanMin, busCoord, spanMax, busCoord, involvedIds) &&
        allDrops.every(
          (d) =>
            !hasObstacleOnSegment(d.port.x, d.port.y, d.port.x, busCoord, involvedIds)
        );

      if (clearOfNodes) {
        const fromCenterX =
          fromDrops.reduce((s, d) => s + d.port.x, 0) / fromDrops.length;
        const toCenterX =
          toDrops.reduce((s, d) => s + d.port.x, 0) / toDrops.length;

        const drops: PreparedTrunkDrop[] = allDrops.map((d) => {
          const others = allDrops.filter((o) => o !== d);
          const otherMin =
            others.length > 0
              ? Math.min(...others.map((o) => o.node.x + o.node.width / 2))
              : d.node.x + d.node.width / 2;
          const otherMax =
            others.length > 0
              ? Math.max(...others.map((o) => o.node.x + o.node.width / 2))
              : d.node.x + d.node.width / 2;
          return {
            isTarget: d.isTarget,
            endpoint: {
              node: d.node,
              port: d.port,
              isAutoSpreadCandidate: !d.port.isExplicit,
              otherCenter: {
                x: d.isTarget ? fromCenterX : toCenterX,
                y: busCoord,
              },
              trunkMeta: {
                orientation: 'horizontal',
                busCoord,
                otherMin,
                otherMax,
              },
            },
          };
        });

        preparedTrunks.push({
          spec,
          orientation: 'horizontal',
          corridorMin,
          corridorMax,
          spanMin,
          spanMax,
          busCoord,
          pinnedBus,
          drops,
        });
        continue;
      }
    }

    // 2. Check vertical corridor (left-to-right or right-to-left)
    const isLeftToRight = maxFromRight + 8 <= minToLeft;
    const isRightToLeft = maxToRight + 8 <= minFromLeft;

    if (isLeftToRight || isRightToLeft) {
      const corridorMin = isLeftToRight ? maxFromRight : maxToRight;
      const corridorMax = isLeftToRight ? minToLeft : minFromLeft;
      const fromSide: PortSide = isLeftToRight ? 'right' : 'left';
      const toSide: PortSide = isLeftToRight ? 'left' : 'right';

      const spanMin = Math.min(...allEntries.map((e) => e.node.y + e.node.height / 2));
      const spanMax = Math.max(...allEntries.map((e) => e.node.y + e.node.height / 2));
      const busCoord = (corridorMin + corridorMax) / 2;

      const fromDrops = fromEntries.map(({ ep, node }) => {
        const port = resolvePort(node, ep.port, fromSide);
        return { ep, node, port, isTarget: false };
      });
      const toDrops = toEntries.map(({ ep, node }) => {
        const port = resolvePort(node, ep.port, toSide);
        return { ep, node, port, isTarget: true };
      });
      const allDrops = [...fromDrops, ...toDrops];

      const sidesOk = allDrops.every(
        (d) => d.port.side === 'left' || d.port.side === 'right'
      );
      const clearOfNodes =
        sidesOk &&
        !hasObstacleOnSegment(busCoord, spanMin, busCoord, spanMax, involvedIds) &&
        allDrops.every(
          (d) =>
            !hasObstacleOnSegment(d.port.x, d.port.y, busCoord, d.port.y, involvedIds)
        );

      if (clearOfNodes) {
        const fromCenterY =
          fromDrops.reduce((s, d) => s + d.port.y, 0) / fromDrops.length;
        const toCenterY =
          toDrops.reduce((s, d) => s + d.port.y, 0) / toDrops.length;

        const drops: PreparedTrunkDrop[] = allDrops.map((d) => {
          const others = allDrops.filter((o) => o !== d);
          const otherMin =
            others.length > 0
              ? Math.min(...others.map((o) => o.node.y + o.node.height / 2))
              : d.node.y + d.node.height / 2;
          const otherMax =
            others.length > 0
              ? Math.max(...others.map((o) => o.node.y + o.node.height / 2))
              : d.node.y + d.node.height / 2;
          return {
            isTarget: d.isTarget,
            endpoint: {
              node: d.node,
              port: d.port,
              isAutoSpreadCandidate: !d.port.isExplicit,
              otherCenter: {
                x: busCoord,
                y: d.isTarget ? fromCenterY : toCenterY,
              },
              trunkMeta: {
                orientation: 'vertical',
                busCoord,
                otherMin,
                otherMax,
              },
            },
          };
        });

        preparedTrunks.push({
          spec,
          orientation: 'vertical',
          corridorMin,
          corridorMax,
          spanMin,
          spanMax,
          busCoord,
          pinnedBus: false,
          drops,
        });
        continue;
      }
    }

    // 3. Fallback: route individual pairs with A*
    expandToFallback(spec);
  }

  return { preparedTrunks, fallbackEdges };
}

/**
 * Assign parallel non-overlapping track coordinates (busY or busX) to unpinned trunks
 * sharing the same corridor.
 */
function assignTrunkTracks(preparedTrunks: PreparedTrunk[]): void {
  const assignForOrientation = (orient: 'horizontal' | 'vertical') => {
    const items = preparedTrunks.filter(
      (t) => t.orientation === orient && !t.pinnedBus
    );
    if (items.length === 0) return;

    const pinned = preparedTrunks.filter(
      (t) => t.orientation === orient && t.pinnedBus
    );

    // Build conflict components: two trunks conflict if their corridors overlap AND spans overlap
    const parent = items.map((_, i) => i);
    const find = (x: number): number =>
      parent[x] === x ? x : (parent[x] = find(parent[x]));
    const unite = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[ra] = rb;
    };

    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        const corridorOverlap =
          Math.min(a.corridorMax, b.corridorMax) -
            Math.max(a.corridorMin, b.corridorMin) >
          10;
        const spanOverlap =
          Math.min(a.spanMax, b.spanMax) + 12 >= Math.max(a.spanMin, b.spanMin);
        if (corridorOverlap && spanOverlap) {
          unite(i, j);
        }
      }
    }

    const groups = new Map<number, PreparedTrunk[]>();
    for (let i = 0; i < items.length; i++) {
      const root = find(i);
      let list = groups.get(root);
      if (!list) {
        list = [];
        groups.set(root, list);
      }
      list.push(items[i]);
    }

    for (const group of groups.values()) {
      const safeMin = Math.max(...group.map((t) => t.corridorMin)) + 18;
      const safeMax = Math.min(...group.map((t) => t.corridorMax)) - 18;
      const usable = Math.max(0, safeMax - safeMin);
      const center = (safeMin + safeMax) / 2;

      // Avoid pinned bus coords in the same corridor if any
      const blockedCoords = pinned
        .filter(
          (p) =>
            p.busCoord >= safeMin - 8 &&
            p.busCoord <= safeMax + 8 &&
            group.some(
              (g) =>
                Math.min(g.spanMax, p.spanMax) + 12 >=
                Math.max(g.spanMin, p.spanMin)
            )
        )
        .map((p) => p.busCoord);

      const count = group.length;
      const step =
        count <= 1
          ? 0
          : Math.min(15, Math.max(8, usable / Math.max(1, count - 1)));
      const start = center - ((count - 1) * step) / 2;

      for (let i = 0; i < count; i++) {
        let coord = Math.round((start + i * step) * 10) / 10;
        // Nudge away if colliding with a pinned lane
        for (const b of blockedCoords) {
          if (Math.abs(coord - b) < 7) {
            coord = b + 12;
          }
        }
        group[i].busCoord = coord;
        for (const d of group[i].drops) {
          if (d.endpoint.trunkMeta) {
            d.endpoint.trunkMeta.busCoord = coord;
          }
          if (orient === 'horizontal') {
            d.endpoint.otherCenter = { x: d.endpoint.otherCenter.x, y: coord };
          } else {
            d.endpoint.otherCenter = { x: coord, y: d.endpoint.otherCenter.y };
          }
        }
      }
    }
  };

  assignForOrientation('horizontal');
  assignForOrientation('vertical');
}

/**
 * Unified crossing-minimizing port spreading across BOTH trunks and ordinary edges.
 */
function spreadImplicitPorts(
  preparedEdges: PreparedEdge[],
  preparedTrunks: PreparedTrunk[]
): void {
  const buckets = new Map<string, ResolvedEndpoint[]>();

  const register = (ep: ResolvedEndpoint) => {
    if (!ep.isAutoSpreadCandidate) return;
    if (ep.node.shape === 'diamond') return;
    const key = `${ep.node.id}:${ep.port.side}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(ep);
  };

  for (const t of preparedTrunks) {
    for (const d of t.drops) {
      register(d.endpoint);
    }
  }
  for (const pe of preparedEdges) {
    register(pe.from);
    register(pe.to);
  }

  for (const list of buckets.values()) {
    if (list.length <= 1) continue;
    const side = list[0].port.side;
    const node = list[0].node;
    const isHorizontal = side === 'top' || side === 'bottom';
    const nodeMid = isHorizontal
      ? node.x + node.width / 2
      : node.y + node.height / 2;

    // Crossing-minimizing sort key:
    // - Attachments going strictly LEFT/UP nest outer-to-inner by busCoord
    // - Attachments spanning BOTH sides stay in the middle
    // - Attachments going strictly RIGHT/DOWN nest inner-to-outer by busCoord
    const sortKey = (ep: ResolvedEndpoint): [number, number] => {
      const tm = ep.trunkMeta;
      if (
        tm &&
        ((isHorizontal && tm.orientation === 'horizontal') ||
          (!isHorizontal && tm.orientation === 'vertical'))
      ) {
        const goesNegOnly = tm.otherMax < nodeMid - 6;
        const goesPosOnly = tm.otherMin > nodeMid + 6;
        const isFirstSide = side === 'top' || side === 'left';

        if (goesNegOnly) {
          // Nesting: for top/left, larger busCoord (closer to node) goes leftmost;
          // for bottom/right, smaller busCoord (closer to node) goes leftmost.
          return [-1, isFirstSide ? -tm.busCoord : tm.busCoord];
        }
        if (goesPosOnly) {
          return [1, isFirstSide ? tm.busCoord : -tm.busCoord];
        }
        return [0, tm.busCoord];
      }

      const otherPos = isHorizontal ? ep.otherCenter.x : ep.otherCenter.y;
      if (otherPos < nodeMid - 10) return [-1, otherPos];
      if (otherPos > nodeMid + 10) return [1, otherPos];
      return [0, otherPos];
    };

    list.sort((a, b) => {
      const [ba, ta] = sortKey(a);
      const [bb, tb] = sortKey(b);
      if (ba !== bb) return ba - bb;
      return ta - tb;
    });

    const count = list.length;
    const inset = count >= 5 ? 10 : 14;
    const maxSpan = isHorizontal
      ? Math.max(24, node.width - inset * 2)
      : Math.max(18, node.height - inset * 2);
    const idealStep = count >= 5 ? 18 : 26;
    const span = Math.min(maxSpan, Math.max(36, (count - 1) * idealStep));

    const center = isHorizontal
      ? node.x + node.width / 2
      : node.y + node.height / 2;
    const start = center - span / 2;

    for (let i = 0; i < count; i++) {
      const pos = count === 1 ? center : start + (span * i) / (count - 1);
      const orig = list[i].port;
      list[i].port = {
        ...orig,
        x: isHorizontal ? Math.round(pos * 10) / 10 : orig.x,
        y: isHorizontal ? orig.y : Math.round(pos * 10) / 10,
      };
    }
  }
}

/**
 * Repel vertical (or horizontal) drops belonging to different trunks when they
 * overlap collinearly (e.g. a red drop coming down from an upper switch landing
 * on the exact same X as an orange drop going up from a lower server).
 */
function repelOverlappingTrunkDrops(
  preparedTrunks: PreparedTrunk[],
  preparedEdges: PreparedEdge[]
): void {
  const MIN_DROP_GAP = 14;
  const SIBLING_GAP = 11;
  const EDGE_INSET = 10;

  // Track all endpoints on each (nodeId, side) so repulsion stays inside node bounds
  // and never collides with sibling attachments on the same side.
  const sideBuckets = new Map<string, ResolvedEndpoint[]>();
  const register = (ep: ResolvedEndpoint) => {
    const key = `${ep.node.id}:${ep.port.side}`;
    let list = sideBuckets.get(key);
    if (!list) {
      list = [];
      sideBuckets.set(key, list);
    }
    list.push(ep);
  };
  for (const t of preparedTrunks) {
    for (const d of t.drops) register(d.endpoint);
  }
  for (const pe of preparedEdges) {
    register(pe.from);
    register(pe.to);
  }

  const getCoord = (ep: ResolvedEndpoint, isH: boolean) =>
    isH ? ep.port.x : ep.port.y;

  const setCoord = (ep: ResolvedEndpoint, isH: boolean, val: number) => {
    const rounded = Math.round(val * 10) / 10;
    ep.port = {
      ...ep.port,
      x: isH ? rounded : ep.port.x,
      y: isH ? ep.port.y : rounded,
    };
  };

  const getBounds = (ep: ResolvedEndpoint, isH: boolean): [number, number] => {
    const cur = getCoord(ep, isH);
    if (!ep.isAutoSpreadCandidate || ep.node.shape === 'diamond') {
      return [cur, cur];
    }
    const minEdge = isH
      ? ep.node.x + EDGE_INSET
      : ep.node.y + EDGE_INSET;
    const maxEdge = isH
      ? ep.node.x + ep.node.width - EDGE_INSET
      : ep.node.y + ep.node.height - EDGE_INSET;

    const siblings = sideBuckets.get(`${ep.node.id}:${ep.port.side}`) ?? [];
    let lo = minEdge;
    let hi = maxEdge;

    for (const sib of siblings) {
      if (sib === ep) continue;
      const sc = getCoord(sib, isH);
      if (sc <= cur) {
        lo = Math.max(lo, sc + SIBLING_GAP);
      } else {
        hi = Math.min(hi, sc - SIBLING_GAP);
      }
    }
    if (lo > cur) lo = cur;
    if (hi < cur) hi = cur;
    return [lo, hi];
  };

  for (const orient of ['horizontal', 'vertical'] as const) {
    const isH = orient === 'horizontal';
    const items: { trunk: PreparedTrunk; drop: PreparedTrunkDrop }[] = [];
    for (const t of preparedTrunks) {
      if (t.orientation !== orient) continue;
      for (const d of t.drops) {
        items.push({ trunk: t, drop: d });
      }
    }
    if (items.length < 2) continue;

    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i];
          const b = items[j];
          if (a.trunk === b.trunk) continue;

          // Check perpendicular span overlap (with 6px corner clearance)
          const aPerp = isH ? a.drop.endpoint.port.y : a.drop.endpoint.port.x;
          const bPerp = isH ? b.drop.endpoint.port.y : b.drop.endpoint.port.x;
          const aMinP = Math.min(aPerp, a.trunk.busCoord);
          const aMaxP = Math.max(aPerp, a.trunk.busCoord);
          const bMinP = Math.min(bPerp, b.trunk.busCoord);
          const bMaxP = Math.max(bPerp, b.trunk.busCoord);
          if (Math.min(aMaxP, bMaxP) - Math.max(aMinP, bMinP) <= -6) continue;

          const ca = getCoord(a.drop.endpoint, isH);
          const cb = getCoord(b.drop.endpoint, isH);
          const diff = Math.abs(ca - cb);
          if (diff >= MIN_DROP_GAP - 0.1) continue;

          const [minA, maxA] = getBounds(a.drop.endpoint, isH);
          const [minB, maxB] = getBounds(b.drop.endpoint, isH);

          // Evaluate both orderings: (a left, b right) vs (b left, a right)
          const slackAB = Math.max(0, ca - minA) + Math.max(0, maxB - cb);
          const slackBA = Math.max(0, cb - minB) + Math.max(0, maxA - ca);

          let leftEp: ResolvedEndpoint;
          let rightEp: ResolvedEndpoint;
          let leftMin: number;
          let rightMax: number;

          const needAB = MIN_DROP_GAP - (cb - ca);
          const needBA = MIN_DROP_GAP - (ca - cb);

          let chooseAB: boolean;
          if (ca < cb - 1.5 && slackAB >= needAB) {
            chooseAB = true;
          } else if (cb < ca - 1.5 && slackBA >= needBA) {
            chooseAB = false;
          } else {
            chooseAB = slackAB >= slackBA;
          }

          if (chooseAB) {
            leftEp = a.drop.endpoint;
            rightEp = b.drop.endpoint;
            leftMin = minA;
            rightMax = maxB;
          } else {
            leftEp = b.drop.endpoint;
            rightEp = a.drop.endpoint;
            leftMin = minB;
            rightMax = maxA;
          }

          const lc = getCoord(leftEp, isH);
          const rc = getCoord(rightEp, isH);
          const needed = MIN_DROP_GAP - (rc - lc);
          if (needed <= 0.1) continue;

          const lSlack = Math.max(0, lc - leftMin);
          const rSlack = Math.max(0, rightMax - rc);
          const totalSlack = lSlack + rSlack;
          if (totalSlack < 0.5) continue;

          const shiftTotal = Math.min(needed, totalSlack);
          const shiftL = Math.min(lSlack, (shiftTotal * lSlack) / totalSlack);
          const shiftR = Math.min(rSlack, shiftTotal - shiftL);

          if (shiftL > 0.1) {
            setCoord(leftEp, isH, lc - shiftL);
            moved = true;
          }
          if (shiftR > 0.1) {
            setCoord(rightEp, isH, rc + shiftR);
            moved = true;
          }
        }
      }
      if (!moved) break;
    }
  }
}

function finalizeTrunks(preparedTrunks: PreparedTrunk[]): RoutedTrunk[] {
  const out: RoutedTrunk[] = [];

  for (const pt of preparedTrunks) {
    const isH = pt.orientation === 'horizontal';
    const drops: TrunkDrop[] = pt.drops.map((d) => ({
      nodeId: d.endpoint.node.id,
      // Always clone port so subsequent canvas shifts never alias node.ports
      port: { ...d.endpoint.port },
      isTarget: d.isTarget,
      busPoint: isH
        ? { x: d.endpoint.port.x, y: pt.busCoord }
        : { x: pt.busCoord, y: d.endpoint.port.y },
    }));

    let barStart: Point;
    let barEnd: Point;
    let labelPos: Point | undefined;

    if (isH) {
      const xs = drops.map((d) => d.port.x);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      barStart = { x: minX, y: pt.busCoord };
      barEnd = { x: maxX, y: pt.busCoord };

      if (pt.spec.label) {
        const sortedX = [...xs].sort((a, b) => a - b);
        let bestMidX = (minX + maxX) / 2;
        let bestGap = -1;
        for (let i = 0; i < sortedX.length - 1; i++) {
          const gap = sortedX[i + 1] - sortedX[i];
          if (gap > bestGap) {
            bestGap = gap;
            bestMidX = (sortedX[i] + sortedX[i + 1]) / 2;
          }
        }
        labelPos = { x: bestMidX, y: pt.busCoord };
      }
    } else {
      const ys = drops.map((d) => d.port.y);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      barStart = { x: pt.busCoord, y: minY };
      barEnd = { x: pt.busCoord, y: maxY };

      if (pt.spec.label) {
        const sortedY = [...ys].sort((a, b) => a - b);
        let bestMidY = (minY + maxY) / 2;
        let bestGap = -1;
        for (let i = 0; i < sortedY.length - 1; i++) {
          const gap = sortedY[i + 1] - sortedY[i];
          if (gap > bestGap) {
            bestGap = gap;
            bestMidY = (sortedY[i] + sortedY[i + 1]) / 2;
          }
        }
        labelPos = { x: pt.busCoord, y: bestMidY };
      }
    }

    out.push({
      spec: pt.spec,
      orientation: pt.orientation,
      barStart,
      barEnd,
      drops,
      labelPos,
    });
  }

  return out;
}

/**
 * Add multiple evenly-spaced parallel candidate tracks inside every open gap
 * between node row/column bands so A* can lay out parallel wires cleanly.
 */
function addCorridorTracks(
  intervals: { start: number; end: number }[],
  targetCoords: number[],
  trackGap = 12,
  maxTracksPerGap = 7
): void {
  if (intervals.length < 2) return;
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  // Merge overlapping intervals to discover true open corridors
  const merged: { start: number; end: number }[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const last = merged[merged.length - 1];
    if (sorted[i].start <= last.end + 12) {
      last.end = Math.max(last.end, sorted[i].end);
    } else {
      merged.push({ ...sorted[i] });
    }
  }

  for (let i = 0; i < merged.length - 1; i++) {
    const gapStart = merged[i].end + OBSTACLE_PAD + 3;
    const gapEnd = merged[i + 1].start - OBSTACLE_PAD - 3;
    const usable = gapEnd - gapStart;
    if (usable < 4) continue;

    const mid = (gapStart + gapEnd) / 2;
    targetCoords.push(mid);

    const extraPairs = Math.min(
      Math.floor((maxTracksPerGap - 1) / 2),
      Math.floor(usable / (2 * trackGap))
    );
    for (let k = 1; k <= extraPairs; k++) {
      targetCoords.push(mid - k * trackGap, mid + k * trackGap);
    }
  }
}

function dedupeSorted(
  values: number[],
  minGap = 2.5,
  pinned = new Set<number>()
): number[] {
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

function simplifyOrthogonal(points: Point[]): Point[] {
  if (points.length <= 2) return points;
  const deduped: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = deduped[deduped.length - 1];
    if (
      Math.abs(points[i].x - prev.x) > 0.2 ||
      Math.abs(points[i].y - prev.y) > 0.2
    ) {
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

function segmentsCollinearOverlap(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  existing: OrthoSeg
): boolean {
  const horiz = Math.abs(y1 - y2) < 0.5;
  if (horiz !== existing.horizontal) return false;
  if (horiz) {
    if (Math.abs(y1 - existing.y1) > 3.5) return false;
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const eMinX = Math.min(existing.x1, existing.x2);
    const eMaxX = Math.max(existing.x1, existing.x2);
    return Math.min(maxX, eMaxX) - Math.max(minX, eMinX) > 2;
  }
  if (Math.abs(x1 - existing.x1) > 3.5) return false;
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const eMinY = Math.min(existing.y1, existing.y2);
  const eMaxY = Math.max(existing.y1, existing.y2);
  return Math.min(maxY, eMaxY) - Math.max(minY, eMinY) > 2;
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
  nodeObstacles: Rect[],
  badgeObstacles: Rect[],
  usedSegments: Map<string, number>,
  routedSegs: OrthoSeg[],
  groups: PlacedGroup[]
): Point[] | null {
  const W = xs.length;
  const H = ys.length;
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

  const groupCrossCost = (
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): number => {
    let cost = 0;
    const isH = Math.abs(y1 - y2) < 0.5;
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);

    for (const g of groups) {
      const in1 =
        x1 >= g.x && x1 <= g.x + g.width && y1 >= g.y && y1 <= g.y + g.height;
      const in2 =
        x2 >= g.x && x2 <= g.x + g.width && y2 >= g.y && y2 <= g.y + g.height;
      if (in1 !== in2) cost += 12;

      // Strongly discourage wires from hugging parallel along a group's dashed border
      if (isH) {
        const overlapsX = maxX > g.x - 4 && minX < g.x + g.width + 4;
        if (
          overlapsX &&
          (Math.abs(y1 - g.y) < 14 || Math.abs(y1 - (g.y + g.height)) < 14)
        ) {
          cost += 260;
        }
      } else {
        const overlapsY = maxY > g.y - 4 && minY < g.y + g.height + 4;
        if (
          overlapsY &&
          (Math.abs(x1 - g.x) < 14 || Math.abs(x1 - (g.x + g.width)) < 14)
        ) {
          cost += 260;
        }
      }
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
      if (nd === (d ^ 1) && !(ix === startIx && iy === startIy)) continue;
      if (ix === startIx && iy === startIy && nd === reverseStart) continue;

      const nix = ix + DIRS[nd].dx;
      const niy = iy + DIRS[nd].dy;
      if (nix < 0 || nix >= W || niy < 0 || niy >= H) continue;

      const x2 = xs[nix];
      const y2 = ys[niy];

      let blocked = false;
      for (let o = 0; o < nodeObstacles.length; o++) {
        if (segmentHitsRect(x1, y1, x2, y2, nodeObstacles[o])) {
          blocked = true;
          break;
        }
      }
      // Horizontal segments must never hide behind group title badges;
      // vertical segments may cleanly pass underneath opaque badges (layered above wires in SVG).
      const stepIsHorizontal = Math.abs(y1 - y2) < 0.5;
      if (!blocked && stepIsHorizontal) {
        for (let o = 0; o < badgeObstacles.length; o++) {
          if (segmentHitsRect(x1, y1, x2, y2, badgeObstacles[o])) {
            blocked = true;
            break;
          }
        }
      }
      if (blocked) continue;

      const stepLen = Math.abs(x2 - x1) + Math.abs(y2 - y1);
      const turnPenalty = nd === d ? 0 : 48;
      const sKey = segKey(ix, iy, nix, niy);
      const congestion = (usedSegments.get(sKey) ?? 0) * 340;
      const gCost = groupCrossCost(x1, y1, x2, y2);

      let crossPenalty = 0;
      let overlapPenalty = 0;
      for (let k = 0; k < routedSegs.length; k++) {
        if (segmentsProperlyCross(x1, y1, x2, y2, routedSegs[k])) {
          crossPenalty += 220;
        } else if (segmentsCollinearOverlap(x1, y1, x2, y2, routedSegs[k])) {
          overlapPenalty += 480;
        }
      }

      const nextCost =
        curCost +
        stepLen +
        turnPenalty +
        congestion +
        gCost +
        crossPenalty +
        overlapPenalty;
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

function rectOverlapsRect(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

function pickLabelPosition(
  points: Point[],
  fromNode: PlacedNode,
  labelText: string,
  obstacles: Rect[],
  groups: PlacedGroup[],
  existingLabels: Point[]
): Point | undefined {
  if (points.length < 2) return undefined;

  const lines = labelText.split('\n');
  const maxLineW = Math.max(0, ...lines.map((l) => estimateTextWidth(l, 11.5)));
  const halfW = (maxLineW + 14) / 2;
  const halfH = (lines.length === 1 ? 20 : Math.ceil(lines.length * 14.5 + 8)) / 2;

  const boxHitsObstacle = (cx: number, cy: number): boolean => {
    const labelBox: Rect = {
      x: cx - halfW,
      y: cy - halfH,
      w: halfW * 2,
      h: halfH * 2,
    };
    // Shrink inflated wire-routing obstacle pad (7px -> 2px) so snug clear label gaps aren't falsely rejected
    return obstacles.some((r) =>
      rectOverlapsRect(labelBox, {
        x: r.x + 5,
        y: r.y + 5,
        w: Math.max(1, r.w - 10),
        h: Math.max(1, r.h - 10),
      })
    );
  };

  const boxTouchesGroupBorder = (cx: number, cy: number): boolean => {
    const x1 = cx - halfW;
    const x2 = cx + halfW;
    const y1 = cy - halfH;
    const y2 = cy + halfH;
    for (const g of groups) {
      const horizOverlap = x2 > g.x - 2 && x1 < g.x + g.width + 2;
      const vertOverlap = y2 > g.y - 2 && y1 < g.y + g.height + 2;
      if (horizOverlap && ((y1 <= g.y && y2 >= g.y) || (y1 <= g.y + g.height && y2 >= g.y + g.height))) {
        return true;
      }
      if (vertOverlap && ((x1 <= g.x && x2 >= g.x) || (x1 <= g.x + g.width && x2 >= g.x + g.width))) {
        return true;
      }
    }
    return false;
  };

  type Seg = { a: Point; b: Point; len: number; index: number };
  const segs: Seg[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (len >= 8) {
      segs.push({ a, b, len, index: i });
    }
  }
  if (segs.length === 0) {
    return {
      x: (points[0].x + points[points.length - 1].x) / 2,
      y: (points[0].y + points[points.length - 1].y) / 2,
    };
  }

  if (fromNode.shape === 'diamond') {
    const firstLong = segs.find((s) => s.len >= 22);
    if (firstLong) {
      const candidate = {
        x: (firstLong.a.x + firstLong.b.x) / 2,
        y: (firstLong.a.y + firstLong.b.y) / 2,
      };
      if (!boxHitsObstacle(candidate.x, candidate.y)) {
        return candidate;
      }
    }
  }

  let bestPt: Point | null = null;
  let bestScore = -Infinity;

  for (const s of segs) {
    const mid = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
    if (obstacles.some((r) => pointInRect(mid.x, mid.y, r))) continue;

    const isHorizontal = Math.abs(s.a.y - s.b.y) < 1;
    let score = s.len + (isHorizontal ? 16 : 0);

    // Strongly prefer positions where the entire label pill clears all node/badge boxes
    if (boxHitsObstacle(mid.x, mid.y)) {
      score -= 420;
    }
    if (boxTouchesGroupBorder(mid.x, mid.y)) {
      score -= 80;
    }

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

/**
 * Route direct adjacent-corridor Z-bend edges (horizontal or vertical) using
 * equal parallel track spacing (14px) and crossing-free PCB-style nesting order.
 * Any edge whose direct Z-bend would intersect an obstacle or existing bus bar
 * is cleanly deferred to the general A* router.
 */
function routeCorridorZBends(
  preparedEdges: PreparedEdge[],
  nodeObstacles: Rect[],
  badgeObstacles: Rect[],
  nodeObstacleById: Map<string, Rect>,
  groups: PlacedGroup[],
  routedSegs: OrthoSeg[],
  routedByIdx: (RoutedEdge | undefined)[],
  labelPositions: Point[]
): void {
  const MAX_CORRIDOR_DEPTH = 240;
  const TRACK_GAP = 14;
  const MIN_STUB_MARGIN = 16;

  const hitsAnyObstacle = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    ignoreA: Rect | undefined,
    ignoreB: Rect | undefined
  ): boolean => {
    for (const obs of nodeObstacles) {
      if (obs === ignoreA || obs === ignoreB) continue;
      if (segmentHitsRect(x1, y1, x2, y2, obs)) return true;
    }
    // Horizontal segments stay clear of group title badges; vertical segments may pass underneath opaque badges
    if (Math.abs(y1 - y2) < 0.5) {
      for (const b of badgeObstacles) {
        if (segmentHitsRect(x1, y1, x2, y2, b)) return true;
      }
    }
    return false;
  };
  const allObstacles = [...nodeObstacles, ...badgeObstacles];

  const overlapsExistingSeg = (
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): boolean => {
    for (const s of routedSegs) {
      if (segmentsCollinearOverlap(x1, y1, x2, y2, s)) return true;
    }
    return false;
  };

  interface CorridorCand {
    idx: number;
    pe: PreparedEdge;
    isHorizontal: boolean;
    corridorMin: number;
    corridorMax: number;
    /** Coordinates on the "first" side (top for H, left for V) and "second" side */
    firstCoord: number;
    secondCoord: number;
    spanMin: number;
    spanMax: number;
  }

  const hCands: CorridorCand[] = [];
  const vCands: CorridorCand[] = [];

  for (let idx = 0; idx < preparedEdges.length; idx++) {
    const pe = preparedEdges[idx];
    const fp = pe.from.port;
    const tp = pe.to.port;

    // Horizontal corridor Z-bend (top <-> bottom, non-straight; near-aligned implicit ports handled by straight path)
    const vAlignTol = pe.from.isAutoSpreadCandidate && pe.to.isAutoSpreadCandidate ? 2.5 : 1.0;
    if (fp.dx === 0 && tp.dx === 0 && Math.abs(fp.x - tp.x) > vAlignTol) {
      const topToBottom =
        fp.side === 'bottom' &&
        tp.side === 'top' &&
        fp.y + MIN_STUB_MARGIN * 2 <= tp.y &&
        tp.y - fp.y <= MAX_CORRIDOR_DEPTH;
      const bottomToTop =
        fp.side === 'top' &&
        tp.side === 'bottom' &&
        tp.y + MIN_STUB_MARGIN * 2 <= fp.y &&
        fp.y - tp.y <= MAX_CORRIDOR_DEPTH;

      if (topToBottom || bottomToTop) {
        const upper = topToBottom ? fp : tp;
        const lower = topToBottom ? tp : fp;
        const lowerNode = topToBottom ? pe.to.node : pe.from.node;
        const upperNode = topToBottom ? pe.from.node : pe.to.node;

        // If upper node is outside a group and lower node is inside it, keep the
        // horizontal bend cleanly ABOVE the group's top dashed border so wires & labels
        // sit in open whitespace and never ride on top of the group header!
        let effectiveMax = lower.y;
        for (const g of groups) {
          const lowerInside =
            lowerNode.x >= g.x &&
            lowerNode.x + lowerNode.width <= g.x + g.width &&
            lowerNode.y >= g.y &&
            lowerNode.y + lowerNode.height <= g.y + g.height;
          const upperAbove = upperNode.y + upperNode.height <= g.y - 24;
          if (lowerInside && upperAbove) {
            effectiveMax = Math.min(effectiveMax, g.y - 6);
          }
        }

        if (effectiveMax - upper.y < MIN_STUB_MARGIN * 2) continue;

        const midY = (upper.y + effectiveMax) / 2;
        const ignA = nodeObstacleById.get(pe.from.node.id);
        const ignB = nodeObstacleById.get(pe.to.node.id);

        const blocked =
          hitsAnyObstacle(upper.x, upper.y, upper.x, midY, ignA, ignB) ||
          hitsAnyObstacle(lower.x, midY, lower.x, lower.y, ignA, ignB) ||
          hitsAnyObstacle(upper.x, midY, lower.x, midY, ignA, ignB);

        if (!blocked) {
          hCands.push({
            idx,
            pe,
            isHorizontal: true,
            corridorMin: upper.y,
            corridorMax: effectiveMax,
            firstCoord: upper.x,
            secondCoord: lower.x,
            spanMin: Math.min(upper.x, lower.x),
            spanMax: Math.max(upper.x, lower.x),
          });
        }
        continue;
      }
    }

    // Vertical corridor Z-bend (left <-> right, non-straight; near-aligned implicit ports handled by straight path)
    const hAlignTol = pe.from.isAutoSpreadCandidate && pe.to.isAutoSpreadCandidate ? 2.5 : 1.0;
    if (fp.dy === 0 && tp.dy === 0 && Math.abs(fp.y - tp.y) > hAlignTol) {
      const leftToRight =
        fp.side === 'right' &&
        tp.side === 'left' &&
        fp.x + MIN_STUB_MARGIN * 2 <= tp.x &&
        tp.x - fp.x <= MAX_CORRIDOR_DEPTH;
      const rightToLeft =
        fp.side === 'left' &&
        tp.side === 'right' &&
        tp.x + MIN_STUB_MARGIN * 2 <= fp.x &&
        fp.x - tp.x <= MAX_CORRIDOR_DEPTH;

      if (leftToRight || rightToLeft) {
        const left = leftToRight ? fp : tp;
        const right = leftToRight ? tp : fp;
        const midX = (left.x + right.x) / 2;
        const ignA = nodeObstacleById.get(pe.from.node.id);
        const ignB = nodeObstacleById.get(pe.to.node.id);

        const blocked =
          hitsAnyObstacle(left.x, left.y, midX, left.y, ignA, ignB) ||
          hitsAnyObstacle(midX, right.y, right.x, right.y, ignA, ignB) ||
          hitsAnyObstacle(midX, left.y, midX, right.y, ignA, ignB);

        if (!blocked) {
          vCands.push({
            idx,
            pe,
            isHorizontal: false,
            corridorMin: left.x,
            corridorMax: right.x,
            firstCoord: left.y,
            secondCoord: right.y,
            spanMin: Math.min(left.y, right.y),
            spanMax: Math.max(left.y, right.y),
          });
        }
      }
    }
  }

  const processCands = (cands: CorridorCand[], isHorizontal: boolean) => {
    if (cands.length === 0) return;

    // Union-Find into conflict clusters (overlapping corridor depth AND overlapping span)
    const parent = cands.map((_, i) => i);
    const find = (x: number): number =>
      parent[x] === x ? x : (parent[x] = find(parent[x]));
    const unite = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[ra] = rb;
    };

    for (let i = 0; i < cands.length; i++) {
      for (let j = i + 1; j < cands.length; j++) {
        const a = cands[i];
        const b = cands[j];
        const depthOverlap =
          Math.min(a.corridorMax, b.corridorMax) -
            Math.max(a.corridorMin, b.corridorMin) >
          16;
        const spanOverlap =
          Math.min(a.spanMax, b.spanMax) + 10 >= Math.max(a.spanMin, b.spanMin);
        if (depthOverlap && spanOverlap) {
          unite(i, j);
        }
      }
    }

    const clusters = new Map<number, CorridorCand[]>();
    for (let i = 0; i < cands.length; i++) {
      const root = find(i);
      let list = clusters.get(root);
      if (!list) {
        list = [];
        clusters.set(root, list);
      }
      list.push(cands[i]);
    }

    for (const cluster of clusters.values()) {
      // Crossing-free PCB nesting order:
      // - Negative-bending (second < first): smallest firstCoord gets earliest (top/left) track
      // - Positive-bending (second > first): largest firstCoord gets earliest (top/left) track
      const negBends = cluster
        .filter((c) => c.secondCoord < c.firstCoord)
        .sort((a, b) => a.firstCoord - b.firstCoord);
      const posBends = cluster
        .filter((c) => c.secondCoord >= c.firstCoord)
        .sort((a, b) => b.firstCoord - a.firstCoord);
      const ordered = [...negBends, ...posBends];

      const safeMin = Math.max(...ordered.map((c) => c.corridorMin)) + MIN_STUB_MARGIN;
      const safeMax = Math.min(...ordered.map((c) => c.corridorMax)) - MIN_STUB_MARGIN;
      if (safeMax < safeMin) continue;

      // Avoid hugging any group's dashed border along this cluster's span!
      // Subtract ±16px bands around overlapping group borders and prefer clean open gutters outside groups.
      const clusterSpanMin = Math.min(...ordered.map((c) => c.spanMin));
      const clusterSpanMax = Math.max(...ordered.map((c) => c.spanMax));
      const BORDER_PAD = 16;

      const blockedBands: [number, number][] = [];
      const groupInteriors: [number, number][] = [];
      for (const g of groups) {
        const gPerpMin = isHorizontal ? g.x : g.y;
        const gPerpMax = isHorizontal ? g.x + g.width : g.y + g.height;
        if (clusterSpanMax < gPerpMin - 8 || clusterSpanMin > gPerpMax + 8) {
          continue;
        }
        const b1 = isHorizontal ? g.y : g.x;
        const b2 = isHorizontal ? g.y + g.height : g.x + g.width;
        blockedBands.push([b1 - BORDER_PAD, b1 + BORDER_PAD]);
        blockedBands.push([b2 - BORDER_PAD, b2 + BORDER_PAD]);
        groupInteriors.push([b1, b2]);
      }

      // Compute clear sub-intervals inside [safeMin, safeMax]
      let freeIntervals: [number, number][] = [[safeMin, safeMax]];
      for (const [bl, bh] of blockedBands) {
        const next: [number, number][] = [];
        for (const [fl, fh] of freeIntervals) {
          if (bh <= fl || bl >= fh) {
            next.push([fl, fh]);
          } else {
            if (bl > fl) next.push([fl, bl]);
            if (bh < fh) next.push([bh, fh]);
          }
        }
        freeIntervals = next;
      }

      const count = ordered.length;
      const neededSpan = count <= 1 ? 0 : (count - 1) * 10;
      const defaultCenter = (safeMin + safeMax) / 2;

      let chosenMin = safeMin;
      let chosenMax = safeMax;

      const viable = freeIntervals.filter(([fl, fh]) => fh - fl >= neededSpan);
      if (viable.length > 0) {
        const insideAnyGroup = (coord: number) =>
          groupInteriors.some(([il, ih]) => coord > il && coord < ih);
        // Prefer open gutters completely outside groups; break ties by widest / closest to center
        viable.sort((a, b) => {
          const midA = (a[0] + a[1]) / 2;
          const midB = (b[0] + b[1]) / 2;
          const outA = insideAnyGroup(midA) ? 0 : 1;
          const outB = insideAnyGroup(midB) ? 0 : 1;
          if (outA !== outB) return outB - outA;
          const wDiff = (b[1] - b[0]) - (a[1] - a[0]);
          if (Math.abs(wDiff) > 12) return wDiff;
          return Math.abs(midA - defaultCenter) - Math.abs(midB - defaultCenter);
        });
        chosenMin = viable[0][0];
        chosenMax = viable[0][1];
      }

      const usable = chosenMax - chosenMin;
      const step =
        count <= 1
          ? 0
          : Math.min(TRACK_GAP, Math.max(9, usable / Math.max(1, count - 1)));
      const center = (chosenMin + chosenMax) / 2;
      const start = center - ((count - 1) * step) / 2;

      for (let i = 0; i < count; i++) {
        const c = ordered[i];
        const track = Math.round((start + i * step) * 10) / 10;
        const fp = c.pe.from.port;
        const tp = c.pe.to.port;

        const p1: Point = { x: fp.x, y: fp.y };
        const p2: Point = isHorizontal ? { x: fp.x, y: track } : { x: track, y: fp.y };
        const p3: Point = isHorizontal ? { x: tp.x, y: track } : { x: track, y: tp.y };
        const p4: Point = { x: tp.x, y: tp.y };

        const ignA = nodeObstacleById.get(c.pe.from.node.id);
        const ignB = nodeObstacleById.get(c.pe.to.node.id);

        const blocked =
          hitsAnyObstacle(p1.x, p1.y, p2.x, p2.y, ignA, ignB) ||
          hitsAnyObstacle(p2.x, p2.y, p3.x, p3.y, ignA, ignB) ||
          hitsAnyObstacle(p3.x, p3.y, p4.x, p4.y, ignA, ignB) ||
          overlapsExistingSeg(p2.x, p2.y, p3.x, p3.y);

        if (blocked) continue;

        const points = simplifyOrthogonal([p1, p2, p3, p4]);
        for (let k = 0; k < points.length - 1; k++) {
          const a = points[k];
          const b = points[k + 1];
          routedSegs.push({
            x1: a.x,
            y1: a.y,
            x2: b.x,
            y2: b.y,
            horizontal: Math.abs(a.y - b.y) < 0.5,
          });
        }

        const labelPos = c.pe.spec.label
          ? pickLabelPosition(
              points,
              c.pe.from.node,
              c.pe.spec.label,
              allObstacles,
              groups,
              labelPositions
            )
          : undefined;
        if (labelPos) labelPositions.push(labelPos);

        routedByIdx[c.idx] = {
          spec: c.pe.spec,
          fromPort: { ...fp },
          toPort: { ...tp },
          points,
          labelPos,
        };
      }
    }
  };

  processCands(hCands, true);
  processCands(vCands, false);
}

/**
 * Build virtual connectable border targets for PlacedGroups so edges and trunks
 * can attach directly to any group boundary (e.g. `ops_zone.bottom -> ops_acc.top`).
 */
function buildEndpointTargetMap(
  nodes: Map<string, PlacedNode>,
  groups: PlacedGroup[]
): Map<string, PlacedNode> {
  const targets = new Map<string, PlacedNode>(nodes);
  for (const g of groups) {
    if (targets.has(g.id)) continue;
    const ports = new Map<string, PlacedPort>();
    const defs: { side: PortSide; x: number; y: number; dx: number; dy: number }[] = [
      { side: 'top', x: g.x + g.width / 2, y: g.y, dx: 0, dy: -1 },
      { side: 'bottom', x: g.x + g.width / 2, y: g.y + g.height, dx: 0, dy: 1 },
      { side: 'left', x: g.x, y: g.y + g.height / 2, dx: -1, dy: 0 },
      { side: 'right', x: g.x + g.width, y: g.y + g.height / 2, dx: 1, dy: 0 },
    ];
    for (const d of defs) {
      const p: PlacedPort = {
        name: d.side,
        side: d.side,
        x: Math.round(d.x * 10) / 10,
        y: Math.round(d.y * 10) / 10,
        dx: d.dx,
        dy: d.dy,
        isExplicit: false,
      };
      ports.set(d.side, p);
      ports.set(d.side[0], p);
    }
    targets.set(g.id, {
      id: g.id,
      label: g.title,
      shape: 'rect',
      tone: g.tone,
      x: g.x,
      y: g.y,
      width: g.width,
      height: g.height,
      ports,
      explicitPorts: [],
      showPorts: false,
    });
  }
  return targets;
}

export function routeDiagram(
  edges: EdgeSpec[],
  trunks: TrunkSpec[],
  nodes: Map<string, PlacedNode>,
  groups: PlacedGroup[],
  buses: PlacedBus[],
  bounds: { width: number; height: number }
): RouteDiagramResult {
  const targets = buildEndpointTargetMap(nodes, groups);

  // 1. Promote edges matching an explicit `PlacedBus` into bus trunks
  const { remainingEdges, allTrunks } = promoteBusEdges(
    edges,
    trunks,
    targets,
    buses
  );

  // 2. Classify trunks into horizontal/vertical shared bars vs fallback A* edges
  const { preparedTrunks, fallbackEdges } = classifyTrunks(
    allTrunks,
    targets,
    nodes,
    buses
  );

  // 3. Assign non-overlapping parallel track coordinates to trunks
  assignTrunkTracks(preparedTrunks);

  // 4. Prepare remaining ordinary + fallback edges
  const allOrdinaryEdges = [...remainingEdges, ...fallbackEdges];
  const preparedEdges: PreparedEdge[] = [];

  for (const spec of allOrdinaryEdges) {
    const fromNode = targets.get(spec.from.nodeId);
    const toNode = targets.get(spec.to.nodeId);
    if (!fromNode || !toNode) continue;

    const [autoFromSide, autoToSide] = chooseAutoSides(fromNode, toNode);
    const fromPort = resolvePort(fromNode, spec.from.port, autoFromSide);
    const toPort = resolvePort(toNode, spec.to.port, autoToSide);

    preparedEdges.push({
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

  // 5. Unified crossing-minimizing implicit port spreading
  spreadImplicitPorts(preparedEdges, preparedTrunks);

  // 5b. Repel collinear drops of different trunks (prevents different-colored vertical/horizontal drops from overlapping)
  repelOverlappingTrunkDrops(preparedTrunks, preparedEdges);

  // 6. Finalize trunks and register their segments so A* routes cleanly around them
  const routedTrunks = finalizeTrunks(preparedTrunks);
  const routedSegs: OrthoSeg[] = [];

  for (const rt of routedTrunks) {
    routedSegs.push({
      x1: rt.barStart.x,
      y1: rt.barStart.y,
      x2: rt.barEnd.x,
      y2: rt.barEnd.y,
      horizontal: rt.orientation === 'horizontal',
    });
    for (const d of rt.drops) {
      routedSegs.push({
        x1: d.port.x,
        y1: d.port.y,
        x2: d.busPoint.x,
        y2: d.busPoint.y,
        horizontal: rt.orientation === 'vertical',
      });
    }
  }

  if (preparedEdges.length === 0) {
    return { edges: [], trunks: routedTrunks };
  }

  const nodeList = Array.from(nodes.values());
  const nodeObstacles: Rect[] = [];
  const badgeObstacles: Rect[] = [];
  const nodeObstacleById = new Map<string, Rect>();

  for (const n of nodeList) {
    const r: Rect = {
      x: n.x - OBSTACLE_PAD,
      y: n.y - OBSTACLE_PAD,
      w: n.width + OBSTACLE_PAD * 2,
      h: n.height + OBSTACLE_PAD * 2,
    };
    nodeObstacles.push(r);
    nodeObstacleById.set(n.id, r);
  }

  const badgeRects: { group: PlacedGroup; rect: Rect }[] = [];
  for (const g of groups) {
    const badgeW = estimateTextWidth(g.title, 12) + 20;
    const badgeH = 22;
    const rect: Rect = {
      x: g.x + 10,
      y: g.y + 7,
      w: badgeW + 6,
      h: badgeH + 4,
    };
    badgeObstacles.push(rect);
    badgeRects.push({ group: g, rect });
  }
  const obstacles = [...nodeObstacles, ...badgeObstacles];

  // Nudge implicit top ports of nodes that sit directly under their enclosing group's title badge
  // when there is clear space on the right portion of the node's top edge.
  const nudgeImplicitTopPortsClearOfBadges = () => {
    const sideEndpoints = new Map<string, ResolvedEndpoint[]>();
    const addEp = (ep: ResolvedEndpoint) => {
      const k = `${ep.node.id}:${ep.port.side}`;
      let list = sideEndpoints.get(k);
      if (!list) {
        list = [];
        sideEndpoints.set(k, list);
      }
      list.push(ep);
    };
    for (const pe of preparedEdges) {
      addEp(pe.from);
      addEp(pe.to);
    }

    for (const pe of preparedEdges) {
      for (const ep of [pe.from, pe.to]) {
        if (!ep.isAutoSpreadCandidate || ep.port.side !== 'top' || ep.node.shape === 'diamond') {
          continue;
        }
        // Only nudge when the other endpoint is above the group's top border
        for (const { group: g, rect: badge } of badgeRects) {
          const nodeInsideGroup =
            ep.node.x >= g.x &&
            ep.node.x + ep.node.width <= g.x + g.width &&
            ep.node.y >= g.y &&
            ep.node.y + ep.node.height <= g.y + g.height;
          if (!nodeInsideGroup) continue;
          if (ep.otherCenter.y >= g.y) continue;

          // Does vertical drop at ep.port.x cut through this badge?
          const hitsBadgeX =
            ep.port.x >= badge.x - 3 && ep.port.x <= badge.x + badge.w + 3;
          if (!hitsBadgeX) continue;

          // Prefer nudging to the clear area right of the badge on this node's top edge
          const clearLeft = badge.x + badge.w + 10;
          const maxRight = ep.node.x + ep.node.width - 14;
          if (clearLeft <= maxRight) {
            const sibs = sideEndpoints.get(`${ep.node.id}:top`) ?? [];
            const candidateX = Math.round(Math.min(maxRight, (clearLeft + maxRight) / 2) * 10) / 10;
            const collidesSibling = sibs.some(
              (s) => s !== ep && Math.abs(s.port.x - candidateX) < 12
            );
            if (!collidesSibling) {
              ep.port = { ...ep.port, x: candidateX };
            }
          }
        }
      }
    }
  };
  nudgeImplicitTopPortsClearOfBadges();

  const routedByIdx = new Array<RoutedEdge | undefined>(preparedEdges.length);
  const labelPositions: Point[] = [];

  // 6b. Route direct adjacent-corridor Z-bend edges with equal track spacing & crossing-free nesting
  routeCorridorZBends(
    preparedEdges,
    nodeObstacles,
    badgeObstacles,
    nodeObstacleById,
    groups,
    routedSegs,
    routedByIdx,
    labelPositions
  );

  // 7. Build multi-track orthogonal visibility grid for remaining A* edges
  const rawXs: number[] = [];
  const rawYs: number[] = [];
  const pinnedX = new Set<number>();
  const pinnedY = new Set<number>();

  // Multi-lane outer highway corridors
  rawXs.push(14, 28, 42, bounds.width - 42, bounds.width - 28, bounds.width - 14);
  rawYs.push(14, 28, 42, bounds.height - 42, bounds.height - 28, bounds.height - 14);

  for (const n of nodeList) {
    rawXs.push(n.x - STUB_LEN, n.x + n.width + STUB_LEN);
    rawYs.push(n.y - STUB_LEN, n.y + n.height + STUB_LEN);
  }

  for (const g of groups) {
    const badgeW = estimateTextWidth(g.title, 12) + 20;
    rawXs.push(
      g.x - 20,
      g.x + badgeW + 24,
      g.x + g.width + 20
    );
    rawYs.push(g.y - 20, g.y + 42, g.y + g.height + 20);
  }

  // Add clean inter-group corridor centerlines between adjacent groups
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const a = groups[i];
      const b = groups[j];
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

  // Multi-track parallel lanes inside open gaps between node bands
  addCorridorTracks(
    nodeList.map((n) => ({ start: n.x, end: n.x + n.width })),
    rawXs,
    12,
    7
  );
  addCorridorTracks(
    nodeList.map((n) => ({ start: n.y, end: n.y + n.height })),
    rawYs,
    12,
    7
  );

  // Midpoint corridors between nearby nodes inside different groups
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

  // Add exact stub coordinates for every edge (clamped cleanly clear of any obstacle such as a group badge)
  const computeSafeStub = (port: PlacedPort): Point => {
    for (const len of [STUB_LEN, 12, 8, 5]) {
      const pt = {
        x: Math.round((port.x + port.dx * len) * 10) / 10,
        y: Math.round((port.y + port.dy * len) * 10) / 10,
      };
      if (!obstacles.some((r) => pointInRect(pt.x, pt.y, r))) {
        return pt;
      }
    }
    return {
      x: Math.round((port.x + port.dx * 6) * 10) / 10,
      y: Math.round((port.y + port.dy * 6) * 10) / 10,
    };
  };

  const stubs = preparedEdges.map((pe) => {
    const s = computeSafeStub(pe.from.port);
    const e = computeSafeStub(pe.to.port);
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

  // Route shorter edges first so local connections stay straight and long routes take outer parallel tracks
  const order = preparedEdges.map((pe, idx) => ({
    idx,
    dist:
      Math.abs(pe.from.port.x - pe.to.port.x) +
      Math.abs(pe.from.port.y - pe.to.port.y),
  }));
  order.sort((a, b) => a.dist - b.dist);

  const usedSegments = new Map<string, number>();

  for (const { idx } of order) {
    if (routedByIdx[idx]) continue;
    const pe = preparedEdges[idx];
    const { s, e } = stubs[idx];

    const alignTol =
      pe.from.isAutoSpreadCandidate && pe.to.isAutoSpreadCandidate ? 2.5 : 1.0;
    const alignedV =
      Math.abs(pe.from.port.x - pe.to.port.x) <= alignTol &&
      pe.from.port.dx === 0 &&
      pe.to.port.dx === 0 &&
      Math.sign(pe.to.port.y - pe.from.port.y) === pe.from.port.dy &&
      Math.sign(pe.from.port.y - pe.to.port.y) === pe.to.port.dy;
    const alignedH =
      Math.abs(pe.from.port.y - pe.to.port.y) <= alignTol &&
      pe.from.port.dy === 0 &&
      pe.to.port.dy === 0 &&
      Math.sign(pe.to.port.x - pe.from.port.x) === pe.from.port.dx &&
      Math.sign(pe.from.port.x - pe.to.port.x) === pe.to.port.dx;

    let points: Point[] | null = null;
    const straightBlocked = alignedV
      ? nodeObstacles.some((r) => segmentHitsRect(s.x, s.y, e.x, e.y, r))
      : obstacles.some((r) => segmentHitsRect(s.x, s.y, e.x, e.y, r));
    if ((alignedV || alignedH) && !straightBlocked) {
      if (alignedV) {
        const snapX = Math.round(((pe.from.port.x + pe.to.port.x) / 2) * 10) / 10;
        points = [
          { x: snapX, y: pe.from.port.y },
          { x: snapX, y: pe.to.port.y },
        ];
      } else {
        const snapY = Math.round(((pe.from.port.y + pe.to.port.y) / 2) * 10) / 10;
        points = [
          { x: pe.from.port.x, y: snapY },
          { x: pe.to.port.x, y: snapY },
        ];
      }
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
        nodeObstacles,
        badgeObstacles,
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
      ? pickLabelPosition(
          points,
          pe.from.node,
          pe.spec.label,
          obstacles,
          groups,
          labelPositions
        )
      : undefined;
    if (labelPos) labelPositions.push(labelPos);

    routedByIdx[idx] = {
      spec: pe.spec,
      fromPort: { ...pe.from.port },
      toPort: { ...pe.to.port },
      points,
      labelPos,
    };
  }

  return {
    edges: routedByIdx.filter((e): e is RoutedEdge => Boolean(e)),
    trunks: routedTrunks,
  };
}

export function routeEdges(
  edges: EdgeSpec[],
  nodes: Map<string, PlacedNode>,
  groups: PlacedGroup[],
  bounds: { width: number; height: number }
): RoutedEdge[] {
  return routeDiagram(edges, [], nodes, groups, [], bounds).edges;
}
