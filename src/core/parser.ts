import {
  DiagramSpec,
  Diagnostic,
  EdgeEndpoint,
  EdgeSpec,
  EdgeStyle,
  LayoutItem,
  LegendPosition,
  LinkColor,
  LinkSpec,
  NamedLinkColor,
  NodeShape,
  NodeSpec,
  NodeTone,
  PortSide,
  ThemeMode,
  TrunkSpec,
} from './types';

export class ParseSyntaxError extends Error {
  readonly line: number;

  constructor(line: number, message: string) {
    super(`第 ${line} 行语法错误：${message}`);
    this.name = 'ParseSyntaxError';
    this.line = line;
  }
}

const VALID_SHAPES = new Set<NodeShape>([
  'rect',
  'pill',
  'diamond',
  'cylinder',
  'cloud',
]);

const VALID_TONES = new Set<NodeTone>([
  'default',
  'blue',
  'green',
  'amber',
  'red',
  'purple',
  'slate',
]);

const VALID_LINK_COLORS = new Set<NamedLinkColor>([
  'default',
  'black',
  'slate',
  'gray',
  'blue',
  'cyan',
  'green',
  'amber',
  'orange',
  'red',
  'brown',
  'purple',
]);

const VALID_EDGE_STYLES = new Set<EdgeStyle>(['solid', 'dashed', 'thick']);

const VALID_LEGEND_POSITIONS = new Set<LegendPosition>([
  'auto',
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
  'hide',
]);

interface ArrowToken {
  op: string;
  style: EdgeStyle;
  arrowStart: boolean;
  arrowEnd: boolean;
}

interface MatchedArrow {
  index: number;
  length: number;
  style: EdgeStyle;
  styleExplicit: boolean;
  linkType?: string;
  arrowStart: boolean;
  arrowEnd: boolean;
}

// Order longest operators first so substring matches never shadow longer operators.
const ARROW_TOKENS: ArrowToken[] = [
  { op: '<-.->', style: 'dashed', arrowStart: true, arrowEnd: true },
  { op: '<==>', style: 'thick', arrowStart: true, arrowEnd: true },
  { op: '-.->', style: 'dashed', arrowStart: false, arrowEnd: true },
  { op: '-.-', style: 'dashed', arrowStart: false, arrowEnd: false },
  { op: '<->', style: 'solid', arrowStart: true, arrowEnd: true },
  { op: '==>', style: 'thick', arrowStart: false, arrowEnd: true },
  { op: '===', style: 'thick', arrowStart: false, arrowEnd: false },
  { op: '-->', style: 'solid', arrowStart: false, arrowEnd: true },
  { op: '->', style: 'solid', arrowStart: false, arrowEnd: true },
  { op: '--', style: 'solid', arrowStart: false, arrowEnd: false },
];

// Matches typed operators such as `--[biz]--`, `-[biz]->`, `==[forty]==>`, `-.[mirror].->`, `<-[biz]->`
const TYPED_ARROW_RE =
  /(<)?(===|==|-\.-|-\.|--|-)\[([\w\u4e00-\u9fa5-]+)\](===|==|\.-|-\.|--|-)(>)?/;

type GroupLayoutItem = Extract<LayoutItem, { kind: 'group' }>;

type StackFrame =
  | { indent: number; kind: 'node'; node: NodeSpec }
  | { indent: number; kind: 'container'; items: LayoutItem[]; group?: GroupLayoutItem };

function stripComments(raw: string): string {
  const trimmed = raw.trimStart();
  if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
    return '';
  }
  // Strip inline comments preceded by whitespace
  let inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && i > 0 && /\s/.test(raw[i - 1])) {
      if (ch === '#' && (i + 1 === raw.length || /\s/.test(raw[i + 1]))) {
        return raw.slice(0, i).trimEnd();
      }
      if (ch === '/' && raw[i + 1] === '/') {
        return raw.slice(0, i).trimEnd();
      }
    }
  }
  return raw.trimEnd();
}

function getIndent(line: string): number {
  let count = 0;
  for (const ch of line) {
    if (ch === ' ') count += 1;
    else if (ch === '\t') count += 2;
    else break;
  }
  return count;
}

function unquote(text: string): string {
  const t = text.trim();
  const unwrapped =
    t.length >= 2 &&
    ((t.startsWith('"') && t.endsWith('"')) ||
      (t.startsWith("'") && t.endsWith("'")))
      ? t.slice(1, -1)
      : t;
  return unwrapped.replace(/\\n/g, '\n');
}

