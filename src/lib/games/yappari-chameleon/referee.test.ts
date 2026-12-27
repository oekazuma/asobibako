import { describe, expect, it } from 'vitest';
import type { Seat } from '#asobibako/lib/net/party.svelte.ts';
import {
  allow,
  ammoOf,
  bury,
  DEFAULTS,
  dress,
  fit,
  hiding,
  hit,
  INTRO,
  join,
  leave,
  like,
  liveScale,
  missed,
  newMatch,
  overlooked,
  PETIT,
  pickHunters,
  PREVIEW,
  RACE_SEARCH,
  ready,
  scaleOf,
  shoot,
  spot,
  start,
  tick,
  toot,
  view,
  wish,
  type Match,
  type Settings
} from './referee';

const ALL: Seat[] = [1, 2, 3];
/** 乱数は 0 に寄せる（並べ替えで最後の人が先頭に来る） */
const zero = () => 0;

function begun(settings: Partial<Settings> = {}, wishes: Seat[] = [3]): Match {
  const m = newMatch();
  for (const s of wishes) wish(m, s, true);
  start(m, ALL, { ...DEFAULTS, hide: 60, ...settings }, zero);
  return m;
}

/** dt を小さく刻んで secs 秒進め、吹いた人を集める */
function run(m: Match, secs: number): Seat[] {
  const toots: Seat[] = [];
  for (let t = 0; t < secs - 1e-9; t += 0.1) toots.push(...tick(m, 0.1));
  return toots;
}

describe('fit', () => {
  it('範囲の外の値を収め、ハンターは人数−1 まで、強制挑発は 0 か 5〜120', () => {
    const s = fit(
      {
        mode: 'normal',
        hunters: 5,
        hide: 10,
        search: 9999,
        reveal: 30,
        taunt: 3,
        overlook: false,
        ammo: 0,
        petit: false
      },
      3
    );
    expect(s).toEqual({
      mode: 'normal',
      hunters: 2,
      hide: 30,
      search: 600,
      reveal: 30,
      taunt: 5,
      overlook: false,
      ammo: 0,
      petit: false
    });
    expect(fit({ ...DEFAULTS, hunters: 2, taunt: 0 }, 2)).toMatchObject({ hunters: 1, taunt: 0 });
  });

  it('見逃しランキングの表示は既定でオン。読めない値もオン', () => {
    expect(DEFAULTS.overlook).toBe(true);
    expect(fit({ ...DEFAULTS, overlook: undefined as unknown as boolean }, 3).overlook).toBe(true);
  });
});

describe('pickHunters', () => {
  it('希望した人から選び、足りなければ残りから足す', () => {
    expect(pickHunters([3], ALL, 1, Math.random)).toEqual([3]);
    const two = pickHunters([2], ALL, 2, Math.random);
    expect(two).toContain(2);
    expect(two).toHaveLength(2);
    expect(pickHunters([], ALL, 1, zero)).toHaveLength(1);
  });
});

describe('フェーズの流れ', () => {
  it('紹介 3 秒 → 隠れタイム → 探索 → 答え合わせ → ロビーと時計どおりに進む', () => {
    const m = begun({ hide: 30, search: 60, reveal: 10 });
    expect(m.phase).toBe('intro');
    expect(m.roles).toEqual({ 1: 'hider', 2: 'hider', 3: 'hunter' });
    run(m, 3);
    expect(m.phase).toBe('hide');
    expect(m.left).toBe(30);
    run(m, 30);
    expect(m.phase).toBe('search');
    run(m, 60);
    expect(m.phase).toBe('reveal');
    expect(m.winner).toBe('chameleon');
    run(m, 10);
    expect(m.phase).toBe('lobby');
    expect(m.roles).toEqual({});
  });

  it('もうええよは、いる人の全員がそろうと隠れタイムと答え合わせを飛ばす。探索中は数えない', () => {
    const m = begun();
    run(m, 3);
    ready(m, 1, ALL);
    ready(m, 2, ALL);
    ready(m, 2, ALL);
    expect(m.ready).toEqual([1, 2]);
    expect(m.phase).toBe('hide');
    ready(m, 3, ALL);
    expect(m.phase).toBe('search');
    expect(m.ready).toEqual([]);
    ready(m, 1, ALL);
    expect(m.ready).toEqual([]);
  });

  it('切れた人はもうええよの数から外れ、残りがそろっていればすぐ飛ぶ', () => {
    const m = begun();
    run(m, 3);
    ready(m, 1, ALL);
    ready(m, 3, ALL);
    leave(m, 2, [1, 3]);
    expect(m.phase).toBe('search');
  });
});

