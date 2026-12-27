import { sweep, tone } from '#asobibako/lib/audio.svelte.ts';

export const sounds = {
  right: () => {
    tone(784, 120);
    tone(1047, 220, 'triangle', 0.14, 110);
  },
  close: () => tone(523, 160, 'sine', 0.12),
  tick: (high: boolean) => tone(high ? 1319 : 988, 60, 'square', 0.05),
  wrong: () => tone(247, 110, 'square', 0.05),
  turn: () => sweep(440, 880, 220),
  buzz: () => {
    tone(988, 70, 'square', 0.08);
    tone(1319, 120, 'square', 0.08, 70);
  }
};
