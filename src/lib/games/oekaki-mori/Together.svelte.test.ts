import { flushSync, mount, tick, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SIZE } from '#asobibako/lib/coloring/regions.ts';
import { encodeLines } from '#asobibako/lib/coloring/wire.ts';
import type { Message } from '#asobibako/lib/net/link.ts';
import type { Party, Seat } from '#asobibako/lib/net/party.svelte.ts';
import Together from './Together.svelte';

const book = vi.hoisted(() => ({ saveWork: vi.fn(async () => {}) }));
const sound = vi.hoisted(() => ({ fill: vi.fn(), undo: vi.fn(), done: vi.fn() }));
/** 親が全員へ配った知らせ */
const sent: Message[] = [];
/** 宛先つきの知らせ */
const sentTo: [unknown, Message][] = [];

vi.mock('#asobibako/lib/coloring/book.ts', async (original) => ({
  ...(await original<typeof import('#asobibako/lib/coloring/book.ts')>()),
  saveWork: book.saveWork
}));
vi.mock('#asobibako/lib/coloring/art.ts', () => ({
  templateArt: (template: unknown) => ({
    kind: 'template',
    template,
    mask: new Uint8Array(SIZE * SIZE),
    cover: new Uint8Array(SIZE * SIZE)
  }),
  photoArt: (mask: Uint8Array) => ({ kind: 'photo', mask }),
  snapshot: () => 'data:image/jpeg;base64,'
}));
vi.mock('#asobibako/lib/coloring/Canvas.svelte', async () => ({
  default: (await import('./test/SheetStub.svelte')).default
}));
vi.mock('#asobibako/lib/coloring/sounds.ts', () => ({ sounds: sound }));
vi.mock('#asobibako/lib/share.ts', () => ({ saveImage: () => {} }));

/** 親 1 台だけの Party。知らせも操作も手元で回す */
function soloHost(): Party {
  const tells = new Set<(m: Message) => void>();
  const acts = new Set<(m: Message, from: Seat) => void>();
  return {
    host: true,
    me: 1,
    members: [1],
    onTell: (l: (m: Message) => void) => (tells.add(l), () => tells.delete(l)),
    onAct: (l: (m: Message, from: Seat) => void) => (acts.add(l), () => acts.delete(l)),
    tell: (to: unknown, m: Message) => {
      sent.push(m);
      sentTo.push([to, m]);
      if (to === 'all' || to === 1) tells.forEach((l) => l(JSON.parse(JSON.stringify(m))));
    },
    act: (m: Message) => acts.forEach((l) => l(m, 1)),
    join: (seat: Seat) => acts.forEach((l) => l({ t: 'join' }, seat))
  } as unknown as Party;
}

const settle = async () => {
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r));
    await tick();
  }
  flushSync();
};

function show(onagain = () => {}) {
  const target = document.body.appendChild(document.createElement('div'));
  const party = soloHost();
  const app = mount(Together, { target, props: { party, onagain } });
  flushSync();
  const button = (label: string) =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label
    );
  return { app, target, button, party };
}

