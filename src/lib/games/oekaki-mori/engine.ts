import type { Seat } from '#asobibako/lib/net/party.svelte.ts';
import { judge, type Verdict } from './kana';
import { WORDS } from './words';

export type Mode = 'egokoro' | 'hayaoshi';

export type Length = 'short' | 'normal' | 'long';
/** お題の字数の上限。null は ぜんぶ。小さい字と「ー」も 1 字に数える */
export type Chars = 3 | 4 | null;

/** 字数で絞ったお題。絞ると 1 つも残らないときは絞らない */
export function fit(words: readonly string[], chars: Chars): readonly string[] {
  if (chars === null) return words;
  const kept = words.filter((w) => [...w].length <= chars);
  return kept.length ? kept : words;
}
/** ひとりが描く回数と描く時間。はやおし検定は早く押すほど点が高く、長く描かせる必要がない */
export const LENGTHS: Record<Length, { rounds: number; draw: Record<Mode, number> }> = {
  short: { rounds: 1, draw: { egokoro: 60, hayaoshi: 45 } },
  normal: { rounds: 2, draw: { egokoro: 90, hayaoshi: 60 } },
  long: { rounds: 3, draw: { egokoro: 120, hayaoshi: 80 } }
};
/** お題を描く人に見せてから描き始めるまで */
export const READY_S = 3;
export const REVEAL_S = 3;
/** はやおし検定で、押した人が候補を選ぶ時間 */
export const ANSWER_S = 5;
/** 2 人で遊んでいて 1 人が切れたとき、親が呼び直すのを待つ秒。過ぎたら遊びを終える */
export const GRACE_S = 60;
/** 描く時間に対するこの割合が残ったら 1 文字ずつ見せる（エゴコロクイズだけ）。ふつうの 90 秒では残り 45 秒と 20 秒 */
export const HINTS = [
  [1, 2],
  [2, 9]
] as const;
export const POINTS = { first: 3, second: 2, drawer: 2 } as const;
/** はやおし検定で、押したときの描く残り時間が描く時間のこの割合以上ならこの点 */
export const BUZZ_POINTS = [
  [2 / 3, 3],
  [1 / 3, 2],
  [0, 1]
] as const;

export type Phase = 'ready' | 'draw' | 'reveal' | 'done';

/** 親だけが持つ。子へは view() で人ごとに見せる分だけを渡す */
export interface Quiz {
  mode: Mode;
  length: Length;
  chars: Chars;
  players: Seat[];
  /** 抜けた人の点も結果に残すので、players とは別に持つ */
  scores: Record<number, number>;
  /** 描く人の並び。抜けた人のこれからの番は消す */
  order: Seat[];
  turn: number;
  phase: Phase;
  /** いまの段階の残り秒 */
  left: number;
  word: string;
  /** 見せた字の位置 */
  hints: number[];
  /** 当てた人を当てた順に */
  solved: Seat[];
  used: string[];
  /** はやおし検定で、いま答えている人 */
  buzzer: Seat | null;
  answerLeft: number;
  /** 押したときの描く残り秒。点はこれで決める */
  buzzedAt: number;
  options: string[];
  /** おてつきの人 */
  out: Seat[];
  /** 2 人で遊んでいて 1 人が切れたあと、遊びを終えるまでの残り秒。0 なら待っていない */
  wait: number;
}

export function drawer(s: Quiz): Seat {
  return s.order[Math.min(s.turn, s.order.length - 1)];
}

const guessers = (s: Quiz) => s.players.filter((p) => p !== drawer(s));

function pickWord(s: Quiz, rand: () => number, words: readonly string[]): string {
  const all = fit(words, s.chars);
  let pool = all.filter((w) => !s.used.includes(w));
  if (!pool.length) {
    s.used = [];
    pool = [...all];
  }
  const word = pool[Math.floor(rand() * pool.length)];
  s.used.push(word);
  return word;
}

function begin(s: Quiz, turn: number, rand: () => number, words: readonly string[]) {
  s.turn = turn;
  s.hints = [];
  s.solved = [];
  s.out = [];
  s.buzzer = null;
  s.options = [];
  if (turn >= s.order.length) {
    s.phase = 'done';
    s.word = '';
    return;
  }
  s.phase = 'ready';
  s.left = READY_S;
  s.word = pickWord(s, rand, words);
}

