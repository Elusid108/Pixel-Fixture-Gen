import type { SystemUI } from '../../../workbench/ui';
import { SkData } from './Data';
import { SkInspector } from './Inspector';
import { SkPalette } from './Palette';
import { SkScene, useSkPixelSize } from './Scene';

const place = 'Click a slot to hang it · red means it clashes or misses a slot';

export const skadisWallUI: SystemUI = {
  tools: [
    { id: 'select', label: 'Select', key: 'v', hint: 'Click a light or board · drag the dot to move it · Del removes it' },
    { id: 'puck', label: 'Puck', key: 'u', hint: place },
    { id: 'tile', label: 'Tile', key: 't', hint: place },
    { id: 'bar', label: 'Bar', key: 'b', hint: `Click the first slot (lower or left end) · red means it clashes or runs off the board` },
    { id: 'halo', label: 'Halo', key: 'h', hint: place },
    { id: 'burst', label: 'Starburst', key: 'n', hint: place },
    { id: 'order', label: 'Wire', key: 'o', hint: 'Click lights in data order · click again to take one out' },
  ],
  Scene: SkScene,
  Palette: SkPalette,
  Inspector: SkInspector,
  Data: SkData,
  usePixelSize: useSkPixelSize,
  // The wall faces -Y, so x still runs left to right when you look at it.
  viewFrom: [0.45, 0.3, 1],
  overlays: { chain: true, labels: true },
};
