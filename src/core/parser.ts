import {
  DiagramSpec,
  Diagnostic,
  EdgeEndpoint,
  EdgeSpec,
  EdgeStyle,
  LayoutItem,
  NodeShape,
  NodeSpec,
  NodeTone,
  PortSide,
  ThemeMode,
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

interface ArrowToken {
  op: string;
  style: EdgeStyle;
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

type StackFrame =
  | { indent: number; kind: 'node'; node: NodeSpec }
  | { indent: number; kind: 'container'; items: LayoutItem[] };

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
  if (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) {
    return t.slice(1, -1);
  }
  return t;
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

function findEdgeArrow(line: string): { index: number; token: ArrowToken } | null {
  // If a `:` appears before any arrow, it's a declaration/directive (e.g. `id: A -> B`)
  const firstColon = line.indexOf(':');

  let bestIndex = -1;
  let bestToken: ArrowToken | null = null;

  for (const token of ARROW_TOKENS) {
    const idx = line.indexOf(token.op);
    if (idx === -1) continue;
    if (firstColon !== -1 && firstColon < idx) continue;
    if (bestIndex === -1 || idx < bestIndex) {
      bestIndex = idx;
      bestToken = token;
    }
  }

  if (bestIndex !== -1 && bestToken) {
    return { index: bestIndex, token: bestToken };
  }
  return null;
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

function collectPlacedNodeIds(items: LayoutItem[], out: Set<string>): void {
  for (const item of items) {
    if (item.kind === 'node') {
      out.add(item.nodeId);
    } else if (item.kind === 'row' || item.kind === 'col' || item.kind === 'group') {
      collectPlacedNodeIds(item.items, out);
    }
  }
}

function buildAutoLayoutRows(
  unplacedIds: string[],
  edges: EdgeSpec[]
): LayoutItem[] {
  if (unplacedIds.length === 0) return [];
  const unplacedSet = new Set(unplacedIds);
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const id of unplacedIds) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }

  for (const edge of edges) {
    const u = edge.from.nodeId;
    const v = edge.to.nodeId;
    if (u !== v && unplacedSet.has(u) && unplacedSet.has(v)) {
      adj.get(u)!.push(v);
      inDegree.set(v, (inDegree.get(v) ?? 0) + 1);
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
  const nodes = new Map<string, NodeSpec>();
  const layout: LayoutItem[] = [];
  const edges: EdgeSpec[] = [];
  const warnings: Diagnostic[] = [];

  let title: string | undefined;
  let theme: ThemeMode | undefined;
  let showPorts: boolean | undefined;
  let groupCounter = 0;
  let edgeCounter = 0;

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
        } else if (val.toLowerCase() === 'hide' || val.toLowerCase() === 'false') {
          top.node.showPorts = false;
        } else {
          throw new ParseSyntaxError(lineNum, `ports 仅支持 show 或 hide`);
        }
        continue;
      }

      warnings.push({ line: lineNum, message: `忽略未知节点属性 "${key}"` });
      continue;
    }

    const targetItems = top.items;
    const isRoot = stack.length === 1;

    // 2. Check edge statement (only when arrow precedes any colon)
    const arrowMatch = findEdgeArrow(content);
    if (arrowMatch) {
      const leftPart = content.slice(0, arrowMatch.index).trim();
      const afterArrow = content.slice(arrowMatch.index + arrowMatch.token.op.length).trim();

      let rightPart = afterArrow;
      let label: string | undefined;
      const labelColon = afterArrow.indexOf(':');
      if (labelColon !== -1) {
        rightPart = afterArrow.slice(0, labelColon).trim();
        label = unquote(afterArrow.slice(labelColon + 1));
      }

      const sources = splitComma(leftPart).map((s) => parseEndpoint(s, lineNum));
      const targets = splitComma(rightPart).map((s) => parseEndpoint(s, lineNum));

      if (sources.length === 0 || targets.length === 0) {
        throw new ParseSyntaxError(lineNum, `连线缺少起点或终点`);
      }

      for (const src of sources) {
        ensureNode(src.nodeId, lineNum);
        for (const dst of targets) {
          ensureNode(dst.nodeId, lineNum);
          edges.push({
            id: `e_${++edgeCounter}`,
            from: src,
            to: dst,
            style: arrowMatch.token.style,
            arrowStart: arrowMatch.token.arrowStart,
            arrowEnd: arrowMatch.token.arrowEnd,
            label: label || undefined,
            line: lineNum,
          });
        }
      }
      continue;
    }

    // 3. Check container keywords: row / col / group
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
            colItem.items.push({ kind: 'node', nodeId: token });
          }
        }
      } else {
        stack.push({ indent, kind: 'container', items: colItem.items });
      }
      continue;
    }

    const groupMatch = content.match(/^group\s+(.+?)\s*:\s*$/i);
    if (groupMatch) {
      const parsed = parseLabelAndModifiers(groupMatch[1]);
      const groupItem: LayoutItem = {
        kind: 'group',
        id: `g_${++groupCounter}`,
        title: parsed.label,
        tone: parsed.tone ?? 'default',
        items: [],
      };
      targetItems.push(groupItem);
      stack.push({ indent, kind: 'container', items: groupItem.items });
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
          warnings.push({ line: lineNum, message: `未知主题 "${val}"，仅支持 light / dark` });
        }
        continue;
      }
      if (isRoot && key.toLowerCase() === 'ports') {
        const lower = val.toLowerCase();
        if (lower === 'show' || lower === 'true') showPorts = true;
        else if (lower === 'hide' || lower === 'false') showPorts = false;
        continue;
      }

      if (!/^[\w\u4e00-\u9fa5-]+$/.test(key)) {
        throw new ParseSyntaxError(lineNum, `无效的节点 ID "${key}"`);
      }

      const node = ensureNode(key, lineNum);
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
            targetItems.push({ kind: 'node', nodeId: token });
          }
        }
        continue;
      }
    }

    throw new ParseSyntaxError(lineNum, `无法识别的语句 "${content}"`);
  }

  // Auto-place any nodes not explicitly referenced inside layout blocks
  const placed = new Set<string>();
  collectPlacedNodeIds(layout, placed);
  const unplaced = Array.from(nodes.keys()).filter((id) => !placed.has(id));
  if (unplaced.length > 0) {
    layout.push(...buildAutoLayoutRows(unplaced, edges));
  }

  return {
    title,
    theme,
    showPorts,
    nodes,
    layout,
    edges,
    warnings,
  };
}
