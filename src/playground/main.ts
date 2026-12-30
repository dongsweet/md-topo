import './style.css';
import { renderMdTopo, ThemeMode } from '../core';
import { renderMarkdownWithMdTopo } from '../markdown/plugin';
import { PRESETS } from './presets';
import {
  createDoc,
  deleteDoc,
  DocMode,
  duplicateDoc,
  getActiveDoc,
  loadWorkspace,
  renameDoc,
  restoreBuiltinDocs,
  saveWorkspace,
  updateDocContent,
  updateDocMode,
  WorkspaceState,
} from './storage';

const UI_PREFS_KEY = 'md-topo.ui.v1';

interface UiPrefs {
  sidebarOpen: boolean;
  editorOpen: boolean;
  editorWidth: number | null;
  showPorts: boolean;
  theme: ThemeMode;
}

function loadUiPrefs(): UiPrefs {
  try {
    const raw = window.localStorage.getItem(UI_PREFS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<UiPrefs>;
      return {
        sidebarOpen: typeof p.sidebarOpen === 'boolean' ? p.sidebarOpen : true,
        editorOpen: typeof p.editorOpen === 'boolean' ? p.editorOpen : true,
        editorWidth:
          typeof p.editorWidth === 'number' && Number.isFinite(p.editorWidth)
            ? p.editorWidth
            : null,
        showPorts: typeof p.showPorts === 'boolean' ? p.showPorts : true,
        theme: p.theme === 'dark' ? 'dark' : 'light',
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return {
    sidebarOpen: true,
    editorOpen: true,
    editorWidth: null,
    showPorts: true,
    theme: 'light',
  };
}

function saveUiPrefs(prefs: UiPrefs): void {
  try {
    window.localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage write errors
  }
}

let workspace: WorkspaceState = loadWorkspace();
const uiPrefs: UiPrefs = loadUiPrefs();
let currentTheme: ThemeMode = uiPrefs.theme;
let showPorts = uiPrefs.showPorts;
let zoom = 1;
let lastSvg = '';
let saveTimer: number | undefined;

const app = document.getElementById('app')!;

app.innerHTML = `
<div class="app-shell">
  <header class="topbar">
    <div class="brand-group">
      <button class="btn btn-icon active" id="btnSidebar" title="展开/收起左侧源码列表">☰ 列表</button>
      <button class="btn btn-icon active" id="btnEditor" title="显示/隐藏源码编辑区（纯预览模式）">&lt;/&gt; 源码</button>
      <div class="brand">
        <span class="brand-logo">MT</span>
        <span class="brand-title">md-topo</span>
        <span class="brand-badge">v0.1</span>
      </div>
    </div>

    <div class="doc-bar">
      <input class="doc-title-input" id="docTitleInput" type="text" title="点击修改当前源码名称" aria-label="当前源码名称" />
      <div class="mode-switch" role="group" aria-label="文档模式">
        <button class="mode-btn" id="btnModeDsl" type="button">TOPO</button>
        <button class="mode-btn" id="btnModeMd" type="button">Markdown</button>
      </div>
      <span class="save-status" id="saveStatus">已存本地</span>
    </div>

    <div class="tool-bar">
      <button class="btn active" id="btnPorts" title="切换显示/隐藏节点边缘的端口圆点与端口名">端口标记：开</button>
      <button class="btn" id="btnTheme" title="切换浅色/深色主题">浅色主题</button>
      <button class="btn" id="btnCopySvg">复制 SVG</button>
      <button class="btn" id="btnDownloadSvg">导出 SVG</button>
      <button class="btn btn-primary" id="btnDownloadPng" title="导出 2× 高清 PNG 图片">导出 PNG</button>
    </div>
  </header>

  <main class="workspace" id="workspace">
    <aside class="doc-sidebar" id="docSidebar">
      <div class="sidebar-header">
        <span class="sidebar-title">本地源码</span>
        <div class="sidebar-actions">
          <button class="btn btn-primary btn-xs" id="btnNewDsl" title="新建 md-topo 拓扑图">+ 新建</button>
          <button class="btn btn-xs" id="btnNewMd" title="新建 Markdown 混合文档">+ MD</button>
        </div>
      </div>

      <div class="doc-list" id="docList"></div>

      <div class="sidebar-footer">
        <span class="doc-count" id="docCount">0 份源码</span>
        <button class="btn-link" id="btnRestoreBuiltins" title="补回已删除的内置示例（不覆盖你的自定义源码）">恢复示例</button>
      </div>
    </aside>

    <section class="editor-pane" id="editorPane">
      <div class="pane-header">
        <span id="editorModeLabel">md-topo 源码（零花括号 · 缩进语法）</span>
        <span>Tab 自动缩进 2 格 · 自动存浏览器本地</span>
      </div>
      <textarea class="editor-textarea" id="editor" spellcheck="false"></textarea>
      <div class="error-banner" id="errorBanner"></div>
    </section>

    <div class="pane-resizer" id="paneResizer" role="separator" aria-orientation="vertical" title="左右拖动调整宽度，双击恢复默认"></div>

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

const workspaceEl = document.getElementById('workspace')!;
const btnSidebar = document.getElementById('btnSidebar')!;
const btnEditor = document.getElementById('btnEditor')!;
const editorPane = document.getElementById('editorPane')!;
const paneResizer = document.getElementById('paneResizer')!;
const docTitleInput = document.getElementById('docTitleInput') as HTMLInputElement;
const btnModeDsl = document.getElementById('btnModeDsl')!;
const btnModeMd = document.getElementById('btnModeMd')!;
const saveStatus = document.getElementById('saveStatus')!;
const btnNewDsl = document.getElementById('btnNewDsl')!;
const btnNewMd = document.getElementById('btnNewMd')!;
const docList = document.getElementById('docList')!;
const docCount = document.getElementById('docCount')!;
const btnRestoreBuiltins = document.getElementById('btnRestoreBuiltins')!;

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
const btnDownloadPng = document.getElementById('btnDownloadPng')!;
const btnZoomIn = document.getElementById('btnZoomIn')!;
const btnZoomOut = document.getElementById('btnZoomOut')!;
const btnZoomReset = document.getElementById('btnZoomReset')!;

function persistNow(label = '已存本地'): void {
  if (saveTimer !== undefined) {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
  }
  saveWorkspace(workspace);
  saveStatus.textContent = label;
}

function schedulePersist(): void {
  saveStatus.textContent = '保存中…';
  if (saveTimer !== undefined) {
    window.clearTimeout(saveTimer);
  }
  saveTimer = window.setTimeout(() => {
    saveWorkspace(workspace);
    saveStatus.textContent = '已存本地';
    saveTimer = undefined;
  }, 240);
}

function syncExportButtons(): void {
  const hasSvg = Boolean(lastSvg);
  btnCopySvg.toggleAttribute('disabled', !hasSvg);
  btnDownloadSvg.toggleAttribute('disabled', !hasSvg);
  btnDownloadPng.toggleAttribute('disabled', !hasSvg);
}

function syncHeaderAndEditor(): void {
  const active = getActiveDoc(workspace);
  docTitleInput.value = active.name;
  editor.value = active.content;
  btnModeDsl.classList.toggle('active', active.mode === 'dsl');
  btnModeMd.classList.toggle('active', active.mode === 'markdown');
  syncExportButtons();
}

function renderDocList(): void {
  docList.innerHTML = '';
  const activeId = workspace.activeId;

  for (const doc of workspace.docs) {
    const item = document.createElement('div');
    item.className = `doc-item${doc.id === activeId ? ' active' : ''}`;
    item.dataset.docId = doc.id;

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'doc-item-main';
    mainBtn.title = doc.name;

    const badge = document.createElement('span');
    badge.className = `doc-badge ${doc.mode === 'markdown' ? 'md' : 'dsl'}`;
    badge.textContent = doc.mode === 'markdown' ? 'MD' : 'TOPO';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'doc-item-name';
    nameSpan.textContent = doc.name;

    mainBtn.appendChild(badge);
    mainBtn.appendChild(nameSpan);
    mainBtn.addEventListener('click', () => {
      if (workspace.activeId === doc.id) return;
      workspace = { ...workspace, activeId: doc.id };
      persistNow();
      zoom = 1;
      syncHeaderAndEditor();
      renderDocList();
      updateZoom();
      renderNow();
    });

    const actions = document.createElement('div');
    actions.className = 'doc-item-actions';

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'doc-act-btn';
    dupBtn.title = '复制副本';
    dupBtn.textContent = '⧉';
    dupBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      workspace = duplicateDoc(workspace, doc.id);
      persistNow('已复制');
      zoom = 1;
      syncHeaderAndEditor();
      renderDocList();
      updateZoom();
      renderNow();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'doc-act-btn danger';
    delBtn.title = '删除源码';
    delBtn.textContent = '×';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!window.confirm(`确定删除「${doc.name}」吗？`)) return;
      workspace = deleteDoc(workspace, doc.id);
      persistNow('已删除');
      zoom = 1;
      syncHeaderAndEditor();
      renderDocList();
      updateZoom();
      renderNow();
    });

    actions.appendChild(dupBtn);
    actions.appendChild(delBtn);

    item.appendChild(mainBtn);
    item.appendChild(actions);
    docList.appendChild(item);
  }

  docCount.textContent = `${workspace.docs.length} 份源码`;
}

function updateZoom(): void {
  const active = getActiveDoc(workspace);
  zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  if (active.mode === 'dsl') {
    svgStage.style.transform = `scale(${zoom})`;
  } else {
    svgStage.style.transform = 'none';
  }
}

function sanitizeFilename(name: string, fallback: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim() || fallback;
}

function downloadSvgString(svg: string, filenameBase: string): void {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenameBase}.svg`;
  a.click();
  URL.revokeObjectURL(url);
}

function parseSvgDimensions(svg: string): { width: number; height: number } {
  const wMatch = svg.match(/\bwidth="(\d+(?:\.\d+)?)"/);
  const hMatch = svg.match(/\bheight="(\d+(?:\.\d+)?)"/);
  if (wMatch && hMatch) {
    return { width: Number(wMatch[1]), height: Number(hMatch[1]) };
  }
  const vbMatch = svg.match(/\bviewBox="[^"]*?\s(\d+(?:\.\d+)?)\s(\d+(?:\.\d+)?)"/);
  if (vbMatch) {
    return { width: Number(vbMatch[1]), height: Number(vbMatch[2]) };
  }
  return { width: 1200, height: 800 };
}

async function downloadPngFromSvg(
  svg: string,
  filenameBase: string,
  theme: ThemeMode
): Promise<void> {
  const { width, height } = parseSvgDimensions(svg);
  // Use 2x Retina scale while clamping max canvas dimension safely within browser limits
  const maxDim = Math.max(width, height);
  const scale = maxDim > 4096 ? Math.max(1, 8192 / maxDim) : 2;
  const cw = Math.round(width * scale);
  const ch = Math.round(height * scale);

  const svgWithXmlns = svg.includes('xmlns=')
    ? svg
    : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgWithXmlns)}`;

  const img = new Image();
  img.decoding = 'async';

  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('SVG 渲染为图片失败'));
    img.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('当前浏览器不支持 Canvas 2D 导出');
  }

  ctx.fillStyle = theme === 'dark' ? '#0f172a' : '#ffffff';
  ctx.fillRect(0, 0, cw, ch);
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, width, height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) {
    throw new Error('生成 PNG 数据失败');
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenameBase}.png`;
  a.click();
  URL.revokeObjectURL(url);
}

