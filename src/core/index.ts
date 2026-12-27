import { parseDiagram, ParseSyntaxError } from './parser';
import { layoutDiagram } from './layout';
import { renderSvg } from './renderer';
import { DiagramSpec, LayoutResult, RenderOptions } from './types';

export * from './types';
export { parseDiagram, ParseSyntaxError, layoutDiagram, renderSvg };

export interface RenderMdTopoResult {
  svg: string;
  spec: DiagramSpec;
  layout: LayoutResult;
}

export type RenderMdPlotResult = RenderMdTopoResult;

export function renderMdTopo(
  source: string,
  options: RenderOptions = {}
): RenderMdTopoResult {
  const spec = parseDiagram(source);
  const resolvedOptions: RenderOptions = {
    theme: options.theme ?? spec.theme ?? 'light',
    showPorts: options.showPorts ?? spec.showPorts ?? true,
  };
  const layout = layoutDiagram(spec, resolvedOptions);
  const svg = renderSvg(layout, resolvedOptions);
  return { svg, spec, layout };
}

/** @deprecated Use renderMdTopo instead */
export const renderMdPlot = renderMdTopo;