describe('発見と勝ち負け', () => {
  it('通常では全員見つかればハンターの勝ちで、見つかった人は観戦（隠れる人のまま）', () => {
    const m = begun({ mode: 'normal' });
    run(m, 3 + 60);
    expect(hit(m, 1)).toBe(true);
    expect(hit(m, 1)).toBe(false);
    expect(m.roles[1]).toBe('hider');
    expect(m.phase).toBe('search');
    hit(m, 2);
    expect(m.phase).toBe('reveal');
    expect(m.winner).toBe('hunter');
  });

  it('通常では 1 人でも残って時間切れならカメレオンの勝ち', () => {
    const m = begun({ mode: 'normal', search: 60 });
    run(m, 3 + 60);
    hit(m, 1);
    run(m, 60);
    expect(m.winner).toBe('chameleon');
  });

  it('増え鬼では見つかった人がその場でハンターになり、全員見つかれば最初のハンターの勝ち', () => {
    const m = begun({ mode: 'infect' });
    run(m, 3 + 60);
    hit(m, 2);
    expect(m.roles[2]).toBe('hunter');
    expect(m.first).toEqual([3]);
    hit(m, 1);
    expect(m.winner).toBe('hunter');
  });

  it('探索中でなければ発見にならない（答え合わせで撃ってもしぶきだけ）', () => {
    const m = begun();
    run(m, 3);
    expect(hit(m, 1)).toBe(false);
  });
});

describe('切れた人', () => {
  it('ハンターが全員抜けると、隠れタイムでも隠れる人の勝ちで答え合わせへ', () => {
    const m = begun();
    run(m, 4);
    leave(m, 3, [1, 2]);
    expect(m.roles[3]).toBe('out');
    expect(m.phase).toBe('reveal');
    expect(m.winner).toBe('chameleon');
  });

  it('切れた隠れる人は役を残し（体は撃てば見つかる）、戻っても隠れる人のまま。途中で来た人は観戦', () => {
    const m = begun({ mode: 'normal' });
    run(m, 3 + 60);
    leave(m, 2, [1, 3]);
    expect(m.roles[2]).toBe('hider');
    expect(hit(m, 2)).toBe(true);
    join(m, 2);
    expect(m.roles[2]).toBe('hider');
    const n = begun({}, [3]);
    delete n.roles[2];
    join(n, 2);
    expect(n.roles[2]).toBe('out');
  });
});

describe('撃つ間隔', () => {
  it('2.0 秒より早い撃ちと、ハンターでない人の撃ちを捨てる', () => {
    const m = begun();
    run(m, 3 + 60);
    expect(shoot(m, 1)).toBe(false);
    expect(shoot(m, 3)).toBe(true);
    run(m, 1);
    expect(shoot(m, 3)).toBe(false);
    run(m, 0.9);
    expect(shoot(m, 3)).toBe(true);
  });

  it('同じ時刻に 2 人のハンターが撃っても、それぞれの間隔で数える', () => {
    const m = begun({ hunters: 2 }, [2, 3]);
    run(m, 3 + 60);
    expect([shoot(m, 2), shoot(m, 3)]).toEqual([true, true]);
  });
});