function enhanceMarkdownDiagrams(): void {
  const active = getActiveDoc(workspace);
  const baseName = sanitizeFilename(active.name, active.id);
  const diagrams = svgStage.querySelectorAll<HTMLElement>('.mdtopo-diagram');

  let firstSvg = '';
  diagrams.forEach((box, idx) => {
    const svgEl = box.querySelector('svg');
    if (!svgEl) return;
    const svgMarkup = svgEl.outerHTML;
    if (!firstSvg) firstSvg = svgMarkup;

    const suffix = diagrams.length > 1 ? `_${idx + 1}` : '';
    const fileBase = `${baseName}${suffix}`;

    const bar = document.createElement('div');
    bar.className = 'mdtopo-diagram-actions';

    const pngBtn = document.createElement('button');
    pngBtn.type = 'button';
    pngBtn.className = 'btn btn-xs';
    pngBtn.textContent = '导出 PNG';
    pngBtn.addEventListener('click', async () => {
      try {
        await downloadPngFromSvg(svgMarkup, fileBase, currentTheme);
      } catch (err) {
        alert(err instanceof Error ? err.message : String(err));
      }
    });

    const svgBtn = document.createElement('button');
    svgBtn.type = 'button';
    svgBtn.className = 'btn btn-xs';
    svgBtn.textContent = '导出 SVG';
    svgBtn.addEventListener('click', () => {
      downloadSvgString(svgMarkup, fileBase);
    });

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-xs';
    copyBtn.textContent = '复制 SVG';
    copyBtn.addEventListener('click', async () => {
      const ok = await copyTextWithFallback(svgMarkup);
      if (ok) {
        copyBtn.textContent = '已复制 ✓';
        setTimeout(() => {
          copyBtn.textContent = '复制 SVG';
        }, 1200);
      }
    });

    bar.appendChild(copyBtn);
    bar.appendChild(svgBtn);
    bar.appendChild(pngBtn);
    box.appendChild(bar);
  });

  lastSvg = firstSvg;
  syncExportButtons();
}

