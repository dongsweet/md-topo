export type PortSide = 'top' | 'bottom' | 'left' | 'right';

export type NodeShape = 'rect' | 'pill' | 'diamond' | 'cylinder' | 'cloud';

export type NodeTone =
  | 'default'
  | 'blue'
  | 'green'
  | 'amber'
  | 'red'
  | 'purple'
  | 'slate';

export type ThemeMode = 'light' | 'dark';

export type EdgeStyle = 'solid' | 'dashed' | 'thick';

export interface NodeSpec {
  id: string;
  label: string;
  shape: NodeShape;
  tone: NodeTone;
  ports: Record<PortSide, string[]>;
  showPorts?: boolean;
  line?: number;
}

export interface EdgeEndpoint {
  nodeId: string;
  port?: string;
}

export interface EdgeSpec {
  id: string;
  from: EdgeEndpoint;
  to: EdgeEndpoint;
  style: EdgeStyle;
  arrowStart: boolean;
  arrowEnd: boolean;
  label?: string;
  line: number;
}

export type LayoutItem =
  | { kind: 'node'; nodeId: string }
  | { kind: 'spacer' }
  | { kind: 'row'; items: LayoutItem[] }
  | { kind: 'col'; items: LayoutItem[] }
  | {
      kind: 'group';
      id: string;
      title: string;
      tone: NodeTone;
      items: LayoutItem[];
    };

export interface Diagnostic {
  line: number;
  message: string;
}

export interface DiagramSpec {
  title?: string;
  theme?: ThemeMode;
  showPorts?: boolean;
  nodes: Map<string, NodeSpec>;
  layout: LayoutItem[];
  edges: EdgeSpec[];
  warnings: Diagnostic[];
}

export interface Point {
  x: number;
  y: number;
}

export interface PlacedPort {
  name: string;
  side: PortSide;
  x: number;
  y: number;
  dx: number;
  dy: number;
  isExplicit: boolean;
}

export interface PlacedNode {
  id: string;
  label: string;
  shape: NodeShape;
  tone: NodeTone;
  x: number;
  y: number;
  width: number;
  height: number;
  ports: Map<string, PlacedPort>;
  explicitPorts: PlacedPort[];
  showPorts: boolean;
}

export interface PlacedGroup {
  id: string;
  title: string;
  tone: NodeTone;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
}

export interface RoutedEdge {
  spec: EdgeSpec;
  fromPort: PlacedPort;
  toPort: PlacedPort;
  points: Point[];
  labelPos?: Point;
}

export interface LayoutResult {
  title?: string;
  width: number;
  height: number;
  nodes: Map<string, PlacedNode>;
  groups: PlacedGroup[];
  edges: RoutedEdge[];
}

export interface RenderOptions {
  theme?: ThemeMode;
  showPorts?: boolean;
}
