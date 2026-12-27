import type { Message } from '#asobibako/lib/net/link.ts';
import type { Party } from '#asobibako/lib/net/party.svelte.ts';
import { ANIMALS, type AnimalId } from './animals';
import type { AchievementDef } from './achievements';
import { openChest, type Reward } from './chest';
import { heroRun, recordRun, runOf, type HeroRun } from './coop-run';
import { loadRecords, ranksOf, saveRecords } from './records';
import { anyChest, anyPending } from './heroes';
import { Prompts } from './prompts.svelte';
import { apply, choices, isFiller, type Choice } from './choices';
import { keyOf, parseKey, type GearKey } from './gear';
import { applySnap, COOP_VERSION, lerpSnap, makeSnap, type Snap } from './snap';
import { Timeline } from '#asobibako/lib/net/timeline.ts';
import { NEVER, pressLink } from './link';
import type { Ranks } from './upgrades';
import { holdInRing } from './fairy';
import { PLAYER_R, pushOut } from './obstacles';
import { HASTE } from './shrines';
import { STORM_PUSH } from './storm';
import { wadeFactor } from './tide';
import { addHero, BASE_SPEED, createWorld, SLOW, type GameEvent, type RunSummary, type World } from './world';

/** 親が様子を送る間（秒）と、子が自分の位置を送る間 */
const SNAP_EVERY = 0.05;
const MOVE_EVERY = 1 / 30;
/**
 * 届いた様子と位置は、送った時刻でこれだけ遅らせて前後の 2 つのあいだをつなぐ（届く間のむらで相棒や敵がカクつかないように）。
 * 親の端末の子の位置は当たりにも使うので、短めにする
 */
const DELAY_MS = 100;
const MOVE_DELAY_MS = 60;
/** 親が切れたときのために、子のぶんのまとめを送る間（秒） */
const KEEP_EVERY = 10;

/** リザルトに見せるまとめと、その回に達成した実績 */
export interface Outcome {
  run: RunSummary;
  got: AchievementDef[];
}

/** 相手を待っているときの帯の文字（待っていなければ空） */
export function waitText(w: World, guest: boolean): string {
  if (w.over === 'clear' && guest) return 'おやが えらんでいます…';
  return anyPending(w) || anyChest(w) ? 'なかまが えらんでいます…' : '';
}

/** 届いたまとめを記録に入れて保存する。延長戦の 2 回めは first に足して見せる */
function store(sent: HeroRun, first: Outcome | null): Outcome {
  const r = loadRecords();
  const out = recordRun(r, sent, first?.run ?? null, first?.got ?? []);
  saveRecords(r);
  return out;
}
const GUEST = 2;
/** 子の 3 択への返事 */
const PICKS = new Set(['choose', 'reroll', 'skip', 'banish']);

export interface Me {
  animal: AnimalId;
  ranks: Ranks;
  gear: GearKey[];
}

interface Move {
  x: number;
  y: number;
  facing: 1 | -1;
  aimX: number;
  aimY: number;
  moving: boolean;
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** 子から届いた位置。数でない値が入ると、親の World の子の動物の座標と、届いた時刻の並び（Timeline）が壊れる */
const isMove = (m: Message): m is Message & Move & { ms: number } =>
  fin(m.ms) &&
  fin(m.x) &&
  fin(m.y) &&
  fin(m.aimX) &&
  fin(m.aimY) &&
  (m.facing === 1 || m.facing === -1) &&
  typeof m.moving === 'boolean';

/** 子が選んだもの。知らない動物は断り、段と装備は保存を読むときと同じく知っているものだけにする */
function meOf(m: Message): Me | null {
  if (!ANIMALS.some((a) => a.id === m.animal)) return null;
  const gear = (Array.isArray(m.gear) ? m.gear : []).flatMap((k) => {
    const p = typeof k === 'string' ? parseKey(k) : null;
    return p ? [keyOf(p.def.id, p.rarity)] : [];
  });
  return { animal: m.animal as AnimalId, ranks: ranksOf(m.ranks), gear };
}

/** 親の端末。World を進め、子の位置を受け取り、様子を送る */
export type Pauser = 'host' | 'guest' | null;

export class CoopHost {
  /** 子が動物を選んだ */
  ready = false;
  /** 子が選んだ動物・パワーアップ・装備 */
  guest: Me | null = null;
  /** 止めた人。止めた人の「つづける」で再開する */
  paused: Pauser = null;
  readonly #party: Party;
  #w: World | null = null;
  readonly #moves = new Timeline<Move>();
  #events: GameEvent[] = [];
  #acc = 0;
  /** 終わったときのリザルト（親の動物のぶん） */
  result: Outcome | null = null;
  /** 10:00 のクリアで記録したぶん（延長戦の 2 回めの記録で足す） */
  #first: Outcome | null = null;
  #keep = 0;
  /** 子へ送って返事を待っているもの（返事の前に同じ 3 択を送り直さない） */
  #asked: 'offer' | 'rewards' | null = null;
  #options: Choice[] = [];

