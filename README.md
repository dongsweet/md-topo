# md-topo

面向 Markdown 的**精准排版拓扑图与流程图引擎**（纯 TypeScript，零运行时依赖）。

为了解决 Mermaid 等传统文本画图工具「排版不可控、加一条线就全图乱跳、难以表达横排对齐与单边多连接点」的痛点，`md-topo` 采用 **无花括号、纯缩进、结构与连线解耦** 的声明式语法，让你用接近 Markdown 的写法，稳定画出清晰美观的网络拓扑图和业务流程图。

---

## 核心特性（v0.1）

- **零花括号 · Markdown 风格缩进语法**：告别 `{ }` 和难记的括号组合，只需 `id: 名称 (形状)` + 缩进即可定义节点、端口和分组。
- **确定性空间排版与通用卡片网格**：通过 `row:`、`col:`、`_` 对称占位符、`group` 和 `grid: 4字`（或像素/`auto`）精确控制横排对齐、等宽网格、多行语义折行与自适应高度，连线再复杂也不会破坏主图布局。
- **单边多连接点 & 分组框连线**：支持在节点的 `top / bottom / left / right` 任意边按顺序声明多个具名端口（如交换机底边 `eth0, eth1, eth2, eth3`），也支持直接将连线挂接到 `group` 分组框边界。
- **自定义彩色线型与自动避障图例**：通过 `link` 定义带宽/网络平面配色与线型，用 `--[type]--` / `-[type]->` 引用，自动在无碰撞位置生成 `legend` 图例框。
- **多平面平行总线 & 智能正交避障布线**：支持 `(...)` 共享干线并线、`bus:` 轨道排序、相邻走廊直连折线等距嵌套分道、异线支线防共线排斥与纯几何透明立交断口；底层内置正交通道网格 + A\* 避障路由器，输出平滑圆角矢量 SVG。
- **Markdown 无缝扩展**：内置 `markdown-it` 插件（支持 ```` ```mdtopo ```` 代码块，兼容 ```` ```mdplot ````），自带本地实时预览 Playground（含本地源码管理、可拖拽分隔与纯预览模式、浅/深色主题、端口标记开关、SVG 与 2× PNG 导出及 GFM Markdown 混合预览）。

---

## 快速示例

````markdown
```mdtopo
title: 企业核心网络拓扑

user: 互联网用户 (cloud, blue)
fw: 边界防火墙 (amber)
  top: wan
  bottom: dmz_out, lan_out
  right: log
audit: 审计日志 (slate)

lb: 负载均衡 Nginx (blue)
  bottom: p1, p2, p3

db_m: 主库 MySQL (cylinder, green)
db_s: 从库 MySQL (cylinder, green)

row: user
row: _, fw, audit

group DMZ 隔离区 (blue):
  row: lb
  row: web1, web2, web3

group 核心内网区 (green):
  row: db_m, db_s

user -> fw.wan : HTTPS 443
fw.log -.-> audit.left : Syslog
fw.dmz_out ==> lb.top
lb.p1 -> web1.top
lb.p2 -> web2.top
lb.p3 -> web3.top
web1, web2, web3 -> db_m.top
db_m.right -.-> db_s.left : 主从同步
```
````

### 进阶示例：多平面并行总线、自动图例与等宽组件网格

````markdown
```mdtopo
title: 数据中心多平面网络与运维池
legend: top-left

link mgmt: 平台管理网 10GE (black)
link biz:  业务网 10GE (orange)
link pub:  存储Public 25GE (green)

group 计算集群 (blue):
  row: sw_mgmt, sw_biz, sw_pub
  bus: mgmt, biz, pub
  row: stor, calc, db, ctrl

group ops_zone "运维管理区" (blue):
  grid: 4字
  row: ztna, otp, bastion
  row: vuln, edr, soc
  row: ops_term, monitor, _

row: ops_acc

# 共享干线并线（自动按 bus 轨序等距平行、异线支线防重合、交叉透明断口）
sw_mgmt --[mgmt]-- (stor, calc, db, ctrl)
sw_biz  --[biz]--  (calc, db, ctrl)
sw_pub  --[pub]--  (stor, calc, db)

# 分组框底边直接引线接入
ops_zone.bottom -[biz]-> ops_acc.top
```
````

