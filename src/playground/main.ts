import './style.css';
import { renderMdTopo, ThemeMode } from '../core';
import { renderMarkdownWithMdTopo } from '../markdown/plugin';
import { PRESETS, Preset } from './presets';

let currentPreset: Preset = PRESETS[0];
let currentTheme: ThemeMode = 'light';
let showPorts = true;
let zoom = 1;
let lastSvg = '';

const app = document.getElementById('app')!;

app.innerHTML = `
<div class="app-shell">
  <header class="topbar">
    <div class="brand">
      <span class="brand-logo">MT</span>
      <span class="brand-title">md-topo</span>
      <span class="brand-badge">v0.1 原型预览</span>
    </div>
    <div class="preset-bar" id="presetBar"></div>
    <div class="tool-bar">
      <button class="btn active" id="btnPorts" title="切换显示/隐藏节点边缘的端口名">端口标签：开</button>
      <button class="btn" id="btnTheme" title="切换浅色/深色主题">浅色主题</button>
      <button class="btn" id="btnCopySvg">复制 SVG</button>
      <button class="btn btn-primary" id="btnDownloadSvg">导出 SVG</button>
    </div>
  </header>

  <main class="workspace">
    <section class="editor-pane">
      <div class="pane-header">
        <span id="editorModeLabel">md-topo 源码（零花括号 · 缩进语法）</span>
        <span>Tab 自动缩进 2 格</span>
      </div>
      <textarea class="editor-textarea" id="editor" spellcheck="false"></textarea>
      <div class="error-banner" id="errorBanner"></div>
    </section>

    <section class="preview-pane" id="previewPane">
      <div class="preview-canvas" id="previewCanvas">
        <div class="svg-stage" id="svgStage"></div>
      </div>
      <div class="zoom-controls" id="zoomControls">
        <button class="btn" id="btnZoomOut">-</button>
        <span class="zoom-label" id="zoomLabel">100%</span>
        <button class="btn" id="btnZoomIn">+</button>
        <button class="btn" id="btnZoomReset">1:1</button>
      </div>
    </section>
  </main>
</div>
`;

const presetBar = document.getElementById('presetBar')!;
const editor = document.getElementById('editor') as HTMLTextAreaElement;
const editorModeLabel = document.getElementById('editorModeLabel')!;
const errorBanner = document.getElementById('errorBanner')!;
const previewPane = document.getElementById('previewPane')!;
const svgStage = document.getElementById('svgStage')!;
const zoomControls = document.getElementById('zoomControls')!;
const zoomLabel = document.getElementById('zoomLabel')!;
const btnPorts = document.getElementById('btnPorts')!;
const btnTheme = document.getElementById('btnTheme')!;
const btnCopySvg = document.getElementById('btnCopySvg')!;
const btnDownloadSvg = document.getElementById('btnDownloadSvg')!;
const btnZoomIn = document.getElementById('btnZoomIn')!;
const btnZoomOut = document.getElementById('btnZoomOut')!;
const btnZoomReset = document.getElementById('btnZoomReset')!;

function renderPresetButtons(): void {
  presetBar.innerHTML = '';
  for (const preset of PRESETS) {
    const btn = document.createElement('button');
    btn.className = `btn${preset.id === currentPreset.id ? ' active' : ''}`;
    btn.textContent = preset.name;
    btn.addEventListener('click', () => {
      currentPreset = preset;
      editor.value = preset.content;
      zoom = 1;
      updateZoom();
      renderPresetButtons();
      renderNow();
    });
    presetBar.appendChild(btn);
  }
}

function updateZoom(): void {
  zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  if (currentPreset.mode === 'dsl') {
    svgStage.style.transform = `scale(${zoom})`;
  } else {
    svgStage.style.transform = 'none';
  }
}

function renderNow(): void {
  const source = editor.value;
  previewPane.classList.toggle('dark', currentTheme === 'dark');

  if (currentPreset.mode === 'markdown') {
    editorModeLabel.textContent = 'Markdown 混合文档（内含 ```mdtopo 代码块）';
    zoomControls.style.display = 'none';
    errorBanner.classList.remove('visible');
    const html = renderMarkdownWithMdTopo(source, {
      theme: currentTheme,
      showPorts,
    });
    svgStage.style.transform = 'none';
    svgStage.innerHTML = `<article class="markdown-doc">${html}</article>`;
    lastSvg = '';
    return;
  }

  editorModeLabel.textContent = 'md-topo 源码（零花括号 · 缩进语法）';
  zoomControls.style.display = 'flex';

  try {
    const { svg } = renderMdTopo(source, {
      theme: currentTheme,
      showPorts,
    });
    lastSvg = svg;
    svgStage.innerHTML = svg;
    updateZoom();
    errorBanner.classList.remove('visible');
  } catch (err) {
    errorBanner.textContent = err instanceof Error ? err.message : String(err);
    errorBanner.classList.add('visible');
  }
}

// Support 2-space indentation on Tab key inside textarea
editor.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    editor.value =
      editor.value.slice(0, start) + '  ' + editor.value.slice(end);
    editor.selectionStart = editor.selectionEnd = start + 2;
    renderNow();
  }
});

editor.addEventListener('input', () => {
  renderNow();
});

btnPorts.addEventListener('click', () => {
  showPorts = !showPorts;
  btnPorts.textContent = showPorts ? '端口标签：开' : '端口标签：关';
  btnPorts.classList.toggle('active', showPorts);
  renderNow();
});

btnTheme.addEventListener('click', () => {
  currentTheme = currentTheme === 'light' ? 'dark' : 'light';
  btnTheme.textContent = currentTheme === 'light' ? '浅色主题' : '深色主题';
  renderNow();
});

btnZoomIn.addEventListener('click', () => {
  zoom = Math.min(2, Math.round((zoom + 0.15) * 100) / 100);
  updateZoom();
});

btnZoomOut.addEventListener('click', () => {
  zoom = Math.max(0.4, Math.round((zoom - 0.15) * 100) / 100);
  updateZoom();
});

btnZoomReset.addEventListener('click', () => {
  zoom = 1;
  updateZoom();
});

btnCopySvg.addEventListener('click', async () => {
  if (!lastSvg) return;
  try {
    await navigator.clipboard.writeText(lastSvg);
    const old = btnCopySvg.textContent;
    btnCopySvg.textContent = '已复制 ✓';
    setTimeout(() => {
      btnCopySvg.textContent = old;
    }, 1400);
  } catch {
    alert('当前环境不支持剪贴板写入，请使用导出 SVG 按钮。');
  }
});

btnDownloadSvg.addEventListener('click', () => {
  if (!lastSvg) return;
  const blob = new Blob([lastSvg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${currentPreset.id}.svg`;
  a.click();
  URL.revokeObjectURL(url);
});

// Initialize
editor.value = currentPreset.content;
renderPresetButtons();
renderNow();
