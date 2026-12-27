import {
  DiagramSpec,
  LayoutItem,
  LayoutResult,
  NodeSpec,
  PlacedGroup,
  PlacedNode,
  PlacedPort,
  PortSide,
  RenderOptions,
} from './types';
import { routeEdges } from './router';

const ROW_GAP = 72;
const COL_GAP = 84;
const GROUP_PAD_TOP = 50;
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

function measureNode(node: NodeSpec): Size {
  const textW = estimateTextWidth(node.label, 14);
  const topPorts = node.ports.top.length;
  const bottomPorts = node.ports.bottom.length;
  const leftPorts = node.ports.left.length;
  const rightPorts = node.ports.right.length;

  const maxHPorts = Math.max(topPorts, bottomPorts);
  const maxVPorts = Math.max(leftPorts, rightPorts);

  const longestHPortLabel = Math.max(
    0,
    ...node.ports.top.map((p) => estimateTextWidth(p, 11)),
    ...node.ports.bottom.map((p) => estimateTextWidth(p, 11))
  );
  const hPortSlot = Math.max(54, longestHPortLabel + 24);
  const minPortWidth = maxHPorts > 0 ? maxHPorts * hPortSlot + 36 : 0;
  const minPortHeight = maxVPorts > 0 ? maxVPorts * 34 + 28 : 0;

  let width = Math.max(118, textW + 38, minPortWidth);
  let height = Math.max(48, 22 + 24, minPortHeight);

  switch (node.shape) {
    case 'pill':
      width = Math.max(122, textW + 48, minPortWidth);
      height = Math.max(44, minPortHeight);
      break;
    case 'diamond':
      // Sleek, crisp diamond without Mermaid's bloated bounding box
      width = Math.max(138, Math.ceil(textW * 1.32) + 54, minPortWidth);
      height = Math.max(66, Math.ceil(Math.min(92, width * 0.44)), minPortHeight);
      break;
    case 'cylinder':
      width = Math.max(128, textW + 40, minPortWidth);
      height = Math.max(60, minPortHeight + 12);
      break;
    case 'cloud':
      width = Math.max(140, textW + 56, minPortWidth);
      height = Math.max(58, minPortHeight + 8);
      break;
    case 'rect':
    default: {
      const extraTop = topPorts > 0 ? 15 : 0;
      const extraBottom = bottomPorts > 0 ? 15 : 0;
      const extraSideW = (leftPorts > 0 ? 34 : 0) + (rightPorts > 0 ? 34 : 0);
      width = Math.max(width, textW + 40 + extraSideW, minPortWidth);
      height = Math.max(height, 48 + extraTop + extraBottom, minPortHeight);
      break;
    }
  }

  return { width: Math.round(width), height: Math.round(height) };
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

export function layoutDiagram(
  spec: DiagramSpec,
  options: RenderOptions = {}
): LayoutResult {
  const nodeSizes = new Map<string, Size>();
  for (const [id, node] of spec.nodes) {
    nodeSizes.set(id, measureNode(node));
  }

  const itemSizes = new WeakMap<LayoutItem, Size>();

  const measureItem = (item: LayoutItem): Size => {
    if (item.kind === 'node') {
      const sz = nodeSizes.get(item.nodeId) ?? { width: 120, height: 48 };
      itemSizes.set(item, sz);
      return sz;
    }
    if (item.kind === 'spacer') {
      const sz = { width: DEFAULT_SPACER_W, height: DEFAULT_SPACER_H };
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
      // First measure all real children
      const childSizes: (Size | null)[] = item.items.map((child) =>
        child.kind === 'spacer' ? null : measureItem(child)
      );
      // Resolve symmetric spacers so `row: _, fw, audit` centers `fw` perfectly!
      for (let i = 0; i < n; i++) {
        if (childSizes[i] === null) {
          const mirror = childSizes[n - 1 - i];
          const sz = mirror
            ? { width: mirror.width, height: 0 }
            : { width: DEFAULT_SPACER_W, height: 0 };
          childSizes[i] = sz;
          itemSizes.set(item.items[i], sz);
        }
      }
      let totalW = 0;
      let maxH = 0;
      for (let i = 0; i < n; i++) {
        const c = childSizes[i]!;
        totalW += c.width;
        if (i > 0) totalW += COL_GAP;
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
        child.kind === 'spacer' ? null : measureItem(child)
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
        if (i > 0) totalH += ROW_GAP;
      }
      const sz = { width: maxW, height: totalH };
      itemSizes.set(item, sz);
      return sz;
    }
    // group
    const innerCol: LayoutItem = { kind: 'col', items: item.items };
    const innerSz = measureItem(innerCol);
    const titleMinW = estimateTextWidth(item.title, 13) + 40;
    const sz = {
      width: Math.max(innerSz.width + GROUP_PAD_X * 2, titleMinW),
      height: innerSz.height + GROUP_PAD_TOP + GROUP_PAD_BOTTOM,
    };
    itemSizes.set(item, sz);
    return sz;
  };

  const rootCol: LayoutItem = { kind: 'col', items: spec.layout };
  const rootSize = measureItem(rootCol);

  const placedNodes = new Map<string, PlacedNode>();
  const placedGroups: PlacedGroup[] = [];
  const defaultShowPorts = options.showPorts ?? spec.showPorts ?? true;

  const placeItem = (
    item: LayoutItem,
    x: number,
    y: number,
    allocatedW: number,
    allocatedH: number,
    depth: number
  ): void => {
    const sz = itemSizes.get(item) ?? { width: allocatedW, height: allocatedH };

    if (item.kind === 'spacer') return;

    if (item.kind === 'node') {
      const nodeSpec = spec.nodes.get(item.nodeId);
      if (!nodeSpec) return;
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
      for (let i = 0; i < item.items.length; i++) {
        const child = item.items[i];
        const cSz = itemSizes.get(child) ?? { width: 0, height: 0 };
        placeItem(child, curX, rowY, cSz.width, sz.height, depth);
        curX += cSz.width + COL_GAP;
      }
      return;
    }

    if (item.kind === 'col') {
      const colX = x + (allocatedW - sz.width) / 2;
      let curY = y;
      for (let i = 0; i < item.items.length; i++) {
        const child = item.items[i];
        const cSz = itemSizes.get(child) ?? { width: 0, height: 0 };
        placeItem(child, colX, curY, sz.width, cSz.height, depth);
        curY += cSz.height + ROW_GAP;
      }
      return;
    }

    // group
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

    const contentW = sz.width - GROUP_PAD_X * 2;
    let curY = gy + GROUP_PAD_TOP;
    for (let i = 0; i < item.items.length; i++) {
      const child = item.items[i];
      const cSz = itemSizes.get(child) ?? { width: 0, height: 0 };
      placeItem(child, gx + GROUP_PAD_X, curY, contentW, cSz.height, depth + 1);
      curY += cSz.height + ROW_GAP;
    }
  };

  const topOffset = CANVAS_PAD + (spec.title ? TITLE_HEIGHT : 0);
  placeItem(rootCol, CANVAS_PAD, topOffset, rootSize.width, rootSize.height, 0);

  const baseWidth = Math.max(320, rootSize.width + CANVAS_PAD * 2);
  const baseHeight = Math.max(
    200,
    rootSize.height + topOffset + CANVAS_PAD
  );

  // Route edges orthogonally around placed nodes and groups
  const routedEdges = routeEdges(spec.edges, placedNodes, placedGroups, {
    width: baseWidth,
    height: baseHeight,
  });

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
      const lw = estimateTextWidth(edge.spec.label, 12) + 20;
      minX = Math.min(minX, edge.labelPos.x - lw / 2 - 12);
      maxX = Math.max(maxX, edge.labelPos.x + lw / 2 + 12);
      minY = Math.min(minY, edge.labelPos.y - 24);
      maxY = Math.max(maxY, edge.labelPos.y + 24);
    }
  }

  // Shift everything positively if minX < 0 or minY < 0
  const shiftX = minX < 0 ? Math.ceil(-minX) : 0;
  const shiftY = minY < 0 ? Math.ceil(-minY) : 0;

  if (shiftX > 0 || shiftY > 0) {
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
      edge.points = edge.points.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY }));
      if (edge.labelPos) {
        edge.labelPos = {
          x: edge.labelPos.x + shiftX,
          y: edge.labelPos.y + shiftY,
        };
      }
    }
  }

  return {
    title: spec.title,
    width: Math.ceil(maxX + shiftX),
    height: Math.ceil(maxY + shiftY),
    nodes: placedNodes,
    groups: placedGroups,
    edges: routedEdges,
  };
}