function renderNow(): void {
  const active = getActiveDoc(workspace);
  const source = editor.value;
  previewPane.classList.toggle('dark', currentTheme === 'dark');

  if (active.mode === 'markdown') {
    editorModeLabel.textContent = 'Markdown 混合文档（内含 ```mdtopo 代码块）';
    zoomControls.style.display = 'none';
    errorBanner.classList.remove('visible');
    const html = renderMarkdownWithMdTopo(source, {
      theme: currentTheme,
      showPorts,
    });
    svgStage.style.transform = 'none';
    svgStage.innerHTML = `<article class="markdown-doc">${html}</article>`;
    enhanceMarkdownDiagrams();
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
    syncExportButtons();
    errorBanner.classList.remove('visible');
  } catch (err) {
    errorBanner.textContent = err instanceof Error ? err.message : String(err);
    errorBanner.classList.add('visible');
  }
}

function createNewDocument(mode: DocMode): void {
  workspace = createDoc(workspace, { mode });
  persistNow('已新建');
  zoom = 1;
  syncHeaderAndEditor();
  renderDocList();
  updateZoom();
  renderNow();
  docTitleInput.focus();
  docTitleInput.select();
}

function switchActiveMode(mode: DocMode): void {
  const active = getActiveDoc(workspace);
  if (active.mode === mode) return;
  workspace = updateDocMode(workspace, active.id, mode);
  persistNow();
  zoom = 1;
  syncHeaderAndEditor();
  renderDocList();
  updateZoom();
  renderNow();
}