describe('弾数制限', () => {
  it('既定はオフで、範囲の外の値は 1〜20 に収め、0 以下はオフ', () => {
    expect(DEFAULTS.ammo).toBe(0);
    expect(fit({ ...DEFAULTS, ammo: 99 }, 3).ammo).toBe(20);
    expect(fit({ ...DEFAULTS, ammo: -3 }, 3).ammo).toBe(0);
    expect(fit({ ...DEFAULTS, ammo: undefined as unknown as number }, 3).ammo).toBe(0);
  });

  it('探索で外すと 1 減り、当てたときは減らない。答え合わせの弾は数えない', () => {
    const m = begun({ mode: 'normal', ammo: 3 });
    run(m, 3 + 60);
    expect(view(m).ammo).toEqual({ 3: 3 });
    missed(m, 3, ALL);
    expect(ammoOf(m, 3)).toBe(2);
    hit(m, 1);
    expect(ammoOf(m, 3)).toBe(2);
    hit(m, 2);
    expect(m.phase).toBe('reveal');
    missed(m, 3, ALL);
    expect(ammoOf(m, 3)).toBe(2);
  });

  it('弾が 0 のハンターは探索では撃てないが、答え合わせでは撃てる', () => {
    const m = begun({ mode: 'normal', ammo: 1, search: 60 });
    run(m, 3 + 60);
    m.misses[3] = 1;
    expect(shoot(m, 3)).toBe(false);
    run(m, 60);
    expect(m.phase).toBe('reveal');
    expect(shoot(m, 3)).toBe(true);
  });

  it('いるハンターが全員 0 になったら、隠れる側の勝ちで答え合わせへ入る', () => {
    const m = begun({ mode: 'normal', ammo: 2, hunters: 2 }, [2, 3]);
    run(m, 3 + 60);
    missed(m, 2, ALL);
    missed(m, 2, ALL);
    expect(m.phase).toBe('search');
    missed(m, 3, ALL);
    missed(m, 3, ALL);
    expect(m.phase).toBe('reveal');
    expect(m.winner).toBe('chameleon');
  });

  it('弾の残ったハンターが抜けて、残りが全員 0 なら、そこで隠れる側の勝ち', () => {
    const m = begun({ mode: 'normal', ammo: 1, hunters: 2 }, [2, 3]);
    run(m, 3 + 60);
    missed(m, 3, ALL);
    expect(m.phase).toBe('search');
    leave(m, 2, [1, 3]);
    expect(m.phase).toBe('reveal');
    expect(m.winner).toBe('chameleon');
  });

  it('増え鬼で見つかってハンターになった人は、最初の数の弾を持つ', () => {
    const m = begun({ mode: 'infect', ammo: 2 });
    run(m, 3 + 60);
    missed(m, 3, ALL);
    hit(m, 2);
    expect(view(m).ammo).toEqual({ 2: 2, 3: 1 });
  });

  it('制限がオフか、ダブルなら数えず、View の ammo は空', () => {
    const off = begun({ mode: 'normal' });
    run(off, 3 + 60);
    missed(off, 3, ALL);
    expect(view(off).ammo).toEqual({});
    expect(shoot(off, 3)).toBe(true);
    const double = begun({ mode: 'double', ammo: 1 });
    run(double, 3 + 60 + 1);
    missed(double, 1, ALL);
    expect(view(double).ammo).toEqual({});
    expect(double.phase).toBe('search');
  });

  it('次の試合とロビーでは外した数を 0 に戻す', () => {
    const m = begun({ mode: 'normal', ammo: 2, search: 60 });
    run(m, 3 + 60);
    missed(m, 3, ALL);
    run(m, 60 + 30);
    expect(m.phase).toBe('lobby');
    expect(m.misses).toEqual({});
  });
});

