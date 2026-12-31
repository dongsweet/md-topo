# md-topo DSL 规范与大模型画图指南（v0.1）

> 本文档是 `md-topo` 语法的**唯一事实来源（Single Source of Truth）**，可直接作为外部大模型（DeepSeek / Qwen / Claude / GPT / 本地模型）的 System Prompt 或 Knowledge 参考文档使用。
>
> **给 AI Agent / 自动化调用者的快速提示**：仅画图或渲染出图时，**不要阅读 `src/core/*.ts` 源码**，直接按本规范编写 DSL 并使用下方一行 CLI 命令渲染为 `.svg` / `.png` 即可。

---

## 0. 快速调用与渲染出图（CLI / Node API）

### 命令行一键渲染（推荐）

`scripts/render.mjs` 直接加载已构建的 `dist-lib/core.mjs`，支持直接输入 `.md`（自动提取 ```` ```mdtopo ```` / ```` ```mdplot ```` 代码块）或纯 `.mdtopo` 文件：

```bash
# 1. 在输入文件同目录生成同名 .svg
node <md-topo仓库路径>/scripts/render.mjs <input.md>

# 2. 同时导出 .svg 和 2x 高清 .png（依赖本机 Chrome/Edge）
node <md-topo仓库路径>/scripts/render.mjs <input.md> -o <out.svg> --png

# 3. 仅导出 PNG（-o 以 .png 结尾自动只生成 PNG）
node <md-topo仓库路径>/scripts/render.mjs <input.md> -o <out.png>

# 4. 仅校验语法与尺寸（不写文件，适合快速自检）
node <md-topo仓库路径>/scripts/render.mjs <input.md> --check
```

常用参数：
- `-o, --out <path>`：输出 `.svg` / `.png` 路径或目录（多图 `.md` 自动加 `-1`、`-2` 后缀；传 `-` 输出 SVG 到 stdout）
- `--png` / `--scale <n>`：额外导出高清 PNG，默认 `--scale 2`（2× Retina）
- `--theme light|dark` / `--ports show|hide`：覆盖围栏参数与 DSL 顶部声明
- `--block <n>`：当 `.md` 含多个 `mdtopo` 代码块时，仅渲染第 `n` 个（从 1 开始）

### Node.js / JS 程序化调用

```js
import { renderMdTopo } from '<md-topo仓库路径>/dist-lib/core.mjs';

const { svg, spec, layout } = renderMdTopo(dslSource, {
  theme: 'light',    // 可选：'light' | 'dark'（默认读取 DSL 的 theme: 或 'light'）
  showPorts: true,   // 可选：true | false（默认读取 DSL 的 ports: 或 true）
});
```

---

## 1. 核心定位与设计哲学

`md-topo` 是一种面向 Markdown 的**无花括号、纯缩进、结构与连线解耦**的拓扑图与流程图声明式语言：
- **零花括号**：严禁使用 `{ }`，层级完全通过 **2 空格缩进** 表达；
- **排版确定性**：通过 `row:`、`col:`、`_` 占位符、`group`、`grid:`、`bus:` 明确描述空间位置，连线不会破坏整体排版；
- **嵌入 Markdown**：在 Markdown 文档中使用 ```` ```mdtopo ```` 代码块（支持可选参数，如 ```` ```mdtopo theme=dark ports=hide ````）。

---

## 2. 完整语法速查

### 2.1 顶层全局指令（可选，写在最顶部）

```mdtopo
title: 图表标题
theme: light                  # light（默认）| dark
ports: hide                   # show（默认）| hide（隐藏所有端口圆点与端口文字，全图简洁统一）
legend: top-left              # auto（定义 link 时默认左上）| top-left | top-right | bottom-left | bottom-right | hide
```

### 2.2 自定义连线类型（`link`）与自动图例

只要定义了至少一条 `link`，引擎就会自动在无碰撞位置生成「连线图例」（除非 `legend: hide`）：

