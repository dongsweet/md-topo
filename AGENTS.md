# AGENTS.md — md-topo 项目与画图协作指南

## 1. 使用 md-topo 画图时
当你需要为用户生成或修改 `md-topo` 拓扑图 / 流程图代码（```` ```mdtopo ```` 代码块）时，**必须先阅读并严格遵循** [docs/DSL_SPEC.md](./docs/DSL_SPEC.md) 中的语法规范、反模式禁令和标杆示例。

## 2. 开发与维护本仓库时
- **架构边界**：
  - `src/core/`（`types.ts`、`parser.ts`、`layout.ts`、`router.ts`、`renderer.ts`、`index.ts`）必须保持 **零外部运行时依赖**，纯 TypeScript 实现；
  - `src/markdown/plugin.ts` 提供 `mdTopoMarkdownItPlugin` 与基于 `markdown-it` 的 GFM 预览封装；
  - `src/playground/` 为纯静态浏览器实时编辑器（本地 `localStorage` 文档管理，无后端依赖）。
- **语法演进同步**：凡在 `src/core/` 新增或修改 DSL 语法，必须同步更新 [docs/DSL_SPEC.md](./docs/DSL_SPEC.md) 并在 `tests/core.test.ts` 中补充对应单测。
- **验证与版本管理**：
  - 每次改动后运行 `npm test` 与 `npm run build` 确保零错误；
  - 每完成一项独立功能或修复并通过验证后，在本地创建一个清晰的 git commit（未获明确指示前不自动 `git push`）。
