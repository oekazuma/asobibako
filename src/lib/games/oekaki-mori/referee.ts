import { animate } from '#asobibako/lib/loop.ts';
import type { Message } from '#asobibako/lib/net/link.ts';
import type { Party, Seat } from '#asobibako/lib/net/party.svelte.ts';
import {
  answer,
  buzz,
  create,
  drawer,
  guess,
  leave,
  rejoin,
  start,
  tick,
  view,
  type Chars,
  type Length,
  type Mode,
  type Quiz
} from './engine';
import { stampOf } from './stamps';
import { isInk } from './strokes';
import { WORDS } from './words';

/** 1 人がスタンプを続けて送れる間隔 */
const STAMP_MS = 1500;

/**
 * 親の端末だけで動く。遊ぶ人の操作を受けてルールを進め、人ごとの見え方を配る。
 * 見え方は前に送ったものと変わったときだけ送る（残り秒が 1 秒変わるたびに 1 回ほど）
 */
export class Referee {
  readonly #party: Party;
  #state: Quiz | null = null;
  #sent = new Map<Seat, string>();
  #stop: (() => void)[] = [];
  readonly #now: () => number;
  #stamped = new Map<Seat, number>();
  /** 当てる人ごとのいまの打っている字。50 音盤は番が替わっても空の字を送らないので、打った番も覚えて古い字を見分ける */
  #typed = new Map<Seat, { turn: number; text: string }>();

  constructor(party: Party, now: () => number = () => performance.now()) {
    this.#party = party;
    this.#now = now;
  }

  start(mode: Mode, length: Length = 'normal', chars: Chars = null): void {
    this.#state = create(this.#party.members, Math.random, WORDS, mode, length, chars);
    this.#stop.push(
      this.#party.onAct((message, from) => this.#act(message, from)),
      animate((dt) => {
        if (!this.#state) return;
        const late = tick(this.#state, dt);
        if (late !== null) this.#party.tell('all', { t: 'bubble', seat: late, text: 'じかんぎれ', note: true });
        this.#push();
      })
    );
    this.#push();
  }

  stop(): void {
    for (const stop of this.#stop.splice(0)) stop();
    this.#state = null;
  }

  #act(message: Message, from: Seat) {
    const s = this.#state;
    if (!s) return;
    if (message.t === 'start') start(s, from);
    else if (message.t === 'ink') {
      // 描く人の端末は自分で描いているので、ほかの人にだけ配る
      if (s.phase !== 'draw' || from !== drawer(s) || !isInk(message.ink)) return;
      for (const seat of this.#party.members) if (seat !== from) this.#party.tell(seat, message);
    } else if (message.t === 'guess') {
      const text = String(message.text);
      const verdict = guess(s, from, text);
      if (verdict === 'wrong') this.#party.tell('all', { t: 'bubble', seat: from, text });
      else if (verdict === 'close') this.#party.tell(from, { t: 'close' });
    } else if (message.t === 'buzz') buzz(s, from);
    else if (message.t === 'answer') {
      const index = Number(message.index);
      const text = s.options[index];
      if (answer(s, from, index) === 'wrong') this.#party.tell('all', { t: 'bubble', seat: from, text });
    } else if (message.t === 'join') {
      rejoin(s, from);
      // 戻った子の画面は何も持っていないので、前に送った見え方と同じでも送り直す
      this.#sent.delete(from);
      // 打っている人の ● は字が変わるまで届かないので、いまの番の分を送り直す
      if (s.phase === 'draw')
        for (const [seat, typed] of this.#typed)
          if (seat !== from && typed.turn === s.turn) this.#tellTyping(s, from, seat, typed.text);
    } else if (message.t === 'typing') return this.#typing(s, from, String(message.text));
    else if (message.t === 'stamp') return this.#stamp(s, from, String(message.id));
    else if (message.t === 'leave') {
      leave(s, from);
      this.#typed.delete(from);
      // 打っている途中で切れた人の ● が、番の終わりまで残らないようにする
      for (const seat of this.#party.members)
        if (seat !== from) this.#party.tell(seat, { t: 'typing', seat: from, text: '' });
    }
    this.#push();
  }

  /** 当てる人のスタンプを全員へ配る。小さい子の連打で画面が埋まらないよう、1 人 1.5 秒に 1 つまで */
  #stamp(s: Quiz, from: Seat, id: string) {
    if (s.phase !== 'draw' || from === drawer(s) || !stampOf(id)) return;
    const now = this.#now();
    if (now - (this.#stamped.get(from) ?? -Infinity) < STAMP_MS) return;
    this.#stamped.set(from, now);
    this.#party.tell('all', { t: 'stamp', seat: from, id });
  }

  /** 空の字は、当てたあとや描く時間のあとでも配る。50 音盤は答えを送ってから空を知らせるので、捨てると ● が残る */
  #typing(s: Quiz, from: Seat, text: string) {
    if (s.mode !== 'egokoro' || from === drawer(s)) return;
    if (text && (s.phase !== 'draw' || s.solved.includes(from))) return;
    if (text) this.#typed.set(from, { turn: s.turn, text });
    else this.#typed.delete(from);
    for (const seat of this.#party.members) if (seat !== from) this.#tellTyping(s, seat, from, text);
  }

  /** 描く人には打っている字をそのまま、ほかの当てる人には字数だけ見せる（字が見えると答えがばれる） */
  #tellTyping(s: Quiz, to: Seat, from: Seat, text: string) {
    this.#party.tell(to, { t: 'typing', seat: from, text: to === drawer(s) ? text : '●'.repeat([...text].length) });
  }

  #push() {
    const s = this.#state;
    if (!s) return;
    for (const seat of this.#party.members) {
      const next = view(s, seat);
      const key = JSON.stringify(next);
      if (this.#sent.get(seat) === key) continue;
      this.#sent.set(seat, key);
      this.#party.tell(seat, { t: 'view', view: next });
    }
  }
}
