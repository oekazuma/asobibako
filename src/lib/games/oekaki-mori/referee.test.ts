import { describe, expect, it, vi } from 'vitest';
import type { Message } from '#asobibako/lib/net/link.ts';
import type { Party, Seat } from '#asobibako/lib/net/party.svelte.ts';
import { Referee } from './referee';

// 審判はフレームごとに時間を進めるが、このテストは操作への返事だけを見る
vi.mock('#asobibako/lib/loop.ts', () => ({ animate: () => () => {} }));

function fakeParty(members: Seat[]) {
  const acts = new Set<(m: Message, from: Seat) => void>();
  const told: [Seat, Message][] = [];
  const party = {
    host: true,
    members,
    onAct: (l: (m: Message, from: Seat) => void) => (acts.add(l), () => acts.delete(l)),
    tell: (to: Seat | 'all', m: Message) => {
      for (const seat of to === 'all' ? members : [to]) told.push([seat, m]);
    }
  } as unknown as Party;
  const act = (m: Message, from: Seat) => acts.forEach((l) => l(m, from));
  return { party, told, act };
}

describe('Referee', () => {
  it('描く人の線は形を確かめてからほかの人へ配り、形の違うものは配らない', () => {
    const { party, told, act } = fakeParty([1, 2, 3]);
    new Referee(party).start('egokoro');
    act({ t: 'start' }, 1);
    told.length = 0;
    act({ t: 'ink', ink: { k: 'fill' } }, 1);
    act({ t: 'ink', ink: { k: 'add', pts: 'x' } }, 1);
    expect(told.filter(([, m]) => m.t === 'ink')).toEqual([]);
    act({ t: 'ink', ink: { k: 'undo' } }, 1);
    expect(told.filter(([, m]) => m.t === 'ink').map(([seat]) => seat)).toEqual([2, 3]);
  });

  it('打っている字は、描く人にはそのまま、ほかの当てる人には字数だけ送り、本人には送らない', () => {
    const { party, told, act } = fakeParty([1, 2, 3]);
    new Referee(party).start('egokoro');
    act({ t: 'start' }, 1);
    told.length = 0;
    act({ t: 'typing', text: 'りん' }, 2);
    const typing = told.filter(([, m]) => m.t === 'typing');
    expect(typing).toEqual([
      [1, { t: 'typing', seat: 2, text: 'りん' }],
      [3, { t: 'typing', seat: 2, text: '●●' }]
    ]);
  });

  it('描いていないあいだや、描く人の打った字は配らない', () => {
    const { party, told, act } = fakeParty([1, 2, 3]);
    new Referee(party).start('egokoro');
    act({ t: 'typing', text: 'り' }, 2);
    act({ t: 'start' }, 1);
    act({ t: 'typing', text: 'り' }, 1);
    expect(told.filter(([, m]) => m.t === 'typing')).toEqual([]);
  });

  it('戻った人をルールに戻し、その人に見え方を送り直す', () => {
    const { party, told, act } = fakeParty([1, 2, 3]);
    new Referee(party).start('egokoro');
    act({ t: 'leave' }, 3);
    told.length = 0;
    act({ t: 'join' }, 3);
    const views = told.filter(([seat, m]) => seat === 3 && m.t === 'view');
    expect(views).toHaveLength(1);
    expect((views[0][1].view as { players: Seat[] }).players).toEqual([1, 2, 3]);
  });

  // 50 音盤は「こたえる」を送ってから空を知らせるので、当てた人の空を捨てると ● が残る
  it('当てたあとや描く時間のあとでも、空の字は配って消させる', () => {
    const { party, told, act } = fakeParty([1, 2, 3]);
    new Referee(party).start('egokoro');
    act({ t: 'start' }, 1);
    const word = String((told.findLast(([seat, m]) => seat === 1 && m.t === 'view')![1].view as { word: string }).word);
    act({ t: 'typing', text: word }, 2);
    told.length = 0;
    act({ t: 'guess', text: word }, 2);
    act({ t: 'typing', text: '' }, 2);
    const typing = told.filter(([, m]) => m.t === 'typing').map(([seat, m]) => [seat, m.text]);
    expect(typing).toEqual([
      [1, ''],
      [3, '']
    ]);
  });

  // 打っている途中で切れた人の ● が、番が終わるまで全員の画面に残る
  it('抜けた人の打っている字を全員の画面から消す', () => {
    const { party, told, act } = fakeParty([1, 2, 3]);
    new Referee(party).start('egokoro');
    act({ t: 'start' }, 1);
    act({ t: 'typing', text: 'り' }, 3);
    told.length = 0;
    act({ t: 'leave' }, 3);
    const cleared = told.filter(([, m]) => m.t === 'typing').map(([seat, m]) => [seat, m.seat, m.text]);
    expect(cleared).toEqual([
      [1, 3, ''],
      [2, 3, '']
    ]);
  });

  it('スタンプは描く時間に当てる人のものだけを全員へ配り、同じ人の 1.5 秒以内の 2 つ目は配らない', () => {
    const { party, told, act } = fakeParty([1, 2, 3]);
    let now = 0;
    new Referee(party, () => now).start('egokoro');
    act({ t: 'stamp', id: 'like' }, 2);
    act({ t: 'start' }, 1);
    told.length = 0;
    act({ t: 'stamp', id: 'like' }, 2);
    now = 1000;
    act({ t: 'stamp', id: 'wow' }, 2);
    act({ t: 'stamp', id: 'wow' }, 1);
    now = 1600;
    act({ t: 'stamp', id: 'huh' }, 2);
    act({ t: 'stamp', id: 'idea' }, 3);
    const stamps = told.filter(([, m]) => m.t === 'stamp').map(([seat, m]) => [seat, m.seat, m.id]);
    expect(stamps).toEqual([
      [1, 2, 'like'],
      [2, 2, 'like'],
      [3, 2, 'like'],
      [1, 2, 'huh'],
      [2, 2, 'huh'],
      [3, 2, 'huh'],
      [1, 3, 'idea'],
      [2, 3, 'idea'],
      [3, 3, 'idea']
    ]);
  });

  // 表にないスタンプは画面に出ないのに、浮かべる枠と送れる間隔だけを使ってしまう
  it('表にないスタンプは配らない', () => {
    const { party, told, act } = fakeParty([1, 2, 3]);
    new Referee(party, () => 0).start('egokoro');
    act({ t: 'start' }, 1);
    told.length = 0;
    act({ t: 'stamp', id: 'nope' }, 2);
    expect(told.filter(([, m]) => m.t === 'stamp')).toEqual([]);
  });

  // 戻った子の帯は空から始まるので、打っている人が次の 1 字を打つまで ● が出ない
  it('戻った人に、いまの番で打っている人の字を見せ方どおりに送り直す', () => {
    const { party, told, act } = fakeParty([1, 2, 3]);
    new Referee(party).start('egokoro');
    act({ t: 'start' }, 1);
    act({ t: 'typing', text: 'りん' }, 2);
    act({ t: 'leave' }, 3);
    told.length = 0;
    act({ t: 'join' }, 3);
    expect(told.filter(([seat, m]) => seat === 3 && m.t === 'typing')).toEqual([
      [3, { t: 'typing', seat: 2, text: '●●' }]
    ]);
  });

  // 50 音盤は番が替わると空の字を送らずに作り直されるので、前の番の打ちかけが残っている
  it('前の番の打ちかけの字は、戻った人へ送らない', () => {
    const { party, told, act } = fakeParty([1, 2, 3]);
    new Referee(party).start('egokoro');
    act({ t: 'start' }, 1);
    act({ t: 'typing', text: 'り' }, 3);
    act({ t: 'leave' }, 1);
    act({ t: 'start' }, 2);
    told.length = 0;
    act({ t: 'join' }, 1);
    expect(told.filter(([, m]) => m.t === 'typing')).toEqual([]);
  });
});
