import { FIT_PARAMS } from '../../fit';
import { SKADIS_PARAMS, SKADIS_PATTERN_PARAMS } from '../../skadis/board';
import type { ParamSpec } from '../../types';
import { DESIGN_PARAM, PRINTER_PARAM } from '../shared/params';

export const SK_PARAMS: ParamSpec[] = [
  DESIGN_PARAM,
  PRINTER_PARAM,
  {
    key: 'pixel',
    label: 'Pucks and tiles',
    type: 'pixel',
    default: 'node-12-bullet',
    pixels: ['node-12-bullet', 'node-12-bullet-12v', 'pcb-9-ws2812b', 'pcb-9-sk6812-rgbw'],
    group: 'Pixels',
    help: 'Bullet nodes come pre-wired but need about 50 mm of depth. Pixel PCBs make lights about 20 mm slimmer, with soldering.',
  },
  { key: 'strip', label: 'Bars', type: 'pixel', default: 'strip-60-ws2812b', pixels: ['strip-60-ws2812b', 'strip-60-ws2815'], group: 'Pixels' },
  {
    key: 'pitch',
    label: 'Tile pixel pitch',
    type: 'select',
    default: '40',
    options: [
      { value: '40', label: '40 mm · 4 px on an 80 tile' },
      { value: '20', label: '20 mm · 16 px on an 80 tile' },
    ],
    group: 'Pixels',
    help: 'Either pitch carries on across the seams between tiles.',
  },
  { key: 'baffle', label: 'Diffusion depth', type: 'number', default: 15, min: 10, max: 30, step: 1, unit: 'mm', group: 'Body', help: 'Pixel to diffuser on pucks and tiles. Deeper is softer.' },
  { key: 'barDepth', label: 'Bar diffusion depth', type: 'number', default: 18, min: 12, max: 30, step: 1, unit: 'mm', group: 'Body' },
  { key: 'diffuser', label: 'Diffuser', type: 'number', default: 1.2, min: 0.8, max: 2.4, step: 0.2, unit: 'mm', group: 'Body', help: 'White or natural PETG, printed face down.' },
  {
    key: 'fill',
    label: 'Fill drawn shapes with',
    type: 'select',
    default: 'tile80',
    options: [
      { value: 'puck', label: 'Pucks' },
      { value: 'tile80', label: '80 mm tiles' },
      { value: 'tile120', label: '120 mm tiles' },
      { value: 'tile160', label: '160 mm tiles' },
    ],
    group: 'Drawing',
    help: 'Used when you generate a wall from a drawn shape. Lines become bars.',
  },
  ...SKADIS_PARAMS,
  ...SKADIS_PATTERN_PARAMS,
  ...FIT_PARAMS,
];