```mdtopo
# 语法：link <类型ID>: <图例显示名> (<颜色>, <线型>)
link mgmt:    平台管理网络 10GE (black)
link biz:     业务网络 10GE (orange)
link pub:     存储Public网络 25GE (green)
link cluster: 存储CLUSTER网络 25GE (red)
link forty:   40/100GE 骨干 (brown, thick)
link mirror:  镜像/安全摆渡 (amber, dashed)
link custom:  自定义专线 (#0ea5e9, dashed)
```

- **内置颜色**：`default`、`black`、`slate`、`gray`、`blue`、`cyan`、`green`、`amber`（金琥珀）、`orange`（亮橙）、`red`、`brown`、`purple`，以及任意 `#rgb` / `#rrggbb` 十六进制色。
- **线型**：`solid`（默认）、`dashed`、`thick`。

### 2.3 节点声明与缩进属性

```mdtopo
# 语法：<节点ID>: <显示名称> (<形状>, <配色>)
# 节点 ID 支持字母、数字、下划线、连字符和中文；名称中用 \n 手动换行
user: 互联网用户 (cloud, blue)
check: 金额 > 5000? (diamond, amber)
db: 主库 MySQL\n高可用集群 (cylinder, green)
start: 提交申请 (pill, blue)

# 仅当单条边需要 2 个及以上独立接点时，用 2 空格缩进声明具名端口
# 可用 `_` 作为隐形端口占位符（只占槽位对齐，不画圆点也不画字，如 `top: in_vol, _`）
core: 核心交换机 (blue)
  top: u1, u2
  bottom: d1, d2, d3, d4
  right: log
  width: 220                  # 可选：像素（160）或汉字宽（6字）
  height: 64                  # 可选：像素
  ports: hide                 # 可选：单独隐藏该节点的端口圆点与端口文字
```

- **形状（shape）**：`rect`（默认矩形）、`pill`（胶囊）、`diamond`（菱形判断）、`cylinder`（圆柱数据库/存储）、`cloud`（云朵）。
- **配色（tone）**：`default`、`blue`、`green`、`amber`、`red`、`purple`、`slate`。
- **端口方向关键字**：`top` / `bottom` / `left` / `right`（简写 `t` / `b` / `l` / `r`）。
- **端口显示规则**：
  - `ports: hide`（推荐汇报/架构展示图）：同时隐藏所有端口圆点与端口文字，全图节点外观 100% 统一；
  - `ports: show`（适合交换机端口规划）：显示端口名与圆点（已连线用蓝圈，未连线的空闲端口自动淡灰虚圈提示）；
  - 端口列表中的 `_`（如 `top: in_vol, _`）为**隐形槽位占位符**，只用于对齐端口位置，任何模式下都不画圆点或文字。

### 2.4 空间布局容器（`row` / `col` / `group` / `grid` / `bus`）

```mdtopo
# 1. 横排与对称占位符 `_`
row: user
row: _, fw, audit             # 左右对称占位，使 fw 严格居中于 user 正下方

# 2. 嵌套行与列（冒号后留空 + 2 空格缩进）
row:
  col: a, b
  col: c, d

# 3. 分组框（支持直接作为连线端点！）
group DMZ 隔离区 (blue):
  row: lb
  row: web1, web2, web3

# 4. 具名分组框 + 等宽卡片网格（适合组件池/设备矩阵，支持 3×3、3+3+2 等任意行列）
group ops_zone "运维管理区" (blue):
  grid: 4字                   # 也支持像素（grid: 90）或自动等宽（grid: auto）
  row: ztna, otp, bastion
  row: vuln, edr, soc
  row: ops_term, monitor, _   # 用 `_` 保持列对齐，不写 `_` 则该行自动居中

# 5. 多平面水平总线带（锁定两排设备之间平行彩色干线的上下顺序）
group 计算集群 (blue):
  row: sw_mgmt, sw_biz, sw_pub
  bus: mgmt, biz, pub
  row: stor, calc, db, ctrl

# 6. 紧凑分组（无连线行列间距 16px，有连线行列自动撑开至 36~46px）
group 边界接入 (green, compact):
  row: fw
  row: sw
```

