#!/usr/bin/env node
/**
 * md-topo CLI renderer
 *
 * Usage:
 *   node scripts/render.mjs <input.md|.mdtopo> [-o out.svg|out.png] [--png] [--theme light|dark] [--ports show|hide] [--block N] [--scale 2] [--check]
 *
 * Renders ```mdtopo (or ```mdplot) fenced blocks from Markdown files, or raw DSL files,
 * into SVG (and optionally 2x PNG via local headless Chrome/Edge) using dist-lib/core.mjs.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const CORE_LIB_PATH = path.join(REPO_ROOT, 'dist-lib', 'core.mjs');
const CORE_SRC_DIR = path.join(REPO_ROOT, 'src', 'core');

function printHelp() {
  console.log(`md-topo CLI — 将 .md（含 \`\`\`mdtopo 代码块）或 .mdtopo 渲染为 SVG / PNG

用法:
  node scripts/render.mjs <input.md|.mdtopo|-> [选项]
  npm run render -- <input.md|.mdtopo> [选项]

选项:
  -o, --out <path>       输出文件路径（.svg / .png）或目录（多图 .md）；传 - 输出 SVG 到 stdout
      --png              在输出 .svg 的同时额外导出高清 PNG（若 -o 为 .png 则自动仅导出 PNG）
      --scale <n>        PNG 缩放倍率，默认 2（Retina 2x）
      --theme <mode>     覆盖主题：light | dark
      --ports <mode>     覆盖端口显示：show | hide
      --block <n>        当 .md 含多个 mdtopo 代码块时，仅渲染第 n 个（从 1 开始）
      --check            仅校验语法与排版，不写文件
  -h, --help             显示帮助

示例:
  node scripts/render.mjs arch.md
  node scripts/render.mjs arch.md -o arch.svg --png
  node scripts/render.mjs arch.md -o arch.png --theme dark --ports hide
  node scripts/render.mjs diagram.mdtopo --check`);
}

export function parseCliArgs(argv) {
  const opts = {
    input: null,
    out: null,
    png: false,
    scale: 2,
    theme: undefined,
    ports: undefined,
    block: undefined,
    check: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--png') {
      opts.png = true;
    } else if (arg === '--check') {
      opts.check = true;
    } else if (arg === '-o' || arg === '--out') {
      if (i + 1 >= argv.length) throw new Error(`选项 ${arg} 缺少参数值`);
      opts.out = argv[++i];
    } else if (arg.startsWith('--out=')) {
      opts.out = arg.slice('--out='.length);
    } else if (arg === '--theme') {
      if (i + 1 >= argv.length) throw new Error('选项 --theme 缺少参数值');
      opts.theme = argv[++i];
    } else if (arg.startsWith('--theme=')) {
      opts.theme = arg.slice('--theme='.length);
    } else if (arg === '--ports') {
      if (i + 1 >= argv.length) throw new Error('选项 --ports 缺少参数值');
      opts.ports = argv[++i];
    } else if (arg.startsWith('--ports=')) {
      opts.ports = arg.slice('--ports='.length);
    } else if (arg === '--scale') {
      if (i + 1 >= argv.length) throw new Error('选项 --scale 缺少参数值');
      opts.scale = Number(argv[++i]);
    } else if (arg.startsWith('--scale=')) {
      opts.scale = Number(arg.slice('--scale='.length));
    } else if (arg === '--block') {
      if (i + 1 >= argv.length) throw new Error('选项 --block 缺少参数值');
      opts.block = Number(argv[++i]);
    } else if (arg.startsWith('--block=')) {
      opts.block = Number(arg.slice('--block='.length));
    } else if (arg === '-' || !arg.startsWith('-')) {
      if (opts.input !== null) {
        throw new Error(`多余的位置参数: ${arg}`);
      }
      opts.input = arg;
    } else {
      throw new Error(`未知选项: ${arg}`);
    }
  }

  if (opts.theme !== undefined && opts.theme !== 'light' && opts.theme !== 'dark') {
    throw new Error(`--theme 仅支持 light 或 dark，收到: ${opts.theme}`);
  }
  if (
    opts.ports !== undefined &&
    opts.ports !== 'show' &&
    opts.ports !== 'hide' &&
    opts.ports !== 'true' &&
    opts.ports !== 'false'
  ) {
    throw new Error(`--ports 仅支持 show 或 hide，收到: ${opts.ports}`);
  }
  if (!Number.isFinite(opts.scale) || opts.scale <= 0 || opts.scale > 8) {
    throw new Error(`--scale 必须是 (0, 8] 之间的数字，收到: ${opts.scale}`);
  }
  if (
    opts.block !== undefined &&
    (!Number.isInteger(opts.block) || opts.block < 1)
  ) {
    throw new Error(`--block 必须是 >= 1 的正整数，收到: ${opts.block}`);
  }

  return opts;
}

function parseFenceOptions(info) {
  const opts = {};
  const parts = info.trim().split(/\s+/).slice(1);
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq);
    const v = part.slice(eq + 1);
    if (k === 'theme' && (v === 'light' || v === 'dark')) {
      opts.theme = v;
    } else if (k === 'ports') {
      opts.showPorts = v === 'show' || v === 'true';
    }
  }
  return opts;
}

/**
 * Extract all ```mdtopo / ```mdplot fenced code blocks from Markdown text.
 * Tracks CommonMark fence character (` or ~) and length so 4-backtick outer
 * documentation fences do not falsely match inner examples.
 */