export function create(
  players: Seat[],
  rand = Math.random,
  words: readonly string[] = WORDS,
  mode: Mode = 'egokoro',
  length: Length = 'normal',
  chars: Chars = null
): Quiz {
  const s: Quiz = {
    mode,
    length,
    chars,
    players: [...players],
    scores: Object.fromEntries(players.map((p) => [p, 0])),
    order: Array.from({ length: LENGTHS[length].rounds }, () => players).flat(),
    turn: 0,
    phase: 'ready',
    left: 0,
    word: '',
    hints: [],
    solved: [],
    used: [],
    buzzer: null,
    answerLeft: 0,
    buzzedAt: 0,
    options: [],
    out: [],
    wait: 0
  };
  begin(s, 0, rand, words);
  return s;
}

export function start(s: Quiz, by: Seat): boolean {
  if (s.phase !== 'ready' || by !== drawer(s)) return false;
  s.phase = 'draw';
  s.left = LENGTHS[s.length].draw[s.mode];
  return true;
}

function reveal(s: Quiz) {
  s.phase = 'reveal';
  s.left = REVEAL_S;
  s.buzzer = null;
  s.options = [];
}

export function guess(s: Quiz, by: Seat, text: string): Verdict | null {
  if (
    s.mode !== 'egokoro' ||
    s.phase !== 'draw' ||
    by === drawer(s) ||
    !s.players.includes(by) ||
    s.solved.includes(by)
  )
    return null;
  const verdict = judge(s.word, text);
  if (verdict !== 'right') return verdict;
  s.solved.push(by);
  s.scores[by] += s.solved.length === 1 ? POINTS.first : POINTS.second;
  s.scores[drawer(s)] += POINTS.drawer;
  if (guessers(s).every((p) => s.solved.includes(p))) reveal(s);
  return verdict;
}

export function buzz(s: Quiz, by: Seat, rand = Math.random, words: readonly string[] = WORDS): boolean {
  if (
    s.mode !== 'hayaoshi' ||
    s.phase !== 'draw' ||
    s.buzzer !== null ||
    by === drawer(s) ||
    !s.players.includes(by) ||
    s.out.includes(by)
  )
    return false;
  s.buzzer = by;
  s.answerLeft = ANSWER_S;
  s.buzzedAt = s.left;
  // 字数で絞った中から選び、足りなければ全体から足す（候補が 4 つに満たないと、残った 1 つで答えが分かる）
  const near = fit(words, s.chars).filter((w) => w !== s.word);
  const far = words.filter((w) => w !== s.word && !near.includes(w));
  const options = [s.word];
  for (const pool of [near.slice(), far.slice()])
    while (options.length < 4 && pool.length) options.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  // 正解の位置で見当がつかないよう、毎回並びを混ぜる
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  s.options = options;
  return true;
}

/** 答えている人をおてつきにする。当てる人が全員おてつきならターンを終える */
function miss(s: Quiz) {
  if (s.buzzer !== null) s.out.push(s.buzzer);
  s.buzzer = null;
  s.options = [];
  if (guessers(s).every((p) => s.out.includes(p))) reveal(s);
}

export function answer(s: Quiz, by: Seat, index: number): 'right' | 'wrong' | null {
  if (s.phase !== 'draw' || by !== s.buzzer || !s.options[index]) return null;
  if (s.options[index] !== s.word) {
    miss(s);
    return 'wrong';
  }
  s.solved = [by];
  const ratio = s.buzzedAt / LENGTHS[s.length].draw[s.mode];
  s.scores[by] += BUZZ_POINTS.find(([at]) => ratio >= at)![1];
  s.scores[drawer(s)] += POINTS.drawer;
  reveal(s);
  return 'right';
}

