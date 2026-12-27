import type { GameMeta } from '#asobibako/lib/games.ts';

export default {
  id: 'hirameki',
  name: 'ひらめきナゾ',
  description: '思いこみを外せば一瞬で解ける、ひらめきのナゾが 100 問。行きづまったらヒントを開こう',
  players: 1,
  levels: 100,
  levelName: 'ナゾ',
  ownResult: true,
  anyOrder: true,
  minutes: '1問 1〜5分',
  load: async () => ({
    Game: (await import('./Hirameki.svelte')).default,
    Howto: (await import('./Howto.svelte')).default
  })
} satisfies GameMeta;
