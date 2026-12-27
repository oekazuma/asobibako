import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Party } from '#asobibako/lib/net/party.svelte.ts';
import Menu from './Menu.svelte';

const nav = vi.hoisted(() => ({ goto: vi.fn() }));
vi.mock('$app/navigation', () => nav);
vi.mock('#asobibako/lib/audio.svelte.ts', () => ({ audio: { muted: false }, toggleMute: () => {} }));

function show(host: boolean) {
  const party = { host, members: [1, 2], close: vi.fn() } as unknown as Party;
  const target = document.body.appendChild(document.createElement('div'));
  const app = mount(Menu, { target, props: { party, oninvite: () => {} } });
  flushSync();
  const press = (selector: string, label?: string) => {
    const buttons = [...target.querySelectorAll<HTMLButtonElement>(selector)];
    (label ? buttons.find((b) => b.textContent?.trim() === label) : buttons[0])!.click();
    flushSync();
  };
  press('button[aria-label="メニュー"]');
  return { app, target, party, press };
}

describe('Menu', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  // 押し間違いで抜けるとつながりが切れるので、確かめてから抜ける
  it('ぬける… で確かめを出し、出てから 350ms たって ぬけるを押したときだけ閉じて一覧へ戻る', () => {
    vi.useFakeTimers();
    const { app, target, party, press } = show(true);
    press('button', 'ぬける…');
    expect(target.textContent).toContain('みんなの あそびが おわるよ');
    press('button', 'もどる');
    expect(party.close).not.toHaveBeenCalled();
    press('button', 'ぬける…');
    vi.advanceTimersByTime(350);
    flushSync();
    press('.confirm .leave');
    expect(party.close).toHaveBeenCalled();
    expect(nav.goto).toHaveBeenCalled();
    unmount(app);
  });

  // 確かめの ぬける は、いま押した ぬける… とほぼ同じ高さに出る。2 度たたいた 2 回めで抜けない
  it('確かめが出てすぐの ぬける は押せず、もどるで閉じて開き直すとまた待つ', () => {
    vi.useFakeTimers();
    const { app, party, press } = show(true);
    press('button', 'ぬける…');
    press('.confirm .leave');
    vi.advanceTimersByTime(349);
    flushSync();
    press('.confirm .leave');
    expect(party.close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    flushSync();
    press('button', 'もどる');
    press('button', 'ぬける…');
    press('.confirm .leave');
    expect(party.close).not.toHaveBeenCalled();
    expect(nav.goto).not.toHaveBeenCalled();
    unmount(app);
  });

  it('子の確かめは、親が呼び直せることを知らせる', () => {
    const { app, target, press } = show(false);
    press('button', 'ぬける…');
    expect(target.textContent).toContain('おやが よびなおせるよ');
    unmount(app);
  });
});
