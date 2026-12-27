import type { Seat } from '#asobibako/lib/net/party.svelte.ts';
import type { V3 } from '#asobibako/lib/sculpt.ts';

export type Phase = 'lobby' | 'intro' | 'hide' | 'search' | 'reveal';
export type GameMode = 'normal' | 'infect' | 'double' | 'race';
/** out は試合から抜けたハンターと、試合の途中で来た人（観戦する） */
export type Role = 'hider' | 'hunter' | 'out';
/** double はダブルと逆算チキンレースの最後の番の決着。勝った人は Match.champ（null なら勝者なし） */
export type Winner = 'chameleon' | 'hunter' | 'double';
export type BodyType = 'normal' | 'petit';
export const BODY_TYPES: readonly BodyType[] = ['normal', 'petit'];
/** プチカメレオンは人形をそのまま縮めた体なので、倍率 1 つで大きさにかかわるものを揃える */
export const PETIT = 0.5;

export interface Settings {
  mode: GameMode;
  hunters: number;
  hide: number;
  search: number;
  reveal: number;
  taunt: number;
  /** ハンターの画面に「見落とした敵」の順位を出す */
  overlook: boolean;
  /** 弾数制限（ハンター 1 人の弾）。0 は制限なし */
  ammo: number;
  petit: boolean;
}

export const DEFAULTS: Settings = {
  mode: 'infect',
  hunters: 1,
  hide: 120,
  search: 300,
  reveal: 30,
  taunt: 0,
  overlook: true,
  ammo: 0,
  petit: false
};
export const LIMITS = {
  hide: [30, 300],
  search: [60, 600],
  reveal: [10, 120],
  taunt: [5, 120],
  ammo: [1, 20]
} as const;
export const INTRO = 3;
export const COOLDOWN = 2;
export const TOOT_GAP = 1;
/** 子は自分の時計で 2.0 秒あけて撃つが、親は届いた順と tick でしか時計が進まない。揺れで間が 2.0 秒を少し切って見えても捨てない */
export const SHOT_SLACK = 0.15;
/** 埋まったままこの秒たつと、ハンターに場所を知らせる */
export const EXPOSE = 5;
/** 撃たれた人の破片が消えるまで（秒）。増え鬼では、そのあとハンターになる（CPU も同じ間をおく） */
export const SHATTER_SECS = 1.5;
/** 逆算チキンレースの探す時間（秒）。本家は 1 分ほど */
export const RACE_SEARCH = 60;
/** 逆算チキンレースで見つけた人の点の上限。本家 v2.4.1 の値。残り時間で減らすのは仮 */
export const RACE_FIND = 500;
/** 逆算チキンレースで、隠れタイムの終わりに隠れた姿をハンターに見せる秒 */
export const PREVIEW = 5;

/** 小さな dt を足し重ねたずれで、0 になるはずの時計が 0 の手前に残らないようにする */
const EPS = 1e-6;
/** 小物の置き方の種の数。種は 1 から数え、既定の置き方（null）と取り違えないようにする */
const SEEDS = 0x7ffffffe;

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, Math.round(v)));

export function fit(s: Settings, players: number): Settings {
  return {
    mode: s.mode === 'normal' || s.mode === 'double' || s.mode === 'race' ? s.mode : 'infect',
    hunters: clamp(s.hunters, [1, Math.max(1, players - 1)]),
    hide: clamp(s.hide, LIMITS.hide),
    search: clamp(s.search, LIMITS.search),
    reveal: clamp(s.reveal, LIMITS.reveal),
    taunt: s.taunt <= 0 ? 0 : clamp(s.taunt, LIMITS.taunt),
    overlook: s.overlook !== false,
    ammo: s.ammo > 0 ? clamp(s.ammo, LIMITS.ammo) : 0,
    petit: s.petit === true
  };
}

