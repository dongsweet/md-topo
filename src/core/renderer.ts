import {
  LayoutResult,
  NodeTone,
  PlacedGroup,
  PlacedNode,
  PlacedPort,
  Point,
  RenderOptions,
  RoutedEdge,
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
  portFill: string;
  portStroke: string;
  portLabelText: string;
  shadow: string;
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
  portFill: '#ffffff',
  portStroke: '#2563eb',
  portLabelText: '#475569',
  shadow: 'rgba(15, 23, 42, 0.08)',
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
  portFill: '#0f172a',
  portStroke: '#60a5fa',
  portLabelText: '#94a3b8',
  shadow: 'rgba(0, 0, 0, 0.38)',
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

function buildRoundedPolylinePath(points: Point[], radius = 8): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  let d = `M ${points[0].x} ${points[0].y}`;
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
      d += ` L ${curr.x} ${curr.y}`;
      continue;
    }

    const p1x = curr.x - (v1x / len1) * r;
    const p1y = curr.y - (v1y / len1) * r;
    const p2x = curr.x + (v2x / len2) * r;
    const p2y = curr.y + (v2y / len2) * r;

    d += ` L ${p1x.toFixed(1)} ${p1y.toFixed(1)} Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`;
  }

  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

function renderGroup(group: PlacedGroup, theme: ThemePalette): string {
  const tone = theme.tones[group.tone] ?? theme.tones.default;
  const badgeW = estimateTextWidth(group.title, 12) + 20;
  const badgeH = 22;

  return `
  <g class="mp-group" data-group-id="${esc(group.id)}">
    <rect x="${group.x}" y="${group.y}" width="${group.width}" height="${group.height}"
      rx="14" ry="14"
      fill="${tone.groupBg}" stroke="${tone.groupStroke}" stroke-width="1.5" stroke-dasharray="6 4" />
    <rect x="${group.x + 12}" y="${group.y + 9}" width="${badgeW}" height="${badgeH}"
      rx="6" ry="6" fill="${tone.groupBadgeBg}" />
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

function renderPortBadge(port: PlacedPort, theme: ThemePalette, showLabel: boolean): string {
  let labelSvg = '';
  if (showLabel) {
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

    labelSvg = `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}"
      font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
      fill="${theme.portLabelText}" class="mp-port-label">${esc(port.name)}</text>`;
  }

  return `
    ${labelSvg}
    <circle cx="${port.x.toFixed(1)}" cy="${port.y.toFixed(1)}" r="4"
      fill="${theme.portFill}" stroke="${theme.portStroke}" stroke-width="1.8" class="mp-port-pin" />`;
}

function renderNode(node: PlacedNode, theme: ThemePalette): string {
  const tone = theme.tones[node.tone] ?? theme.tones.default;
  const cx = node.x + node.width / 2;
  const labelOffsetY = node.shape === 'cylinder' ? 5 : 4.5;
  const cy = node.y + node.height / 2 + labelOffsetY;

  const portsSvg = node.explicitPorts
    .map((p) => renderPortBadge(p, theme, node.showPorts))
    .join('');

  return `
  <g class="mp-node" data-node-id="${esc(node.id)}">
    ${renderNodeShape(node, tone)}
    <text x="${cx}" y="${cy}" text-anchor="middle" font-size="14" font-weight="500"
      fill="${tone.text}" class="mp-text">${esc(node.label)}</text>
    ${portsSvg}
  </g>`;
}

function renderEdge(edge: RoutedEdge, theme: ThemePalette): string {
  const { spec, points, labelPos } = edge;
  const d = buildRoundedPolylinePath(points, 8);
  const stroke = spec.style === 'thick' ? theme.edgeThick : theme.edge;
  const strokeWidth = spec.style === 'thick' ? 2.6 : 1.7;
  const dashAttr = spec.style === 'dashed' ? ' stroke-dasharray="6 4"' : '';

  const markerSuffix = spec.style === 'thick' ? 'thick' : 'normal';
  const markerEnd = spec.arrowEnd
    ? ` marker-end="url(#mp-arrow-${markerSuffix})"`
    : '';
  const markerStart = spec.arrowStart
    ? ` marker-start="url(#mp-arrow-${markerSuffix})"`
    : '';

  let labelSvg = '';
  if (spec.label && labelPos) {
    const lw = estimateTextWidth(spec.label, 12) + 14;
    const lh = 20;
    labelSvg = `
    <g class="mp-edge-label">
      <rect x="${(labelPos.x - lw / 2).toFixed(1)}" y="${(labelPos.y - lh / 2).toFixed(1)}"
        width="${lw}" height="${lh}" rx="5" ry="5"
        fill="${theme.edgeLabelBg}" stroke="${theme.edgeLabelBorder}" stroke-width="1" />
      <text x="${labelPos.x.toFixed(1)}" y="${(labelPos.y + 4).toFixed(1)}"
        text-anchor="middle" font-size="11.5" font-weight="500"
        fill="${theme.edgeLabelText}" class="mp-text">${esc(spec.label)}</text>
    </g>`;
  }

  return `
  <g class="mp-edge" data-edge-id="${esc(spec.id)}">
    <path d="${d}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}"
      stroke-linecap="round" stroke-linejoin="round"${dashAttr}${markerStart}${markerEnd} />
    ${labelSvg}
  </g>`;
}

export function renderSvg(
  layout: LayoutResult,
  options: RenderOptions = {}
): string {
  const mode: ThemeMode = options.theme ?? 'light';
  const theme = mode === 'dark' ? DARK_THEME : LIGHT_THEME;

  // Render outer groups before nested inner groups
  const sortedGroups = [...layout.groups].sort((a, b) => a.depth - b.depth);

  const titleSvg = layout.title
    ? `<text x="${layout.width / 2}" y="34" text-anchor="middle" font-size="18" font-weight="700"
        fill="${theme.titleText}" class="mp-text">${esc(layout.title)}</text>`
    : '';

  const groupsSvg = sortedGroups.map((g) => renderGroup(g, theme)).join('');
  const edgesSvg = layout.edges.map((e) => renderEdge(e, theme)).join('');
  const nodesSvg = Array.from(layout.nodes.values())
    .map((n) => renderNode(n, theme))
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" width="${layout.width}" height="${layout.height}" class="mdtopo-svg">
  <defs>
    <filter id="mp-shadow" x="-10%" y="-10%" width="125%" height="130%">
      <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="${theme.shadow}" />
    </filter>
    <marker id="mp-arrow-normal" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="${theme.edge}" />
    </marker>
    <marker id="mp-arrow-thick" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7.5" markerHeight="7.5" orient="auto-start-reverse">
      <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="${theme.edgeThick}" />
    </marker>
  </defs>
  <style>
    .mp-text {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    }
  </style>
  <rect width="100%" height="100%" fill="${theme.bg}" rx="10" />
  ${titleSvg}
  <g class="mp-groups">${groupsSvg}</g>
  <g class="mp-edges">${edgesSvg}</g>
  <g class="mp-nodes">${nodesSvg}</g>
</svg>`;
}