describe('口笛と強制挑発', () => {
  it('強制挑発は間隔ごとに見つかっていない隠れる人の全員が吹き、自分で吹くとその人の時計が巻き戻る', () => {
    const m = begun({ taunt: 10 });
    run(m, 3 + 60);
    expect(run(m, 7)).toEqual([]);
    expect(toot(m, 1)).toBe(true);
    expect(run(m, 3).sort()).toEqual([2]);
    expect(run(m, 7).sort()).toEqual([1]);
    hit(m, 2);
    expect(view(m).taunts[2]).toBeUndefined();
    expect(run(m, 10)).toEqual([1]);
  });

  it('強制挑発の秒は隠れタイムから出し、探索のあいだだけ減り、答え合わせでは止まる。間隔が 0 なら 0', () => {
    const m = begun({ taunt: 5, search: 60 });
    expect(view(m).taunts).toEqual({ 1: 5, 2: 5 });
    expect(run(m, 3 + 60)).toEqual([]);
    expect(view(m).taunts).toEqual({ 1: 5, 2: 5 });
    run(m, 58);
    expect(m.phase).toBe('search');
    run(m, 2);
    expect(m.phase).toBe('reveal');
    const frozen = view(m).taunts;
    expect(frozen[1]).toBeGreaterThan(0);
    run(m, 5);
    expect(view(m).taunts).toEqual(frozen);
    expect(view(begun()).taunts).toEqual({ 1: 0, 2: 0 });
  });

  it('口笛は 1 秒あけて吹け、ハンターと見つかった人は吹けない。ロビーでは全員が吹ける', () => {
    const lobby = newMatch();
    expect(toot(lobby, 3)).toBe(true);
    const m = begun();
    run(m, 3);
    expect(toot(m, 1)).toBe(true);
    expect(toot(m, 1)).toBe(false);
    run(m, 1);
    expect(toot(m, 1)).toBe(true);
    expect(toot(m, 3)).toBe(false);
  });

  it('隠れている人の数は見つかった人を除く', () => {
    const m = begun();
    run(m, 63);
    hit(m, 1);
    expect(hiding(m)).toEqual([2]);
  });
});

