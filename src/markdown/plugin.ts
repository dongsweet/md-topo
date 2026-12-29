import MarkdownIt from 'markdown-it';
import { renderMdTopo, RenderOptions, ThemeMode } from '../core';

export interface MarkdownItLike {
  renderer: {
    rules: {
      fence?: (
        tokens: Array<{ info: string; content: string }>,
        idx: number,
        options: unknown,
        env: unknown,
        self: unknown
      ) => string;
    };
  };
}

function parseFenceOptions(info: string, base: RenderOptions): RenderOptions {
  const opts: RenderOptions = { ...base };
  const parts = info.trim().split(/\s+/).slice(1);
  for (const part of parts) {
    const [k, v] = part.split('=');
    if (!k || !v) continue;
    if (k === 'theme' && (v === 'light' || v === 'dark')) {
      opts.theme = v as ThemeMode;
    } else if (k === 'ports') {
      opts.showPorts = v === 'show' || v === 'true';
    }
  }
  return opts;
}

function isMdTopoFence(lang: string | undefined): boolean {
  return lang === 'mdtopo' || lang === 'mdplot';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Standard markdown-it plugin: intercepts ```mdtopo (and legacy ```mdplot) fenced code blocks
 * and renders inline SVG.
 */
export function mdTopoMarkdownItPlugin(
  md: MarkdownItLike,
  defaultOptions: RenderOptions = {}
): void {
  const defaultFence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const info = token.info.trim();
    const lang = info.split(/\s+/)[0]?.toLowerCase();

    if (isMdTopoFence(lang)) {
      try {
        const merged = parseFenceOptions(info, defaultOptions);
        const { svg } = renderMdTopo(token.content, merged);
        return `<div class="mdtopo-diagram">${svg}</div>`;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return `<div class="mdtopo-error">${escapeHtml(msg)}</div>`;
      }
    }

    if (defaultFence) {
      return defaultFence(tokens, idx, options, env, self);
    }
    return `<pre><code>${escapeHtml(token.content)}</code></pre>`;
  };
}

/** @deprecated Use mdTopoMarkdownItPlugin instead */
export const mdPlotMarkdownItPlugin = mdTopoMarkdownItPlugin;

/**
 * Full CommonMark + GFM Markdown renderer powered by `markdown-it` + `mdTopoMarkdownItPlugin`.
 * Supports GFM tables, nested/ordered lists, links, strikethrough, blockquotes, fenced code,
 * and inline ```mdtopo / ```mdplot diagrams (with raw HTML disabled for XSS safety).
 */
export function renderMarkdownWithMdTopo(
  markdown: string,
  defaultOptions: RenderOptions = {}
): string {
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: false,
  });

  mdTopoMarkdownItPlugin(md as unknown as MarkdownItLike, defaultOptions);

  // Wrap tables so wide multi-column technical comparison tables scroll cleanly
  const defaultTableOpen = md.renderer.rules.table_open;
  const defaultTableClose = md.renderer.rules.table_close;
  md.renderer.rules.table_open = (tokens, idx, options, env, self) => {
    const inner = defaultTableOpen
      ? defaultTableOpen(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options);
    return `<div class="md-table-wrap">${inner}`;
  };
  md.renderer.rules.table_close = (tokens, idx, options, env, self) => {
    const inner = defaultTableClose
      ? defaultTableClose(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options);
    return `${inner}</div>`;
  };

  // Open links safely in a new tab
  const defaultLinkOpen = md.renderer.rules.link_open;
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    tokens[idx].attrSet('target', '_blank');
    tokens[idx].attrSet('rel', 'noopener noreferrer');
    return defaultLinkOpen
      ? defaultLinkOpen(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options);
  };

  return md.render(markdown);
}

/** @deprecated Use renderMarkdownWithMdTopo instead */
export const renderMarkdownWithMdPlot = renderMarkdownWithMdTopo;