export interface Match {
  phase: Phase;
  left: number;
  settings: Settings;
  roles: Partial<Record<Seat, Role>>;
  /** 最初のハンター（増え鬼で全員見つかったときの勝者） */
  first: Seat[];
  found: Seat[];
  winner: Winner | null;
  ready: Seat[];
  wishes: Seat[];
  /** 次の強制挑発までの秒（見つかっていない隠れる人ごと。探索のあいだだけ減り、ほかのフェーズでは止まる） */
  taunts: Partial<Record<Seat, number>>;
  clock: number;
  shots: Partial<Record<Seat, number>>;
  /** 弾数制限で、探索で外した数（ハンターごと）。増え鬼で途中からハンターになった人は 0 から */
  misses: Partial<Record<Seat, number>>;
  toots: Partial<Record<Seat, number>>;
  /** 試合の始めに隠れた人（ダブルでは全員）。ダブルでは残した体の持ち主 */
  hid: Seat[];
  /** ダブルで、探す人ごとの見つけた体の持ち主 */
  caught: Partial<Record<Seat, Seat[]>>;
  /** ダブルで、見つけた数がいまの数になった時刻（clock）。同じ数なら早く届いた人が上 */
  reached: Partial<Record<Seat, number>>;
  /** ダブルの勝者。null は勝者なし（決着の前も null） */
  champ: Seat | null;
  /** 小物の置き方の種。ロビーでは null（既定の置き方） */
  seed: number | null;
  /** ええやん（押した人 → 押された人）。1 試合 1 回 */
  likes: Partial<Record<Seat, Seat>>;
  /** 体が埋まっている秒（隠れタイムと探索のあいだだけ数える） */
  buried: Partial<Record<Seat, number>>;
  /** 見落としポイント（ハンター → 隠れる人 → 点） */
  overlook: Partial<Record<Seat, Partial<Record<Seat, number>>>>;
  /** 答え合わせで見せる、隠れた人のいた場所（親が答え合わせに入るときに入れる） */
  spots: Partial<Record<Seat, V3>>;
  /**
   * 許可がオフのあいだも選んだ体型は覚え、配るときに通常にする。許可をオンに戻したとき、
   * 子が選び直さなくても選んだ体型に戻る。ロビーの選びなので、試合をまたいで残す
   */
  bodies: Partial<Record<Seat, BodyType>>;
  /** 逆算チキンレースで隠れる番の順。抜けた人は外す */
  order: Seat[];
  /** 逆算チキンレースの今の番（order の番号） */
  turn: number;
  /** 逆算チキンレースの合計点 */
  scores: Partial<Record<Seat, number>>;
}

export const newMatch = (): Match => ({
  phase: 'lobby',
  left: 0,
  settings: DEFAULTS,
  roles: {},
  first: [],
  found: [],
  winner: null,
  ready: [],
  wishes: [],
  taunts: {},
  clock: 0,
  shots: {},
  misses: {},
  toots: {},
  hid: [],
  caught: {},
  reached: {},
  champ: null,
  seed: null,
  likes: {},
  buried: {},
  overlook: {},
  spots: {},
  bodies: {},
  order: [],
  turn: 0,
  scores: {}
});

