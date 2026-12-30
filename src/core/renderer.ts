import {
  EdgeStyle,
  LayoutResult,
  LinkColor,
  LinkSpec,
  NodeTone,
  PlacedGroup,
  PlacedLegend,
  PlacedNode,
  PlacedPort,
  Point,
  RenderOptions,
  RoutedEdge,
  RoutedTrunk,
  ThemeMode,
} from './types';
import { estimateTextWidth } from './layout';

interface TonePalette {
  fill: string;
  stroke: string;
  text: string;
  groupBg: string;
  groupStroke: string;
  groupBadgeBg: string;
  groupBadgeText: string;
}

interface ThemePalette {
  bg: string;
  titleText: string;
  edge: string;
  edgeThick: string;
  edgeLabelBg: string;
  edgeLabelBorder: string;
  edgeLabelText: string;
  legendBg: string;
  legendBorder: string;
  legendTitleText: string;
  legendText: string;
  portFill: string;
  portStroke: string;
  portLabelText: string;
  shadow: string;
  linkColors: Record<string, string>;
  tones: Record<NodeTone, TonePalette>;
}

const LIGHT_THEME: ThemePalette = {
  bg: '#ffffff',
  titleText: '#0f172a',
  edge: '#64748b',
  edgeThick: '#2563eb',
  edgeLabelBg: '#ffffff',
  edgeLabelBorder: '#e2e8f0',
  edgeLabelText: '#334155',
  legendBg: '#ffffff',
  legendBorder: '#cbd5e1',
  legendTitleText: '#475569',
  legendText: '#1e293b',
  portFill: '#ffffff',
  portStroke: '#2563eb',
  portLabelText: '#475569',
  shadow: 'rgba(15, 23, 42, 0.08)',
  linkColors: {
    default: '#64748b',
    black: '#1e293b',
    slate: '#334155',
    gray: '#64748b',
    blue: '#2563eb',
    cyan: '#0891b2',
    green: '#16a34a',
    amber: '#d97706',
    orange: '#ea580c',
    red: '#dc2626',
    brown: '#9a3412',
    purple: '#7c3aed',
  },
  tones: {
    default: {
      fill: '#ffffff',
      stroke: '#334155',
      text: '#0f172a',
      groupBg: '#f8fafc',
      groupStroke: '#cbd5e1',
      groupBadgeBg: '#e2e8f0',
      groupBadgeText: '#334155',
    },
    blue: {
      fill: '#eff6ff',
      stroke: '#2563eb',
      text: '#1e3a8a',
      groupBg: '#eff6ff88',
      groupStroke: '#93c5fd',
      groupBadgeBg: '#dbeafe',
      groupBadgeText: '#1d4ed8',
    },
    green: {
      fill: '#ecfdf5',
      stroke: '#059669',
      text: '#064e3b',
      groupBg: '#ecfdf588',
      groupStroke: '#6ee7b7',
      groupBadgeBg: '#d1fae5',
      groupBadgeText: '#047857',
    },
    amber: {
      fill: '#fffbeb',
      stroke: '#d97706',
      text: '#78350f',
      groupBg: '#fffbeb88',
      groupStroke: '#fcd34d',
      groupBadgeBg: '#fef3c7',
      groupBadgeText: '#b45309',
    },
    red: {
      fill: '#fef2f2',
      stroke: '#dc2626',
      text: '#7f1d1d',
      groupBg: '#fef2f288',
      groupStroke: '#fca5a5',
      groupBadgeBg: '#fee2e2',
      groupBadgeText: '#b91c1c',
    },
    purple: {
      fill: '#f5f3ff',
      stroke: '#7c3aed',
      text: '#4c1d95',
      groupBg: '#f5f3ff88',
      groupStroke: '#c4b5fd',
      groupBadgeBg: '#ede9fe',
      groupBadgeText: '#6d28d9',
    },
    slate: {
      fill: '#f1f5f9',
      stroke: '#475569',
      text: '#0f172a',
      groupBg: '#f1f5f988',
      groupStroke: '#94a3b8',
      groupBadgeBg: '#e2e8f0',
      groupBadgeText: '#334155',
    },
  },
};

