import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { extractMdTopoBlocks, parseCliArgs } from '../scripts/render.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLI_PATH = path.resolve(__dirname, '..', 'scripts', 'render.mjs');

const tempDirs = [];
function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-topo-cli-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('md-topo CLI helpers', () => {
  it('parses CLI options and validates invalid values', () => {
    const opts = parseCliArgs([
      'arch.md',
      '-o',
      'out.svg',
      '--png',
      '--theme=dark',
      '--ports',
      'hide',
      '--scale',
      '3',
      '--block',
      '2',
      '--check',
    ]);
    expect(opts).toEqual({
      input: 'arch.md',
      out: 'out.svg',
      png: true,
      scale: 3,
      theme: 'dark',
      ports: 'hide',
      block: 2,
      check: true,
      help: false,
    });

    expect(() => parseCliArgs(['a.md', '--theme', 'neon'])).toThrow(/--theme/);
    expect(() => parseCliArgs(['a.md', '--ports', 'maybe'])).toThrow(/--ports/);
    expect(() => parseCliArgs(['a.md', '--block', '0'])).toThrow(/--block/);
    expect(() => parseCliArgs(['a.md', '--unknown'])).toThrow(/未知选项/);
  });

  it('extracts mdtopo/mdplot fenced blocks with options and ignores 4-backtick wrappers', () => {
    const md = [
      '# Doc',
      '````markdown',
      '```mdtopo',
      'ignored: 外部四反引号示例',
      'row: ignored',
      '```',
      '````',
      '',
      '```mdtopo theme=dark ports=hide',
      'a: 节点A',
      'row: a',
      '```',
      '',
      '```mdplot',
      'b: 节点B',
      'row: b',
      '```',
    ].join('\n');

    const blocks = extractMdTopoBlocks(md);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].options).toEqual({ theme: 'dark', showPorts: false });
    expect(blocks[0].content).toContain('a: 节点A');
    expect(blocks[1].content).toContain('b: 节点B');
  });
});

describe('md-topo CLI end-to-end', () => {
  it('renders single-block Markdown, multi-block Markdown, raw .mdtopo, --check, and stdout', () => {
    const dir = makeTempDir();

    // 1. Single-block .md -> default adjacent .svg
    const singleMd = path.join(dir, 'single.md');
    fs.writeFileSync(
      singleMd,
      [
        '# 架构',
        '```mdtopo ports=hide',
        'title: 单图测试',
        'a: 前端 (blue)',
        'b: 后端 (green)',
        'row: a, b',
        'a.right -> b.left : HTTPS',
        '```',
      ].join('\n'),
      'utf8'
    );

    const out1 = execFileSync(process.execPath, [CLI_PATH, singleMd], {
      encoding: 'utf8',
    });
    const expectedSvg = path.join(dir, 'single.svg');
    expect(out1).toContain('[md-topo] SVG');
    expect(fs.existsSync(expectedSvg)).toBe(true);
    const svgContent = fs.readFileSync(expectedSvg, 'utf8');
    expect(svgContent).toContain('<svg');
    expect(svgContent).toContain('单图测试');

    // 2. Multi-block .md -> -1.svg & -2.svg, plus --block 2
    const multiMd = path.join(dir, 'multi.md');
    fs.writeFileSync(
      multiMd,
      [
        '```mdtopo',
        'a: 图一',
        'row: a',
        '```',
        '```mdtopo theme=dark',
        'b: 图二',
        'row: b',
        '```',
      ].join('\n'),
      'utf8'
    );

    const outDir = path.join(dir, 'out');
    execFileSync(process.execPath, [CLI_PATH, multiMd, '-o', `${outDir}${path.sep}`], {
      encoding: 'utf8',
    });
    expect(fs.existsSync(path.join(outDir, 'multi-1.svg'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'multi-2.svg'))).toBe(true);

    const pickedSvg = path.join(dir, 'only-second.svg');
    execFileSync(
      process.execPath,
      [CLI_PATH, multiMd, '--block', '2', '-o', pickedSvg],
      { encoding: 'utf8' }
    );
    expect(fs.readFileSync(pickedSvg, 'utf8')).toContain('图二');

    // 3. Raw .mdtopo with --check (writes no file) and -o - (stdout)
    const rawFile = path.join(dir, 'raw.mdtopo');
    fs.writeFileSync(rawFile, 'a: 网关\nb: 服务\nrow: a, b\na -> b\n', 'utf8');
    const checkOut = execFileSync(process.execPath, [CLI_PATH, rawFile, '--check'], {
      encoding: 'utf8',
    });
    expect(checkOut).toContain('[md-topo] OK');
    expect(checkOut).toContain('nodes=2');
    expect(fs.existsSync(path.join(dir, 'raw.svg'))).toBe(false);

    const stdoutSvg = execFileSync(
      process.execPath,
      [CLI_PATH, rawFile, '-o', '-', '--theme', 'dark', '--ports', 'hide'],
      { encoding: 'utf8' }
    );
    expect(stdoutSvg.startsWith('<svg')).toBe(true);
    expect(stdoutSvg).toContain('#0f172a');

    // 4. Markdown without mdtopo blocks fails clearly
    const plainMd = path.join(dir, 'plain.md');
    fs.writeFileSync(plainMd, '# Just text\nHello world\n', 'utf8');
    expect(() =>
      execFileSync(process.execPath, [CLI_PATH, plainMd], { stdio: 'pipe' })
    ).toThrow();
  });
});
