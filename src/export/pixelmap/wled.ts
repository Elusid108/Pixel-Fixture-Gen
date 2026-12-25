import type { PixelGrid } from './map';

/** WLED ledmap.json: a matrix map whose cells hold the LED index, or -1 where there is none. */
export function wledLedmap(grid: PixelGrid, name: string): string {
  const rows: string[] = [];
  for (let y = 0; y < grid.height; y++) rows.push(grid.cells.slice(y * grid.width, (y + 1) * grid.width).join(','));
  return `{"n":${JSON.stringify(name.slice(0, 32))},"width":${grid.width},"height":${grid.height},"map":[\n${rows.join(',\n')}\n]}\n`;
}
