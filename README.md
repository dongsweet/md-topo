# md-topo

面向 Markdown 的**精准排版拓扑图与流程图引擎**（纯 TypeScript，零运行时依赖）。

为了解决 Mermaid 等传统文本画图工具「排版不可控、加一条线就全图乱跳、难以表达横排对齐与单边多连接点」的痛点，`md-topo` 采用 **无花括号、纯缩进、结构与连线解耦** 的声明式语法，让你用接近 Markdown 的写法，稳定画出清晰美观的网络拓扑图和业务流程图。

---

## 核心特性（v0.1）

- **零花括号 · Markdown 风格缩进语法**：告别 `{ }` 和难记的括号组合，只需 `id: 名称 (形状)` + 缩进即可定义节点、端口和分组。
- **确定性空间排版**：通过 `row:`、`col:`、`_` 对称占位符和 `group 标题:` 精确控制横排对齐、居中主轴与嵌套安全区，连线再复杂也不会破坏主图布局。
- **单边多连接点（Multi-Port）**：支持在节点的 `top / bottom / left / right` 任意边按顺序声明多个具名端口（如交换机底边 `eth0, eth1, eth2, eth3`），精确到端口连线。
- **智能正交避障布线**：内置正交通道网格 + A\* 避障路由器，自动绕开节点和分组标题徽章，带转弯与交叉避让，输出平滑圆角矢量 SVG。
- **Markdown 无缝扩展**：内置 `markdown-it` 插件（支持 ```` ```mdtopo ```` 代码块，兼容 ```` ```mdplot ````），自带本地实时预览 Playground（含浅/深色主题、端口标签开关、SVG 导出及 Markdown 混合预览）。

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

---

## 本地运行与开发

```bash
# 安装依赖
npm install

# 启动实时预览 Playground（默认 http://localhost:5173）
npm run dev

# 运行单元测试
npm test

# TypeScript 类型检查 + 生产构建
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
tests/
└── core.test.ts        # 解析、排版、布线与 Markdown 集成测试
```

---

## 路线图（规划中）

- [ ] **水平网络总线（`bus`）**：支持数据中心/政务云多平面彩色总线（管理网、业务网、存储 Public/Cluster、IPMI）
- [ ] **自定义连线类型与自动图例（`link` & `legend`）**：按带宽/网络平面配色并自动生成图例框
- [ ] **双链路并行 & HA 标记**：高可用冗余双线自动错开排布
- [ ] **同排分组等高对齐 & 专业网络设备矢量图标**
- [ ] **VS Code / Obsidian Markdown 预览插件**

---

## License

[MIT](./LICENSE)