### 2.5 连线与共享干线并线

- **端点写法**：
  - `nodeId`（自动选边）
  - `nodeId.top` / `nodeId.bottom` / `nodeId.left` / `nodeId.right`（四边内置锚点，也可简写 `.t/.b/.l/.r`）
  - `nodeId.portName`（显式声明的具名端口）
  - `groupId.bottom`（或无空格分组标题 `运维管理区.bottom`，直接连到分组框边框！）

- **基础连线运算符**：

| 运算符 | 样式 | 箭头 |
| :--- | :--- | :--- |
| `->` 或 `-->` | 实线 | 终点箭头 |
| `<->` | 实线 | 双向箭头 |
| `--` | 实线 | 无箭头 |
| `==>` / `<==>` / `===` | 粗线 | 终点 / 双向 / 无箭头 |
| `-.->` / `<-.->` / `-.-` | 虚线 | 终点 / 双向 / 无箭头 |

- **带线型的连线运算符**（方括号内填 `link` 定义的 ID；`--[id]--` / `-[id]->` 会自动继承 `link` 的粗细与虚实）：
  - `-[id]->`、`--[id]-->`、`--[id]--`、`<-` + `[id]` + `->`（`<-[id]->`）
  - `==[id]==>`、`==[id]==`、`<==[id]==>`
  - `-.[id].->`、`<-.[id].-`、`<-.[id].->`、`-.[id].-`
  - 末尾加 `: 标签文本` 添加连线说明（同样支持 `\n` 手动换行，如 `: 跨租户隔离\n网络ACL`）。

- **一对多 / 多对多共享干线（括号并线）**：
  - **不加括号** `a, b, c -> d`：拆成 3 条各自独立路由的边；
  - **加括号** `sw_biz --[biz]-- (sec, calc, db, ctrl)` 或 `(web1, web2, web3) -> db.top`：合并为 **1 条共享水平/垂直干线 + 垂直支线（带 T 型交点圆点）**；多条干线在走廊中自动 14px 等距平行排开，非连通交叉自动切透明立交断口。

- **注释**：支持 `# 注释` 和 `// 注释`。

---

## 3. 大模型画图最佳实践（生成高质量拓扑必读）

1. **先声明节点与 `link`，再写布局（`row` / `col` / `group`），最后统一写连线**——三段式结构最清晰、最不易漏节点。
2. **单边只有 1 根连线时，不要声明具名端口**：直接用 `.top / .bottom / .left / .right`；**仅当同一条边需要 2 个以上固定位接点**（如交换机底边 `d1, d2, d3, d4`）时再声明具名端口。需要靠左/靠右错位对齐时用 `_` 占位（如 `top: in_vol, _`），不要起 `_p` 之类的假端口名；若想出干净汇报图（不展示端口圆点和文字），直接在顶部加 `ports: hide`。
3. **多平面网络（管理/业务/存储/IPMI）优先用 `bus:` + `(...)` 共享干线**：不要手写几十条一对一散线，否则会交叉混乱；每平面一行 `sw --[plane]-- (n1, n2, ...)` 即可自动画出工整的彩色平行母线排。
4. **纯展示组件池/能力矩阵用 `grid:`，整块对外连线直接连分组框**：如 `group ops "运维池" (blue):` + `grid: 4字` + `ops.bottom -> gw.top`，不要硬连到池内某个节点，也不要给节点挨个写 `width`。
5. **对称拓扑保持左右镜像**：如果中间有对称枢纽节点（如跨区网闸 `gap`）连向左右两区，建议都从枢纽侧出发写连线（如 `gap.left <-.[iso].- left_sw` 与 `gap.right -.[iso].-> right_sw`），可保证左右走线严格镜像对称。
6. **节点文字较长时善用 `\n` 分行**：标题 + 副标题用两行（如 `互联网防火墙\n边界防护/默认Deny`）比拉成超长单行更美观。