export function extractMdTopoBlocks(markdown) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks = [];

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let isTarget = false;
  let targetInfo = '';
  let targetStartLine = 0;
  let buffer = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!inFence) {
      const openMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})([^\n]*)$/);
      if (openMatch) {
        fenceChar = openMatch[1][0];
        fenceLen = openMatch[1].length;
        const info = openMatch[2].trim();
        const lang = info.split(/\s+/)[0]?.toLowerCase() ?? '';
        inFence = true;
        isTarget = lang === 'mdtopo' || lang === 'mdplot';
        targetInfo = info;
        targetStartLine = i + 2;
        buffer = [];
      }
    } else {
      const closeRe = new RegExp(`^[ ]{0,3}${fenceChar}{${fenceLen},}[ \\t]*$`);
      if (closeRe.test(line)) {
        if (isTarget) {
          blocks.push({
            index: blocks.length + 1,
            startLine: targetStartLine,
            info: targetInfo,
            options: parseFenceOptions(targetInfo),
            content: buffer.join('\n'),
          });
        }
        inFence = false;
        isTarget = false;
        buffer = [];
      } else if (isTarget) {
        buffer.push(line);
      }
    }
  }

  return blocks;
}

function checkCoreLibFreshness() {
  if (!fs.existsSync(CORE_LIB_PATH)) {
    throw new Error(
      `未找到构建产物 ${CORE_LIB_PATH}。请先在仓库目录运行: npm run build:lib`
    );
  }
  if (!fs.existsSync(CORE_SRC_DIR)) return;
  const libMtime = fs.statSync(CORE_LIB_PATH).mtimeMs;
  const srcFiles = fs.readdirSync(CORE_SRC_DIR).filter((f) => f.endsWith('.ts'));
  const newer = srcFiles.find(
    (f) => fs.statSync(path.join(CORE_SRC_DIR, f)).mtimeMs > libMtime + 1000
  );
  if (newer) {
    console.error(
      `[md-topo] 提示: src/core/${newer} 比 dist-lib/core.mjs 更新，如需最新渲染器改动请先在 ${REPO_ROOT} 运行 npm run build:lib`
    );
  }
}

