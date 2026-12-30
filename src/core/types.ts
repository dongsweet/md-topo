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

export type NamedLinkColor =
  | 'default'
  | 'black'
  | 'slate'
  | 'gray'
  | 'blue'
  | 'cyan'
  | 'green'
  | 'amber'
  | 'orange'
  | 'red'
  | 'brown'
  | 'purple';

export type LinkColor = NamedLinkColor | `#${string}`;

export type LegendPosition =
  | 'auto'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'hide';

export interface LinkSpec {
  id: string;
  label: string;
  color: LinkColor;
  style: EdgeStyle;
  line?: number;
}

export interface NodeSpec {
  id: string;
  label: string;
  shape: NodeShape;
  tone: NodeTone;
  ports: Record<PortSide, string[]>;
  showPorts?: boolean;
  width?: number;
  height?: number;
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
  /** Whether the operator itself explicitly forced thick/dashed (otherwise style may inherit from linkType) */
  styleExplicit?: boolean;
  linkType?: string;
  arrowStart: boolean;
  arrowEnd: boolean;
  label?: string;
  line: number;
}

export interface TrunkSpec {
  id: string;
  from: EdgeEndpoint[];
  to: EdgeEndpoint[];
  style: EdgeStyle;
  styleExplicit?: boolean;
  linkType?: string;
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
      kind: 'bus';
      id: string;
      lanes: string[];
    }
  | {
      kind: 'group';
      id: string;
      title: string;
      tone: NodeTone;
      compact?: boolean;
      grid?: {
        cellWidth?: number;
        auto?: boolean;
      };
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
  legend?: LegendPosition;
  links: Map<string, LinkSpec>;
  nodes: Map<string, NodeSpec>;
  layout: LayoutItem[];
  edges: EdgeSpec[];
  trunks: TrunkSpec[];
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
  isConnected?: boolean;
}

export interface PlacedNode {
  id: string;
  label: string;
  labelLines?: string[];
  labelFontSize?: number;
  labelMaxWidth?: number;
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

export interface PlacedBusLane {
  linkType: string;
  y: number;
}

export interface PlacedBus {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  lanes: PlacedBusLane[];
  groupId?: string;
}

export interface RoutedEdge {
  spec: EdgeSpec;
  fromPort: PlacedPort;
  toPort: PlacedPort;
  points: Point[];
  labelPos?: Point;
}

export interface TrunkDrop {
  nodeId: string;
  port: PlacedPort;
  isTarget: boolean;
  busPoint: Point;
}

export interface RoutedTrunk {
  spec: TrunkSpec;
  orientation: 'horizontal' | 'vertical';
  barStart: Point;
  barEnd: Point;
  drops: TrunkDrop[];
  labelPos?: Point;
}

export interface PlacedLegend {
  x: number;
  y: number;
  width: number;
  height: number;
  items: LinkSpec[];
}

export interface LayoutResult {
  title?: string;
  width: number;
  height: number;
  links: Map<string, LinkSpec>;
  nodes: Map<string, PlacedNode>;
  groups: PlacedGroup[];
  buses: PlacedBus[];
  edges: RoutedEdge[];
  trunks: RoutedTrunk[];
  legend?: PlacedLegend;
}

export interface RenderOptions {
  theme?: ThemeMode;
  showPorts?: boolean;
}