  constructor(party: Party) {
    this.#party = party;
    let version = false;
    party.onAct((m, from) => {
      if (m.t === 'hi') {
        version = m.v === COOP_VERSION;
        if (!version) party.tell(from, { t: 'coop-mismatch' });
      } else if (m.t === 'pick') {
        const me = meOf(m);
        if (!version || !me) return;
        this.guest = me;
        this.ready = true;
        party.tell(from, { t: 'picked' });
      } else if (m.t === 'move') {
        if (!this.paused && isMove(m)) this.#moves.push(m.ms, performance.now(), m);
      } else if (m.t === 'quit') {
        // 抜ける前に子のぶんを記録させる。決着したあと（延長戦を聞いているあいだ）は記録済みなので送らない
        const w = this.#w;
        if (w?.heroes[1] && !w.heroes[1].gone && !w.over) {
          // 自分で抜けたので、延長戦なら引き上げたことにする（拾った券を持ち帰る）
          const ot = w.overtime;
          const was = ot?.retreat ?? false;
          if (ot) ot.retreat = true;
          this.#party.tell(GUEST, { t: 'record', run: heroRun(w, 1), final: true } as unknown as Message);
          if (ot) ot.retreat = was;
        }
        this.#drop();
      } else if (m.t === 'leave') this.#drop();
      else if (m.t === 'link') {
        // 止めているあいだはゲームの時刻が進まないので、そのあいだの押しを数えると再開後の押しと合わさってしまう
        if (this.#w?.heroes[1] && !this.paused) pressLink(this.#w, 1);
      } else if (m.t === 'pause') this.#pause('guest');
      else if (m.t === 'resume') {
        if (this.paused === 'guest') this.#resume();
      } else this.#answer(m);
    });
  }

  /** 子が宝箱を開けている（宝箱は開けたときに数が減るので、閉じるまでは 2 人とも止める） */
  get busy(): boolean {
    return this.#asked === 'rewards';
  }

  /** 親が連携の技のボタンを押した */
  link(): void {
    if (this.#w && !this.paused) pressLink(this.#w, 0);
  }

  pause(): void {
    this.#pause('host');
  }

  /** 子が抜けた・切れた。子の動物は倒れたままにして描かず、残っている 3 択と宝箱を消して、親は 1 人で続ける */
  #drop(): void {
    this.guest = null;
    this.ready = false;
    const w = this.#w;
    const h = w?.heroes[1];
    if (!w || !h || h.gone) return;
    h.gone = h.down = true;
    h.pending = h.chests = h.big = 0;
    // 1 匹では動かせないので、残すと消えるまで運べない宝箱が見え続ける
    w.carry = null;
    this.#asked = null;
    if (this.paused === 'guest') this.paused = null;
    if (!w.over && w.heroes.every((x) => x.down)) w.over = 'dead';
  }

  resume(): void {
    if (this.paused === 'host') this.#resume();
  }

  #pause(by: 'host' | 'guest'): void {
    if (this.paused) return;
    this.paused = by;
    // 止まっているあいだはゲームの時刻が進まないので、前の押しを残すと再開後の押しと 1.5 秒以内に見えてしまう
    if (this.#w) this.#w.link.press = [NEVER, NEVER];
    this.#party.tell(GUEST, { t: 'pause', by });
  }

  /** 止まっていたあいだの子の位置は捨てる（再開した瞬間に、その位置へ飛ばないように） */
  #resume(): void {
    this.paused = null;
    this.#moves.clear();
    this.#party.tell(GUEST, { t: 'resume' });
  }