function applyUiPrefs(): void {
  workspaceEl.classList.toggle('sidebar-collapsed', !uiPrefs.sidebarOpen);
  btnSidebar.classList.toggle('active', uiPrefs.sidebarOpen);

  workspaceEl.classList.toggle('editor-collapsed', !uiPrefs.editorOpen);
  btnEditor.classList.toggle('active', uiPrefs.editorOpen);

  btnPorts.textContent = showPorts ? '端口标记：开' : '端口标记：关';
  btnPorts.classList.toggle('active', showPorts);
  btnTheme.textContent = currentTheme === 'light' ? '浅色主题' : '深色主题';

  if (uiPrefs.editorWidth !== null) {
    workspaceEl.style.setProperty('--editor-width', `${uiPrefs.editorWidth}px`);
  } else {
    workspaceEl.style.removeProperty('--editor-width');
  }
}

// Sidebar & Editor visibility toggles
btnSidebar.addEventListener('click', () => {
  uiPrefs.sidebarOpen = !uiPrefs.sidebarOpen;
  applyUiPrefs();
  saveUiPrefs(uiPrefs);
});

btnEditor.addEventListener('click', () => {
  uiPrefs.editorOpen = !uiPrefs.editorOpen;
  applyUiPrefs();
  saveUiPrefs(uiPrefs);
});

// Draggable vertical resizer between editor pane and preview pane
let isResizing = false;

paneResizer.addEventListener('pointerdown', (e) => {
  if (!uiPrefs.editorOpen) return;
  isResizing = true;
  paneResizer.classList.add('dragging');
  document.body.classList.add('is-resizing');
  paneResizer.setPointerCapture(e.pointerId);
});

paneResizer.addEventListener('pointermove', (e) => {
  if (!isResizing) return;
  const wsRect = workspaceEl.getBoundingClientRect();
  const editorLeft = editorPane.getBoundingClientRect().left;
  const minW = 220;
  const maxW = Math.max(minW, wsRect.right - editorLeft - 240);
  const nextW = Math.round(Math.min(maxW, Math.max(minW, e.clientX - editorLeft)));
  uiPrefs.editorWidth = nextW;
  workspaceEl.style.setProperty('--editor-width', `${nextW}px`);
});

const stopResizing = (e: PointerEvent) => {
  if (!isResizing) return;
  isResizing = false;
  paneResizer.classList.remove('dragging');
  document.body.classList.remove('is-resizing');
  if (paneResizer.hasPointerCapture(e.pointerId)) {
    paneResizer.releasePointerCapture(e.pointerId);
  }
  saveUiPrefs(uiPrefs);
};

paneResizer.addEventListener('pointerup', stopResizing);
paneResizer.addEventListener('pointercancel', stopResizing);

