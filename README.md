# 实验室分析记录

登记送检样品与检测项目，管理试剂标液与质控核查，生成分析报告与归档记录。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 样品登记 | `sample` | 样品登记 | 样品编号、样品名称、采样点位 |
| 检测项目 | `project` | 检测项目 | 样品编号、检测指标、检测标准 |
| 试剂管理 | `reagent` | 试剂管理 | 试剂名称、批号信息、有效期 |
| 仪器登记 | `instrument` | 仪器登记 | 仪器编号、仪器名称、检定日期 |
| 分析记录 | `analysis` | 分析记录 | 样品编号、检测值、方法编号 |
| 标准曲线 | `curve` | 标准曲线 | 曲线编号、相关系数、截距值 |
| 质控样 | `qc` | 质控样 | 质控编号、标称值、实测值 |
| 空白实验 | `blank` | 空白实验 | 空白编号、检测指标、空白值 |
| 平行样 | `parallel` | 平行样 | 样品编号、平行序号、相对偏差 |
| 结果复核 | `review` | 结果复核 | 分析编号、复核结论、复核人 |
| 检测报告 | `report` | 检测报告 | 报告编号、委托单位、签发日期 |
| 温湿度记 | `room` | 温湿度记 | 房间编号、温度读数、湿度读数 |
| 废液记录 | `waste` | 废液记录 | 废液类别、产生量、处置方式 |
| 器皿清洗 | `clean` | 器皿清洗 | 器皿名称、清洗方式、清洗日期 |
| 标准溶液 | `solution` | 标准溶液 | 溶液名称、配制浓度、配制日期 |
| 记录归档 | `archive` | 记录归档 | 档案编号、归档日期、保存年限 |
| 样品追溯 | `trace` | 样品追溯 | 样品编号、流转节点、当前状态 |
| 分析交接 | `handover` | 分析交接 | 交班人员、接班人员、待检样品 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `lab-analysis-desk:entries` 这一项，或调用 `resetModule(模块)`。

## 仪器检定状态（按仪器编号精确复核）

仪器检定到期检查不再把一台过期仪器名下的**全部**分析连坐：

- 身份一律以「仪器编号 / 登记编号」为准；`EQ-1`、`EQ-2` 即使仪器名称相同（如同为气相色谱仪），
  也按编号分别定位、过滤与领取，绝不按名称合并。
- 同一仪器的多次检定在 `instrument` 中表现为同编号的多个检定期次（`期次编号`、`检定日期`、
  `有效期至`、`检定依据`）；独立实测读数放在 `cal_reading`（或分析行的扩展字段/内嵌读数），
  每笔读数带 `实际使用日期`、独立读数与仪器编号。
- 判定按「实际使用日期之前最近一份检定」及其有效期逐读数给出原合规判断：后补的新检定只影响
  其生效之后的读数，不会盖掉旧期次与历史读数的关联，合规读数也不会被旧警示拦截。
- 工作台入口：侧边栏「仪器检定复核」（路由 `/calibration`），或「仪器登记」页顶部内嵌的
  检定台；「分析记录」页长列表底部有「仪器检定状态」锚点。流程为：到期列表选期次 → 打开待办 →
  提交检查生成同一份受理记录 → 按分析编号领取「只重检第一次读数」或「领取整笔分析重新出具结果」
  → 在重检记录中填写复核结论；领取记录同时镜像到 `review` 结果复核模块。
- 办理进度（查询条件、选中的期次、受理与领取记录）持久化在
  `lab-analysis-desk:calibration-flow:v1`，刷新或按深链重新进入原查询可继续原办理；
  同一期次幂等对应同一次受理，重复打开不会新建受理。
- 领域逻辑与断言见 `src/domain/calibration.ts`、`src/domain/cal-workflow.ts` 与
  `src/domain/calibration.test.ts`；原有 `checkInstrumentCalibration` 保留其检查契约，
  但 `affectedRowIds` 已收窄为精确命中的分析记录。
