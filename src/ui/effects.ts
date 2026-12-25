import { Color } from 'three';
import type { PixelPlacement } from '../types';
import type { Effect } from './store';

/**
 * Preview looks over the real pixel positions, in data order. These stand in for the
 * WLED/Madrix content you'd run on the finished fixture; they are not sent anywhere.
 */
export function makeEffect(pixels: PixelPlacement[], effect: Effect) {
  const n = pixels.length;
  const c = [0, 0, 0];
  for (const p of pixels) for (let k = 0; k < 3; k++) c[k] += p.pos[k] / Math.max(1, n);
  const radius = pixels.map((p) => Math.hypot(p.pos[0] - c[0], p.pos[1] - c[1], p.pos[2] - c[2]));
  const maxR = Math.max(1, ...radius);
  // Sweep runs along the fixture's longest side, by position rather than data order.
  const span = [0, 1, 2].map((k) => pixels.reduce((m, p) => [Math.min(m[0], p.pos[k]), Math.max(m[1], p.pos[k])], [Infinity, -Infinity]));
  const long = [0, 1, 2].reduce((a, b) => (span[b][1] - span[b][0] > span[a][1] - span[a][0] + 1 ? b : a), 0);
  const along = pixels.map((p) => (p.pos[long] - span[long][0]) / Math.max(1, span[long][1] - span[long][0]));
  const tmp = new Color();
  const warm = new Color().setRGB(1, 0.62, 0.28);

  return (i: number, t: number, out: Color): Color => {
    switch (effect) {
      case 'off':
        return out.setRGB(0.02, 0.02, 0.025);
      case 'warm': {
        const flicker = 0.85 + 0.15 * Math.sin(t * 7.3 + i * 1.7) * Math.sin(t * 3.1 + i * 0.6);
        return out.copy(warm).multiplyScalar(flicker);
      }
      case 'rainbow':
        return out.setHSL((i / Math.max(1, n) + t * 0.08) % 1, 0.95, 0.55);
      case 'ripple': {
        const phase = radius[i] / maxR - t * 0.45;
        const wave = 0.5 + 0.5 * Math.cos(phase * Math.PI * 4);
        return out.setHSL((0.55 + 0.12 * Math.sin(t * 0.3) + radius[i] / maxR / 6) % 1, 0.9, 0.12 + 0.48 * wave);
      }
      case 'sweep': {
        const cycle = t * 0.35;
        const head = (cycle % 1) * 1.6 - 0.05;
        const d = head - along[i];
        const lit = d >= 0 ? Math.exp(-d * 5) : Math.exp(d * 40);
        return out.setHSL((Math.floor(cycle) * 0.13) % 1, 0.9, 0.5).multiplyScalar(0.03 + 0.97 * lit);
      }
      case 'plasma': {
        const [x, y, z] = [0, 1, 2].map((k) => ((pixels[i].pos[k] - c[k]) / maxR) * 3);
        const v = Math.sin(x * 1.7 + t) + Math.sin(z * 2.1 - t * 0.8 + y) + Math.sin((x + z - y) * 1.3 + t * 0.6) + Math.sin(Math.hypot(x, y, z) * 2.4 - t * 1.4);
        return out.setHSL((((v / 8 + t * 0.03) % 1) + 1) % 1, 0.95, 0.32 + 0.2 * Math.sin(v * 1.6));
      }
      case 'chase':
      default: {
        const head = (t * Math.max(6, n * 0.35)) % n;
        let d = head - i;
        if (d < 0) d += n;
        const tail = Math.exp(-d / Math.max(2, n * 0.12));
        tmp.setHSL((0.08 + (t * 0.02) % 1) % 1, 0.95, 0.5);
        return out.copy(tmp).multiplyScalar(0.06 + 0.94 * tail);
      }
    }
  };
}