  /** 子の動物（cur = 1）に、子の端末で選んだものを当てる。3 択を引き直したら送り直す */
  #answer(m: Message): void {
    const w = this.#w;
    if (!w) return;
    if (m.t === 'close') {
      if (this.#asked === 'rewards') this.#asked = null;
      return;
    }
    if (!w.heroes[1] || this.#asked !== 'offer' || !PICKS.has(m.t)) return;
    w.cur = 1;
    try {
      const c = this.#options[m.i as number];
      if (m.t === 'choose' && c) {
        apply(w, c);
        this.#asked = null;
      } else if (m.t === 'skip' && w.skips > 0) {
        w.skips -= 1;
        w.pending = Math.max(0, w.pending - 1);
        this.#asked = null;
      } else if (m.t === 'reroll' && w.rerolls > 0) {
        w.rerolls -= 1;
        this.#offer();
      } else if (m.t === 'banish' && c && w.banishes > 0 && !isFiller(c)) {
        w.banishes -= 1;
        w.banished.push(`${c.kind}:${c.id}`);
        this.#offer();
      } else this.#offer();
    } finally {
      w.cur = 0;
    }
  }

  /** 子の動物の 3 択を引いて送る（cur = 1 で呼ぶ） */
  #offer(): void {
    const w = this.#w!;
    this.#options = choices(w);
    this.#asked = 'offer';
    const tools = { rerolls: w.rerolls, skips: w.skips, banishes: w.banishes };
    this.#party.tell(GUEST, { t: 'offer', options: this.#options, tools } as unknown as Message);
  }

  /** 子の動物を足して、子に始めを知らせる。子は親と同じ種とステージで、描くための World を作る */
  start(w: World, seed = 1, stage = 'forest'): void {
    this.#w = w;
    this.#asked = null;
    this.#moves.clear();
    this.#events = [];
    this.result = this.#first = null;
    this.#keep = 0;
    // 子が抜けたあとのもう一度は、親が 1 人で遊ぶ。前の回の result を残すと finish が記録しない
    if (!this.guest) return;
    addHero(w, this.guest.animal, this.guest.ranks, this.guest.gear);
    this.#party.tell(GUEST, { t: 'start', seed, stage, animal: w.heroes[0].animal.id });
  }