describe('ダブル', () => {
  /** 3 人のダブル。隠れタイムは 60 秒、探索は 300 秒 */
  function doubled(members: Seat[] = ALL): Match {
    const m = newMatch();
    start(m, members, { ...DEFAULTS, mode: 'double', hide: 60, search: 300 }, zero);
    return m;
  }

  function searching(): Match {
    const m = doubled();
    run(m, INTRO + 60);
    expect(m.phase).toBe('search');
    return m;
  }

  it('全員が隠れる人で始まり、最初のハンターも強制挑発の時計もない', () => {
    const m = doubled();
    expect(m.roles).toEqual({ 1: 'hider', 2: 'hider', 3: 'hider' });
    expect(m.first).toEqual([]);
    expect(m.hid).toEqual([1, 2, 3]);
    expect(m.taunts).toEqual({});
  });

  it('隠れタイムが終わると全員が探す人になり、途中で来た観戦の人はそのまま', () => {
    const m = doubled([1, 2]);
    join(m, 3);
    run(m, INTRO + 60);
    expect(m.roles).toEqual({ 1: 'hunter', 2: 'hunter', 3: 'out' });
    expect(hiding(m)).toEqual([]);
  });

  it('ほかの人の残した体だけを見つけられ、同じ体は 1 度だけ。探索の前は見つけられない', () => {
    expect(spot(doubled(), 1, 2)).toBe(false);
    const m = searching();
    expect(spot(m, 1, 1)).toBe(false);
    expect(spot(m, 1, 2)).toBe(true);
    expect(spot(m, 1, 2)).toBe(false);
    expect(m.caught).toEqual({ 1: [2] });
    expect(m.phase).toBe('search');
  });

  it('ほかの全員の体を最初に見つけた人の勝ちで、すぐ答え合わせへ入る', () => {
    const m = searching();
    spot(m, 2, 1);
    spot(m, 3, 1);
    spot(m, 3, 2);
    expect(m.phase).toBe('reveal');
    expect(m.winner).toBe('double');
    expect(m.champ).toBe(3);
    expect(spot(m, 2, 3)).toBe(false);
  });

  it('時間切れは見つけた数の多い人、同じ数なら先にその数に届いた人の勝ち', () => {
    const m = searching();
    run(m, 1);
    spot(m, 2, 3);
    run(m, 1);
    spot(m, 1, 3);
    run(m, 300);
    expect(m.phase).toBe('reveal');
    expect(m.champ).toBe(2);
  });

  it('誰も見つけないまま時間切れなら勝者なし', () => {
    const m = searching();
    run(m, 300);
    expect(m).toMatchObject({ phase: 'reveal', winner: 'double', champ: null });
  });

  it('隠れタイムに人が抜けても続き、探索で探す人が全員抜けたら答え合わせへ（抜けた人の体は残る）', () => {
    const m = doubled();
    run(m, INTRO);
    leave(m, 3, [1, 2]);
    expect(m.phase).toBe('hide');
    run(m, 60);
    expect(m.roles[3]).toBe('hunter');
    expect(spot(m, 1, 3)).toBe(true);
    leave(m, 1, [2]);
    expect(m.phase).toBe('search');
    // 抜けても探す人のまま（戻ると続きから探す）
    expect(m.roles[1]).toBe('hunter');
    leave(m, 2, []);
    expect(m).toMatchObject({ phase: 'reveal', winner: 'double', champ: 1 });
  });

  it('ダブルでは hit で見つからない', () => {
    const m = searching();
    expect(hit(m, 2)).toBe(false);
    expect(m.found).toEqual([]);
  });

  it('試合を始めるたびに小物の種を決め、ロビーへ戻ると既定の置き方（null）に戻す', () => {
    const m = begun();
    expect(m.seed).toBe(1);
    const other = newMatch();
    start(other, ALL, DEFAULTS, () => 0.5);
    expect(other.seed).toBe(1 + Math.floor(0.5 * 0x7ffffffe));
    run(m, INTRO + 60 + 300 + 30);
    expect(m.phase).toBe('lobby');
    expect(m.seed).toBeNull();
  });

  it('view はダブルの隠れた人・見つけた体・届いた時刻・勝者・種を配る', () => {
    const m = searching();
    spot(m, 1, 2);
    expect(view(m)).toMatchObject({ hid: [1, 2, 3], caught: { 1: [2] }, champ: null, seed: 1 });
    expect(view(m).reached[1]).toBeCloseTo(m.clock);
  });

  it('マップの設定はダブルを受け付ける', () => {
    expect(fit({ ...DEFAULTS, mode: 'double' }, 2).mode).toBe('double');
  });
});

