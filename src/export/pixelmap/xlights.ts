import type { PixelGrid } from './map';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** xLights custom model (.xmodel): node numbers from 1 on a grid, rows from the top. */
export function xlightsModel(grid: PixelGrid, name: string, rgbw = false): string {
  const rows: string[] = [];
  for (let y = 0; y < grid.height; y++) {
    rows.push(
      grid.cells
        .slice(y * grid.width, (y + 1) * grid.width)
        .map((c) => (c < 0 ? '' : String(c + 1)))
        .join(','),
    );
  }
  const attrs: Record<string, string | number> = {
    // xLights model names can't hold most punctuation.
    name: name.replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'Pixel fixture',
    parm1: grid.width,
    parm2: grid.height,
    Depth: 1,
    StringType: rgbw ? 'RGBW Nodes' : 'RGB Nodes',
    Transparency: 0,
    PixelSize: 2,
    ModelBrightness: 0,
    Antialias: 1,
    StrandNames: '',
    NodeNames: '',
    CustomModel: rows.join(';'),
    SourceVersion: '2024.01',
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<custommodel \n${Object.entries(attrs)
    .map(([k, v]) => `${k}="${esc(String(v))}"`)
    .join(' ')} >\n</custommodel>\n`;
}