const DARK_THEME: ThemePalette = {
  bg: '#0f172a',
  titleText: '#f8fafc',
  edge: '#94a3b8',
  edgeThick: '#60a5fa',
  edgeLabelBg: '#1e293b',
  edgeLabelBorder: '#334155',
  edgeLabelText: '#e2e8f0',
  legendBg: '#1e293b',
  legendBorder: '#475569',
  legendTitleText: '#94a3b8',
  legendText: '#e2e8f0',
  portFill: '#0f172a',
  portStroke: '#60a5fa',
  portLabelText: '#94a3b8',
  shadow: 'rgba(0, 0, 0, 0.38)',
  linkColors: {
    default: '#94a3b8',
    black: '#e2e8f0',
    slate: '#cbd5e1',
    gray: '#94a3b8',
    blue: '#60a5fa',
    cyan: '#22d3ee',
    green: '#4ade80',
    amber: '#fbbf24',
    orange: '#fb923c',
    red: '#f87171',
    brown: '#fdba74',
    purple: '#a78bfa',
  },
  tones: {
    default: {
      fill: '#1e293b',
      stroke: '#64748b',
      text: '#f1f5f9',
      groupBg: '#1e293b66',
      groupStroke: '#475569',
      groupBadgeBg: '#334155',
      groupBadgeText: '#e2e8f0',
    },
    blue: {
      fill: '#172554',
      stroke: '#60a5fa',
      text: '#dbeafe',
      groupBg: '#1e3a8a33',
      groupStroke: '#3b82f6',
      groupBadgeBg: '#1d4ed8',
      groupBadgeText: '#eff6ff',
    },
    green: {
      fill: '#064e3b',
      stroke: '#34d399',
      text: '#d1fae5',
      groupBg: '#065f4633',
      groupStroke: '#10b981',
      groupBadgeBg: '#047857',
      groupBadgeText: '#ecfdf5',
    },
    amber: {
      fill: '#451a03',
      stroke: '#fbbf24',
      text: '#fef3c7',
      groupBg: '#78350f33',
      groupStroke: '#f59e0b',
      groupBadgeBg: '#b45309',
      groupBadgeText: '#fffbeb',
    },
    red: {
      fill: '#450a0a',
      stroke: '#f87171',
      text: '#fee2e2',
      groupBg: '#7f1d1d33',
      groupStroke: '#ef4444',
      groupBadgeBg: '#b91c1c',
      groupBadgeText: '#fef2f2',
    },
    purple: {
      fill: '#2e1065',
      stroke: '#a78bfa',
      text: '#ede9fe',
      groupBg: '#4c1d9533',
      groupStroke: '#8b5cf6',
      groupBadgeBg: '#6d28d9',
      groupBadgeText: '#f5f3ff',
    },
    slate: {
      fill: '#334155',
      stroke: '#94a3b8',
      text: '#f8fafc',
      groupBg: '#33415544',
      groupStroke: '#64748b',
      groupBadgeBg: '#475569',
      groupBadgeText: '#f1f5f9',
    },
  },
};

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveColorHex(color: LinkColor, theme: ThemePalette): string {
  if (color.startsWith('#')) return color;
  return theme.linkColors[color] ?? theme.edge;
}

function resolveEdgeStroke(
  linkType: string | undefined,
  style: EdgeStyle,
  links: Map<string, LinkSpec>,
  theme: ThemePalette
): string {
  if (linkType) {
    const def = links.get(linkType);
    if (def) {
      return resolveColorHex(def.color, theme);
    }
  }
  return style === 'thick' ? theme.edgeThick : theme.edge;
}

function markerIdForColor(hex: string, thick: boolean): string {
  const safe = hex.replace(/[^a-zA-Z0-9]/g, '');
  return `mp-arrow-${safe}${thick ? '-t' : ''}`;
}

interface HorizontalSpan {
  ownerId: string;
  x1: number;
  x2: number;
  y: number;
}

const CROSSING_GAP_HALF = 3.6;

/**
 * Emit SVG path commands for a vertical straight segment `(x, y1) -> (x, y2)`,
 * splitting cleanly with transparent under-pass gaps wherever an unrelated
 * horizontal wire crosses it.
 */
