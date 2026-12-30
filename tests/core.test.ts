/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import dslSpecRaw from '../docs/DSL_SPEC.md?raw';
import {
  layoutDiagram,
  parseDiagram,
  ParseSyntaxError,
  renderMdTopo,
} from '../src/core';
import {
  mdTopoMarkdownItPlugin,
  renderMarkdownWithMdTopo,
} from '../src/markdown/plugin';
import { PRESETS } from '../src/playground/presets';
import {
  createDoc,
  deleteDoc,
  duplicateDoc,
  getActiveDoc,
  loadWorkspace,
  renameDoc,
  restoreBuiltinDocs,
  saveWorkspace,
  StorageLike,
  updateDocContent,
  updateDocMode,
} from '../src/playground/storage';

describe('md-topo parser', () => {
  it('parses indented multi-port nodes, groups, rows, spacers and edges without braces', () => {
    const spec = parseDiagram(`
title: 测试拓扑
fw: 防火墙 (amber)
  top: wan
  bottom: dmz_out, lan_out
  right: log
lb: 负载均衡
  bottom: p1, p2, p3

row: user
row: _, fw, audit

group DMZ 隔离区 (blue):
  row: lb
  row: web1, web2, web3

user -> fw.wan : HTTPS 443
fw.log -.-> audit.left : Syslog
web1, web2, web3 -> db
`);

    expect(spec.title).toBe('测试拓扑');
    expect(spec.nodes.get('fw')?.ports.bottom).toEqual(['dmz_out', 'lan_out']);
    expect(spec.nodes.get('fw')?.tone).toBe('amber');
    expect(spec.nodes.get('lb')?.ports.bottom).toEqual(['p1', 'p2', 'p3']);
    // Auto-created nodes from row & edges
    expect(spec.nodes.has('web1')).toBe(true);
    expect(spec.nodes.has('db')).toBe(true);
    // Fan-in edge expands into 3 edges + 2 earlier edges = 5
    expect(spec.edges.length).toBe(5);
    expect(spec.edges[0].label).toBe('HTTPS 443');
    expect(spec.edges[1].style).toBe('dashed');
  });

  it('auto-places nodes when no layout rows are specified', () => {
    const spec = parseDiagram(`
a: 开始 (pill)
b: 处理
c: 结束 (pill)
a -> b
b -> c
`);
    expect(spec.layout.length).toBe(3);
  });

  it('reports friendly syntax error with line number', () => {
    expect(() =>
      parseDiagram(`
fw: 防火墙
  invalid_without_colon
`)
    ).toThrow(ParseSyntaxError);
  });
});

describe('md-plot layout & multi-port geometry', () => {
  it('aligns nodes in the same row horizontally and centers symmetric spacer rows', () => {
    const spec = parseDiagram(`
user: 用户
fw: 防火墙
audit: 审计日志
web1: Web-01
web2: Web-02
web3: Web-03

row: user
row: _, fw, audit
row: web1, web2, web3
`);
    const result = layoutDiagram(spec);
    const user = result.nodes.get('user')!;
    const fw = result.nodes.get('fw')!;
    const web1 = result.nodes.get('web1')!;
    const web2 = result.nodes.get('web2')!;
    const web3 = result.nodes.get('web3')!;

    // Symmetric `_` spacer centers `fw` directly under `user`
    const userCx = user.x + user.width / 2;
    const fwCx = fw.x + fw.width / 2;
    expect(Math.abs(userCx - fwCx)).toBeLessThanOrEqual(1);

    // Horizontal row alignment: web1, web2, web3 share exact vertical center & strictly increasing X
    const cy1 = web1.y + web1.height / 2;
    const cy2 = web2.y + web2.height / 2;
    const cy3 = web3.y + web3.height / 2;
    expect(cy1).toBe(cy2);
    expect(cy2).toBe(cy3);
    expect(web1.x + web1.width).toBeLessThan(web2.x);
    expect(web2.x + web2.width).toBeLessThan(web3.x);
  });

  it('places multiple ports on one side in exact left-to-right order along the boundary', () => {
    const spec = parseDiagram(`
lb: 负载均衡
  bottom: p1, p2, p3
row: lb
`);
    const result = layoutDiagram(spec);
    const lb = result.nodes.get('lb')!;
    const p1 = lb.ports.get('p1')!;
    const p2 = lb.ports.get('p2')!;
    const p3 = lb.ports.get('p3')!;

    expect(p1.y).toBe(lb.y + lb.height);
    expect(p2.y).toBe(lb.y + lb.height);
    expect(p3.y).toBe(lb.y + lb.height);
    expect(p1.x).toBeLessThan(p2.x);
    expect(p2.x).toBeLessThan(p3.x);
  });
});