describe('Together', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    book.saveWork.mockClear();
    Object.values(sound).forEach((f) => f.mockClear());
    sent.length = 0;
    sentTo.length = 0;
  });

  // 線画を配り終える前に別の絵を押すと 2 枚配られ、親の塗り手順と画面の色が食い違う
  it('親が絵を選んだら、配り終えるまで絵を選び直せない', async () => {
    const { app, button } = show();
    button('りんご')!.click();
    flushSync();
    expect(button('おうち')).toBeUndefined();
    await settle();
    unmount(app);
  });

  it('何も塗らずに できた！ を押しても、ぬりえちょうに白紙を入れない', async () => {
    const { app, target, button } = show();
    button('りんご')!.click();
    await settle();
    expect(target.querySelector('.stub-sheet')).not.toBeNull();
    button('できた！')!.click();
    await settle();
    expect(target.textContent).toContain('できた！');
    expect(book.saveWork).not.toHaveBeenCalled();
    unmount(app);
  });
  it('できた！ のあとに届いた塗りは受け付けない', async () => {
    const { app, button, party } = show();
    button('りんご')!.click();
    await settle();
    button('できた！')!.click();
    await settle();
    const before = sent.length;
    party.act({ t: 'paint', region: 0, color: '#f04438' });
    await settle();
    expect(sent.slice(before).filter((m) => m.t === 'painted')).toEqual([]);
    unmount(app);
  });

  it('色が変わらないタップでは音を鳴らさず、戻したときだけ戻す音を鳴らす', async () => {
    const { app, target, button } = show();
    button('りんご')!.click();
    await settle();
    button('1つ もどす')!.click();
    await settle();
    expect(sound.undo).not.toHaveBeenCalled();
    target.querySelector<HTMLButtonElement>('.stub-tap')!.click();
    await settle();
    target.querySelector<HTMLButtonElement>('.stub-tap')!.click();
    await settle();
    expect(sound.fill).toHaveBeenCalledTimes(1);
    button('1つ もどす')!.click();
    await settle();
    expect(sound.undo).toHaveBeenCalledTimes(1);
    unmount(app);
  });

  it('線画を受け取れなかったら、そう出す', async () => {
    const { app, target, party } = show();
    party.tell('all', { t: 'art', template: null, lines: '!!!' });
    await settle();
    expect(target.textContent).toContain('えを うけとれませんでした');
    unmount(app);
  });

  it('親は絵を選ぶ画面から遊び方選びに戻れる', async () => {
    const onagain = vi.fn();
    const { app, button } = show(onagain);
    button('あそびかたに もどる')!.click();
    expect(onagain).toHaveBeenCalled();
    unmount(app);
  });

  // 戻った子の画面は何も持っていないので、親が線画と色を送り直す。できた！のあとなら塗れないようにする
  it('戻った子に、いまの線画と塗った色を送り、できた！のあとならそれも送る', async () => {
    const { app, button, party } = show();
    button('りんご')!.click();
    await settle();
    party.act({ t: 'paint', region: 0, color: '#f04438' });
    await settle();
    button('できた！')!.click();
    await settle();
    sentTo.length = 0;
    (party as unknown as { join: (seat: Seat) => void }).join(2);
    await settle();
    expect(sentTo.filter(([to]) => to === 2).map(([, m]) => m.t)).toEqual(['art', 'painted', 'finished']);
    unmount(app);
  });

  // 親の画面に線画が出る前に戻った子は、配り終えるのを待たないと何も受け取れない
  it('配り終える前に戻った子にも、配り終えたあとで線画を送る', async () => {
    const { app, button, party } = show();
    button('りんご')!.click();
    (party as unknown as { join: (seat: Seat) => void }).join(2);
    await settle();
    expect(sentTo.filter(([to]) => to === 2).map(([, m]) => m.t)).toEqual(['art']);
    unmount(app);
  });

  // 親の画面の色は、線画を戻し終えるまで前のまま。その色を送ると、そのあいだに塗られた色が戻った子に届かない
  it('親の画面が線画を戻すあいだに戻った子にも、そのあいだの塗りを送る', async () => {
    const { app, button, party } = show();
    button('りんご')!.click();
    await settle();
    const lines = await encodeLines(new Uint8Array(SIZE * SIZE));
    party.tell('all', { t: 'art', template: 'apple', lines });
    party.act({ t: 'paint', region: 0, color: '#f04438' });
    sentTo.length = 0;
    (party as unknown as { join: (seat: Seat) => void }).join(2);
    await settle();
    expect(sentTo.filter(([to]) => to === 2).map(([, m]) => m.t)).toEqual(['art', 'painted']);
    unmount(app);
  });

  // 戻った子には「できた！」も送り直すので、そのたびに新しい作品にすると、ぬりえちょうに同じ絵が並ぶ
  it('同じ線画の できた！ が 2 度届いても、ぬりえちょうの同じ作品に入れる', async () => {
    const { app, party } = show();
    const lines = await encodeLines(new Uint8Array(SIZE * SIZE));
    for (let i = 0; i < 2; i++) {
      party.tell('all', { t: 'art', template: 'apple', lines, id: 'sheet-1' });
      party.tell('all', { t: 'painted', region: 0, color: '#f04438' });
      party.tell('all', { t: 'finished' });
      await settle();
    }
    const ids = (book.saveWork.mock.calls as unknown as [{ id: string }][]).map(([w]) => w.id);
    expect(ids).toEqual(['sheet-1', 'sheet-1']);
    unmount(app);
  });

  it('親は、配った線画の知らせと同じ番号で作品を入れる', async () => {
    const { app, button, party } = show();
    button('りんご')!.click();
    await settle();
    party.act({ t: 'paint', region: 0, color: '#f04438' });
    await settle();
    button('できた！')!.click();
    await settle();
    const art = sent.find((m) => m.t === 'art')!;
    expect(typeof art.id).toBe('string');
    expect((book.saveWork.mock.calls as unknown as [{ id: string }][])[0][0].id).toBe(art.id);
    unmount(app);
  });
});