function shuffle<T>(list: T[], rand: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function pickHunters(wishes: Seat[], members: Seat[], n: number, rand: () => number): Seat[] {
  const keen = shuffle(
    members.filter((s) => wishes.includes(s)),
    rand
  );
  const rest = shuffle(
    members.filter((s) => !wishes.includes(s)),
    rand
  );
  return [...keen, ...rest].slice(0, n).sort((a, b) => a - b);
}

export const seatsOf = (m: Match, role: Role): Seat[] =>
  (Object.keys(m.roles).map(Number) as Seat[]).filter((s) => m.roles[s] === role);

export const hiding = (m: Match): Seat[] => seatsOf(m, 'hider').filter((s) => !m.found.includes(s));

/**
 * 試合を始める。hunters を渡すと、そのうち members にいる席をハンターにする（CPU と遊ぶ）。
 * ハンターと隠れる人の両方が残らないときは、渡さなかったときと同じく台の希望で選ぶ
 */
export function start(
  m: Match,
  members: Seat[],
  settings: Settings,
  rand: () => number,
  hunters?: Seat[],
  bodies?: Partial<Record<Seat, BodyType>>
): void {
  const s = fit(settings, members.length);
  Object.assign(m.bodies, bodies);
  const double = s.mode === 'double';
  const race = s.mode === 'race';
  const chosen = (hunters ?? []).filter((seat) => members.includes(seat)).sort((a, b) => a - b);
  const fixed = chosen.length > 0 && chosen.length < members.length;
  // ダブルは全員が隠れてから全員で探すので、最初のハンターはいない
  const picked = double
    ? []
    : race
      ? members.slice(1)
      : fixed
        ? chosen
        : pickHunters(m.wishes, members, s.hunters, rand);
  const hiders = members.filter((seat) => !picked.includes(seat));
  Object.assign(m, {
    phase: 'intro',
    left: INTRO,
    settings: s,
    roles: Object.fromEntries(members.map((seat) => [seat, picked.includes(seat) ? 'hunter' : 'hider'])),
    first: picked,
    found: [],
    winner: null,
    ready: [],
    // 隠れタイムから答え合わせまで出し続ける（減るのは探索のあいだだけ）。間隔が 0 なら 0 のまま。
    // ダブルの探索では全員が探す人なので、強制挑発の時計を持たない
    taunts: double ? {} : Object.fromEntries(hiders.map((seat) => [seat, s.taunt])),
    shots: {},
    misses: {},
    toots: {},
    hid: hiders,
    caught: {},
    reached: {},
    champ: null,
    seed: 1 + Math.floor(rand() * SEEDS),
    likes: {},
    buried: {},
    overlook: {},
    spots: {},
    order: race ? [...members] : [],
    turn: 0,
    scores: {}
  } satisfies Partial<Match>);
}

function enter(m: Match, phase: Phase): void {
  m.phase = phase;
  m.ready = [];
  if (phase === 'intro') nextTurn(m);
  else if (phase === 'hide') m.left = m.settings.hide;
  else if (phase === 'search') {
    m.left = m.settings.mode === 'race' ? RACE_SEARCH : m.settings.search;
    // ダブルでは隠れた体を残して、隠れる人の全員が探す人になる（途中で来た観戦の人はそのまま）
    if (m.settings.mode === 'double') for (const s of seatsOf(m, 'hider')) m.roles[s] = 'hunter';
  } else if (phase === 'reveal') {
    m.left = m.settings.reveal;
    m.buried = {};
    if (m.settings.mode === 'race') scoreRace(m);
    else if (m.settings.mode === 'double') {
      m.winner = 'double';
      m.champ ??= leader(m);
    } else m.winner ??= hiding(m).length ? 'chameleon' : 'hunter';
  } else if (phase === 'lobby') {
    Object.assign(m, {
      left: 0,
      roles: {},
      first: [],
      found: [],
      winner: null,
      taunts: {},
      misses: {},
      hid: [],
      caught: {},
      reached: {},
      champ: null,
      seed: null,
      likes: {},
      buried: {},
      overlook: {},
      spots: {}
    } satisfies Partial<Match>);
  }
}

/** 逆算チキンレースの次の番。番の順の全員が探し、次の人だけが隠れる（抜けた人と途中で来た人は観戦） */
function nextTurn(m: Match): void {
  m.turn += 1;
  const hider = m.order[m.turn];
  const roles: Match['roles'] = Object.fromEntries(Object.keys(m.roles).map((s) => [s, 'out']));
  for (const s of m.order) roles[s] = s === hider ? 'hider' : 'hunter';
  Object.assign(m, {
    left: INTRO,
    roles,
    first: m.order.filter((s) => s !== hider),
    found: [],
    winner: null,
    taunts: { [hider]: m.settings.taunt },
    shots: {},
    toots: {},
    hid: [hider],
    caught: {},
    reached: {},
    champ: null,
    likes: {},
    buried: {},
    overlook: {},
    spots: {},
    misses: {}
  } satisfies Partial<Match>);
}

/** 逆算チキンレースの答え合わせ。隠れた人に見落としポイントの合計を足し、最後の番なら合計点のいちばん多い人の勝ち */
function scoreRace(m: Match): void {
  for (const h of m.hid) {
    const pts = Object.values(m.overlook).reduce((n, row) => n + (row?.[h] ?? 0), 0);
    m.scores[h] = (m.scores[h] ?? 0) + Math.floor(pts);
  }
  if (m.turn + 1 < m.order.length) {
    m.winner ??= hiding(m).length ? 'chameleon' : 'hunter';
    return;
  }
  m.winner = 'double';
  m.champ = m.order.reduce<Seat | null>(
    (best, s) => (best === null || (m.scores[s] ?? 0) > (m.scores[best] ?? 0) ? s : best),
    null
  );
}

/** 時間切れのダブルの勝者。見つけた数の多い人、同じ数なら先にその数に届いた人。誰も見つけていなければ null */
function leader(m: Match): Seat | null {
  let best: Seat | null = null;
  for (const [k, got] of Object.entries(m.caught)) {
    const seat = Number(k) as Seat;
    const n = got?.length ?? 0;
    if (!n) continue;
    const top = best === null ? 0 : (m.caught[best]?.length ?? 0);
    const earlier = (m.reached[seat] ?? Infinity) < (best === null ? Infinity : (m.reached[best] ?? Infinity));
    if (n > top || (n === top && earlier)) best = seat;
  }
  return best;
}

const NEXT: Record<Phase, Phase> = { lobby: 'lobby', intro: 'hide', hide: 'search', search: 'reveal', reveal: 'lobby' };

/** 逆算チキンレースは、番が残っていれば答え合わせから次の番の紹介へ進む */
const next = (m: Match): Phase =>
  m.phase === 'reveal' && m.settings.mode === 'race' && m.turn + 1 < m.order.length ? 'intro' : NEXT[m.phase];

/** 時計を進める。探索のあいだ、強制挑発の時計が 0 になった隠れる人を返す（その人が吹く） */
export function tick(m: Match, dt: number): Seat[] {
  m.clock += dt;
  if (m.phase === 'lobby') return [];
  const toots: Seat[] = [];
  if (m.phase === 'search' && m.settings.taunt)
    for (const seat of hiding(m)) {
      const left = (m.taunts[seat] ?? m.settings.taunt) - dt;
      m.taunts[seat] = left;
      if (left > EPS) continue;
      m.taunts[seat] = left + m.settings.taunt;
      m.toots[seat] = m.clock;
      toots.push(seat);
    }
  m.left = m.left - dt > EPS ? m.left - dt : 0;
  if (m.left === 0) enter(m, next(m));
  return toots;
}

/** もうええよ。いる人の全員が押したら、隠れタイムか答え合わせをすぐ終える */
export function ready(m: Match, seat: Seat, present: Seat[]): void {
  if (m.phase !== 'hide' && m.phase !== 'reveal') return;
  if (!m.ready.includes(seat)) m.ready = [...m.ready, seat];
  settle(m, present);
}

function settle(m: Match, present: Seat[]): void {
  if (!((m.phase === 'hide' || m.phase === 'reveal') && present.every((s) => m.ready.includes(s)))) return;
  // 逆算チキンレースは隠れタイムの終わりに隠れた姿を見せるので、飛ばしても見せる間は残す
  if (m.phase === 'hide' && m.settings.mode === 'race' && m.left > PREVIEW + EPS) m.left = PREVIEW;
  else enter(m, next(m));
}

export function wish(m: Match, seat: Seat, on: boolean): void {
  m.wishes = on ? [...new Set([...m.wishes, seat])] : m.wishes.filter((s) => s !== seat);
}

/** 切れた。通常と増え鬼のハンターは試合から抜け、いるハンターがいなくなったら答え合わせへ（通常と増え鬼は隠れる人の勝ち）。隠れる人の体はその場に残る */
export function leave(m: Match, seat: Seat, present: Seat[]): void {
  m.wishes = m.wishes.filter((s) => s !== seat);
  m.ready = m.ready.filter((s) => s !== seat);
  if (m.phase === 'lobby') return;
  if (m.settings.mode === 'race') {
    const i = m.order.indexOf(seat);
    // 抜けた人の番は飛ばす。今の番より前（今の番を含む）なら、次の番の位置を 1 つ戻す
    if (i >= 0) {
      m.order = m.order.filter((s) => s !== seat);
      if (i <= m.turn) m.turn -= 1;
    }
  }
  // ダブルでは全員が探す人なので、抜けても役を残し、戻れば見つけた数を持ったまま探し続ける
  if (m.roles[seat] === 'hunter' && m.settings.mode !== 'double') m.roles[seat] = 'out';
  // ダブルの隠れタイムまでは、まだ誰も探す人ではない
  const hunting =
    ['intro', 'hide', 'search'].includes(m.phase) && (m.settings.mode !== 'double' || m.phase === 'search');
  if (hunting && !seatsOf(m, 'hunter').some((s) => present.includes(s))) {
    if (m.settings.mode !== 'double') m.winner = 'chameleon';
    enter(m, 'reveal');
    return;
  }
  dry(m, present);
  settle(m, present);
}

/** 戻った・途中で来た。役を持っていた隠れる人はそのまま、持っていない人は観戦 */
export function join(m: Match, seat: Seat): void {
  if (m.phase !== 'lobby' && !m.roles[seat]) m.roles[seat] = 'out';
}

/** 弾数制限が効くか。ダブルは全員が探す人で、0 になっても勝つ側がいないので数えない */
const limited = (m: Match): boolean => m.settings.ammo > 0 && m.settings.mode !== 'double';

export const ammoOf = (m: Match, seat: Seat): number => Math.max(0, m.settings.ammo - (m.misses[seat] ?? 0));

/** いるハンターが全員 0 になったら、隠れる側の勝ちで答え合わせへ */
function dry(m: Match, present: Seat[]): void {
  if (!limited(m) || m.phase !== 'search') return;
  const live = seatsOf(m, 'hunter').filter((s) => present.includes(s));
  if (live.length && live.every((s) => ammoOf(m, s) === 0)) {
    m.winner = 'chameleon';
    enter(m, 'reveal');
  }
}

/** 探索で撃った弾がだれにも当たらなかった。撃つと 1 発使い、当てたらその 1 発が戻る、を外した数で数える */
export function missed(m: Match, seat: Seat, present: Seat[]): void {
  if (!limited(m) || m.phase !== 'search') return;
  m.misses[seat] = (m.misses[seat] ?? 0) + 1;
  dry(m, present);
}

export function shoot(m: Match, seat: Seat): boolean {
  if (m.roles[seat] !== 'hunter' || (m.phase !== 'search' && m.phase !== 'reveal')) return false;
  if (m.phase === 'search' && limited(m) && ammoOf(m, seat) === 0) return false;
  if (m.clock - (m.shots[seat] ?? -Infinity) < COOLDOWN - SHOT_SLACK - EPS) return false;
  m.shots[seat] = m.clock;
  return true;
}

export function hit(m: Match, seat: Seat, by?: Seat): boolean {
  if (m.settings.mode === 'double' || m.phase !== 'search' || m.roles[seat] !== 'hider' || m.found.includes(seat))
    return false;
  m.found = [...m.found, seat];
  if (m.settings.mode === 'race' && by !== undefined)
    m.scores[by] = (m.scores[by] ?? 0) + Math.ceil((RACE_FIND * m.left) / RACE_SEARCH);
  if (m.settings.mode === 'infect') m.roles[seat] = 'hunter';
  delete m.taunts[seat];
  delete m.buried[seat];
  if (!hiding(m).length) enter(m, 'reveal');
  return true;
}

/** ダブルで、by が seat の残した体を見つけた。初めてなら true。ほかの全員の体を見つけたら by の勝ちで答え合わせへ */
export function spot(m: Match, by: Seat, seat: Seat): boolean {
  if (m.settings.mode !== 'double' || m.phase !== 'search' || by === seat || !m.hid.includes(seat)) return false;
  const got = m.caught[by] ?? [];
  if (got.includes(seat)) return false;
  const next = [...got, seat];
  m.caught[by] = next;
  m.reached[by] = m.clock;
  if (m.hid.every((s) => s === by || next.includes(s))) {
    m.champ = by;
    enter(m, 'reveal');
  }
  return true;
}

/** ええやん。答え合わせのあいだ、隠れた人（自分のほか）へ 1 試合 1 回 */
export function like(m: Match, from: Seat, to: Seat): boolean {
  if (m.phase !== 'reveal' || from === to || m.likes[from] !== undefined || !m.hid.includes(to)) return false;
  m.likes[from] = to;
  return true;
}

/** 体が埋まっているか。隠れタイムと探索のあいだだけ秒を足し、解けたら 0 に戻す */
export function bury(m: Match, seat: Seat, on: boolean, dt: number): void {
  if (m.phase !== 'hide' && m.phase !== 'search') return;
  if (on) m.buried[seat] = (m.buried[seat] ?? 0) + dt;
  else delete m.buried[seat];
}

/** ハンター by が隠れる人 seat を見落とした点を足す（探索のあいだだけ） */
export function overlooked(m: Match, by: Seat, seat: Seat, pts: number): void {
  if (m.phase !== 'search') return;
  const row = (m.overlook[by] ??= {});
  row[seat] = (row[seat] ?? 0) + pts;
}

export function allow(m: Match, on: boolean): void {
  if (m.phase === 'lobby') m.settings = { ...m.settings, petit: on };
}

export function dress(m: Match, seat: Seat, body: BodyType): void {
  if (m.phase === 'lobby') m.bodies[seat] = body;
}

export const bodyIn = (m: Pick<Match, 'settings' | 'bodies'>, seat: Seat): BodyType =>
  (m.settings.petit && m.bodies[seat]) || 'normal';

export const scaleOf = (body: BodyType | undefined): number => (body === 'petit' ? PETIT : 1);

/** 体型が効くのはロビーと隠れる役のあいだだけ。増え鬼で見つかってハンターになった人も通常の体に戻る */
export const liveScale = (v: Pick<View, 'phase' | 'roles' | 'bodies'>, seat: Seat): number =>
  v.phase === 'lobby' || v.roles[seat] === 'hider' ? scaleOf(v.bodies[seat]) : 1;

/** 口笛。ロビーでは全員、試合中は見つかっていない隠れる人だけが、1 秒あけて吹ける。自分で吹くと強制挑発の時計が巻き戻る */
export function toot(m: Match, seat: Seat): boolean {
  const may = m.phase === 'lobby' || (m.roles[seat] === 'hider' && !m.found.includes(seat));
  if (!may || m.clock - (m.toots[seat] ?? -Infinity) < TOOT_GAP - EPS) return false;
  m.toots[seat] = m.clock;
  if (m.phase === 'search' && m.settings.taunt) m.taunts[seat] = m.settings.taunt;
  return true;
}

export interface View {
  phase: Phase;
  left: number;
  settings: Settings;
  roles: Partial<Record<Seat, Role>>;
  first: Seat[];
  found: Seat[];
  winner: Winner | null;
  ready: Seat[];
  wishes: Seat[];
  /** 次の強制挑発までの秒（切り上げ） */
  taunts: Partial<Record<Seat, number>>;
  hid: Seat[];
  caught: Partial<Record<Seat, Seat[]>>;
  reached: Partial<Record<Seat, number>>;
  champ: Seat | null;
  seed: number | null;
  /** ええやんを受けた数 */
  likes: Partial<Record<Seat, number>>;
  /** ええやんを押した人 */
  liked: Seat[];
  /** 体が埋まっている人 */
  buried: Seat[];
  /** 埋まったまま EXPOSE 秒たち、ハンターに場所を知らせる人 */
  exposed: Seat[];
  /** 見落としポイント（ハンター → 隠れる人 → 点、切り捨て） */
  overlook: Partial<Record<Seat, Partial<Record<Seat, number>>>>;
  spots: Partial<Record<Seat, V3>>;
  /** 体の動きの知らせには大きさを載せないので、各端末は席の体型をここから引く */
  bodies: Partial<Record<Seat, BodyType>>;
  /** 弾数制限のあるとき、ハンターごとの残りの弾。制限が無いかダブルなら空 */
  ammo: Partial<Record<Seat, number>>;
  /** 逆算チキンレースで隠れる番の順 */
  order: Seat[];
  /** 逆算チキンレースの今の番（order の番号） */
  turn: number;
  /** 逆算チキンレースの合計点 */
  scores: Partial<Record<Seat, number>>;
}

export function view(m: Match): View {
  const { phase, settings, roles, first, found, winner, ready, wishes, hid, caught, reached, champ, seed } = m;
  const taunts = Object.fromEntries(Object.entries(m.taunts).map(([s, v]) => [s, Math.ceil(v ?? 0)]));
  const likes: Partial<Record<Seat, number>> = {};
  for (const to of Object.values(m.likes)) if (to) likes[to] = (likes[to] ?? 0) + 1;
  const liked = Object.keys(m.likes).map(Number) as Seat[];
  const buried = Object.keys(m.buried).map(Number) as Seat[];
  const exposed = buried.filter((s) => (m.buried[s] ?? 0) >= EXPOSE - EPS);
  const overlook = Object.fromEntries(
    Object.entries(m.overlook).map(([h, row]) => [
      h,
      Object.fromEntries(Object.entries(row ?? {}).map(([s, v]) => [s, Math.floor(v ?? 0)]))
    ])
  ) as View['overlook'];
  return {
    phase,
    left: m.left,
    settings,
    roles,
    first,
    found,
    winner,
    ready,
    wishes,
    taunts,
    hid,
    caught,
    reached,
    champ,
    seed,
    likes,
    liked,
    buried,
    exposed,
    overlook,
    spots: m.spots,
    bodies: m.settings.petit ? { ...m.bodies } : {},
    ammo: limited(m) ? Object.fromEntries(seatsOf(m, 'hunter').map((s) => [s, ammoOf(m, s)])) : {},
    order: m.order,
    turn: m.turn,
    scores: m.scores
  };
}
