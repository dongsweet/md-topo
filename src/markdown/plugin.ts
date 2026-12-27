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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInlineMarkdown(text: string): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

/**
 * Lightweight zero-dependency Markdown preview renderer supporting headings, paragraphs,
 * bullet lists, inline code, and ```mdtopo / ```mdplot fenced blocks.
 */
export function renderMarkdownWithMdTopo(
  markdown: string,
  defaultOptions: RenderOptions = {}
): string {
  const lines = markdown.split(/\r?\n/);
  const html: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    const fenceMatch = line.match(/^```(.*)$/);
    if (fenceMatch) {
      const info = fenceMatch[1].trim();
      const lang = info.split(/\s+/)[0]?.toLowerCase() ?? '';
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        buf.push(lines[i]);
        i++;
      }
      i++; // consume closing ```

      const code = buf.join('\n');
      if (isMdTopoFence(lang)) {
        try {
          const opts = parseFenceOptions(info, defaultOptions);
          const { svg } = renderMdTopo(code, opts);
          html.push(`<div class="mdtopo-diagram">${svg}</div>`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          html.push(`<div class="mdtopo-error">${escapeHtml(msg)}</div>`);
        }
      } else {
        html.push(
          `<pre class="md-code"><code class="lang-${escapeHtml(lang)}">${escapeHtml(code)}</code></pre>`
        );
      }
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    // Headings
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      html.push(`<h${level}>${renderInlineMarkdown(hMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    // Bullet lists
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^\s*[-*]\s+/, ''))}</li>`);
        i++;
      }
      html.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Blockquote
    if (line.trim().startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(renderInlineMarkdown(lines[i].trim().replace(/^>\s?/, '')));
        i++;
      }
      html.push(`<blockquote>${qLines.join('<br/>')}</blockquote>`);
      continue;
    }

    // Paragraph
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].startsWith('```') &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i])
    ) {
      pLines.push(renderInlineMarkdown(lines[i]));
      i++;
    }
    html.push(`<p>${pLines.join('<br/>')}</p>`);
  }

  return html.join('\n');
}

/** @deprecated Use renderMarkdownWithMdTopo instead */
export const renderMarkdownWithMdPlot = renderMarkdownWithMdTopo;
