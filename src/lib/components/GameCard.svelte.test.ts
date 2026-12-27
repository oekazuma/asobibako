import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GameMeta } from '#asobibako/lib/games.ts';
import StubGame from '#asobibako/lib/test/StubGame.svelte';
import StubHowto from '#asobibako/lib/test/StubHowto.svelte';
import GameCard from './GameCard.svelte';

const solo = {
  id: 'stub',
  name: 'スタブ',
  description: '',
  minutes: '1分',
  players: 1 as const,
  levels: 100,
  load: async () => ({ Game: StubGame, Howto: StubHowto })
};

function show(game: GameMeta = solo) {
  const target = document.body.appendChild(document.createElement('div'));
  const app = mount(GameCard, { target, props: { game } });
  flushSync();
  return { target, app };
}

describe('GameCard', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('カードは thumbs/<id>.webp の画像を出す', () => {
    const { target, app } = show();
    expect(target.querySelector('img')?.getAttribute('src')).toMatch(/\/thumbs\/stub\.webp$/);
    unmount(app);
  });

  it('遊んだことがなければ到達レベルは出さない', () => {
    const { target, app } = show();
    expect(target.querySelector('.reached')).toBeNull();
    unmount(app);
  });

  it('到達レベルを出す', () => {
    localStorage.setItem('asobibako:reached:stub', '37');
    const { target, app } = show();
    expect(target.querySelector('.reached')?.textContent?.trim()).toBe('Lv 37');
    unmount(app);
  });

  it('最後のレベルをクリアしていれば ぜんぶクリア', () => {
    localStorage.setItem('asobibako:reached:stub', '101');
    const { target, app } = show();
    expect(target.querySelector('.reached')?.textContent?.trim()).toBe('ぜんぶクリア');
    expect(target.querySelector('.reached')?.classList.contains('done')).toBe(true);
    unmount(app);
  });

  it('2 人用のカードには出さない', () => {
    localStorage.setItem('asobibako:reached:stub', '37');
    const { target, app } = show({ ...solo, players: 2 as const });
    expect(target.querySelector('.reached')).toBeNull();
    unmount(app);
  });
  it('1 人 1 台で遊ぶゲームには「2〜3にん」を出す', () => {
    const party = {
      id: 'stub',
      name: 'スタブ',
      description: '',
      minutes: '10分',
      players: 2 as const,
      party: true as const,
      // 1 人 1 台のゲームは props を受けないので、props の無いスタブを本体に使う
      load: async () => ({ Game: StubHowto })
    };
    const { target, app } = show(party);
    expect(target.querySelector('.people')?.textContent).toBe('2〜3にん');
    unmount(app);
  });
});