### 严禁出现的反模式（Anti-Patterns）

- **禁止**写任何花括号 `{ }`；
- **禁止**使用 Mermaid 语法（`graph TD`、`flowchart LR`、`subgraph ... end`、`A[节点名]`、`A -->|文字| B`）；
- **禁止**在连线标签之外的节点 ID 中使用冒号 `:`、空格或括号；
- **禁止**省略复杂架构图的 `row:` / `group:` 布局块而完全依赖自动排版。

---

## 4. 标杆示例（Few-Shot）

### 示例 1：业务审批流程图（分支对称 + 右侧回流）

```mdtopo
title: 费用报销审批流程

start: 提交报销申请 (pill, blue)
check: 金额 > 5000? (diamond, amber)
mgr: 部门经理审批
vp: 财务总监复审
ok: 是否通过? (diamond, amber)
reject: 驳回修改 (red)
pay: 财务打款 (green)
end: 流程结束 (pill, slate)

row: start
row: check
row: mgr, vp
row: _, ok, reject
row: pay
row: end

start -> check
check.left -> mgr.top : 否
check.right -> vp.top : 是
(mgr.bottom, vp.bottom) -> ok.top
ok.bottom -> pay.top : 通过
ok.right -> reject.left : 不通过
reject.top -.-> start.right : 重新提交
pay -> end
```

### 示例 2：多平面数据中心总线拓扑（`link` + `bus` + 共享干线）

```mdtopo
title: 计算与存储多平面网络拓扑
legend: top-left
ports: hide

link forty:   40GE 上联 (brown, thick)
link mgmt:    管理网络 10GE (black)
link biz:     业务网络 10GE (orange)
link pub:     存储Public 25GE (green)
link cluster: 存储Cluster 25GE (red)

core: 核心交换机 (blue)
  bottom: d1, d2, d3, d4
sw_cls: 存储Cluster交换
sw_pub: 存储Public交换
sw_biz: 业务交换机
sw_mgmt: 管理交换机

stor: 存储节点 (cylinder, green)
calc: 计算节点
db: 数据库 (cylinder, blue)
ctrl: 控制节点

group 核心计算集群 (blue):
  row: core
  row: sw_cls, sw_pub, sw_biz, sw_mgmt
  bus: mgmt, biz, pub, cluster
  row: stor, calc, db, ctrl

core.d1 ==[forty]==> sw_cls.top
core.d2 ==[forty]==> sw_pub.top
core.d3 ==[forty]==> sw_biz.top
core.d4 -[mgmt]-> sw_mgmt.top

sw_mgmt --[mgmt]-- (stor, calc, db, ctrl)
sw_biz  --[biz]--  (calc, db, ctrl)
sw_pub  --[pub]--  (stor, calc, db)
sw_cls  --[cluster]-- stor
```

### 示例 3：安全运维池（`grid:` 等宽网格 + 分组框直连）

```mdtopo
title: 零信任运维接入架构
legend: top-right

link ssl: 国密SSL (purple, thick)
link mgmt: 管控通道 (blue)

user: 运维人员 (pill, slate)
ztna: 零信任网关 (purple)
ops_fw: 运维防火墙 (amber)

ztna_c: 零信任综合网关
otp: OTP Server
bastion: 堡垒机
vuln: 漏洞扫描
edr: EDR终端防护
soc: 态势感知系统
mon: 监控服务器
audit: 日志审计

row: user, ztna
group ops_pool "运维管理区" (blue):
  grid: 4字
  row: ztna_c, otp, bastion
  row: vuln, edr, soc
  row: mon, audit, _
row: ops_fw

user.right ==[ssl]==> ztna.left : 国密认证
ztna.bottom -[mgmt]-> ops_pool.top
ops_pool.bottom -[mgmt]-> ops_fw.top : 单向受控放行
```