describe('ええやん・埋まり・見落とし', () => {
  it('ええやんは答え合わせのあいだ、隠れた人へ 1 試合 1 回。自分と最初のハンターには押せない', () => {
    const m = begun();
    run(m, INTRO + 60);
    expect(like(m, 3, 1)).toBe(false);
    run(m, 300);
    expect(m.phase).toBe('reveal');
    expect(like(m, 1, 1)).toBe(false);
    expect(like(m, 1, 3)).toBe(false);
    expect(like(m, 3, 1)).toBe(true);
    expect(like(m, 3, 2)).toBe(false);
    expect(like(m, 2, 1)).toBe(true);
    expect(view(m)).toMatchObject({ likes: { 1: 2 }, liked: [2, 3] });
    run(m, 30);
    expect(view(m)).toMatchObject({ likes: {}, liked: [] });
  });

  it('埋まりは隠れタイムと探索のあいだだけ数え、5 秒で場所を知らせる。解けたら消え、答え合わせで止める', () => {
    const m = begun();
    bury(m, 1, true, 1);
    expect(view(m).buried).toEqual([]);
    run(m, INTRO);
    bury(m, 1, true, 4.9);
    expect(view(m)).toMatchObject({ buried: [1], exposed: [] });
    bury(m, 1, true, 0.1);
    expect(view(m).exposed).toEqual([1]);
    bury(m, 1, false, 0.1);
    expect(view(m)).toMatchObject({ buried: [], exposed: [] });
    bury(m, 2, true, 6);
    run(m, 60 + 300);
    expect(m.phase).toBe('reveal');
    expect(view(m).buried).toEqual([]);
    bury(m, 2, true, 1);
    expect(view(m).buried).toEqual([]);
  });

  it('見つかった人の埋まりは消す', () => {
    const m = begun();
    run(m, INTRO + 60);
    bury(m, 2, true, 6);
    expect(view(m).exposed).toEqual([2]);
    hit(m, 2);
    expect(view(m).exposed).toEqual([]);
  });

  it('見落としポイントは探索のあいだだけ足し、配るときは切り捨てる。次の試合では 0 から', () => {
    const m = begun();
    run(m, INTRO);
    overlooked(m, 3, 1, 5);
    expect(view(m).overlook).toEqual({});
    run(m, 60);
    overlooked(m, 3, 1, 2.7);
    overlooked(m, 3, 1, 1.6);
    overlooked(m, 3, 2, 0.4);
    expect(view(m).overlook).toEqual({ 3: { 1: 4, 2: 0 } });
    run(m, 300 + 30);
    expect(m.phase).toBe('lobby');
    expect(view(m).overlook).toEqual({});
  });

  it('答え合わせで見せる場所は、ロビーに戻ると消す', () => {
    const m = begun();
    m.spots[1] = [1, 0, 2];
    expect(view(m).spots).toEqual({ 1: [1, 0, 2] });
    run(m, INTRO + 60 + 300 + 30);
    expect(view(m).spots).toEqual({});
  });
});

describe('決め打ちのハンター', () => {
  it('渡した席をハンターにし、台の希望は使わない', () => {
    const m = newMatch();
    wish(m, 1, true);
    start(m, ALL, { ...DEFAULTS, mode: 'normal', hunters: 1 }, zero, [3, 2]);
    expect(m.roles).toEqual({ 1: 'hider', 2: 'hunter', 3: 'hunter' });
    expect(m.first).toEqual([2, 3]);
    expect(m.hid).toEqual([1]);
    expect(m.taunts).toEqual({ 1: 0 });
  });

  it('いない席は外し、全員か誰も残らなければ台の希望で選ぶ', () => {
    const a = newMatch();
    start(a, [1, 2], DEFAULTS, zero, [2, 3]);
    expect(a.first).toEqual([2]);
    const b = newMatch();
    wish(b, 3, true);
    start(b, ALL, DEFAULTS, zero, [1, 2, 3]);
    expect(b.first).toEqual([3]);
    const c = newMatch();
    wish(c, 3, true);
    start(c, ALL, DEFAULTS, zero, []);
    expect(c.first).toEqual([3]);
  });

  it('ダブルでは渡しても最初のハンターはいない', () => {
    const m = newMatch();
    start(m, ALL, { ...DEFAULTS, mode: 'double' }, zero, [2]);
    expect(m.first).toEqual([]);
    expect(m.roles).toEqual({ 1: 'hider', 2: 'hider', 3: 'hider' });
  });
});