/** 答える時間が切れて、おてつきになった人がいればその人を返す（全員への知らせに使う） */
export function tick(s: Quiz, dt: number, rand = Math.random, words: readonly string[] = WORDS): Seat | null {
  if (s.phase === 'done') return null;
  // 待つあいだは時計を止める。戻った人が、止めたところから同じ番を続けられるように
  if (s.wait > 0) {
    s.wait -= dt;
    if (s.wait <= 0) s.phase = 'done';
    return null;
  }
  s.left -= dt;
  if (s.phase === 'ready') {
    if (s.left <= 0) start(s, drawer(s));
    return null;
  }
  if (s.phase === 'reveal') {
    if (s.left <= 0) begin(s, s.turn + 1, rand, words);
    return null;
  }
  let late: Seat | null = null;
  if (s.mode === 'egokoro') {
    const n = [...s.word].length;
    const draw = LENGTHS[s.length].draw[s.mode];
    // 割り算を後にして、ふつうでぴったり 45 と 20 になるようにする
    const at = ([num, den]: readonly [number, number]) => (draw * num) / den;
    if (s.hints.length === 0 && s.left <= at(HINTS[0])) s.hints.push(0);
    if (s.hints.length === 1 && s.left <= at(HINTS[1]) && n > 2) s.hints.push(1 + Math.floor(rand() * (n - 1)));
  } else if (s.buzzer !== null) {
    s.answerLeft -= dt;
    if (s.answerLeft <= 0) {
      late = s.buzzer;
      miss(s);
    }
  }
  if (s.phase === 'draw' && s.left <= 0) reveal(s);
  return late;
}

export function leave(s: Quiz, seat: Seat, rand = Math.random, words: readonly string[] = WORDS): void {
  if (!s.players.includes(seat)) return;
  const wasDrawing = drawer(s) === seat && (s.phase === 'ready' || s.phase === 'draw');
  s.players = s.players.filter((p) => p !== seat);
  // 2 人のときは呼び直せば戻れるので、番も描く順も残して待つ。戻らなければ tick が終える
  if (s.phase !== 'done' && s.players.length < 2) {
    s.wait = GRACE_S;
    return;
  }
  s.order = s.order.filter((p, i) => i <= s.turn || p !== seat);
  if (s.phase === 'done') return;
  if (wasDrawing) return begin(s, s.turn + 1, rand, words);
  if (s.phase !== 'draw') return;
  if (s.buzzer === seat) {
    s.buzzer = null;
    s.options = [];
  }
  const settled = s.mode === 'egokoro' ? s.solved : s.out;
  if (guessers(s).every((p) => settled.includes(p))) reveal(s);
}

/** 抜けた人（か途中から来た人）を当てる人として加え、待っていればやめる。3 人の遊びで抜けたときに消した描く番は、終わる時間が読めなくなるので戻さない */
export function rejoin(s: Quiz, seat: Seat): void {
  if (s.phase === 'done' || s.players.includes(seat)) return;
  s.players = [...s.players, seat].sort((a, b) => a - b);
  s.scores[seat] ??= 0;
  s.wait = 0;
}

export interface View {
  mode: Mode;
  phase: Phase;
  turn: number;
  turns: number;
  drawer: Seat;
  players: Seat[];
  scores: Record<number, number>;
  /** 切り上げた残り秒 */
  left: number;
  /** 描く人（準備と描く時間）・当てた人・答えを見せる時間の全員にだけ */
  word: string | null;
  /** エゴコロクイズで当てる人に見せる字数とヒント。見せていない字は「○」。はやおし検定は空 */
  mask: string;
  solved: Seat[];
  buzzer: Seat | null;
  answerLeft: number;
  /** 答えている本人にだけ */
  options: string[] | null;
  out: Seat[];
  /** 2 人で遊んでいて 1 人が切れたとき、遊びを終えるまでの残り秒（切り上げ）。待っていなければ 0 */
  wait?: number;
}

export function view(s: Quiz, seat: Seat): View {
  const mine = drawer(s) === seat;
  const playing = s.phase === 'ready' || s.phase === 'draw';
  const knows = s.phase === 'reveal' || (playing && (mine || s.solved.includes(seat)));
  return {
    mode: s.mode,
    phase: s.phase,
    turn: s.turn,
    turns: s.order.length,
    drawer: drawer(s),
    players: [...s.players],
    scores: { ...s.scores },
    left: Math.max(0, Math.ceil(s.left)),
    word: knows ? s.word : null,
    mask: s.mode === 'egokoro' ? [...s.word].map((ch, i) => (s.hints.includes(i) ? ch : '○')).join('') : '',
    solved: [...s.solved],
    buzzer: s.buzzer,
    answerLeft: Math.max(0, Math.ceil(s.answerLeft)),
    options: s.buzzer === seat ? [...s.options] : null,
    out: [...s.out],
    wait: Math.max(0, Math.ceil(s.wait))
  };
}