  /** step の前。子の位置を 2 匹めに書き、子の動物の宝箱と 3 択を子へ送る（宝箱を先に開ける） */
  before(now = performance.now()): void {
    const w = this.#w;
    const h = w?.heroes[1];
    if (!w || !h || h.gone) return;
    const m = this.#moves.at(now, MOVE_DELAY_MS);
    if (m && !h.down) {
      const p = h.player;
      p.x = m.a.x + (m.b.x - m.a.x) * m.t;
      p.y = m.a.y + (m.b.y - m.a.y) * m.t;
      ({ facing: p.facing, aimX: p.aimX, aimY: p.aimY, moving: p.moving } = m.b);
    }
    if (this.#asked || (h.chests <= 0 && h.pending <= 0)) return;
    w.cur = 1;
    try {
      if (h.chests > 0) {
        this.#asked = 'rewards';
        this.#party.tell(GUEST, { t: 'rewards', rewards: openChest(w) } as unknown as Message);
      } else this.#offer();
    } finally {
      w.cur = 0;
    }
  }

  /**
   * 決着したら呼ぶ。親の動物のぶんを記録し、子の動物のぶんのまとめを子へ送る。
   * 10:00 のクリアで延長戦を聞く前は final を false にし、選ばなければ end を呼ぶ
   */
  finish(final: boolean): void {
    const w = this.#w;
    if (!w || this.result) return;
    const out = store(heroRun(w, 0), this.#first);
    if (final) this.result = out;
    else this.#first = out;
    if (w.heroes[1] && !w.heroes[1].gone)
      this.#party.tell(GUEST, { t: 'record', run: heroRun(w, 1), final } as unknown as Message);
  }

  /** 延長戦を選ばずに終える */
  end(): void {
    this.result = this.#first;
    this.#party.tell(GUEST, { t: 'end' });
  }

  /** step のあと。出来事をためて、決まった間ごとに様子を送る */
  after(dt: number): void {
    const w = this.#w;
    if (!w) return;
    this.#keep += dt;
    if (this.#keep >= KEEP_EVERY && w.heroes[1] && !w.heroes[1].gone && !w.over) {
      this.#keep = 0;
      this.#party.tell(GUEST, { t: 'keep', run: heroRun(w, 1) } as unknown as Message);
    }
    this.#events.push(...w.events);
    this.#acc += dt;
    if (this.#acc < SNAP_EVERY) return;
    this.#acc = 0;
    this.#party.tell(GUEST, { t: 'snap', ms: performance.now(), s: makeSnap(w, this.#events) } as Message);
    this.#events = [];
  }
}

/** 子の端末。自分の動物を動かして位置を送り、届いた様子を描くための World に写す */
export class CoopGuest {
  view: World | null = null;
  /** 子の端末の 3 択・宝箱・演出。選んだものは親へ送る */
  prompts: Prompts | null = null;
  paused: Pauser = null;
  mismatch = false;
  result: Outcome | null = null;
  #first: Outcome | null = null;
  /** 親から最後に届いた、自分のぶんのまとめ（親が切れたときに記録する） */
  kept: HeroRun | null = null;
  /** この回を抜けた（リザルトがあれば出し、無ければそのまま戻る） */
  done = false;
  /** 画面に残っている移動の指。3 択と宝箱は、この指が離れた直後も押せなくする（合成 click を捨てる） */
  #finger: number | null = null;
  readonly #party: Party;
  readonly #snaps = new Timeline<Snap>();
  #shown: Snap | null = null;
  /** 前のフレームで 2 つのあいだをつないだ（a を書き直さないと、a だけを見せるときに寄せた位置が残る） */
  #mixed = false;
  #sent = 0;

  /** 親が受け取った（子の画面を「おやが えらんでいます」にする） */
  picked = false;
  #me: Me | null = null;

  /** me を渡すと、すぐに動物も選ぶ */
  constructor(party: Party, me?: Me) {
    this.#party = party;
    party.onTell((m) => {
      if (m.t === 'coop-mismatch') this.mismatch = true;
      else if (m.t === 'picked') this.picked = true;
      else if (m.t === 'start' && this.#me) {
        const me = this.#me;
        const view = createWorld(m.animal as AnimalId, m.seed as number, { w: 260, h: 380 }, {}, m.stage as string);
        addHero(view, me.animal, me.ranks, me.gear);
        view.cur = 1;
        this.view = view;
        this.prompts?.stop();
        this.prompts = new Prompts(view, undefined, { send: (msg) => party.act(msg) });
        this.#snaps.clear();
        this.result = this.#first = this.kept = null;
        this.done = false;
      } else if (m.t === 'record') {
        const run = runOf(m.run);
        if (this.done || !run) return;
        const out = store(run, this.#first);
        this.kept = null;
        if (m.final) {
          this.result = out;
          this.done = true;
        } else this.#first = out;
      } else if (m.t === 'end') this.result = this.#first;
      // 形の違うまとめは捨て、前に届いた正しいまとめを残す
      else if (m.t === 'keep') this.kept = runOf(m.run) ?? this.kept;
      else if (m.t === 'pause') this.paused = m.by as Pauser;
      else if (m.t === 'resume') this.paused = null;
      else if (m.t === 'offer') this.prompts?.offer(m.options as Choice[], m.tools as Prompts['tools'], this.#finger);
      else if (m.t === 'rewards') this.prompts?.openRewards(m.rewards as Reward[], this.#finger);
      else if (m.t === 'snap') {
        this.#snaps.push(m.ms as number, performance.now(), m.s as Snap);
      }
    });
    party.act({ t: 'hi', v: COOP_VERSION });
    if (me) this.pick(me);
  }

  /** 自分の動物を選んで親へ知らせる */
  pick(me: Me): void {
    this.#me = me;
    this.#party.act({ t: 'pick', ...me });
  }

  /** 連携の技のボタンを押した。そろったかは親が決める */
  link(): void {
    if (!this.paused) this.#party.act({ t: 'link' });
  }

  pause(): void {
    if (this.paused) return;
    this.paused = 'guest';
    this.#party.act({ t: 'pause' });
  }

  /** 毎フレーム、画面に残っている移動の指を知らせる */
  hold(finger: number | null): void {
    this.#finger = finger;
  }

  /** 抜ける。親から自分のぶんのまとめが届けば記録し、届かなければ最後に届いたまとめを記録する */
  quit(): void {
    if (this.done) return;
    this.#party.act({ t: 'quit' });
    setTimeout(() => this.#give(), 1500);
  }

  /** 親とつながらないまま終える。最後に届いた自分のぶんのまとめがあれば記録する */
  #give(): void {
    if (this.done) return;
    this.done = true;
    if (!this.result) this.result = this.kept ? store(this.kept, this.#first) : this.#first;
  }

  /** 止めたのが自分のときだけ、親に再開を頼む */
  resume(): void {
    if (this.paused === 'guest') this.#party.act({ t: 'resume' });
  }

  /** 自分の動物を自分の端末で動かす（親に動かしてもらうと Wi-Fi の遅れのぶんもたつく） */
  move(input: { x: number; y: number }, dt: number): void {
    const v = this.view;
    if (!v) return;
    const h = v.heroes[v.cur];
    // 連携の技の前の止めは親の World が自分で止まるので、子の動物も合わせて止める
    if (h.down || v.link.armed || v.link.fuse > 0) return;
    const p = h.player;
    // 遅さ（糸の玉・冷たい息）と吹雪は親の step と同じ式で、遅さは親から届いた値で、浅瀬は届いた様子の浅瀬で効かせる
    const speed =
      BASE_SPEED *
      h.stats.speed *
      (p.slow > 0 ? SLOW : 1) *
      (h.blessing.speed > 0 ? HASTE : 1) *
      wadeFactor(v, p.x, p.y);
    p.moving = input.x !== 0 || input.y !== 0;
    p.x += input.x * speed * dt;
    p.y += input.y * speed * dt;
    if (v.storm.left > 0 && v.freeze <= 0) {
      p.x += v.storm.wx * BASE_SPEED * STORM_PUSH * (1 - h.fx.wind) * dt;
      p.y += v.storm.wy * BASE_SPEED * STORM_PUSH * (1 - h.fx.wind) * dt;
    }
    holdInRing(v, p, v.cur);
    pushOut(v.stage.art, p, PLAYER_R);
    if (p.moving) {
      const len = Math.hypot(input.x, input.y);
      p.aimX = input.x / len;
      p.aimY = input.y / len;
      if (input.x !== 0) p.facing = input.x > 0 ? 1 : -1;
    }
    this.#sent += dt;
    if (this.#sent < MOVE_EVERY) return;
    this.#sent = 0;
    const move = { x: p.x, y: p.y, facing: p.facing, aimX: p.aimX, aimY: p.aimY, moving: p.moving };
    this.#party.act({ t: 'move', ms: performance.now(), ...move });
  }

  /** 描く前に呼ぶ。届いた様子を送った時刻で DELAY_MS 遅らせ、前後の 2 つのあいだをつなぐ */
  frame(now: number): void {
    if (this.#party.lost && !this.done) this.#give();
    const v = this.view;
    const r = this.#snaps.at(now, DELAY_MS);
    if (!v || !r) return;
    // 様子は 1 秒に 20 回しか届かないので、同じ a は書き直さず、あいだのフレームは位置をつなぐだけにする
    if (r.a !== this.#shown || (r.a === r.b && this.#mixed)) applySnap(v, r.a);
    this.#mixed = r.a !== r.b;
    if (this.#mixed) lerpSnap(v, r.a, r.b, r.t);
    // 出来事（倒した・拾った・レベルアップ）は、その様子を初めて見せたときに 1 回だけ渡す
    v.events = r.a === this.#shown ? [] : r.a.events;
    this.#shown = r.a;
  }
}