describe('体型', () => {
  it('プチカメレオンの許可は既定でオフ。読めない値もオフ', () => {
    expect(DEFAULTS.petit).toBe(false);
    expect(fit({ ...DEFAULTS, petit: 'yes' as unknown as boolean }, 3).petit).toBe(false);
    expect(fit({ ...DEFAULTS, petit: true }, 3).petit).toBe(true);
  });

  it('許可がオフなら petit を配らず、オンにすると配り、オフに戻すと全員 normal', () => {
    const m = newMatch();
    dress(m, 2, 'petit');
    expect(view(m).bodies).toEqual({});
    allow(m, true);
    expect(view(m).bodies).toEqual({ 2: 'petit' });
    dress(m, 3, 'petit');
    dress(m, 2, 'normal');
    expect(view(m).bodies).toEqual({ 2: 'normal', 3: 'petit' });
    allow(m, false);
    expect(view(m).bodies).toEqual({});
  });

  it('体型と許可はロビーのあいだだけ変えられ、試合では始めたときの設定で配る。ロビーへ戻っても選んだ体型は残る', () => {
    const m = newMatch();
    allow(m, true);
    dress(m, 2, 'petit');
    start(m, ALL, { ...DEFAULTS, petit: true }, zero);
    dress(m, 2, 'normal');
    dress(m, 1, 'petit');
    allow(m, false);
    expect(view(m).bodies).toEqual({ 2: 'petit' });
    run(m, 999);
    expect(m.phase).toBe('lobby');
    expect(view(m).bodies).toEqual({ 2: 'petit' });
  });

  it('始めるときの設定で許可がオフなら、ロビーで選んでいても全員 normal で配る', () => {
    const m = newMatch();
    allow(m, true);
    dress(m, 2, 'petit');
    start(m, ALL, { ...DEFAULTS, petit: false }, zero);
    expect(view(m).bodies).toEqual({});
  });

  it('始めるときに渡した体型（CPU の席）は、選んだものより先に効く', () => {
    const m = newMatch();
    dress(m, 2, 'normal');
    start(m, ALL, { ...DEFAULTS, petit: true }, zero, [1], { 2: 'petit', 3: 'petit' });
    expect(view(m).bodies).toEqual({ 2: 'petit', 3: 'petit' });
  });

  it('生きている体の大きさは、ロビーと隠れる役のあいだだけ体型で、ハンターと観戦は 1', () => {
    expect(scaleOf('petit')).toBe(PETIT);
    expect(scaleOf('normal')).toBe(1);
    expect(scaleOf(undefined)).toBe(1);
    const bodies = { 1: 'petit', 2: 'petit', 3: 'petit' } as const;
    expect(liveScale({ phase: 'lobby', roles: {}, bodies }, 1)).toBe(PETIT);
    const roles = { 1: 'hider', 2: 'hunter', 3: 'out' } as const;
    expect(liveScale({ phase: 'search', roles, bodies }, 1)).toBe(PETIT);
    expect(liveScale({ phase: 'search', roles, bodies }, 2)).toBe(1);
    expect(liveScale({ phase: 'search', roles, bodies }, 3)).toBe(1);
    expect(liveScale({ phase: 'search', roles, bodies: {} }, 1)).toBe(1);
  });

  it('増え鬼で見つかってハンターになると通常の体、ダブルの探索では全員が探す人なので通常の体', () => {
    const m = begun({ mode: 'infect', petit: true }, [3]);
    m.bodies = { 1: 'petit', 2: 'petit' };
    run(m, INTRO + 60);
    expect(m.phase).toBe('search');
    expect(liveScale(view(m), 1)).toBe(PETIT);
    hit(m, 1);
    expect(liveScale(view(m), 1)).toBe(1);
    expect(view(m).bodies[1]).toBe('petit');
    const d = begun({ mode: 'double', petit: true }, []);
    d.bodies = { 1: 'petit' };
    expect(liveScale(view(d), 1)).toBe(PETIT);
    run(d, INTRO + 60);
    expect(d.phase).toBe('search');
    expect(liveScale(view(d), 1)).toBe(1);
    expect(view(d).bodies[1]).toBe('petit');
  });
});