paneResizer.addEventListener('dblclick', () => {
  uiPrefs.editorWidth = null;
  applyUiPrefs();
  saveUiPrefs(uiPrefs);
});

// Create new documents
btnNewDsl.addEventListener('click', () => createNewDocument('dsl'));
btnNewMd.addEventListener('click', () => createNewDocument('markdown'));

// Restore missing built-in presets (or optionally reset current built-in doc)
btnRestoreBuiltins.addEventListener('click', () => {
  const res = restoreBuiltinDocs(workspace);
  if (res.addedCount > 0) {
    workspace = res.state;
    persistNow(`已恢复 ${res.addedCount} 个示例`);
    zoom = 1;
    syncHeaderAndEditor();
    renderDocList();
    updateZoom();
    renderNow();
    return;
  }
  const active = getActiveDoc(workspace);
  if (active.builtinId) {
    const preset = PRESETS.find((p) => p.id === active.builtinId);
    if (
      preset &&
      window.confirm(`所有内置示例都已在列表中。是否将当前「${active.name}」恢复为默认内容？`)
    ) {
      workspace = updateDocContent(workspace, active.id, preset.content);
      persistNow('已重置示例');
      syncHeaderAndEditor();
      renderNow();
    }
  } else {
    saveStatus.textContent = '内置示例均已存在';
  }
});

// Inline rename via topbar input
const commitRename = () => {
  const active = getActiveDoc(workspace);
  const nextName = docTitleInput.value.trim();
  if (!nextName) {
    docTitleInput.value = active.name;
    return;
  }
  if (nextName !== active.name) {
    workspace = renameDoc(workspace, active.id, nextName);
    persistNow('已重命名');
    renderDocList();
  }
};
docTitleInput.addEventListener('blur', commitRename);
docTitleInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    docTitleInput.blur();
  } else if (e.key === 'Escape') {
    docTitleInput.value = getActiveDoc(workspace).name;
    docTitleInput.blur();
  }
});

// Mode switch
btnModeDsl.addEventListener('click', () => switchActiveMode('dsl'));
btnModeMd.addEventListener('click', () => switchActiveMode('markdown'));

// Support 2-space indentation on Tab key inside textarea
editor.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    editor.value =
      editor.value.slice(0, start) + '  ' + editor.value.slice(end);
    editor.selectionStart = editor.selectionEnd = start + 2;
    const active = getActiveDoc(workspace);
    workspace = updateDocContent(workspace, active.id, editor.value);
    schedulePersist();
    renderNow();
  }
});

editor.addEventListener('input', () => {
  const active = getActiveDoc(workspace);
  workspace = updateDocContent(workspace, active.id, editor.value);
  schedulePersist();
  renderNow();
});

btnPorts.addEventListener('click', () => {
  showPorts = !showPorts;
  uiPrefs.showPorts = showPorts;
  applyUiPrefs();
  saveUiPrefs(uiPrefs);
  renderNow();
});

btnTheme.addEventListener('click', () => {
  currentTheme = currentTheme === 'light' ? 'dark' : 'light';
  uiPrefs.theme = currentTheme;
  applyUiPrefs();
  saveUiPrefs(uiPrefs);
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

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy copy
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  ta.style.pointerEvents = 'none';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

btnCopySvg.addEventListener('click', async () => {
  if (!lastSvg) return;
  const ok = await copyTextWithFallback(lastSvg);
  if (ok) {
    const old = btnCopySvg.textContent;
    btnCopySvg.textContent = '已复制 ✓';
    setTimeout(() => {
      btnCopySvg.textContent = old;
    }, 1400);
  } else {
    alert('当前环境不支持剪贴板写入，请使用导出 SVG 按钮。');
  }
});

btnDownloadSvg.addEventListener('click', () => {
  if (!lastSvg) return;
  const active = getActiveDoc(workspace);
  const safeName = sanitizeFilename(active.name, active.id);
  downloadSvgString(lastSvg, safeName);
});

btnDownloadPng.addEventListener('click', async () => {
  if (!lastSvg) return;
  const active = getActiveDoc(workspace);
  const safeName = sanitizeFilename(active.name, active.id);
  const oldText = btnDownloadPng.textContent;
  btnDownloadPng.textContent = '导出中…';
  try {
    await downloadPngFromSvg(lastSvg, safeName, currentTheme);
  } catch (err) {
    alert(err instanceof Error ? err.message : String(err));
  } finally {
    btnDownloadPng.textContent = oldText;
  }
});

// Initialize
applyUiPrefs();
syncHeaderAndEditor();
renderDocList();
renderNow();