function buildVerticalSegmentWithGaps(
  x: number,
  y1: number,
  y2: number,
  ownerId: string,
  hSpans: HorizontalSpan[],
  startWithMove: boolean
): string {
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const goingDown = y2 >= y1;

  // Find crossing Y coordinates strictly inside this vertical segment
  const cuts: number[] = [];
  for (const h of hSpans) {
    if (h.ownerId === ownerId) continue;
    if (x > h.x1 + 2 && x < h.x2 - 2 && h.y > minY + 5 && h.y < maxY - 5) {
      cuts.push(h.y);
    }
  }

  const prefix = startWithMove ? `M ${x.toFixed(1)} ${y1.toFixed(1)}` : '';
  if (cuts.length === 0) {
    return `${prefix} L ${x.toFixed(1)} ${y2.toFixed(1)}`;
  }

  // Merge overlapping gap intervals along [minY, maxY]
  cuts.sort((a, b) => a - b);
  const gaps: [number, number][] = [];
  for (const cy of cuts) {
    const gStart = Math.max(minY + 1.5, cy - CROSSING_GAP_HALF);
    const gEnd = Math.min(maxY - 1.5, cy + CROSSING_GAP_HALF);
    if (gStart >= gEnd) continue;
    const prev = gaps[gaps.length - 1];
    if (prev && gStart <= prev[1] + 0.5) {
      prev[1] = Math.max(prev[1], gEnd);
    } else {
      gaps.push([gStart, gEnd]);
    }
  }

  if (gaps.length === 0) {
    return `${prefix} L ${x.toFixed(1)} ${y2.toFixed(1)}`;
  }

  const orderedGaps = goingDown ? gaps : [...gaps].reverse();
  let d = prefix;
  for (const [gLo, gHi] of orderedGaps) {
    const before = goingDown ? gLo : gHi;
    const after = goingDown ? gHi : gLo;
    d += ` L ${x.toFixed(1)} ${before.toFixed(1)} M ${x.toFixed(1)} ${after.toFixed(1)}`;
  }
  d += ` L ${x.toFixed(1)} ${y2.toFixed(1)}`;
  return d;
}

function buildRoundedPolylinePath(
  points: Point[],
  radius = 8,
  ownerId?: string,
  hSpans?: HorizontalSpan[]
): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  const appendSegment = (ax: number, ay: number, bx: number, by: number): string => {
    if (ownerId && hSpans && Math.abs(ax - bx) < 0.5 && Math.abs(by - ay) > 10) {
      return buildVerticalSegmentWithGaps(ax, ay, by, ownerId, hSpans, false);
    }
    return ` L ${bx.toFixed(1)} ${by.toFixed(1)}`;
  };

  if (points.length === 2) {
    return (
      `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}` +
      appendSegment(points[0].x, points[0].y, points[1].x, points[1].y)
    );
  }

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  let curX = points[0].x;
  let curY = points[0].y;

  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const len1 = Math.hypot(v1x, v1y);

    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y);

    const r = Math.min(radius, len1 / 2, len2 / 2);
    if (r < 0.5) {
      d += appendSegment(curX, curY, curr.x, curr.y);
      curX = curr.x;
      curY = curr.y;
      continue;
    }

    const p1x = curr.x - (v1x / len1) * r;
    const p1y = curr.y - (v1y / len1) * r;
    const p2x = curr.x + (v2x / len2) * r;
    const p2y = curr.y + (v2y / len2) * r;

    d += appendSegment(curX, curY, p1x, p1y);
    d += ` Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`;
    curX = p2x;
    curY = p2y;
  }

  const last = points[points.length - 1];
  d += appendSegment(curX, curY, last.x, last.y);
  return d;
}

function renderGroupFrame(group: PlacedGroup, theme: ThemePalette): string {
  const tone = theme.tones[group.tone] ?? theme.tones.default;

  return `
  <g class="mp-group" data-group-id="${esc(group.id)}">
    <rect x="${group.x}" y="${group.y}" width="${group.width}" height="${group.height}"
      rx="14" ry="14"
      fill="${tone.groupBg}" stroke="${tone.groupStroke}" stroke-width="1.5" stroke-dasharray="6 4" />
  </g>`;
}

function renderGroupBadge(group: PlacedGroup, theme: ThemePalette): string {
  const tone = theme.tones[group.tone] ?? theme.tones.default;
  const badgeW = estimateTextWidth(group.title, 12) + 20;
  const badgeH = 22;

  return `
  <g class="mp-group-badge" data-group-id="${esc(group.id)}">
    <rect x="${group.x + 12}" y="${group.y + 9}" width="${badgeW}" height="${badgeH}"
      rx="6" ry="6" fill="${tone.groupBadgeBg}" stroke="${tone.groupStroke}" stroke-width="0.9" />
    <text x="${group.x + 12 + badgeW / 2}" y="${group.y + 9 + badgeH / 2 + 4}"
      text-anchor="middle" font-size="12" font-weight="600" fill="${tone.groupBadgeText}"
      class="mp-text">${esc(group.title)}</text>
  </g>`;
}