---

## 命令行一键渲染 & API 调用

无需启动浏览器或自行编译 TypeScript，仓库内置了开箱即用的 CLI 脚本 `scripts/render.mjs`（基于预构建的 `dist-lib/core.mjs`）：

```bash
# 渲染 .md（自动提取 ```mdtopo 代码块）或 .mdtopo 为同名 .svg
npm run render -- path/to/diagram.md

# 指定输出路径并同时导出 2x 高清 PNG（自动调用本机 Chrome / Edge）
node scripts/render.mjs path/to/diagram.md -o out.svg --png

# 仅导出 PNG，并覆盖主题/端口可见性
node scripts/render.mjs path/to/diagram.md -o out.png --theme dark --ports hide

# 仅校验语法与画布尺寸（不落盘）
node scripts/render.mjs path/to/diagram.md --check
```

Node.js / ESM 程序化调用：

```js
import { renderMdTopo } from 'md-topo'; // 或 './dist-lib/core.mjs'

const { svg } = renderMdTopo(source, {
  theme: 'light',   // 'light' | 'dark'
  showPorts: true,  // true | false
});
```

Markdown 集成（`markdown-it` 插件）：

```js
import MarkdownIt from 'markdown-it';
import { mdTopoMarkdownItPlugin } from 'md-topo/markdown'; // 或 './dist-lib/markdown.mjs'

const md = new MarkdownIt().use(mdTopoMarkdownItPlugin);
const html = md.render(markdownText);
```

完整 DSL 语法规范与 AI 画图提示词请见 [docs/DSL_SPEC.md](./docs/DSL_SPEC.md)。

---

## 本地运行与开发

```bash
# 安装依赖
npm install

# 启动实时预览 Playground（默认 http://localhost:5173）
npm run dev

# 命令行渲染（支持 .md / .mdtopo -> .svg / .png）
npm run render -- <input.md> --png

# 运行单元测试
npm test

# TypeScript 类型检查 + Playground 与库产物全量构建
npm run build
```

---

## 项目结构

```text
src/
├── core/
│   ├── types.ts        # AST、图模型与布局结果类型定义
│   ├── parser.ts       # 无花括号缩进语法解析器
│   ├── layout.ts       # 嵌套容器排版与多端口几何计算
│   ├── router.ts       # 正交通道网格与 A* 避障布线器
│   ├── renderer.ts     # 现代风格 SVG 矢量渲染器（浅/深色主题）
│   └── index.ts        # 公共导出 API (renderMdTopo / parseDiagram / ...)
├── markdown/
│   └── plugin.ts       # markdown-it 插件与 Markdown 混合渲染器
└── playground/         # 交互式浏览器实时编辑器与预设示例
scripts/
└── render.mjs          # 零依赖 CLI 渲染器（.md / .mdtopo -> .svg / .png）
docs/
└── DSL_SPEC.md         # 权威 DSL 语法规范与 AI 画图指南
tests/
├── core.test.ts        # 解析、排版、布线与 Markdown 集成测试
└── cli.test.mjs        # CLI 参数解析、代码块提取与端到端渲染测试
```

---

## 路线图（规划中）

- [x] **水平/垂直共享干线与多平面网络总线（`bus` & `(...)`）**：支持数据中心/政务云多平面彩色总线（管理网、业务网、存储 Public/Cluster、IPMI）、透明立交断口与走廊折线等距分道
- [x] **自定义连线类型与自动避障图例（`link` & `legend`）**：按带宽/网络平面配色并自动生成图例框
- [x] **分组框连线与通用卡片网格（`group id` & `grid`）**：支持分组框边框直连、按字数/像素统一卡片宽度与多行语义折行
- [ ] **双链路并行 & HA 标记**：高可用冗余双线自动错开排布
- [ ] **同排分组等高对齐 & 专业网络设备矢量图标**
- [ ] **VS Code / Obsidian Markdown 预览插件**

---

## License

[MIT](./LICENSE)