describe('md-topo orthogonal router & renderer', () => {
  it('routes every preset cleanly with orthogonal segments, zero node cut-throughs, and valid SVG', () => {
    const snippets: string[] = [];
    for (const preset of PRESETS) {
      if (preset.mode === 'dsl') {
        snippets.push(preset.content);
      } else {
        const matches = preset.content.matchAll(/```(?:mdtopo|mdplot)\r?\n([\s\S]*?)```/g);
        for (const m of matches) snippets.push(m[1]);
      }
    }

    for (const snippet of snippets) {
      const { svg, layout } = renderMdTopo(snippet);
      expect(svg).toContain('<svg');
      expect(svg).toContain('</svg>');
      expect(layout.edges.length + layout.trunks.length).toBeGreaterThan(0);

      for (const trunk of layout.trunks) {
        if (trunk.orientation === 'horizontal') {
          expect(Math.abs(trunk.barStart.y - trunk.barEnd.y)).toBeLessThan(0.5);
          for (const d of trunk.drops) {
            expect(Math.abs(d.port.x - d.busPoint.x)).toBeLessThan(0.5);
            expect(Math.abs(d.busPoint.y - trunk.barStart.y)).toBeLessThan(0.5);
          }
        } else {
          expect(Math.abs(trunk.barStart.x - trunk.barEnd.x)).toBeLessThan(0.5);
          for (const d of trunk.drops) {
            expect(Math.abs(d.port.y - d.busPoint.y)).toBeLessThan(0.5);
            expect(Math.abs(d.busPoint.x - trunk.barStart.x)).toBeLessThan(0.5);
          }
        }
      }

      for (const edge of layout.edges) {
        expect(edge.points.length).toBeGreaterThanOrEqual(2);
        for (let i = 0; i < edge.points.length - 1; i++) {
          const a = edge.points[i];
          const b = edge.points[i + 1];
          const isOrthogonal =
            Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5;
          expect(isOrthogonal).toBe(true);

          // Ensure no interior segment cuts through any node box
          if (i > 0 && i < edge.points.length - 2) {
            const minX = Math.min(a.x, b.x);
            const maxX = Math.max(a.x, b.x);
            const minY = Math.min(a.y, b.y);
            const maxY = Math.max(a.y, b.y);
            for (const node of layout.nodes.values()) {
              const hits =
                maxX > node.x + 2 &&
                minX < node.x + node.width - 2 &&
                maxY > node.y + 2 &&
                minY < node.y + node.height - 2;
              expect(hits).toBe(false);
            }
          }
        }
      }
    }
  });

  it('integrates cleanly with markdown-it plugin and markdown preview renderer', () => {
    const mdPreset = PRESETS.find((p) => p.id === 'markdown')!;
    const html = renderMarkdownWithMdTopo(mdPreset.content);
    expect(html).toContain('<h1>系统上线架构说明</h1>');
    expect(html).toContain('class="mdtopo-diagram"');
    expect(html).toContain('<svg');

    // Verify markdown-it plugin supports both ```mdtopo and legacy ```mdplot
    const fakeMd = { renderer: { rules: {} as Record<string, any> } };
    mdTopoMarkdownItPlugin(fakeMd);
    const renderedTopo = fakeMd.renderer.rules.fence(
      [{ info: 'mdtopo theme=dark', content: 'a -> b' }],
      0,
      {},
      {},
      {}
    );
    expect(renderedTopo).toContain('<svg');
    expect(renderedTopo).toContain('#0f172a');

    const renderedPlot = fakeMd.renderer.rules.fence(
      [{ info: 'mdplot', content: 'a -> b' }],
      0,
      {},
      {},
      {}
    );
    expect(renderedPlot).toContain('<svg');

    // Verify full GFM table, ordered list, strikethrough, XSS escaping & mdtopo fence together
    const gfmHtml = renderMarkdownWithMdTopo(`
### 对比表格

| 对比维度 | 方案 A | 方案 B |
| :--- | :---: | ---: |
| **设计哲学** | 软硬协同 | 多云编排 |
| 状态 | ~~旧版~~ 新版 | \`v1\` |

1. 第一项
2. 第二项

<script>alert(1)</script>

\`\`\`mdtopo
a -> b
\`\`\`
`);
    expect(gfmHtml).toContain('<div class="md-table-wrap"><table>');
    expect(gfmHtml).toContain('<thead>');
    expect(gfmHtml).toContain('<strong>设计哲学</strong>');
    expect(gfmHtml).toContain('<s>旧版</s>');
    expect(gfmHtml).toContain('<ol>');
    expect(gfmHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(gfmHtml).not.toContain('<script>');
    expect(gfmHtml).toContain('<svg');
  });
});

describe('md-topo parallel bus trunks, typed links & auto legend', () => {
  it('parses link types, legend position, bus lanes, typed arrows, and parenthesized trunks', () => {
    const spec = parseDiagram(`
legend: top-left
link mgmt: 平台管理网 10GE (black)
link biz: 业务网 10GE (orange, thick)
link custom: 自定义专线 (#0ea5e9, dashed)

group 业务区 (blue):
  row: sw1, sw2
  bus: mgmt, biz, custom
  row: s1, s2, s3

sw1 --[mgmt]-- (s1, s2, s3)
sw2 --[biz]-- (s2, s3)
sw1 -[custom]-> s1
`);

    expect(spec.legend).toBe('top-left');
    expect(spec.links.size).toBe(3);
    expect(spec.links.get('biz')?.color).toBe('orange');
    expect(spec.links.get('biz')?.style).toBe('thick');
    expect(spec.links.get('custom')?.color).toBe('#0ea5e9');
    expect(spec.links.get('custom')?.style).toBe('dashed');

    expect(spec.trunks.length).toBe(2);
    expect(spec.trunks[0].linkType).toBe('mgmt');
    expect(spec.trunks[0].to.map((e) => e.nodeId)).toEqual(['s1', 's2', 's3']);
    // Inherits thick style from `link biz`
    expect(spec.trunks[1].style).toBe('thick');
    // Ordinary typed edge inherits dashed style from `link custom`
    expect(spec.edges.length).toBe(1);
    expect(spec.edges[0].style).toBe('dashed');
    expect(spec.edges[0].arrowEnd).toBe(true);
  });

  it('routes explicit multi-lane bus bands with strict top-to-bottom track order and zero legend overlap', () => {
    const { svg, layout } = renderMdTopo(`
title: 多平面总线测试
link mgmt: 平台管理 (black)
link biz: 业务网 (orange)
link pub: 存储Public (green)
link cluster: 存储Cluster (red)

group 计算集群 (blue):
  row: sw_cls, sw_pub, sw_biz, sw_mgmt
  bus: mgmt, biz, pub, cluster
  row: sec, stor, calc, ctrl

sw_mgmt --[mgmt]-- (stor, calc, ctrl)
sw_biz  --[biz]--  (sec, calc, ctrl)
sw_pub  --[pub]--  (stor, calc, ctrl)
sw_cls  --[cluster]-- stor
`);

    // All 4 planes (including 1-to-1 `sw_cls --[cluster]-- stor` promoted onto bus!) become horizontal trunks
    expect(layout.trunks.length).toBe(4);
    const yByType = new Map(layout.trunks.map((t) => [t.spec.linkType, t.barStart.y]));
    expect(yByType.get('mgmt')!).toBeLessThan(yByType.get('biz')!);
    expect(yByType.get('biz')!).toBeLessThan(yByType.get('pub')!);
    expect(yByType.get('pub')!).toBeLessThan(yByType.get('cluster')!);

    // Legend is auto-placed and does not overlap any group or node
    expect(layout.legend).toBeDefined();
    const leg = layout.legend!;
    for (const g of layout.groups) {
      const overlaps =
        leg.x < g.x + g.width &&
        leg.x + leg.width > g.x &&
        leg.y < g.y + g.height &&
        leg.y + leg.height > g.y;
      expect(overlaps).toBe(false);
    }

    // SVG contains trunk group, colored strokes, and legend
    expect(svg).toContain('class="mp-trunks"');
    expect(svg).toContain('class="mp-legend"');
    expect(svg).toContain('平台管理');
    expect(svg).toContain('#ea580c'); // orange
    expect(svg).toContain('#16a34a'); // green
    expect(svg).toContain('#dc2626'); // red
  });

  it('auto-expands corridors and separates parallel trunks even without an explicit bus directive', () => {
    const { layout } = renderMdTopo(`
link a: 平面A (blue)
link b: 平面B (green)
link c: 平面C (amber)
link d: 平面D (red)

row: s1, s2, s3, s4
row: n1, n2, n3, n4

s1 --[a]-- (n1, n2, n3, n4)
s2 --[b]-- (n1, n2, n3, n4)
s3 --[c]-- (n1, n2, n3, n4)
s4 --[d]-- (n1, n2, n3, n4)
`);

    expect(layout.trunks.length).toBe(4);
    const ys = layout.trunks.map((t) => t.barStart.y).sort((x, y) => x - y);
    // Every pair of parallel horizontal tracks is cleanly separated (>= 10px)
    for (let i = 0; i < ys.length - 1; i++) {
      expect(ys[i + 1] - ys[i]).toBeGreaterThanOrEqual(10);
    }

    // Crossing-free port spreading on n1 (leftmost node, all 4 trunks extend right):
    // higher track (smaller y) sits further left on n1.top
    const n1Drops = layout.trunks
      .map((t) => ({
        busY: t.barStart.y,
        dropX: t.drops.find((d) => d.nodeId === 'n1')!.port.x,
      }))
      .sort((a, b) => a.busY - b.busY);

    for (let i = 0; i < n1Drops.length - 1; i++) {
      expect(n1Drops[i].dropX).toBeLessThan(n1Drops[i + 1].dropX);
    }
  });

  it('supports vertical trunks between side-by-side columns', () => {
    const { layout, svg } = renderMdTopo(`
row:
  col: a1, a2, a3
  col: b1, b2

(a1, a2, a3) -> (b1, b2)
`);

    expect(layout.trunks.length).toBe(1);
    expect(layout.trunks[0].orientation).toBe('vertical');
    expect(layout.trunks[0].barStart.x).toBe(layout.trunks[0].barEnd.x);
    expect(svg).toContain('class="mp-trunk"');
  });

  it('repels collinear vertical drops of different trunks and renders under-pass gaps at crossings', () => {
    const fuzhou = PRESETS.find((p) => p.id === 'fuzhou-cloud')!;
    const { layout, svg } = renderMdTopo(fuzhou.content);

    // Check every pair of vertical drops belonging to different horizontal trunks:
    // if their Y spans overlap, their X coordinates must be cleanly separated (>= 10px)
    const hTrunks = layout.trunks.filter((t) => t.orientation === 'horizontal');
    for (let i = 0; i < hTrunks.length; i++) {
      for (let j = i + 1; j < hTrunks.length; j++) {
        for (const da of hTrunks[i].drops) {
          for (const db of hTrunks[j].drops) {
            const aMinY = Math.min(da.port.y, da.busPoint.y);
            const aMaxY = Math.max(da.port.y, da.busPoint.y);
            const bMinY = Math.min(db.port.y, db.busPoint.y);
            const bMaxY = Math.max(db.port.y, db.busPoint.y);
            const yOverlap = Math.min(aMaxY, bMaxY) - Math.max(aMinY, bMinY);
            if (yOverlap > 2) {
              expect(Math.abs(da.port.x - db.port.x)).toBeGreaterThanOrEqual(10);
            }
          }
        }
      }
    }

    // Crossing vertical drops split with transparent under-pass gaps (multiple M commands in one path)
    expect(svg).toMatch(/d="M [^"]+ L [^"]+ M [^"]+ L [^"]+"/);
  });

  it('assigns equal parallel spacing and crossing-free nesting to adjacent-corridor Z-bend edges', () => {
    const fuzhou = PRESETS.find((p) => p.id === 'fuzhou-cloud')!;
    const { layout } = renderMdTopo(fuzhou.content);

    // Check core_gov.d1, d2, d3 -> sw_cls1, sw_pub1, sw_biz1 (all left-bending in same corridor)
    const dEdges = ['d1', 'd2', 'd3'].map((port) =>
      layout.edges.find(
        (e) => e.spec.from.nodeId === 'core_gov' && e.spec.from.port === port
      )!
    );
    expect(dEdges.every(Boolean)).toBe(true);

    // Extract each edge's horizontal track Y
    const trackYs = dEdges.map((e) => {
      const hSeg = e.points.find(
        (p, idx) => idx < e.points.length - 1 && Math.abs(p.y - e.points[idx + 1].y) < 0.5
      )!;
      return hSeg.y;
    });

    // Crossing-free PCB nesting: d1 (leftmost) highest, d2 middle, d3 lowest, spaced ~14px apart
    expect(trackYs[0]).toBeLessThan(trackYs[1]);
    expect(trackYs[1]).toBeLessThan(trackYs[2]);
    expect(trackYs[1] - trackYs[0]).toBeGreaterThanOrEqual(12);
    expect(trackYs[2] - trackYs[1]).toBeGreaterThanOrEqual(12);
  });

  it('supports connecting edges directly to a group border (named ID or title) and compact group layout', () => {
    const { spec, layout, svg } = renderMdTopo(`
group ops_zone "运维管理区" (blue, compact):
  row: ztna, otp, bastion
  row: vuln, edr, soc

row: acc

ops_zone.bottom -> acc.top
`);

    // Must NOT create a fake standalone node for ops_zone
    expect(spec.nodes.has('ops_zone')).toBe(false);
    expect(layout.nodes.has('ops_zone')).toBe(false);

    const grp = layout.groups.find((g) => g.id === 'ops_zone')!;
    const acc = layout.nodes.get('acc')!;
    expect(grp).toBeDefined();
    expect(grp.title).toBe('运维管理区');

    // Edge starts right on the group's bottom border and connects cleanly to acc.top
    expect(layout.edges.length).toBe(1);
    const edge = layout.edges[0];
    expect(Math.abs(edge.fromPort.y - (grp.y + grp.height))).toBeLessThan(0.5);
    expect(Math.abs(edge.toPort.y - acc.y)).toBeLessThan(0.5);

    // Compact group uses tight 16px gaps between rows/cols
    const ztna = layout.nodes.get('ztna')!;
    const otp = layout.nodes.get('otp')!;
    const vuln = layout.nodes.get('vuln')!;
    expect(otp.x - (ztna.x + ztna.width)).toBe(16);
    expect(vuln.y - (ztna.y + ztna.height)).toBe(16);
    expect(svg).toContain('运维管理区');

    // Also supports referencing a group directly by its Chinese title without an explicit ID
    const byTitle = renderMdTopo(`
group 运维池 (slate, compact):
  row: a, b
row: gw
运维池.bottom -> gw.top
`);
    expect(byTitle.spec.nodes.has('运维池')).toBe(false);
    expect(byTitle.layout.edges.length).toBe(1);
  });

  it('supports universal grid sizing (4字 / px / auto), arbitrary row mixes, multi-line wrapping & adaptive heights', () => {
    // 1. 3+3+2 mixed grid with 4字 width, short + medium + long labels + spacer alignment
    const { layout, svg } = renderMdTopo(`
a: 零信任综合网关
b: OTP Server
c: 堡垒机
d: 漏洞扫描
e: EDR终端防护
f: 态势感知系统
g: 监控服务器
h: 日志审计

group pool "组件池" (blue):
  grid: 4字
  row: a, b, c
  row: d, e, f
  row: g, h, _
`);

    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const widths = new Set(ids.map((id) => layout.nodes.get(id)!.width));
    const heights = new Set(ids.map((id) => layout.nodes.get(id)!.height));
    // All 8 cards share exact uniform width & height (1-2 line mix unifies height)
    expect(widths.size).toBe(1);
    expect(heights.size).toBe(1);

    // Column alignment: a/d/g share exact X, b/e/h share exact X (even on 2-item row with `_`!)
    expect(layout.nodes.get('a')!.x).toBe(layout.nodes.get('d')!.x);
    expect(layout.nodes.get('d')!.x).toBe(layout.nodes.get('g')!.x);
    expect(layout.nodes.get('b')!.x).toBe(layout.nodes.get('e')!.x);
    expect(layout.nodes.get('e')!.x).toBe(layout.nodes.get('h')!.x);

    // Long labels wrap cleanly into multiple lines; ASCII/CJK boundary splits `EDR` | `终端防护`
    expect(layout.nodes.get('a')!.labelLines!.length).toBe(2);
    expect(layout.nodes.get('e')!.labelLines).toEqual(['EDR', '终端防护']);
    expect(layout.nodes.get('c')!.labelLines).toEqual(['堡垒机']);
    expect(svg).toContain('>EDR</text>');
    expect(svg).toContain('>终端防护</text>');

    // 2. Extreme outlier row (4-line card mixed with 1-line row) keeps uniform column width
    //    while adapting height per row instead of stretching short rows awkwardly!
    const extreme = renderMdTopo(`
s1: 短卡1
s2: 短卡2
long1: 统一安全运营数据综合分析研判平台系统
s3: 短卡3

group mixed "混排池" (slate):
  grid: 4字
  row: s1, s2
  row: long1, s3
`);
    const s1 = extreme.layout.nodes.get('s1')!;
    const s2 = extreme.layout.nodes.get('s2')!;
    const long1 = extreme.layout.nodes.get('long1')!;
    const s3 = extreme.layout.nodes.get('s3')!;

    expect(s1.width).toBe(long1.width);
    expect(s1.x).toBe(long1.x);
    expect(long1.labelLines!.length).toBeGreaterThanOrEqual(3);
    // Row 2 shares tall height, while Row 1 stays sleek & compact!
    expect(long1.height).toBe(s3.height);
    expect(s1.height).toBe(s2.height);
    expect(long1.height).toBeGreaterThan(s1.height);
  });

  it('routes multi-port fan-out into a titled group cleanly without cutting through the group badge or fusing parallel wires', () => {
    const { layout } = renderMdTopo(`
link dci: 多云 DCI (purple)
link offload: 异构卸载 (orange)

wan: AI WAN & 多云高速 DCI 骨干网\\nAzure ExpressRoute / 300+ Tb/s → Multi-Pb/s 光传输 (purple)
  bottom: p1, p2, p3, p4

azure: Microsoft Azure Fairwater\\nGB200 NVL72 (数十万卡)\\n800G IB / Spectrum-X + MRC (blue)
oci: Oracle OCI Stargate Abilene\\n800MW-1.2GW / 8栋液冷楼\\nGB200 NVL72 + RoCEv2 Zettascale (red)
cw: CoreWeave 弹性 AI 云\\n专用 GPU 集群\\n承接消费级与发布洪峰 (green)
asic: 异构低时延推理层\\nCerebras WSE-3 (15× 极速 Decode)\\nAMD Instinct + Broadcom ASIC (amber)

row: wan
group 多云与异构算力层 (2026 迈向 ~5 GW) (blue):
  row: azure, oci, cw, asic

wan.p1 -[dci]-> azure.top : 区域互联
wan.p2 -[dci]-> oci.top : 跨云 DCI
wan.p3 -[dci]-> cw.top : 弹性溢出
wan.p4 -[offload]-> asic.top : 实时语音 / Agent 卸载
azure.right <-[dci]-> oci.left : AI WAN
`);

    const grp = layout.groups[0];
    expect(grp).toBeDefined();
    // Group title badge bounding box (same geometry as renderer)
    const badgeX1 = grp.x + 12;
    const badgeY1 = grp.y + 9;
    const badgeY2 = grp.y + 31;
    const badgeApproxX2 = grp.x + 12 + 200; // generous check covering title text

    // 1. No edge segment may cut through the group's title badge text!
    for (const edge of layout.edges) {
      for (let i = 0; i < edge.points.length - 1; i++) {
        const a = edge.points[i];
        const b = edge.points[i + 1];
        const minX = Math.min(a.x, b.x);
        const maxX = Math.max(a.x, b.x);
        const minY = Math.min(a.y, b.y);
        const maxY = Math.max(a.y, b.y);
        const hitsBadge =
          maxX > badgeX1 + 2 &&
          minX < badgeApproxX2 - 2 &&
          maxY > badgeY1 + 2 &&
          minY < badgeY2 - 2;
        expect(hitsBadge).toBe(false);
      }
    }

    // 2. Left fan-out pair (p1 -> azure, p2 -> oci) must have distinct parallel horizontal tracks
    //    separated by >= 10px (never fusing together) and staying cleanly above the group border!
    const e1 = layout.edges.find((e) => e.spec.from.port === 'p1')!;
    const e2 = layout.edges.find((e) => e.spec.from.port === 'p2')!;
    const getHorizontalY = (pts: { x: number; y: number }[]) =>
      pts.find((p, i) => i < pts.length - 1 && Math.abs(p.y - pts[i + 1].y) < 0.5)!.y;

    const y1 = getHorizontalY(e1.points);
    const y2 = getHorizontalY(e2.points);
    expect(Math.abs(y1 - y2)).toBeGreaterThanOrEqual(10);
    expect(y1).toBeLessThan(grp.y);
    expect(y2).toBeLessThan(grp.y);
  });

  it('keeps inter-group wires clear of dashed group borders, expands wired compact gaps, and distinguishes amber vs orange', () => {
    const { layout, svg } = renderMdTopo(`
link a_link: 金琥珀 (amber, dashed)
link o_link: 亮橙色 (orange, dashed)
link mgmt: 管理面 (blue)

row:
  group 左侧区 (green, compact):
    row: top_l
    row: sw_l
    row: n1, n2
  col:
    group mid_zone "中间区" (blue):
      row: m1, m2
    row: fw_mid
  group 右侧区 (blue, compact):
    row: top_r
    row: sw_r

top_l.bottom -[mgmt]-> sw_l.top : 入口链路
n1.bottom <-.[o_link].-> n2.bottom : 底层回环
fw_mid.left -[mgmt]-> sw_l.right : 左侧管理
fw_mid.right -[mgmt]-> sw_r.left : 右侧管理
sw_l.top -.[a_link].-> sw_r.top : 跨区摆渡
`);

    const midZone = layout.groups.find((g) => g.id === 'mid_zone')!;
    const leftZone = layout.groups.find((g) => g.title === '左侧区')!;

    // 1. Inter-group vertical Z-bends must stay >= 14px clear of mid_zone's left & right dashed borders
    const leftMgmt = layout.edges.find((e) => e.spec.label === '左侧管理')!;
    const rightMgmt = layout.edges.find((e) => e.spec.label === '右侧管理')!;
    const getVertX = (pts: { x: number; y: number }[]) =>
      pts.find((p, i) => i < pts.length - 1 && Math.abs(p.x - pts[i + 1].x) < 0.5)!.x;

    expect(Math.abs(getVertX(leftMgmt.points) - midZone.x)).toBeGreaterThanOrEqual(14);
    expect(
      Math.abs(getVertX(rightMgmt.points) - (midZone.x + midZone.width))
    ).toBeGreaterThanOrEqual(14);

    // 2. Wired compact rows expand >= 40px so labeled arrows have comfortable breathing room
    const topL = layout.nodes.get('top_l')!;
    const swL = layout.nodes.get('sw_l')!;
    expect(swL.y - (topL.y + topL.height)).toBeGreaterThanOrEqual(40);

    // 3. Bottom-to-bottom U-turn inside a group sits cleanly inside the group's bottom border
    const uturn = layout.edges.find((e) => e.spec.label === '底层回环')!;
    const maxUturnY = Math.max(...uturn.points.map((p) => p.y));
    expect(leftZone.y + leftZone.height - maxUturnY).toBeGreaterThanOrEqual(14);

    // 4. Amber and orange render as distinct colors
    expect(svg).toContain('#d97706');
    expect(svg).toContain('#ea580c');
  });

  it('validates all complete Few-Shot examples in docs/DSL_SPEC.md render cleanly with zero warnings', () => {
    const section4 = dslSpecRaw.split('## 4. 标杆示例')[1];
    expect(section4).toBeDefined();

    const blocks = Array.from(
      section4.matchAll(/```mdtopo\r?\n([\s\S]*?)```/g)
    ).map((m) => m[1]);
    expect(blocks.length).toBeGreaterThanOrEqual(3);

    for (const block of blocks) {
      const { spec, svg, layout } = renderMdTopo(block);
      expect(spec.warnings).toEqual([]);
      expect(svg).toContain('<svg');
      expect(svg).toContain('</svg>');
      expect(layout.edges.length + layout.trunks.length).toBeGreaterThan(0);
    }
  });

  it('keeps stacked grid columns aligned and routes vertical edges straight underneath opaque group title badges', () => {
    const { layout, svg } = renderMdTopo(`
group layer1 "1. 计算层（超长分组标题徽章覆盖首列卡片）" (amber):
  grid: 240
  row: q1, q2, q3

group layer2 "2. 存储层（超长分组标题徽章覆盖首列卡片）" (green):
  grid: 240
  row: v1, v2, v3

q1.bottom -> v1.top
q2.bottom -> v2.top
q3.bottom -> v3.top
v2.right <-.-> v3.left
`);

    // Stacked grids keep exact column alignment even when an unlabeled edge links v2 <-> v3
    expect(layout.nodes.get('q1')!.x).toBe(layout.nodes.get('v1')!.x);
    expect(layout.nodes.get('q2')!.x).toBe(layout.nodes.get('v2')!.x);
    expect(layout.nodes.get('q3')!.x).toBe(layout.nodes.get('v3')!.x);

    // All three vertical links stay dead-straight (2 points) with no awkward U-detour around badges
    for (const src of ['q1', 'q2', 'q3']) {
      const edge = layout.edges.find((e) => e.spec.from.nodeId === src)!;
      expect(edge.points.length).toBe(2);
      expect(edge.points[0].x).toBe(edge.points[1].x);
    }

    // Group title badges render AFTER edges so vertical lines cleanly pass underneath opaque badges
    expect(svg.indexOf('class="mp-group-badges"')).toBeGreaterThan(
      svg.indexOf('class="mp-edges"')
    );
  });

  it('supports invisible `_` port spacers, hides pins+labels under ports:hide, and styles idle ports under ports:show', () => {
    const dsl = `
sw: 交换机 (blue)
  bottom: vol, idle_port
vol: 逻辑卷 (cylinder, green)
  top: in_vol, _

row: sw
row: vol

sw.vol -> vol.in_vol
`;

    // 1. Default ports:show -> `_` spacer reserves slot without rendering pin/label;
    //    connected port (`vol`, `in_vol`) is marked connected; unconnected `idle_port` gets `mp-port-idle`
    const shown = renderMdTopo(dsl, { showPorts: true });
    const volNode = shown.layout.nodes.get('vol')!;
    const swNode = shown.layout.nodes.get('sw')!;

    expect(volNode.explicitPorts.map((p) => p.name)).toEqual(['in_vol']);
    // `in_vol` sits on the left half (25% slot), not centered at 50%
    expect(volNode.ports.get('in_vol')!.x).toBeLessThan(volNode.x + volNode.width * 0.45);
    expect(volNode.ports.get('in_vol')!.isConnected).toBe(true);
    expect(swNode.ports.get('vol')!.isConnected).toBe(true);
    expect(swNode.ports.get('idle_port')!.isConnected).toBe(false);
    expect(shown.svg).toContain('mp-port-idle');
    expect(shown.svg).not.toContain('>_</text>');

    // 2. ports:hide -> BOTH port pins and port labels are completely hidden for uniform clean look
    const hidden = renderMdTopo(dsl, { showPorts: false });
    expect(hidden.svg).not.toContain('mp-port-pin');
    expect(hidden.svg).not.toContain('mp-port-label');
  });

  it('renders multi-line edge labels using \\n as separate centered SVG text lines', () => {
    const { svg } = renderMdTopo(`
row: a, b
a.right <-> b.left : 跨租户隔离\\n网络ACL
`);
    expect(svg).toContain('>跨租户隔离</text>');
    expect(svg).toContain('>网络ACL</text>');
  });
});

describe('playground localStorage workspace storage', () => {
  const createMemoryStorage = (): StorageLike => {
    const store = new Map<string, string>();
    return {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v);
      },
    };
  };

  it('initializes with built-in presets and supports create, rename, duplicate, edit, delete, and restore', () => {
    const mem = createMemoryStorage();
    let ws = loadWorkspace(mem);
    expect(ws.docs.length).toBe(PRESETS.length);
    const firstId = ws.activeId;

    // Create new DSL doc
    ws = createDoc(ws, { name: '测试架构', mode: 'dsl' });
    expect(ws.docs.length).toBe(PRESETS.length + 1);
    expect(getActiveDoc(ws).name).toBe('测试架构');

    // Rename & update content & switch mode
    ws = renameDoc(ws, ws.activeId, '核心架构图');
    ws = updateDocContent(ws, ws.activeId, 'a -> b');
    ws = updateDocMode(ws, ws.activeId, 'markdown');
    saveWorkspace(ws, mem);

    // Reload from localStorage and verify persistence
    const reloaded = loadWorkspace(mem);
    expect(getActiveDoc(reloaded).name).toBe('核心架构图');
    expect(getActiveDoc(reloaded).content).toBe('a -> b');
    expect(getActiveDoc(reloaded).mode).toBe('markdown');

    // Duplicate & delete a built-in preset, then restore missing built-in
    let ws2 = duplicateDoc(reloaded, reloaded.activeId);
    expect(getActiveDoc(ws2).name).toBe('核心架构图 副本');

    ws2 = deleteDoc(ws2, firstId);
    expect(ws2.docs.some((d) => d.id === firstId)).toBe(false);

    const restored = restoreBuiltinDocs(ws2);
    expect(restored.addedCount).toBe(1);
    expect(restored.state.docs.some((d) => d.builtinId === PRESETS[0].id)).toBe(true);

    // Deleting all docs still leaves 1 valid blank document
    let wsEmpty = restored.state;
    while (wsEmpty.docs.length > 1) {
      wsEmpty = deleteDoc(wsEmpty, wsEmpty.docs[0].id);
    }
    wsEmpty = deleteDoc(wsEmpty, wsEmpty.docs[0].id);
    expect(wsEmpty.docs.length).toBe(1);
    expect(getActiveDoc(wsEmpty)).toBeDefined();
  });
});