function parseWidthDimension(raw: string): number | null {
  const t = raw.trim().toLowerCase();
  const charMatch = t.match(/^(\d+(?:\.\d+)?)\s*(?:字|ch|c|em)$/);
  if (charMatch) {
    const chars = Number(charMatch[1]);
    if (!Number.isFinite(chars) || chars <= 0) return null;
    // Target inner text width for `chars` CJK characters + comfortable card padding
    return Math.max(52, Math.ceil(chars * 14.5) + 22);
  }
  const pxMatch = t.match(/^(\d+(?:\.\d+)?)\s*(?:px)?$/);
  if (pxMatch) {
    const px = Number(pxMatch[1]);
    if (!Number.isFinite(px) || px <= 0) return null;
    return Math.max(48, Math.round(px));
  }
  return null;
}

function parseHeightDimension(raw: string): number | null {
  const t = raw.trim().toLowerCase();
  const pxMatch = t.match(/^(\d+(?:\.\d+)?)\s*(?:px)?$/);
  if (pxMatch) {
    const px = Number(pxMatch[1]);
    if (!Number.isFinite(px) || px <= 0) return null;
    return Math.max(28, Math.round(px));
  }
  return null;
}

function splitComma(text: string): string[] {
  return text
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function normalizePortSide(raw: string): PortSide | null {
  const k = raw.trim().toLowerCase();
  if (k === 'top' || k === 't') return 'top';
  if (k === 'bottom' || k === 'b') return 'bottom';
  if (k === 'left' || k === 'l') return 'left';
  if (k === 'right' || k === 'r') return 'right';
  return null;
}

function createDefaultNode(id: string, line?: number): NodeSpec {
  return {
    id,
    label: id,
    shape: 'rect',
    tone: 'default',
    ports: { top: [], bottom: [], left: [], right: [] },
    line,
  };
}

function parseLabelAndModifiers(rawValue: string): {
  label: string;
  shape?: NodeShape;
  tone?: NodeTone;
} {
  let rest = rawValue.trim();
  let shape: NodeShape | undefined;
  let tone: NodeTone | undefined;

  // Match trailing (...) modifier groups such as "(diamond)" or "(cylinder, blue)"
  const modMatch = rest.match(/\(([^()]+)\)\s*$/);
  if (modMatch) {
    const tokens = splitComma(modMatch[1]).map((s) => s.toLowerCase());
    let allKnown = tokens.length > 0;
    let foundShape: NodeShape | undefined;
    let foundTone: NodeTone | undefined;

    for (const token of tokens) {
      if (VALID_SHAPES.has(token as NodeShape)) {
        foundShape = token as NodeShape;
      } else if (VALID_TONES.has(token as NodeTone)) {
        foundTone = token as NodeTone;
      } else {
        allKnown = false;
        break;
      }
    }

    if (allKnown) {
      shape = foundShape;
      tone = foundTone;
      rest = rest.slice(0, modMatch.index).trim();
    }
  }

  return { label: unquote(rest), shape, tone };
}

function parseGroupHeader(
  rawHeader: string,
  fallbackId: string
): {
  id: string;
  explicitId: boolean;
  title: string;
  tone: NodeTone;
  compact: boolean;
} {
  let rest = rawHeader.trim();
  let tone: NodeTone = 'default';
  let compact = false;

  const modMatch = rest.match(/\(([^()]+)\)\s*$/);
  if (modMatch) {
    const tokens = splitComma(modMatch[1]).map((s) => s.toLowerCase());
    let allKnown = tokens.length > 0;
    let foundTone: NodeTone | undefined;
    let foundCompact = false;

    for (const token of tokens) {
      if (VALID_TONES.has(token as NodeTone)) {
        foundTone = token as NodeTone;
      } else if (token === 'compact') {
        foundCompact = true;
      } else {
        allKnown = false;
        break;
      }
    }

    if (allKnown) {
      if (foundTone) tone = foundTone;
      compact = foundCompact;
      rest = rest.slice(0, modMatch.index).trim();
    }
  }

  // Optional explicit ID + quoted title: `group ops_zone "运维管理区" (blue, compact):`
  const namedMatch = rest.match(/^([\w\u4e00-\u9fa5-]+)\s+(?:"([^"]+)"|'([^']+)')$/);
  if (namedMatch) {
    return {
      id: namedMatch[1],
      explicitId: true,
      title: namedMatch[2] ?? namedMatch[3] ?? namedMatch[1],
      tone,
      compact,
    };
  }

  return {
    id: fallbackId,
    explicitId: false,
    title: unquote(rest),
    tone,
    compact,
  };
}

function isHexColor(token: string): token is `#${string}` {
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(token);
}

function parseLinkValue(rawValue: string): {
  label: string;
  color?: LinkColor;
  style?: EdgeStyle;
} {
  let rest = rawValue.trim();
  let color: LinkColor | undefined;
  let style: EdgeStyle | undefined;

  const modMatch = rest.match(/\(([^()]+)\)\s*$/);
  if (modMatch) {
    const tokens = splitComma(modMatch[1]).map((s) => s.toLowerCase());
    let allKnown = tokens.length > 0;
    let foundColor: LinkColor | undefined;
    let foundStyle: EdgeStyle | undefined;

    for (const token of tokens) {
      if (VALID_LINK_COLORS.has(token as NamedLinkColor)) {
        foundColor = token as NamedLinkColor;
      } else if (isHexColor(token)) {
        foundColor = token;
      } else if (VALID_EDGE_STYLES.has(token as EdgeStyle)) {
        foundStyle = token as EdgeStyle;
      } else {
        allKnown = false;
        break;
      }
    }

    if (allKnown) {
      color = foundColor;
      style = foundStyle;
      rest = rest.slice(0, modMatch.index).trim();
    }
  }

  return { label: unquote(rest), color, style };
}

function findEdgeArrow(line: string): MatchedArrow | null {
  // If a `:` appears before any arrow, it's a declaration/directive (e.g. `id: A -> B`)
  const firstColon = line.indexOf(':');

  let best: MatchedArrow | null = null;

  // 1. Check typed arrow operator (`--[biz]--`, `==[forty]==>`, `-.[mirror].->`, ...)
  const typedMatch = TYPED_ARROW_RE.exec(line);
  if (typedMatch && typedMatch.index !== undefined) {
    const idx = typedMatch.index;
    if (firstColon === -1 || idx < firstColon) {
      const arrowStart = Boolean(typedMatch[1]);
      const leftSeg = typedMatch[2];
      const linkType = typedMatch[3];
      const rightSeg = typedMatch[4];
      const arrowEnd = Boolean(typedMatch[5]);

      let style: EdgeStyle = 'solid';
      let styleExplicit = false;
      if (leftSeg.includes('=') || rightSeg.includes('=')) {
        style = 'thick';
        styleExplicit = true;
      } else if (leftSeg.includes('.') || rightSeg.includes('.')) {
        style = 'dashed';
        styleExplicit = true;
      }

      best = {
        index: idx,
        length: typedMatch[0].length,
        style,
        styleExplicit,
        linkType,
        arrowStart,
        arrowEnd,
      };
    }
  }

  // 2. Check standard untyped arrow operators
  for (const token of ARROW_TOKENS) {
    const idx = line.indexOf(token.op);
    if (idx === -1) continue;
    if (firstColon !== -1 && firstColon < idx) continue;
    if (best === null || idx < best.index) {
      best = {
        index: idx,
        length: token.op.length,
        style: token.style,
        styleExplicit: token.style !== 'solid',
        arrowStart: token.arrowStart,
        arrowEnd: token.arrowEnd,
      };
    }
  }

  return best;
}

function parseEndpoint(raw: string, lineNum: number): EdgeEndpoint {
  const trimmed = raw.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx === -1) {
    if (!/^[\w\u4e00-\u9fa5-]+$/.test(trimmed)) {
      throw new ParseSyntaxError(lineNum, `无效的节点名 "${trimmed}"`);
    }
    return { nodeId: trimmed };
  }

  const nodeId = trimmed.slice(0, dotIdx).trim();
  const port = trimmed.slice(dotIdx + 1).trim();
  if (!nodeId || !port) {
    throw new ParseSyntaxError(lineNum, `无效的端口引用 "${trimmed}"`);
  }
  return { nodeId, port };
}

