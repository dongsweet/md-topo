import { describe, expect, it } from 'vitest';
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
      expect(layout.edges.length).toBeGreaterThan(0);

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
  });
});
