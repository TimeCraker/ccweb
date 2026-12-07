# AGENTS.md — ccweb 仓库协作规范

> 本文件为 `ccweb` 仓库权威协作入口；完整功能与使用说明见 [README.md](README.md)，设计/验收与证据目录导航见 [docs/README.md](docs/README.md)。

## 1. 技术栈与仓库结构（以 manifest 为准）

- **Monorepo**：pnpm workspaces（`apps/server` + `apps/web`）。
- **前端（`apps/web`）**：React 18.3 + Vite 6 + Tailwind CSS v4 + Zustand 5 + `@xterm/xterm`（原生终端仅保留在「设置 → 关于与更新 → 开发者功能」排障入口）。
- **后端（`apps/server`，包名 `ccweb-console@0.2.0`）**：Node 20+ + Hono 4 + `ws` + `node-pty` + `@anthropic-ai/claude-agent-sdk`（当前锁定 `0.3.322`）；发布后通过 `npx ccweb-console` 启动，包内同时暴露 `ccweb` / `ccweb-console` 命令入口。
- **根目录白名单约定（勿移走）**：`implementation_plan.md` 与 `SPEC.md` 位于仓库根目录是因为 `PlanPanel` 与 `apps/server/src/config-api.ts`（`/workspaces/write-plan`）及 `apps/web/e2e/basic.spec.ts` 白名单契约直接依赖它们。

## 2. 文档优先级与归档免读

- **当前主线**：需求与产品边界见 [SPEC.md](SPEC.md) 与 [docs/UX_V3_EXECUTION_SPEC.md](docs/UX_V3_EXECUTION_SPEC.md)；能力覆盖边界见 [docs/NATIVE_CAPABILITY_MATRIX.md](docs/NATIVE_CAPABILITY_MATRIX.md)；最新独立复核见 [docs/PRODUCT_AUDIT.md](docs/PRODUCT_AUDIT.md)。
- **历史/证据目录（默认无需读取）**：`docs/audit/`（历史审计截图/JSON 及脚本输出目标）、`docs/ux-v3/`（视觉参考与专项复核截图）、`docs/BACKLOG.md`（早期 V2 清单）均仅作追溯或脚本输出用途，开发定位模块无需全量阅读。

## 3. 验证门禁与提交约定

- 根目录常用检查：`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build` 或一次性 `pnpm check`。
- 提交遵循 `Conventional Commits + 中英文对照`；保留工作区内他人未提交改动（如 `apps/web/e2e/`），勿使用 `git add -A` 无差别暂存，外置运行证据不进仓库。
