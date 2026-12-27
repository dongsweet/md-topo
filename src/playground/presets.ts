export interface Preset {
  id: string;
  name: string;
  mode: 'dsl' | 'markdown';
  content: string;
}

export const PRESETS: Preset[] = [
  {
    id: 'network',
    name: '企业网络拓扑',
    mode: 'dsl',
    content: `# 企业网络拓扑示例：分层横排 + 区域框 + 单边多端口
title: 企业核心网络拓扑

user: 互联网用户 (cloud, blue)
fw: 边界防火墙 (amber)
  top: wan
  bottom: dmz_out, lan_out
  right: log
audit: 审计日志 (slate)

lb: 负载均衡 Nginx (blue)
  bottom: p1, p2, p3

web1: Web-01
web2: Web-02
web3: Web-03

db_m: 主库 MySQL (cylinder, green)
db_s: 从库 MySQL (cylinder, green)

# 空间排版（用 "_" 左占位让防火墙居中对齐）
row: user
row: _, fw, audit

group DMZ 隔离区 (blue):
  row: lb
  row: web1, web2, web3

group 核心内网区 (green):
  row: db_m, db_s

# 精确到端口的连接
user -> fw.wan : HTTPS 443
fw.log -.-> audit.left : Syslog
fw.dmz_out ==> lb.top
lb.p1 -> web1.top
lb.p2 -> web2.top
lb.p3 -> web3.top
web1, web2, web3 -> db_m.top
db_m.right -.-> db_s.left : 主从同步
`,
  },
  {
    id: 'flowchart',
    name: '业务审批流程',
    mode: 'dsl',
    content: `# 业务流程图示例：对称分支 + 右侧回流不破坏主干排版
title: 费用报销审批流程

start: 提交报销申请 (pill, blue)
auto: 规则自动校验
check: 金额 > 5000? (diamond, amber)
mgr: 部门经理审批
vp: 财务总监复审
ok: 是否通过? (diamond, amber)
reject: 驳回修改 (red)
pay: 财务打款 (green)
end: 流程结束 (pill, slate)

# 主干竖排，关键分支横排对齐
row: start
row: auto
row: check
row: mgr, vp
row: _, ok, reject
row: pay
row: end

# 精确控制出入口方向，回流线自动从右侧绕回
start -> auto
auto -> check
check.left -> mgr.top : 否
check.right -> vp.top : 是
mgr.bottom, vp.bottom -> ok.top
ok.bottom -> pay.top : 通过
ok.right -> reject.left : 不通过
reject.top -.-> start.right : 重新提交
pay -> end
`,
  },
  {
    id: 'switch',
    name: '多端口交换机互联',
    mode: 'dsl',
    content: `# 展示单边多端口 + 双上联冗余链路
title: 机房核心交换机端口规划

isp1: 电信专线 (cloud, blue)
isp2: 联通专线 (cloud, purple)

core: 核心交换机 Core-SW (blue)
  top: up1, up2
  bottom: eth0, eth1, eth2, eth3
  right: mgmt

nms: 网管平台 (slate)

app1: 计算节点-1
app2: 计算节点-2
app3: 计算节点-3
stor: 分布式存储 (cylinder, green)

row: isp1, isp2
row: _, core, nms

group 业务机柜 Rack-A (slate):
  row: app1, app2, app3, stor

isp1.bottom ==> core.up1 : 10G
isp2.bottom ==> core.up2 : 10G
core.mgmt -.-> nms.left : SNMP
core.eth0 -> app1.top
core.eth1 -> app2.top
core.eth2 -> app3.top
core.eth3 ==> stor.top : 25G
`,
  },
  {
    id: 'fuzhou-cloud',
    name: '政务云拓扑（多平面并线版）',
    mode: 'dsl',
    content: `# 《抚州政务云（曙光）平台网络拓扑图》—— 多平面彩色总线 + 平行轨道实战
title: 抚州政务云（曙光）平台网络拓扑
legend: top-left

# === 网络平面与带宽线型定义（自动生成左上角图例） ===
link forty_g: 40/100GE 骨干 (brown, thick)
link ten_g:   10GE 互联 (amber)
link mirror:  镜像/隧道 (amber, dashed)
link mgmt:    平台管理网络 10GE (black)
link biz:     业务网络 10GE (orange)
link pub:     存储Public网络 25GE (green)
link cluster: 存储CLUSTER网络 25GE (red)
link smgmt:   存储管理网络 10GE (blue)
link ipmi:    IPMI网络 GE (cyan)

# --- 政务外网区节点 ---
gov_net: 政务外网 (cloud, blue)
  bottom: l1, l2
fw_gov1: 山石防火墙 (amber)
fw_gov2: 天融信防火墙 (amber)
vpn_gov: VPN (slate)
core_gov: 政务核心交换 (blue)
  top: u1, u2
  bottom: d1, d2, d3, d4
audit_gov: 网络审计 (slate)

sw_cls1: 存储Cluster交换
sw_pub1: 存储Public交换
sw_biz1: 业务交换机
sw_sm1: 存储管理交换
sw_mgmt1: 平台管理交换
sw_ipmi1: 带外管理交换

sec_gov: 安全资源池 (slate)
stor_gov: 存储节点 (cylinder, green)
calc_gov: 计算节点
db_gov: 数据库 (cylinder, blue)
bak_gov: 备份节点
ctrl_gov: 控制节点

# --- 跨区监测与运维管理区 ---
gap: 跨区网闸 (red)
sensor: 态势感知 (amber)
flow: 流量传感器 / MAIPU流控 (amber)

ztna: 零信任综合网关
otp: OTP Server
bastion: 堡垒机
vuln: 漏洞扫描
edr: EDR终端防护
soc: 态势感知系统
ops_term: 运维终端
monitor: 监控服务器
log_audit: 日志审计

ops_acc: 运维管理区接入 (slate)
ops_fw_mid: 运维管理区防火墙 (amber)
sdwan_fz: 国密SD-WAN网关 (purple)

# --- 互联网区节点 ---
inet: 互联网 (cloud, green)
fw_inet: 山石防火墙(HA) (amber)
waf: WAF(HA) (red)
audit_inet: 网络审计 (slate)
core_inet: 互联网核心交换 (green)
  bottom: d1, d2, d3, d4

sw_ipmi2: 带外管理交换
sw_mgmt2: 平台管理交换
sw_sm2: 存储管理交换
sw_biz2: 业务交换机
sw_pub2: 存储Public交换
sw_cls2: 存储Cluster交换

ctrl_inet: 控制节点
bak_inet: 备份节点
calc_inet: 计算节点
stor_inet: 存储节点 (cylinder, green)
sec_inet: 安全资源池 (slate)

# --- 统一运维中心 ---
ops_out: 出口交换机(万兆) (purple)
ops_fw: 运维防火墙 (amber)
sdwan_hq: SD-WAN总部 (purple)
ops_biz: 业务交换机(万兆)
ops_ctrl: 控制节点(3台)
ops_calc: 计算节点(4台)
ops_xstor: Xstor存储(3台) (cylinder, green)

# === 宏观空间布局：左政务外网 + 中跨区运维 + 右互联网，下接统一运维中心 ===
row:
  group 政务外网区 (blue):
    row: gov_net
    row: fw_gov1, fw_gov2
    row: vpn_gov, core_gov, audit_gov
    row: sw_cls1, sw_pub1, sw_biz1, sw_sm1, sw_mgmt1, sw_ipmi1
    bus: mgmt, biz, pub, cluster, smgmt, ipmi
    row: sec_gov, stor_gov, calc_gov, db_gov, bak_gov, ctrl_gov

  col:
    group 跨区监测区 (amber):
      row: gap
      row: sensor
      row: flow

    group ops_zone "运维管理区" (blue):
      grid: 4字
      row: ztna, otp, bastion
      row: vuln, edr, soc
      row: ops_term, monitor, log_audit

    row: ops_acc
    row: ops_fw_mid
    row: sdwan_fz

  group 互联网区 (green):
    row: inet
    row: fw_inet
    row: waf
    row: audit_inet, core_inet
    row: sw_ipmi2, sw_mgmt2, sw_sm2, sw_biz2, sw_pub2, sw_cls2
    bus: mgmt, biz, pub, cluster, smgmt, ipmi
    row: ctrl_inet, bak_inet, calc_inet, stor_inet, sec_inet

group 统一运维中心 (purple):
  row: ops_out
  row: ops_fw, sdwan_hq
  row: ops_biz
  row: ops_ctrl, ops_calc, ops_xstor

# === 上层骨干链路 ===
gov_net.l1 ==[ten_g]==> fw_gov1.top
gov_net.l2 ==[ten_g]==> fw_gov2.top
fw_gov1.bottom -[ten_g]-> core_gov.u1
fw_gov2.bottom -[ten_g]-> core_gov.u2
vpn_gov.right --[ten_g]-- core_gov.left
core_gov.right -.[mirror].-> audit_gov.left : 镜像
core_gov.d1 ==[forty_g]==> sw_cls1.top
core_gov.d2 ==[forty_g]==> sw_pub1.top
core_gov.d3 ==[forty_g]==> sw_biz1.top
core_gov.d4 -[ten_g]-> sw_mgmt1.top

inet.bottom ==[ten_g]==> fw_inet.top
fw_inet.bottom ==[ten_g]==> waf.top
waf.bottom ==[ten_g]==> core_inet.top
core_inet.left -.[mirror].-> audit_inet.right : 镜像
core_inet.d1 -[ten_g]-> sw_mgmt2.top
core_inet.d2 ==[forty_g]==> sw_biz2.top
core_inet.d3 ==[forty_g]==> sw_pub2.top
core_inet.d4 ==[forty_g]==> sw_cls2.top

# === 政务外网区：6 条彩色平面平行总线并线 ===
sw_mgmt1 --[mgmt]--    (stor_gov, calc_gov, db_gov, bak_gov, ctrl_gov)
sw_biz1  --[biz]--     (sec_gov, calc_gov, db_gov, ctrl_gov)
sw_pub1  --[pub]--     (stor_gov, calc_gov, db_gov, bak_gov, ctrl_gov)
sw_cls1  --[cluster]-- stor_gov
sw_sm1   --[smgmt]--   (stor_gov, bak_gov)
sw_ipmi1 --[ipmi]--    (sec_gov, stor_gov, calc_gov, db_gov, bak_gov, ctrl_gov)

# === 互联网区：复用同一套 link 线型，天然隔离 ===
sw_mgmt2 --[mgmt]--    (ctrl_inet, bak_inet, calc_inet, stor_inet)
sw_biz2  --[biz]--     (ctrl_inet, calc_inet, sec_inet)
sw_pub2  --[pub]--     (ctrl_inet, bak_inet, calc_inet, stor_inet)
sw_cls2  --[cluster]-- stor_inet
sw_sm2   --[smgmt]--   (bak_inet, stor_inet)
sw_ipmi2 --[ipmi]--    (ctrl_inet, bak_inet, calc_inet, stor_inet, sec_inet)

# === 跨区监测（与下方运维管理区独立断开） ===
core_gov.top -.[mirror].-> gap.left : 跨区交换
gap.right -.[mirror].-> core_inet.top
gap.bottom -[ten_g]-> sensor.top
sensor.bottom -[ten_g]-> flow.top

# === 运维管理区（分组框底边直接引线接入） ===
ops_zone.bottom -[ten_g]-> ops_acc.top
ops_acc.bottom -[ten_g]-> ops_fw_mid.top
ops_fw_mid.bottom -[ten_g]-> sdwan_fz.top

# === SD-WAN 国密隧道接入统一运维中心 ===
sdwan_fz.bottom -.[mirror].-> ops_out.top : SD-WAN国密隧道
ops_out.bottom -[ten_g]-> sdwan_hq.top
sdwan_hq.left -[ten_g]-> ops_fw.right
ops_fw.bottom -[ten_g]-> ops_biz.top
ops_biz.bottom -[biz]-> (ops_ctrl, ops_calc, ops_xstor)
`,
  },
  {
    id: 'markdown',
    name: 'Markdown 混合文档',
    mode: 'markdown',
    content: `# 系统上线架构说明

本文档演示如何在标准 Markdown 中直接通过 \`mdtopo\` 代码块嵌入可精准排版的架构图与流程图。

## 1. 服务部署拓扑

- **强制横排**：通过 \`row: api1, api2, api3\` 确保多实例严格水平对齐。
- **多端口**：网关底边直接声明 \`p1, p2, p3\` 三个连接点。

\`\`\`mdtopo
gw: API 网关 (blue)
  bottom: p1, p2, p3
api1: 订单服务
api2: 库存服务
api3: 支付服务
redis: Redis 缓存 (cylinder, red)

row: gw
group 微服务集群 (blue):
  row: api1, api2, api3
row: redis

gw.p1 -> api1.top
gw.p2 -> api2.top
gw.p3 -> api3.top
api1, api2, api3 -> redis
\`\`\`

## 2. 发布流水线

> 即使加上失败回滚的虚线箭头，主流程的横向结构依然保持纹丝不动。

\`\`\`mdtopo
build: 构建镜像 (pill, blue)
test: 自动化测试
pass: 测试通过? (diamond, amber)
prod: 生产发布 (green)
fix: 修复代码 (red)

row: build, test, pass, prod
row: _, _, fix, _

build -> test
test -> pass
pass.right -> prod.left : 是
pass.bottom -> fix.top : 否
fix.left -.-> build.bottom : 重新构建
\`\`\`
`,
  },
];