function findHeadlessBrowser() {
  const envCandidates = [
    process.env.MD_TOPO_BROWSER,
    process.env.CHROME_PATH,
    process.env.EDGE_PATH,
  ].filter(Boolean);

  const platformCandidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
          path.join(
            process.env.LOCALAPPDATA || '',
            'Google\\Chrome\\Application\\chrome.exe'
          ),
        ]
      : process.platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
          ]
        : [
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/usr/bin/microsoft-edge',
          ];

  for (const candidate of [...envCandidates, ...platformCandidates]) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function parseSvgDimensions(svg) {
  const wMatch = svg.match(/\bwidth="(\d+(?:\.\d+)?)"/);
  const hMatch = svg.match(/\bheight="(\d+(?:\.\d+)?)"/);
  if (wMatch && hMatch) {
    return {
      width: Math.ceil(Number(wMatch[1])),
      height: Math.ceil(Number(hMatch[1])),
    };
  }
  const vbMatch = svg.match(/\bviewBox="[^"]*?\s(\d+(?:\.\d+)?)\s(\d+(?:\.\d+)?)"/);
  if (vbMatch) {
    return {
      width: Math.ceil(Number(vbMatch[1])),
      height: Math.ceil(Number(vbMatch[2])),
    };
  }
  return { width: 1200, height: 800 };
}

function renderSvgToPng(svg, pngPath, scale, theme) {
  const browser = findHeadlessBrowser();
  if (!browser) {
    throw new Error(
      '导出 PNG 需要本机 Chrome / Edge / Chromium（或设置环境变量 MD_TOPO_BROWSER / CHROME_PATH）'
    );
  }

  const { width, height } = parseSvgDimensions(svg);
  const bg = theme === 'dark' ? '#0f172a' : '#ffffff';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-topo-png-'));
  const htmlPath = path.join(tmpDir, 'diagram.html');

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    background: ${bg};
  }
  svg {
    display: block;
    width: ${width}px;
    height: ${height}px;
  }
