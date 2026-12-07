# ccweb 文档索引

> 面向对象：开发者与 AI Coding 工具（协作规则与仓库地图优先读 [../AGENTS.md](../AGENTS.md) 与 [../README.md](../README.md)；`docs/audit/`、`docs/ux-v3/`、`docs/screenshots/` 与 `docs/BACKLOG.md` 为历史审计/截图证据，非排查视觉或历史验收问题无需读取）。

## 权威文档入口

| 文档 | 职责 |
| :--- | :--- |
| [../AGENTS.md](../AGENTS.md) | 仓库协作规范、真实包版本/命令行入口与 root 文件白名单约定 |
| [../README.md](../README.md) | 产品简介、功能矩阵、`npx ccweb-console` 快速开始与截图展示 |
| [../SPEC.md](../SPEC.md) | 产品定义、技术架构、WebSocket 协议与各阶段总体规格 |
| [UX_V3_EXECUTION_SPEC.md](UX_V3_EXECUTION_SPEC.md) | UX V3 主线执行 Spec 与验收追踪（覆盖早期“全终端替代”定位） |
| [NATIVE_CAPABILITY_MATRIX.md](NATIVE_CAPABILITY_MATRIX.md) | Claude Code 原生能力覆盖矩阵与已知边界 |
| [PRODUCT_AUDIT.md](PRODUCT_AUDIT.md) | 产品与 Harness 诊断及 V3 独立复核总述 |
| [EXECUTION_HANDOFF.md](EXECUTION_HANDOFF.md) | V2 阶段交接历史背景（V3 执行入口已移交 `UX_V3_EXECUTION_SPEC.md`） |

## 证据与历史归档目录

- **`docs/audit/`**：`2026-10-30` / `2026-10-31` 审计截图与 JSON 报告（含 `apps/server/scripts/capture-runtime.mjs` 等脚本输出目录）。
- **`docs/ux-v3/`**：V3 交互预览 HTML、设计参考图与 `independent-audit/` 复核截图数据。
- **`docs/screenshots/`**：`README.md` 展示截图与原生界面截图。
- **`docs/BACKLOG.md`** 与 **`../implementation_plan.md`**：早期 V2 Backlog 与 Phase 1–3 已完成计划（根目录保留以维持 `PlanPanel` / E2E 白名单契约）。
