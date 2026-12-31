# AGENTS.md — md-topo 项目与画图协作指南

## 1. 使用 md-topo 画图与渲染时（零预热流程）
当你需要为用户生成、修改或渲染 `md-topo` 拓扑图 / 流程图（```` ```mdtopo ```` 代码块或 `.mdtopo` 文件）时，**严格按以下两步执行，严禁阅读 `src/core/*.ts` 源码或自写编译脚本**：

1. **查语法**：只阅读 [docs/DSL_SPEC.md](./docs/DSL_SPEC.md) 中的语法规范、反模式禁令和标杆示例。
2. **直接调用官方 CLI 出图**（基于预构建的 `dist-lib/core.mjs`，无需 ts-node/vite 编译）：
   ```powershell
   # 仅校验语法与布局（不写文件）
   node scripts/render.mjs <input.md> --check

   # 默认在输入文件同目录生成同名 .svg（自动提取 ```mdtopo 代码块）
   node scripts/render.mjs <input.md>

   # 同时输出 .svg 和 2x 高清 .png（若 -o 以 .png 结尾则仅输出 PNG）
   node scripts/render.mjs <input.md> -o <out.svg> --png

   # 可选覆盖参数：--theme light|dark  --ports show|hide  --block <n>  --scale <n>
   ```
   - 跨工作区调用时直接使用仓库绝对路径（如 `node f:\code\md-topo\scripts\render.mjs <目标文件.md> --png`）。
   - 如需在 Node 脚本中直接调用 API，直接导入预构建产物，无需读取 TS 源码：
     ```js
     import { renderMdTopo } from './dist-lib/core.mjs';
     const { svg } = renderMdTopo(dslSource, { theme: 'light', showPorts: true });
     ```

## 2. 开发与维护本仓库时
- **架构边界**：
  - `src/core/`（`types.ts`、`parser.ts`、`layout.ts`、`router.ts`、`renderer.ts`、`index.ts`）必须保持 **零外部运行时依赖**，纯 TypeScript 实现；
  - `src/markdown/plugin.ts` 提供 `mdTopoMarkdownItPlugin` 与基于 `markdown-it` 的 GFM 预览封装；
  - `src/playground/` 为纯静态浏览器实时编辑器（本地 `localStorage` 文档管理，无后端依赖）；
  - `scripts/render.mjs` 为零依赖 Node CLI，直接加载 `dist-lib/core.mjs`（修改 `src/core/` 后务必运行 `npm run build` 或 `npm run build:lib` 更新产物）。
- **语法演进同步**：凡在 `src/core/` 新增或修改 DSL 语法，必须同步更新 [docs/DSL_SPEC.md](./docs/DSL_SPEC.md) 并在 `tests/core.test.ts` 中补充对应单测。
- **验证与版本管理**：
  - 每次改动后运行 `npm test` 与 `npm run build` 确保零错误；
  - 每完成一项独立功能或修复并通过验证后，在本地创建一个清晰的 git commit（未获明确指示前不自动 `git push`）。