function renderCloudPath(x: number, y: number, w: number, h: number): string {
  const sx = w / 120;
  const sy = h / 56;
  const tx = (px: number) => (x + px * sx).toFixed(1);
  const ty = (py: number) => (y + py * sy).toFixed(1);
  return [
    `M ${tx(26)} ${ty(48)}`,
    `C ${tx(10)} ${ty(48)} ${tx(2)} ${ty(39)} ${tx(5)} ${ty(29)}`,
    `C ${tx(7)} ${ty(21)} ${tx(15)} ${ty(17)} ${tx(23)} ${ty(18)}`,
    `C ${tx(27)} ${ty(7)} ${tx(41)} ${ty(2)} ${tx(55)} ${ty(6)}`,
    `C ${tx(64)} ${ty(1)} ${tx(80)} ${ty(2)} ${tx(88)} ${ty(11)}`,
    `C ${tx(98)} ${ty(10)} ${tx(112)} ${ty(16)} ${tx(115)} ${ty(27)}`,
    `C ${tx(118)} ${ty(38)} ${tx(109)} ${ty(48)} ${tx(94)} ${ty(48)}`,
    `Z`,
  ].join(' ');
}

function renderNodeShape(node: PlacedNode, tone: TonePalette): string {
  const { x, y, width: w, height: h, shape } = node;

  switch (shape) {
    case 'pill': {
      const r = h / 2;
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" ry="${r}"
        fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.6" filter="url(#mp-shadow)" />`;
    }
    case 'diamond': {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const pts = `${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}`;
      return `<polygon points="${pts}" fill="${tone.fill}" stroke="${tone.stroke}"
        stroke-width="1.6" stroke-linejoin="round" filter="url(#mp-shadow)" />`;
    }
    case 'cylinder': {
      const ry = 8;
      const rx = w / 2;
      const cx = x + rx;
      const bodyTop = y + ry;
      const bodyBottom = y + h - ry;
      return `
      <g filter="url(#mp-shadow)">
        <path d="M ${x} ${bodyTop} L ${x} ${bodyBottom} A ${rx} ${ry} 0 0 0 ${x + w} ${bodyBottom} L ${x + w} ${bodyTop} Z"
          fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.6" />
        <ellipse cx="${cx}" cy="${bodyTop}" rx="${rx}" ry="${ry}"
          fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.6" />
      </g>`;
    }
    case 'cloud': {
      return `<path d="${renderCloudPath(x, y, w, h)}"
        fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.6" filter="url(#mp-shadow)" />`;
    }
    case 'rect':
    default:
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" ry="10"
        fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.6" filter="url(#mp-shadow)" />`;
  }
}

function renderPortBadge(port: PlacedPort, theme: ThemePalette): string {
  const connected = port.isConnected !== false;
  let lx = port.x;
  let ly = port.y;
  let anchor = 'middle';

  if (port.side === 'top') {
    ly = port.y + 14;
  } else if (port.side === 'bottom') {
    ly = port.y - 8;
  } else if (port.side === 'left') {
    lx = port.x + 8;
    ly = port.y + 3.5;
    anchor = 'start';
  } else if (port.side === 'right') {
    lx = port.x - 8;
    ly = port.y + 3.5;
    anchor = 'end';
  }

  const opacityAttr = connected ? '' : ' opacity="0.48"';
  const pinStroke = connected ? theme.portStroke : theme.edge;
  const pinDash = connected ? '' : ' stroke-dasharray="2 1.5"';
  const pinClass = connected ? 'mp-port-pin' : 'mp-port-pin mp-port-idle';

  return `
    <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}"
      font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
      fill="${theme.portLabelText}"${opacityAttr} class="mp-port-label">${esc(port.name)}</text>
    <circle cx="${port.x.toFixed(1)}" cy="${port.y.toFixed(1)}" r="4"
      fill="${theme.portFill}" stroke="${pinStroke}" stroke-width="1.8"${pinDash}${opacityAttr} class="${pinClass}" />`;
}

function renderNode(node: PlacedNode, theme: ThemePalette): string {
  const tone = theme.tones[node.tone] ?? theme.tones.default;
  const cx = node.x + node.width / 2;
  const lines =
    node.labelLines && node.labelLines.length > 0
      ? node.labelLines
      : [node.label];
  const fontSize = node.labelFontSize ?? 14;
  const lineHeight = fontSize <= 12.5 ? 15 : 18;
  const shapeOffsetY = node.shape === 'cylinder' ? 4 : 0;
  const centerY = node.y + node.height / 2 + shapeOffsetY;
  const totalSpan = (lines.length - 1) * lineHeight;
  const firstBaselineY = centerY - totalSpan / 2 + fontSize * 0.34;

  const textSvg = lines
    .map((line, idx) => {
      const ly = firstBaselineY + idx * lineHeight;
      const lineW = estimateTextWidth(line, fontSize);
      const clampAttr =
        node.labelMaxWidth && lineW > node.labelMaxWidth + 1
          ? ` textLength="${node.labelMaxWidth}" lengthAdjust="spacingAndGlyphs"`
          : '';
      return `<text x="${cx}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-weight="500"
      fill="${tone.text}" class="mp-text"${clampAttr}>${esc(line)}</text>`;
    })
    .join('\n    ');

  // When `showPorts` is false (`ports: hide`), hide both port labels and port pins for a uniform clean look
  const portsSvg = node.showPorts
    ? node.explicitPorts.map((p) => renderPortBadge(p, theme)).join('')
    : '';

  return `
  <g class="mp-node" data-node-id="${esc(node.id)}">
    ${renderNodeShape(node, tone)}
    ${textSvg}
    ${portsSvg}
  </g>`;
}

function renderLabelPill(
  text: string,
  pos: Point,
  theme: ThemePalette
): string {
  const lines = text.split('\n');
  const maxLineW = Math.max(
    0,
    ...lines.map((l) => estimateTextWidth(l, 11.5))
  );
  const lw = maxLineW + 14;
  const lineHeight = 14.5;
  const lh = lines.length === 1 ? 20 : Math.ceil(lines.length * lineHeight + 8);
  const totalSpan = (lines.length - 1) * lineHeight;
  const firstBaselineY = pos.y - totalSpan / 2 + 4;

  const textSvg = lines
    .map(
      (line, idx) => `<text x="${pos.x.toFixed(1)}" y="${(firstBaselineY + idx * lineHeight).toFixed(1)}"
        text-anchor="middle" font-size="11.5" font-weight="500"
        fill="${theme.edgeLabelText}" class="mp-text">${esc(line)}</text>`
    )
    .join('\n      ');

  return `
    <g class="mp-edge-label">
      <rect x="${(pos.x - lw / 2).toFixed(1)}" y="${(pos.y - lh / 2).toFixed(1)}"
        width="${lw}" height="${lh}" rx="5" ry="5"
        fill="${theme.edgeLabelBg}" stroke="${theme.edgeLabelBorder}" stroke-width="1" />
      ${textSvg}
    </g>`;
}

function renderEdge(
  edge: RoutedEdge,
  links: Map<string, LinkSpec>,
  theme: ThemePalette,
  hSpans: HorizontalSpan[]
): string {
  const { spec, points, labelPos } = edge;
  const d = buildRoundedPolylinePath(points, 8, spec.id, hSpans);
  const stroke = resolveEdgeStroke(spec.linkType, spec.style, links, theme);
  const isThick = spec.style === 'thick';
  const strokeWidth = isThick ? 2.6 : 1.75;
  const dashAttr = spec.style === 'dashed' ? ' stroke-dasharray="6 4"' : '';

  const mid = markerIdForColor(stroke, isThick);
  const markerEnd = spec.arrowEnd ? ` marker-end="url(#${mid})"` : '';
  const markerStart = spec.arrowStart ? ` marker-start="url(#${mid})"` : '';

  const labelSvg =
    spec.label && labelPos ? renderLabelPill(spec.label, labelPos, theme) : '';

  return `
  <g class="mp-edge" data-edge-id="${esc(spec.id)}"${spec.linkType ? ` data-link-type="${esc(spec.linkType)}"` : ''}>
    <path d="${d}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}"
      stroke-linecap="round" stroke-linejoin="round"${dashAttr}${markerStart}${markerEnd} />
    ${labelSvg}
  </g>`;
}

function renderTrunk(
  trunk: RoutedTrunk,
  links: Map<string, LinkSpec>,
  theme: ThemePalette,
  hSpans: HorizontalSpan[]
): string {
  const { spec, orientation, barStart, barEnd, drops, labelPos } = trunk;
  const stroke = resolveEdgeStroke(spec.linkType, spec.style, links, theme);
  const isThick = spec.style === 'thick';
  const strokeWidth = isThick ? 2.6 : 1.9;
  const dashAttr = spec.style === 'dashed' ? ' stroke-dasharray="6 4"' : '';
  const mid = markerIdForColor(stroke, isThick);
  const isH = orientation === 'horizontal';

  const parts: string[] = [];
  const barLen = isH
    ? Math.abs(barEnd.x - barStart.x)
    : Math.abs(barEnd.y - barStart.y);

  const dropAttrFor = (isTarget: boolean): string => {
    if (isTarget && spec.arrowEnd) return ` marker-end="url(#${mid})"`;
    if (!isTarget && spec.arrowStart) return ` marker-end="url(#${mid})"`;
    return '';
  };

  if (barLen < 0.8) {
    // Degenerate straight alignment: draw clean direct segments between drops & busPoint
    for (const d of drops) {
      const mAttr = dropAttrFor(d.isTarget);
      const pathD = isH
        ? buildVerticalSegmentWithGaps(
            d.busPoint.x,
            d.busPoint.y,
            d.port.y,
            spec.id,
            hSpans,
            true
          )
        : `M ${d.busPoint.x.toFixed(1)} ${d.busPoint.y.toFixed(1)} L ${d.port.x.toFixed(1)} ${d.port.y.toFixed(1)}`;
      parts.push(
        `<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round"${dashAttr}${mAttr} />`
      );
    }
  } else {
    // Identify drops sitting at the two ends of the bus bar for smooth rounded outer corners
    const startDrops = drops.filter((d) =>
      isH
        ? Math.abs(d.busPoint.x - barStart.x) < 0.8
        : Math.abs(d.busPoint.y - barStart.y) < 0.8
    );
    const endDrops = drops.filter((d) =>
      isH
        ? Math.abs(d.busPoint.x - barEnd.x) < 0.8
        : Math.abs(d.busPoint.y - barEnd.y) < 0.8
    );

    const singleStart = startDrops.length === 1 ? startDrops[0] : null;
    const singleEnd =
      endDrops.length === 1 && endDrops[0] !== singleStart ? endDrops[0] : null;

    let rStart = 0;
    let rEnd = 0;

    if (singleStart) {
      const dropLen = isH
        ? Math.abs(singleStart.port.y - barStart.y)
        : Math.abs(singleStart.port.x - barStart.x);
      rStart = Math.min(6, barLen / 2, dropLen / 2);
      if (rStart < 1.5) rStart = 0;
    }
    if (singleEnd) {
      const dropLen = isH
        ? Math.abs(singleEnd.port.y - barEnd.y)
        : Math.abs(singleEnd.port.x - barEnd.x);
      rEnd = Math.min(6, barLen / 2, dropLen / 2);
      if (rEnd < 1.5) rEnd = 0;
    }

    // 1. Main bus bar (trimmed at rounded outer corners)
    const bx1 = isH ? barStart.x + rStart : barStart.x;
    const by1 = isH ? barStart.y : barStart.y + rStart;
    const bx2 = isH ? barEnd.x - rEnd : barEnd.x;
    const by2 = isH ? barEnd.y : barEnd.y - rEnd;

    const mainBarD = isH
      ? `M ${bx1.toFixed(1)} ${by1.toFixed(1)} L ${bx2.toFixed(1)} ${by2.toFixed(1)}`
      : buildVerticalSegmentWithGaps(bx1, by1, by2, spec.id, hSpans, true);

    parts.push(
      `<path d="${mainBarD}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round"${dashAttr} />`
    );

    // 2. Drops (rounded corner for unique outer ends, crisp T-junctions + dots for interior drops)
    const dotCoords = new Set<string>();

    for (const d of drops) {
      const mAttr = dropAttrFor(d.isTarget);

      if (d === singleStart && rStart > 0) {
        const dirY = Math.sign(d.port.y - barStart.y);
        const dirX = Math.sign(d.port.x - barStart.x);
        const pathD = isH
          ? `M ${(barStart.x + rStart).toFixed(1)} ${barStart.y.toFixed(1)} Q ${barStart.x.toFixed(1)} ${barStart.y.toFixed(1)} ${barStart.x.toFixed(1)} ${(barStart.y + dirY * rStart).toFixed(1)}` +
            buildVerticalSegmentWithGaps(
              barStart.x,
              barStart.y + dirY * rStart,
              d.port.y,
              spec.id,
              hSpans,
              false
            )
          : `M ${barStart.x.toFixed(1)} ${(barStart.y + rStart).toFixed(1)} Q ${barStart.x.toFixed(1)} ${barStart.y.toFixed(1)} ${(barStart.x + dirX * rStart).toFixed(1)} ${barStart.y.toFixed(1)} L ${d.port.x.toFixed(1)} ${d.port.y.toFixed(1)}`;
        parts.push(
          `<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}${mAttr} />`
        );
      } else if (d === singleEnd && rEnd > 0) {
        const dirY = Math.sign(d.port.y - barEnd.y);
        const dirX = Math.sign(d.port.x - barEnd.x);
        const pathD = isH
          ? `M ${(barEnd.x - rEnd).toFixed(1)} ${barEnd.y.toFixed(1)} Q ${barEnd.x.toFixed(1)} ${barEnd.y.toFixed(1)} ${barEnd.x.toFixed(1)} ${(barEnd.y + dirY * rEnd).toFixed(1)}` +
            buildVerticalSegmentWithGaps(
              barEnd.x,
              barEnd.y + dirY * rEnd,
              d.port.y,
              spec.id,
              hSpans,
              false
            )
          : `M ${barEnd.x.toFixed(1)} ${(barEnd.y - rEnd).toFixed(1)} Q ${barEnd.x.toFixed(1)} ${barEnd.y.toFixed(1)} ${(barEnd.x + dirX * rEnd).toFixed(1)} ${barEnd.y.toFixed(1)} L ${d.port.x.toFixed(1)} ${d.port.y.toFixed(1)}`;
        parts.push(
          `<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}${mAttr} />`
        );
      } else {
        const pathD = isH
          ? buildVerticalSegmentWithGaps(
              d.busPoint.x,
              d.busPoint.y,
              d.port.y,
              spec.id,
              hSpans,
              true
            )
          : `M ${d.busPoint.x.toFixed(1)} ${d.busPoint.y.toFixed(1)} L ${d.port.x.toFixed(1)} ${d.port.y.toFixed(1)}`;
        parts.push(
          `<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round"${dashAttr}${mAttr} />`
        );
        const dk = `${Math.round(d.busPoint.x * 2)},${Math.round(d.busPoint.y * 2)}`;
        if (!dotCoords.has(dk)) {
          dotCoords.add(dk);
          parts.push(
            `<circle cx="${d.busPoint.x.toFixed(1)}" cy="${d.busPoint.y.toFixed(1)}" r="2.6" fill="${stroke}" class="mp-trunk-dot" />`
          );
        }
      }
    }
  }

  const labelSvg =
    spec.label && labelPos ? renderLabelPill(spec.label, labelPos, theme) : '';

  return `
  <g class="mp-trunk" data-trunk-id="${esc(spec.id)}"${spec.linkType ? ` data-link-type="${esc(spec.linkType)}"` : ''}>
    ${parts.join('\n    ')}
    ${labelSvg}
  </g>`;
}

function renderLegend(legend: PlacedLegend, theme: ThemePalette): string {
  const rows = legend.items
    .map((item, idx) => {
      const stroke = resolveColorHex(item.color, theme);
      const sw = item.style === 'thick' ? 2.8 : 2.1;
      const dash = item.style === 'dashed' ? ' stroke-dasharray="5 3"' : '';
      const rowY = legend.y + 36 + idx * 22;
      const lx1 = legend.x + 14;
      const lx2 = lx1 + 26;

      return `
      <line x1="${lx1}" y1="${rowY}" x2="${lx2}" y2="${rowY}"
        stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round"${dash} />
      <text x="${lx2 + 10}" y="${rowY + 4}" font-size="11.5" font-weight="500"
        fill="${theme.legendText}" class="mp-text">${esc(item.label)}</text>`;
    })
    .join('');

  return `
  <g class="mp-legend">
    <rect x="${legend.x}" y="${legend.y}" width="${legend.width}" height="${legend.height}"
      rx="10" ry="10" fill="${theme.legendBg}" stroke="${theme.legendBorder}" stroke-width="1.2"
      filter="url(#mp-shadow)" />
    <text x="${legend.x + 14}" y="${legend.y + 20}" font-size="11.5" font-weight="700"
      fill="${theme.legendTitleText}" class="mp-text">连线图例</text>
    ${rows}
  </g>`;
}

export function renderSvg(
  layout: LayoutResult,
  options: RenderOptions = {}
): string {
  const mode: ThemeMode = options.theme ?? 'light';
  const theme = mode === 'dark' ? DARK_THEME : LIGHT_THEME;

  // Collect all unique (strokeColor, isThick) arrow markers needed
  const markers = new Map<string, { color: string; thick: boolean }>();
  const registerMarker = (color: string, thick: boolean) => {
    const id = markerIdForColor(color, thick);
    if (!markers.has(id)) {
      markers.set(id, { color, thick });
    }
  };
  // Always keep default markers
  registerMarker(theme.edge, false);
  registerMarker(theme.edgeThick, true);

  for (const e of layout.edges) {
    if (e.spec.arrowStart || e.spec.arrowEnd) {
      const c = resolveEdgeStroke(e.spec.linkType, e.spec.style, layout.links, theme);
      registerMarker(c, e.spec.style === 'thick');
    }
  }
  for (const t of layout.trunks) {
    if (t.spec.arrowStart || t.spec.arrowEnd) {
      const c = resolveEdgeStroke(t.spec.linkType, t.spec.style, layout.links, theme);
      registerMarker(c, t.spec.style === 'thick');
    }
  }

  const markerDefs = Array.from(markers.entries())
    .map(([id, { color, thick }]) => {
      const size = thick ? 7.5 : 7;
      return `<marker id="${id}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="${size}" markerHeight="${size}" orient="auto-start-reverse">
      <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="${color}" />
    </marker>`;
    })
    .join('\n    ');

  // Render outer groups before nested inner groups
  const sortedGroups = [...layout.groups].sort((a, b) => a.depth - b.depth);

  const titleSvg = layout.title
    ? `<text x="${layout.width / 2}" y="34" text-anchor="middle" font-size="18" font-weight="700"
        fill="${theme.titleText}" class="mp-text">${esc(layout.title)}</text>`
    : '';

  // Collect all horizontal wire spans so vertical wires crossing them render crisp under-pass gaps
  const hSpans: HorizontalSpan[] = [];
  for (const t of layout.trunks) {
    if (t.orientation === 'horizontal') {
      const x1 = Math.min(t.barStart.x, t.barEnd.x);
      const x2 = Math.max(t.barStart.x, t.barEnd.x);
      if (x2 - x1 > 1) {
        hSpans.push({ ownerId: t.spec.id, x1, x2, y: t.barStart.y });
      }
    } else {
      for (const d of t.drops) {
        const x1 = Math.min(d.port.x, d.busPoint.x);
        const x2 = Math.max(d.port.x, d.busPoint.x);
        if (x2 - x1 > 1) {
          hSpans.push({ ownerId: t.spec.id, x1, x2, y: d.port.y });
        }
      }
    }
  }
  for (const e of layout.edges) {
    for (let i = 0; i < e.points.length - 1; i++) {
      const a = e.points[i];
      const b = e.points[i + 1];
      if (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.x - a.x) > 1) {
        hSpans.push({
          ownerId: e.spec.id,
          x1: Math.min(a.x, b.x),
          x2: Math.max(a.x, b.x),
          y: a.y,
        });
      }
    }
  }

  const groupsSvg = sortedGroups.map((g) => renderGroupFrame(g, theme)).join('');
  const groupBadgesSvg = sortedGroups
    .map((g) => renderGroupBadge(g, theme))
    .join('');
  const trunksSvg = layout.trunks
    .map((t) => renderTrunk(t, layout.links, theme, hSpans))
    .join('');
  const edgesSvg = layout.edges
    .map((e) => renderEdge(e, layout.links, theme, hSpans))
    .join('');
  const nodesSvg = Array.from(layout.nodes.values())
    .map((n) => renderNode(n, theme))
    .join('');
  const legendSvg = layout.legend ? renderLegend(layout.legend, theme) : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" width="${layout.width}" height="${layout.height}" class="mdtopo-svg">
  <defs>
    <filter id="mp-shadow" x="-10%" y="-10%" width="125%" height="130%">
      <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="${theme.shadow}" />
    </filter>
    ${markerDefs}
  </defs>
  <style>
    .mp-text {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    }
  </style>
  <rect width="100%" height="100%" fill="${theme.bg}" rx="10" />
  ${titleSvg}
  <g class="mp-groups">${groupsSvg}</g>
  <g class="mp-trunks">${trunksSvg}</g>
  <g class="mp-edges">${edgesSvg}</g>
  <g class="mp-group-badges">${groupBadgesSvg}</g>
  <g class="mp-nodes">${nodesSvg}</g>
  ${legendSvg}
</svg>`;
}