function parseEndpointGroup(
  raw: string,
  lineNum: number
): { endpoints: EdgeEndpoint[]; isGrouped: boolean } {
  const trimmed = raw.trim();
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) {
      throw new ParseSyntaxError(lineNum, `干线括号内节点列表不能为空`);
    }
    const endpoints = splitComma(inner).map((s) => parseEndpoint(s, lineNum));
    return { endpoints, isGrouped: true };
  }
  const endpoints = splitComma(trimmed).map((s) => parseEndpoint(s, lineNum));
  return { endpoints, isGrouped: false };
}

function collectPlacedNodeIds(items: LayoutItem[], out: Set<string>): void {
  for (const item of items) {
    if (item.kind === 'node') {
      out.add(item.nodeId);
    } else if (
      item.kind === 'row' ||
      item.kind === 'col' ||
      item.kind === 'group'
    ) {
      collectPlacedNodeIds(item.items, out);
    }
  }
}

function buildAutoLayoutRows(
  unplacedIds: string[],
  edges: EdgeSpec[],
  trunks: TrunkSpec[]
): LayoutItem[] {
  if (unplacedIds.length === 0) return [];
  const unplacedSet = new Set(unplacedIds);
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const id of unplacedIds) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }

  const addPair = (u: string, v: string) => {
    if (u !== v && unplacedSet.has(u) && unplacedSet.has(v)) {
      adj.get(u)!.push(v);
      inDegree.set(v, (inDegree.get(v) ?? 0) + 1);
    }
  };

  for (const edge of edges) {
    addPair(edge.from.nodeId, edge.to.nodeId);
  }
  for (const trunk of trunks) {
    for (const src of trunk.from) {
      for (const dst of trunk.to) {
        addPair(src.nodeId, dst.nodeId);
      }
    }
  }

  const visited = new Set<string>();
  const layers: string[][] = [];
  let queue = unplacedIds.filter((id) => (inDegree.get(id) ?? 0) === 0);
  if (queue.length === 0) {
    queue = [unplacedIds[0]];
  }

  while (queue.length > 0) {
    const layer: string[] = [];
    const nextQueue: string[] = [];
    for (const id of queue) {
      if (visited.has(id)) continue;
      visited.add(id);
      layer.push(id);
    }
    if (layer.length > 0) {
      layers.push(layer);
    }
    for (const u of layer) {
      for (const v of adj.get(u) ?? []) {
        if (visited.has(v)) continue;
        const deg = (inDegree.get(v) ?? 1) - 1;
        inDegree.set(v, deg);
        if (deg <= 0) {
          nextQueue.push(v);
        }
      }
    }
    if (nextQueue.length === 0) {
      const remaining = unplacedIds.find((id) => !visited.has(id));
      if (remaining) nextQueue.push(remaining);
    }
    queue = nextQueue;
  }

  return layers.map((layer) => ({
    kind: 'row' as const,
    items: layer.map((nodeId) => ({ kind: 'node' as const, nodeId })),
  }));
}