</style>
</head>
<body>${svg}</body>
</html>`;

  try {
    fs.writeFileSync(htmlPath, html, 'utf8');
    fs.mkdirSync(path.dirname(path.resolve(pngPath)), { recursive: true });
    const fileUrl = pathToFileURL(htmlPath).href;
    execFileSync(
      browser,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--hide-scrollbars',
        `--force-device-scale-factor=${scale}`,
        `--window-size=${width},${height}`,
        `--screenshot=${path.resolve(pngPath)}`,
        fileUrl,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'], timeout: 30000 }
    );
    return {
      width: Math.round(width * scale),
      height: Math.round(height * scale),
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function buildOutputPaths(inputPath, outArg, totalBlocks, blockIdx, wantPng) {
  const inputAbs = inputPath === '-' ? null : path.resolve(inputPath);
  const defaultDir = inputAbs ? path.dirname(inputAbs) : process.cwd();
  const defaultStem = inputAbs
    ? path.basename(inputAbs, path.extname(inputAbs))
    : 'diagram';

  const suffix = totalBlocks > 1 ? `-${blockIdx}` : '';

  if (outArg === '-') {
    return { svgPath: '-', pngPath: null, onlyPng: false };
  }

  if (!outArg) {
    const svgPath = path.join(defaultDir, `${defaultStem}${suffix}.svg`);
    const pngPath = wantPng
      ? path.join(defaultDir, `${defaultStem}${suffix}.png`)
      : null;
    return { svgPath, pngPath, onlyPng: false };
  }

  const outAbs = path.resolve(outArg);
  const isDirLike =
    outArg.endsWith('/') ||
    outArg.endsWith('\\') ||
    (fs.existsSync(outAbs) && fs.statSync(outAbs).isDirectory());

  if (isDirLike) {
    const svgPath = path.join(outAbs, `${defaultStem}${suffix}.svg`);
    const pngPath = wantPng
      ? path.join(outAbs, `${defaultStem}${suffix}.png`)
      : null;
    return { svgPath, pngPath, onlyPng: false };
  }

  const ext = path.extname(outAbs).toLowerCase();
  const dir = path.dirname(outAbs);
  const stem = ext ? path.basename(outAbs, ext) : path.basename(outAbs);

  if (ext === '.png') {
    return {
      svgPath: null,
      pngPath: path.join(dir, `${stem}${suffix}.png`),
      onlyPng: true,
    };
  }

  const svgPath = path.join(dir, `${stem}${suffix}${ext || '.svg'}`);
  const pngPath = wantPng ? path.join(dir, `${stem}${suffix}.png`) : null;
  return { svgPath, pngPath, onlyPng: false };
}

export async function runCli(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help || !opts.input) {
    printHelp();
    return opts.help ? 0 : 1;
  }

  checkCoreLibFreshness();
  const { renderMdTopo } = await import(pathToFileURL(CORE_LIB_PATH).href);

  const rawText =
    opts.input === '-'
      ? fs.readFileSync(0, 'utf8')
      : fs.readFileSync(path.resolve(opts.input), 'utf8');

  const ext = opts.input === '-' ? '' : path.extname(opts.input).toLowerCase();
  const isMarkdown = ext === '.md' || ext === '.markdown';

  let items;
  if (isMarkdown) {
    const blocks = extractMdTopoBlocks(rawText);
    if (blocks.length === 0) {
      throw new Error(`在 ${opts.input} 中未找到 \`\`\`mdtopo 或 \`\`\`mdplot 代码块`);
    }
    if (opts.block !== undefined) {
      const picked = blocks[opts.block - 1];
      if (!picked) {
        throw new Error(
          `--block ${opts.block} 超出范围（文件共包含 ${blocks.length} 个 mdtopo 代码块）`
        );
      }
      items = [picked];
    } else {
      items = blocks;
    }
  } else {
    const blocks = extractMdTopoBlocks(rawText);
    items =
      blocks.length > 0
        ? opts.block !== undefined
          ? [blocks[opts.block - 1]].filter(Boolean)
          : blocks
        : [{ index: 1, startLine: 1, info: '', options: {}, content: rawText }];
    if (items.length === 0) {
      throw new Error(`--block ${opts.block} 超出范围`);
    }
  }

  const cliShowPorts =
    opts.ports === undefined
      ? undefined
      : opts.ports === 'show' || opts.ports === 'true';

  const toStdout = opts.out === '-' || (opts.input === '-' && !opts.out && !opts.png);
  if (toStdout && items.length > 1) {
    throw new Error('输出到 stdout 仅支持单个图表，请使用 --block <n> 指定目标代码块');
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const renderOptions = {
      theme: opts.theme ?? item.options.theme,
      showPorts: cliShowPorts ?? item.options.showPorts,
    };

    const result = renderMdTopo(item.content, renderOptions);
    const dims = parseSvgDimensions(result.svg);
    const resolvedTheme = renderOptions.theme ?? result.spec.theme ?? 'light';

    if (opts.check) {
      const nodeCount =
        result.spec.nodes instanceof Map
          ? result.spec.nodes.size
          : result.spec.nodes?.length ?? 0;
      console.log(
        `[md-topo] OK   block #${item.index} (${dims.width}x${dims.height}, nodes=${nodeCount}, edges=${result.spec.edges.length}, trunks=${result.spec.trunks.length})`
      );
      continue;
    }

    if (toStdout) {
      process.stdout.write(result.svg);
      continue;
    }

    const { svgPath, pngPath } = buildOutputPaths(
      opts.input,
      opts.out,
      items.length,
      i + 1,
      opts.png
    );

    if (svgPath) {
      fs.mkdirSync(path.dirname(svgPath), { recursive: true });
      fs.writeFileSync(svgPath, result.svg, 'utf8');
      console.log(`[md-topo] SVG  ${svgPath} (${dims.width}x${dims.height})`);
    }

    if (pngPath) {
      const pngDims = renderSvgToPng(result.svg, pngPath, opts.scale, resolvedTheme);
      console.log(
        `[md-topo] PNG  ${pngPath} (${pngDims.width}x${pngDims.height} @${opts.scale}x)`
      );
    }
  }

  return 0;
}

function isDirectEntry() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
}

if (isDirectEntry()) {
  runCli().then(
    (code) => {
      if (code !== 0) process.exit(code);
    },
    (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[md-topo] ERROR: ${msg}`);
      process.exit(1);
    }
  );
}