describe('逆算チキンレース', () => {
  it('1 人ずつ番に隠れ、ほかの全員が探す。台の希望は使わず、探索は 60 秒', () => {
    const m = begun({ mode: 'race' }, [3]);
    expect(fit({ ...DEFAULTS, mode: 'race' }, 3).mode).toBe('race');
    expect(m.roles).toEqual({ 1: 'hider', 2: 'hunter', 3: 'hunter' });
    expect(m.order).toEqual([1, 2, 3]);
    expect(m.turn).toBe(0);
    run(m, 3 + 60);
    expect(m.phase).toBe('search');
    expect(m.left).toBeCloseTo(RACE_SEARCH, 0);
  });

  it('見つけた人には残り時間に応じた点を足す（探索の始めは 500、半分たてば 250 ほど）', () => {
    const a = begun({ mode: 'race' });
    run(a, 3 + 60);
    hit(a, 1, 2);
    expect(a.scores[2]).toBeGreaterThanOrEqual(499);
    const b = begun({ mode: 'race' });
    run(b, 3 + 60 + 30);
    hit(b, 1, 3);
    expect(b.scores[3]).toBeCloseTo(250, -1);
  });

  it('隠れた人には、答え合わせで見落としポイントの合計を切り捨てて足す', () => {
    const m = begun({ mode: 'race' });
    run(m, 3 + 60);
    overlooked(m, 2, 1, 12.7);
    overlooked(m, 3, 1, 3.6);
    run(m, RACE_SEARCH + 0.1);
    expect(m.phase).toBe('reveal');
    expect(m.scores[1]).toBe(16);
  });

  it('答え合わせのあと次の番の紹介へ進み、最後の番のあとはロビーへ。最後の答え合わせは合計点のいちばん多い人の勝ち', () => {
    const m = begun({ mode: 'race', reveal: 10 });
    run(m, 3 + 60);
    hit(m, 1, 2);
    expect(m.winner).toBe('hunter');
    run(m, 10.1);
    expect(m.phase).toBe('intro');
    expect(m.turn).toBe(1);
    expect(m.roles).toEqual({ 1: 'hunter', 2: 'hider', 3: 'hunter' });
    expect(m.found).toEqual([]);
    run(m, 3 + 60 + 30);
    hit(m, 2, 3);
    run(m, 10.1);
    expect(m.roles).toEqual({ 1: 'hunter', 2: 'hunter', 3: 'hider' });
    run(m, 3 + 60 + 45);
    hit(m, 3, 1);
    expect(m.phase).toBe('reveal');
    expect(m.winner).toBe('double');
    expect(m.champ).toBe(2);
    run(m, 10.1);
    expect(m.phase).toBe('lobby');
  });

  it('隠れタイムを全員で飛ばしても、隠れた姿を見せる 5 秒は残す', () => {
    const m = begun({ mode: 'race' });
    run(m, 3 + 1);
    for (const s of ALL) ready(m, s, ALL);
    expect(m.phase).toBe('hide');
    expect(m.left).toBe(PREVIEW);
    run(m, PREVIEW + 0.1);
    expect(m.phase).toBe('search');
  });

  it('抜けた人の番は飛ばす。今の番の人が抜けたら、次の番は次の人で、抜けた人は観戦', () => {
    const m = begun({ mode: 'race', reveal: 10 });
    run(m, 3 + 1);
    leave(m, 1, [2, 3]);
    expect(m.order).toEqual([2, 3]);
    expect(m.phase).toBe('hide');
    run(m, 59 + RACE_SEARCH + 10 + 0.1);
    expect(m.phase).toBe('intro');
    expect(m.roles).toEqual({ 1: 'out', 2: 'hider', 3: 'hunter' });
  });

  it('ほかのモードの hit は撃った人を渡しても点を付けない', () => {
    const m = begun({ mode: 'normal' });
    run(m, 3 + 60);
    hit(m, 1, 3);
    expect(m.scores).toEqual({});
  });
});