export function parseDiagram(source: string): DiagramSpec {
  const links = new Map<string, LinkSpec>();
  const nodes = new Map<string, NodeSpec>();
  const explicitNodeIds = new Set<string>();
  const groupAliases = new Map<string, string>();
  const layout: LayoutItem[] = [];
  const edges: EdgeSpec[] = [];
  const trunks: TrunkSpec[] = [];
  const warnings: Diagnostic[] = [];

  let title: string | undefined;
  let theme: ThemeMode | undefined;
  let showPorts: boolean | undefined;
  let legend: LegendPosition | undefined;
  let groupCounter = 0;
  let busCounter = 0;
  let edgeCounter = 0;
  let trunkCounter = 0;

  const ensureNode = (id: string, lineNum?: number): NodeSpec => {
    let existing = nodes.get(id);
    if (!existing) {
      existing = createDefaultNode(id, lineNum);
      nodes.set(id, existing);
    }
    return existing;
  };

  const stack: StackFrame[] = [{ indent: -1, kind: 'container', items: layout }];
  const lines = source.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const cleaned = stripComments(lines[i]);
    if (!cleaned.trim()) continue;

    const indent = getIndent(cleaned);
    const content = cleaned.trim();

    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }

    const top = stack[stack.length - 1];

    // 1. Inside a node property block
    if (top.kind === 'node') {
      const colonIdx = content.indexOf(':');
      if (colonIdx === -1) {
        throw new ParseSyntaxError(
          lineNum,
          `节点 "${top.node.id}" 属性缺少冒号，例如 "bottom: p1, p2"`
        );
      }
      const key = content.slice(0, colonIdx).trim().toLowerCase();
      const val = content.slice(colonIdx + 1).trim();

      const side = normalizePortSide(key);
      if (side) {
        const ports = splitComma(val);
        if (ports.length === 0) {
          throw new ParseSyntaxError(lineNum, `端口列表不能为空`);
        }
        top.node.ports[side].push(...ports);
        continue;
      }

      if (key === 'shape') {
        const s = val.toLowerCase() as NodeShape;
        if (!VALID_SHAPES.has(s)) {
          throw new ParseSyntaxError(
            lineNum,
            `不支持的形状 "${val}"，可选：rect, pill, diamond, cylinder, cloud`
          );
        }
        top.node.shape = s;
        continue;
      }

      if (key === 'style' || key === 'color' || key === 'tone') {
        const t = val.toLowerCase() as NodeTone;
        if (!VALID_TONES.has(t)) {
          throw new ParseSyntaxError(
            lineNum,
            `不支持的配色 "${val}"，可选：default, blue, green, amber, red, purple, slate`
          );
        }
        top.node.tone = t;
        continue;
      }

      if (key === 'ports') {
        if (val.toLowerCase() === 'show' || val.toLowerCase() === 'true') {
          top.node.showPorts = true;
        } else if (
          val.toLowerCase() === 'hide' ||
          val.toLowerCase() === 'false'
        ) {
          top.node.showPorts = false;
        } else {
          throw new ParseSyntaxError(lineNum, `ports 仅支持 show 或 hide`);
        }
        continue;
      }

      if (key === 'width' || key === 'w') {
        const w = parseWidthDimension(val);
        if (w === null) {
          throw new ParseSyntaxError(
            lineNum,
            `无效的宽度 "${val}"，例如 "width: 4字" 或 "width: 140"`
          );
        }
        top.node.width = w;
        continue;
      }

      if (key === 'height' || key === 'h') {
        const h = parseHeightDimension(val);
        if (h === null) {
          throw new ParseSyntaxError(
            lineNum,
            `无效的高度 "${val}"，例如 "height: 56"`
          );
        }
        top.node.height = h;
        continue;
      }

      warnings.push({ line: lineNum, message: `忽略未知节点属性 "${key}"` });
      continue;
    }

    const targetItems = top.items;
    const isRoot = stack.length === 1;

    // 2. Check edge / trunk statement (only when arrow precedes any colon)
    const arrowMatch = findEdgeArrow(content);
    if (arrowMatch) {
      const leftPart = content.slice(0, arrowMatch.index).trim();
      const afterArrow = content
        .slice(arrowMatch.index + arrowMatch.length)
        .trim();

      let rightPart = afterArrow;
      let label: string | undefined;
      const labelColon = afterArrow.indexOf(':');
      if (labelColon !== -1) {
        rightPart = afterArrow.slice(0, labelColon).trim();
        label = unquote(afterArrow.slice(labelColon + 1));
      }

      const leftGroup = parseEndpointGroup(leftPart, lineNum);
      const rightGroup = parseEndpointGroup(rightPart, lineNum);

      if (
        leftGroup.endpoints.length === 0 ||
        rightGroup.endpoints.length === 0
      ) {
        throw new ParseSyntaxError(lineNum, `连线缺少起点或终点`);
      }

      for (const ep of leftGroup.endpoints) ensureNode(ep.nodeId, lineNum);
      for (const ep of rightGroup.endpoints) ensureNode(ep.nodeId, lineNum);

      if (leftGroup.isGrouped || rightGroup.isGrouped) {
        trunks.push({
          id: `t_${++trunkCounter}`,
          from: leftGroup.endpoints,
          to: rightGroup.endpoints,
          style: arrowMatch.style,
          styleExplicit: arrowMatch.styleExplicit,
          linkType: arrowMatch.linkType,
          arrowStart: arrowMatch.arrowStart,
          arrowEnd: arrowMatch.arrowEnd,
          label: label || undefined,
          line: lineNum,
        });
      } else {
        for (const src of leftGroup.endpoints) {
          for (const dst of rightGroup.endpoints) {
            edges.push({
              id: `e_${++edgeCounter}`,
              from: src,
              to: dst,
              style: arrowMatch.style,
              styleExplicit: arrowMatch.styleExplicit,
              linkType: arrowMatch.linkType,
              arrowStart: arrowMatch.arrowStart,
              arrowEnd: arrowMatch.arrowEnd,
              label: label || undefined,
              line: lineNum,
            });
          }
        }
      }
      continue;
    }

    // 3. Check container & layout keywords: row / col / bus / group / link
    const linkMatch = isRoot
      ? content.match(/^link\s+([\w\u4e00-\u9fa5-]+)\s*:\s*(.*)$/i)
      : null;
    if (linkMatch) {
      const id = linkMatch[1].trim();
      const rawVal = linkMatch[2].trim();
      const parsed = parseLinkValue(rawVal);
      links.set(id, {
        id,
        label: parsed.label || id,
        color: parsed.color ?? 'default',
        style: parsed.style ?? 'solid',
        line: lineNum,
      });
      continue;
    }

    const rowMatch = content.match(/^row\s*:(.*)$/i);
    if (rowMatch) {
      const rest = rowMatch[1].trim();
      const rowItem: LayoutItem = { kind: 'row', items: [] };
      targetItems.push(rowItem);
      if (rest.length > 0) {
        for (const token of splitComma(rest)) {
          if (token === '_') {
            rowItem.items.push({ kind: 'spacer' });
          } else {
            ensureNode(token, lineNum);
            explicitNodeIds.add(token);
            rowItem.items.push({ kind: 'node', nodeId: token });
          }
        }
      } else {
        stack.push({ indent, kind: 'container', items: rowItem.items });
      }
      continue;
    }

    const colMatch = content.match(/^col\s*:(.*)$/i);
    if (colMatch) {
      const rest = colMatch[1].trim();
      const colItem: LayoutItem = { kind: 'col', items: [] };
      targetItems.push(colItem);
      if (rest.length > 0) {
        for (const token of splitComma(rest)) {
          if (token === '_') {
            colItem.items.push({ kind: 'spacer' });
          } else {
            ensureNode(token, lineNum);
            explicitNodeIds.add(token);
            colItem.items.push({ kind: 'node', nodeId: token });
          }
        }
      } else {
        stack.push({ indent, kind: 'container', items: colItem.items });
      }
      continue;
    }

    const busMatch = content.match(/^bus\s*:(.*)$/i);
    if (busMatch) {
      const lanes = splitComma(busMatch[1]);
      if (lanes.length === 0) {
        throw new ParseSyntaxError(
          lineNum,
          `bus 总线至少需要指定一个轨道名称，例如 "bus: mgmt, biz, pub"`
        );
      }
      targetItems.push({
        kind: 'bus',
        id: `b_${++busCounter}`,
        lanes,
      });
      continue;
    }

    const gridMatch = top.group ? content.match(/^grid\s*:(.*)$/i) : null;
    if (gridMatch && top.group) {
      const val = gridMatch[1].trim();
      if (!val || val.toLowerCase() === 'auto') {
        top.group.grid = { auto: true };
      } else {
        const cellW = parseWidthDimension(val);
        if (cellW === null) {
          throw new ParseSyntaxError(
            lineNum,
            `无效的 grid 宽度 "${val}"，例如 "grid: 4字"、"grid: 90" 或 "grid: auto"`
          );
        }
        top.group.grid = { cellWidth: cellW };
      }
      continue;
    }

    const groupMatch = content.match(/^group\s+(.+?)\s*:\s*$/i);
    if (groupMatch) {
      const fallbackId = `g_${++groupCounter}`;
      const parsed = parseGroupHeader(groupMatch[1], fallbackId);
      const groupItem: GroupLayoutItem = {
        kind: 'group',
        id: parsed.id,
        title: parsed.title,
        tone: parsed.tone,
        compact: parsed.compact || undefined,
        items: [],
      };
      groupAliases.set(parsed.id, parsed.id);
      if (/^[\w\u4e00-\u9fa5-]+$/.test(parsed.title) && !groupAliases.has(parsed.title)) {
        groupAliases.set(parsed.title, parsed.id);
      }
      targetItems.push(groupItem);
      stack.push({ indent, kind: 'container', items: groupItem.items, group: groupItem });
      continue;
    }

    // 4. Top-level directives or node declarations (key: value)
    const colonIdx = content.indexOf(':');
    if (colonIdx !== -1) {
      const key = content.slice(0, colonIdx).trim();
      const val = content.slice(colonIdx + 1).trim();

      if (isRoot && key.toLowerCase() === 'title') {
        title = unquote(val);
        continue;
      }
      if (isRoot && key.toLowerCase() === 'theme') {
        const lower = val.toLowerCase();
        if (lower === 'light' || lower === 'dark') {
          theme = lower;
        } else {
          warnings.push({
            line: lineNum,
            message: `未知主题 "${val}"，仅支持 light / dark`,
          });
        }
        continue;
      }
      if (isRoot && key.toLowerCase() === 'ports') {
        const lower = val.toLowerCase();
        if (lower === 'show' || lower === 'true') showPorts = true;
        else if (lower === 'hide' || lower === 'false') showPorts = false;
        continue;
      }
      if (isRoot && key.toLowerCase() === 'legend') {
        const lower = val.toLowerCase();
        if (lower === 'none' || lower === 'false' || lower === 'off') {
          legend = 'hide';
        } else if (VALID_LEGEND_POSITIONS.has(lower as LegendPosition)) {
          legend = lower as LegendPosition;
        } else {
          warnings.push({
            line: lineNum,
            message: `未知图例位置 "${val}"，可选：auto, top-left, top-right, bottom-left, bottom-right, hide`,
          });
        }
        continue;
      }

      if (!/^[\w\u4e00-\u9fa5-]+$/.test(key)) {
        throw new ParseSyntaxError(lineNum, `无效的节点 ID "${key}"`);
      }

      const node = ensureNode(key, lineNum);
      explicitNodeIds.add(key);
      if (val.length > 0) {
        const parsed = parseLabelAndModifiers(val);
        if (parsed.label) node.label = parsed.label;
        if (parsed.shape) node.shape = parsed.shape;
        if (parsed.tone) node.tone = parsed.tone;
      }
      // If declared inside a layout container (e.g. inside group/col/row), also place it there
      if (!isRoot) {
        targetItems.push({ kind: 'node', nodeId: node.id });
      }
      stack.push({ indent, kind: 'node', node });
      continue;
    }

    // 5. Bare item list inside a container (e.g., `a, b` or `_` inside `row:` / `col:` / `group:`)
    if (!isRoot) {
      const tokens = splitComma(content);
      if (tokens.length > 0) {
        for (const token of tokens) {
          if (token === '_') {
            targetItems.push({ kind: 'spacer' });
          } else {
            ensureNode(token, lineNum);
            explicitNodeIds.add(token);
            targetItems.push({ kind: 'node', nodeId: token });
          }
        }
        continue;
      }
    }

    throw new ParseSyntaxError(lineNum, `无法识别的语句 "${content}"`);
  }

  // Resolve edge/trunk endpoints that target a group (by explicit ID or title alias)
  // and remove auto-created ghost nodes that were actually group references.
  const remapEndpoint = (ep: EdgeEndpoint): void => {
    if (explicitNodeIds.has(ep.nodeId)) return;
    const gid = groupAliases.get(ep.nodeId);
    if (gid) {
      nodes.delete(ep.nodeId);
      ep.nodeId = gid;
    }
  };
  for (const edge of edges) {
    remapEndpoint(edge.from);
    remapEndpoint(edge.to);
  }
  for (const trunk of trunks) {
    for (const ep of trunk.from) remapEndpoint(ep);
    for (const ep of trunk.to) remapEndpoint(ep);
  }

  // Post-pass: resolve inherited style from `link` definitions (order-independent)
  for (const edge of edges) {
    if (edge.linkType) {
      const linkDef = links.get(edge.linkType);
      if (linkDef) {
        if (!edge.styleExplicit) {
          edge.style = linkDef.style;
        }
      } else {
        warnings.push({
          line: edge.line,
          message: `未声明的连线类型 "${edge.linkType}"，将使用默认样式`,
        });
      }
    }
  }
  for (const trunk of trunks) {
    if (trunk.linkType) {
      const linkDef = links.get(trunk.linkType);
      if (linkDef) {
        if (!trunk.styleExplicit) {
          trunk.style = linkDef.style;
        }
      } else {
        warnings.push({
          line: trunk.line,
          message: `未声明的连线类型 "${trunk.linkType}"，将使用默认样式`,
        });
      }
    }
  }

  // Auto-place any nodes not explicitly referenced inside layout blocks
  const placed = new Set<string>();
  collectPlacedNodeIds(layout, placed);
  const unplaced = Array.from(nodes.keys()).filter((id) => !placed.has(id));
  if (unplaced.length > 0) {
    layout.push(...buildAutoLayoutRows(unplaced, edges, trunks));
  }

  return {
    title,
    theme,
    showPorts,
    legend,
    links,
    nodes,
    layout,
    edges,
    trunks,
    warnings,
  };
}
