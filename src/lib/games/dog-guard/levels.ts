import type { Seg } from '#asobibako/lib/segments.ts';
import { difficulty, lerp, Rng } from '#asobibako/lib/levels.ts';
import meta from './meta';
import { GROUND, type Level, type Pet, type Point, type Zone } from './engine';

const DOG_Y = GROUND - 0.075;
const FLOOR = GROUND - 0.005;

/** solution はクリアできる線。テストでこの線を引けばクリアでき、引かなければ刺されることを確かめる */
export interface Stage extends Level {
  solution: Point[];
  kind: Kind;
}

type Kind =
  | 'open'
  | 'open2'
  | 'cave'
  | 'cave2'
  | 'side'
  | 'platform'
  | 'platform2'
  | 'mixed'
  | 'tent'
  | 'corner'
  | 'jar'
  | 'lid'
  | 'trio'
  | 'jar2'
  | 'tentmix';

interface Layout {
  pets: Point[];
  walls: Seg[];
  noDraw: Zone[];
  solution: Point[];
  /** 巣を置かない場所（洞窟の中など） */
  low: boolean;
  side?: 'left' | 'right';
  /** 巣の場所を面が決めるとき（箱の中など）。多いぶんは使わない */
  hives?: Point[];
  tip: string;
}

/**
 * 床（y = floor）に立つ犬を、半径 r の半円で覆う線。2 つのドームをつなぐときは足場の端の上を通す
 * （端の下をくぐる線は足場と交わったまま落ちて、はじき飛ばされる）
 */
function dome(x: number, floor: number, r: number): Point[] {
  return Array.from({ length: 21 }, (_, i) => {
    const a = (i / 20) * Math.PI;
    return { x: x - Math.cos(a) * r, y: floor - Math.sin(a) * r };
  });
}

const line = (...pts: [number, number][]): Point[] => pts.map(([x, y]) => ({ x, y }));

/** 天井に穴のある洞窟。cx が真ん中、w が幅、o が穴の幅 */
function cave(cx: number, w: number, o: number, top: number): Seg[] {
  return [
    [cx - w / 2, top, cx - w / 2, GROUND],
    [cx + w / 2, top, cx + w / 2, GROUND],
    [cx - w / 2, top, cx - o / 2, top],
    [cx + o / 2, top, cx + w / 2, top]
  ];
}

/** 犬の真上の低い雲と、その下に通す平たいテント。雲と犬のまわりの引けない輪のあいだに線 1 本ぶんだけ空ける */
function tent(x: number): { cloud: Zone; solution: Point[] } {
  const low = DOG_Y - 0.14;
  return {
    cloud: { x0: x - 0.28, y0: low - 0.35, x1: x + 0.28, y1: low },
    solution: line([x - 0.16, FLOOR], [x - 0.15, low + 0.025], [x + 0.15, low + 0.025], [x + 0.16, FLOOR])
  };
}

/**
 * 天井の端と横の壁の上が欠けた箱。right なら欠けた角が右。
 * 角のすきまは、屋根に乗せて壁の外へ垂らす L 字の線でふさぐ
 */
function cornerBox(rng: Rng, right: boolean, cx: number, top: number) {
  const [x0, x1] = [cx - 0.22, cx + 0.22];
  const [o, win] = [rng.range(0.1, 0.14), rng.range(0.1, 0.14)];
  const flip = (x: number) => (right ? x : 1 - x);
  const seg = (xa: number, ya: number, xb: number, yb: number): Seg => [flip(xa), ya, flip(xb), yb];
  return {
    flip,
    walls: [seg(x0, top, x0, GROUND), seg(x0, top, x1 - o, top), seg(x1, top + win, x1, GROUND)],
    solution: line(
      [flip(x1 - o - 0.06), top - 0.025],
      [flip(x1 + 0.025), top - 0.025],
      [flip(x1 + 0.025), top + win + 0.06]
    )
  };
}

/** 巣を閉じ込める面で、犬を包む雲。犬を直接は守れないので、巣の出口をふさぐしかない */
const shroud = (x: number): Zone => ({ x0: x - 0.14, y0: DOG_Y - 0.3, x1: x + 0.14, y1: GROUND });

const LAYOUTS: Record<Kind, (rng: Rng) => Layout> = {
  open: (rng) => {
    const x = rng.range(0.25, 0.75);
    return {
      pets: [{ x, y: DOG_Y }],
      walls: [],
      noDraw: [],
      solution: dome(x, FLOOR, 0.18),
      low: false,
      tip: '線で かこんで まもろう'
    };
  },
  open2: (rng) => {
    const [a, b] = [rng.range(0.18, 0.33), rng.range(0.67, 0.82)];
    return {
      pets: [
        { x: a, y: DOG_Y },
        { x: b, y: DOG_Y }
      ],
      walls: [],
      noDraw: [],
      solution: [...dome(a, FLOOR, 0.17), ...dome(b, FLOOR, 0.17)],
      low: false,
      tip: '2ひきとも 1本の線で まもろう'
    };
  },
  cave: (rng) => {
    const cx = rng.range(0.3, 0.7);
    const o = rng.range(0.1, 0.16);
    const top = rng.range(0.94, 1.02);
    return {
      pets: [{ x: cx + rng.range(-0.05, 0.05), y: DOG_Y }],
      walls: cave(cx, rng.range(0.34, 0.42), o, top),
      noDraw: [],
      solution: line([cx - o / 2 - 0.05, top - 0.025], [cx + o / 2 + 0.05, top - 0.025]),
      low: false,
      tip: 'インクが少ない！ 天井の穴だけ ふさごう'
    };
  },
  cave2: (rng) => {
    const top = rng.range(0.94, 1.02);
    const [a, b] = [rng.range(0.24, 0.28), rng.range(0.72, 0.76)];
    const [oa, ob] = [rng.range(0.1, 0.14), rng.range(0.1, 0.14)];
    return {
      pets: [
        { x: a, y: DOG_Y },
        { x: b, y: DOG_Y }
      ],
      walls: [...cave(a, 0.38, oa, top), ...cave(b, 0.38, ob, top)],
      noDraw: [],
      solution: line([a - oa / 2 - 0.05, top - 0.025], [b + ob / 2 + 0.05, top - 0.025]),
      low: false,
      tip: '穴を 2つとも ふさごう'
    };
  },
  side: (rng) => {
    const right = rng.chance(0.5);
    const wall = rng.range(0.1, 0.18);
    const open = wall + rng.range(0.42, 0.5);
    const top = rng.range(0.93, 1.0);
    const flip = (x: number) => (right ? x : 1 - x);
    const seg = (x1: number, y1: number, x2: number, y2: number): Seg => [flip(x1), y1, flip(x2), y2];
    // 雲は洞窟の中に置く。外に置くと、中の犬をドームで囲めて雲がなんの邪魔にもならない
    const zx = [flip(wall), flip(open)].sort((p, q) => p - q);
    return {
      pets: [{ x: flip((wall + open) / 2 - 0.02), y: DOG_Y }],
      walls: [seg(wall, top, wall, GROUND), seg(wall, top, open, top)],
      noDraw: [{ x0: zx[0], y0: top, x1: zx[1], y1: GROUND }],
      // 線は重さで倒れるので、外へ足を出して立たせる
      solution: line(
        [flip(open + 0.04), top + 0.01],
        [flip(open + 0.04), GROUND - 0.015],
        [flip(open + 0.2), GROUND - 0.015]
      ),
      low: true,
      side: right ? 'right' : 'left',
      tip: '雲の中には 線が ひけない！ 入り口を ふさごう'
    };
  },
  tent: (rng) => {
    const x = rng.range(0.3, 0.7);
    const { cloud, solution } = tent(x);
    return {
      pets: [{ x, y: DOG_Y }],
      walls: [],
      noDraw: [cloud],
      solution,
      low: false,
      tip: '雲が じゃまで まるく かこめない！ ひくく かこもう'
    };
  },
  corner: (rng) => {
    const right = rng.chance(0.5);
    const cx = rng.range(0.35, 0.65);
    const box = cornerBox(rng, right, cx, rng.range(0.95, 1.02));
    return {
      pets: [{ x: box.flip(cx - 0.05), y: DOG_Y }],
      walls: box.walls,
      noDraw: [],
      solution: box.solution,
      low: false,
      tip: '角の すきまを 1本で ふさごう'
    };
  },
  jar: (rng) => {
    const right = rng.chance(0.5);
    const flip = (x: number) => (right ? x : 1 - x);
    const cx = rng.range(0.6, 0.68);
    const top = rng.range(0.78, 0.86);
    const o = rng.range(0.1, 0.14);
    const x = flip(rng.range(0.14, 0.2));
    return {
      pets: [{ x, y: DOG_Y }],
      walls: cave(flip(cx), 0.44, o, top),
      noDraw: [shroud(x)],
      solution: line([flip(cx - o / 2 - 0.05), top - 0.025], [flip(cx + o / 2 + 0.05), top - 0.025]),
      low: false,
      hives: line([flip(cx - 0.1), top + 0.14], [flip(cx + 0.1), top + 0.2], [flip(cx - 0.02), top + 0.34]),
      tip: '雲の中には 線が ひけない！ 巣の 出口を ふさいで とじこめよう'
    };
  },
  lid: (rng) => {
    const x = rng.range(0.3, 0.7);
    const half = rng.range(0.12, 0.16);
    const post = DOG_Y - 0.1;
    const high = post - rng.range(0.22, 0.34);
    return {
      pets: [{ x, y: DOG_Y }],
      walls: [
        [x - half, post, x - half, GROUND],
        [x + half, post, x + half, GROUND]
      ],
      // 穴の中と真上は雲なので、雲の上に引いた線を落として、ふたにするしかない
      noDraw: [{ x0: x - half - 0.06, y0: high, x1: x + half + 0.06, y1: GROUND }],
      solution: line([x - half - 0.1, high - 0.03], [x + half + 0.1, high - 0.03]),
      low: false,
      tip: '雲の 上から 線を おとして ふたを しよう'
    };
  },
  trio: (rng) => {
    const [a, c] = [rng.range(0.15, 0.16), rng.range(0.84, 0.85)];
    const y = rng.range(0.95, 1.1);
    return {
      pets: [
        { x: a, y: DOG_Y },
        { x: 0.5, y: y - 0.075 },
        { x: c, y: DOG_Y }
      ],
      walls: [[0.31, y, 0.69, y]],
      noDraw: [],
      solution: [
        ...dome(a, FLOOR, 0.13),
        { x: 0.29, y: y - 0.04 },
        ...dome(0.5, y - 0.005, 0.15),
        { x: 0.71, y: y - 0.04 },
        ...dome(c, FLOOR, 0.13)
      ],
      low: false,
      tip: '3びきを 1本で まもろう'
    };
  },
  jar2: (rng) => {
    const right = rng.chance(0.5);
    const cx = rng.range(0.6, 0.66);
    const top = rng.range(0.8, 0.86);
    const box = cornerBox(rng, right, cx, top);
    const x = box.flip(rng.range(0.14, 0.18));
    return {
      pets: [{ x, y: DOG_Y }],
      walls: box.walls,
      noDraw: [shroud(x)],
      solution: box.solution,
      low: false,
      hives: line(
        [box.flip(cx - 0.1), top + 0.16],
        [box.flip(cx + 0.06), top + 0.26],
        [box.flip(cx - 0.08), top + 0.36]
      ),
      tip: '巣の 箱の 角を 1本で ふさごう'
    };
  },
  tentmix: (rng) => {
    const right = rng.chance(0.5);
    const flip = (x: number) => (right ? x : 1 - x);
    const [a, b] = [rng.range(0.22, 0.28), rng.range(0.74, 0.78)];
    const { cloud, solution } = tent(a);
    // 雲は右の犬のドームにかからない幅にする
    const zone = { ...cloud, x0: a - 0.22, x1: a + 0.22 };
    const [x0, x1] = [flip(zone.x0), flip(zone.x1)].sort((p, q) => p - q);
    const pts = [...solution, ...dome(b, FLOOR, 0.17)];
    return {
      pets: [
        { x: flip(a), y: DOG_Y },
        { x: flip(b), y: DOG_Y }
      ],
      walls: [],
      noDraw: [{ ...zone, x0, x1 }],
      solution: pts.map((p) => ({ x: flip(p.x), y: p.y })),
      low: false,
      tip: '雲の下は ひくく、もう 1ぴきは まるく かこもう'
    };
  },
  platform: (rng) => {
    const w = rng.range(0.4, 0.46);
    const x = rng.range(0.3, 0.7);
    const y = rng.range(0.72, 1.05);
    return {
      pets: [{ x, y: y - 0.075 }],
      walls: [[x - w / 2, y, x + w / 2, y]],
      noDraw: [],
      solution: dome(x, y - 0.005, 0.18),
      low: true,
      tip: '足場の 上に 線を のせて かこもう'
    };
  },
  platform2: (rng) => {
    const [a, b] = [rng.range(0.23, 0.27), rng.range(0.73, 0.77)];
    const [ya, yb] = [rng.range(0.7, 1.05), rng.range(0.7, 1.05)];
    return {
      pets: [
        { x: a, y: ya - 0.075 },
        { x: b, y: yb - 0.075 }
      ],
      walls: [
        [a - 0.19, ya, a + 0.19, ya],
        [b - 0.19, yb, b + 0.19, yb]
      ],
      noDraw: [],
      solution: [
        ...dome(a, ya - 0.005, 0.17),
        { x: a + 0.2, y: ya - 0.03 },
        { x: b - 0.2, y: yb - 0.03 },
        ...dome(b, yb - 0.005, 0.17)
      ],
      low: true,
      tip: '足場の 2ひきを まもろう'
    };
  },
  mixed: (rng) => {
    const left = rng.chance(0.5);
    const [pa, ga] = left ? [0.25, 0.75] : [0.75, 0.25];
    const y = rng.range(0.75, 1.0);
    const pets = [
      { x: pa, y: y - 0.075 },
      { x: ga, y: DOG_Y }
    ];
    const domes = [dome(pa, y - 0.005, 0.17), dome(ga, FLOOR, 0.17)];
    return {
      pets,
      walls: [[pa - 0.19, y, pa + 0.19, y]],
      noDraw: [],
      solution: left
        ? [...domes[0], { x: pa + 0.2, y: y - 0.03 }, ...domes[1]]
        : [...domes[1], { x: pa - 0.2, y: y - 0.03 }, ...domes[0]],
      low: true,
      tip: '足場と 地面の 2ひきを まもろう'
    };
  }
};

/**
 * 新しい型が出てくるレベルと、最後に出るレベル。出てくるレベルでは必ずその型を出して、仕掛けを覚えてもらう。
 * 慣れるための型は BASE 面までで出さなくする
 */
const UNLOCK: [Kind, number, number?][] = [
  ['open', 1, 30],
  ['cave', 3, 30],
  ['platform', 5, 30],
  ['tent', 7],
  ['open2', 9, 30],
  ['side', 11],
  ['corner', 13],
  ['mixed', 15],
  ['platform2', 17],
  ['cave2', 19],
  ['jar', 31],
  ['lid', 34],
  ['trio', 37],
  ['jar2', 40],
  ['tentmix', 43]
];

/**
 * いちばん長く出ていない型を選ぶ（同じくらい出ていないものからは、ばらばらに選ぶ）。
 * 出た回数の少なさで選ぶと、あとから出た型が追いつくまで続けて出て、ただ間をあけるだけだと型ごとの出る回数が偏る
 */
function kindFor(level: number, rng: Rng, past: Kind[]): Kind {
  const fresh = UNLOCK.find(([, at]) => at === level);
  if (fresh) return fresh[0];
  const open = UNLOCK.filter(([, at, until = Infinity]) => at <= level && level <= until).map(([k]) => k);
  const seen = (k: Kind) => past.lastIndexOf(k);
  const oldest = Math.min(...open.map(seen));
  return rng.pick(open.filter((k) => seen(k) === oldest));
}

const length = (pts: Point[]) =>
  pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);

function hives(rng: Rng, n: number, layout: Layout): Point[] {
  const out: Point[] = [];
  while (out.length < n) {
    // 地面に近い巣は、足場の面だけ。洞窟や横穴の中には置かない
    const bottom = layout.low && layout.side === undefined && out.length > 0 && rng.chance(0.5);
    let x = rng.range(0.1, 0.9);
    if (layout.side) x = layout.side === 'right' ? rng.range(0.82, 0.92) : rng.range(0.08, 0.18);
    const y = bottom
      ? rng.range(1.12, 1.24)
      : layout.side && out.length > 0
        ? rng.range(0.25, 1.15)
        : rng.range(0.12, 0.32);
    if (
      layout.pets.some((d) => Math.hypot(d.x - x, d.y - y) < 0.3) ||
      out.some((h) => Math.hypot(h.x - x, h.y - y) < 0.2)
    )
      continue;
    out.push({ x, y });
  }
  return out;
}

/** レベルから面を組み立てる。どの面もクリアできることはテストで確かめている */
/**
 * 最初の BASE 面の難しさ。そこから先は BASE 面の値の上に e のぶんだけ積む。
 * 面数に合わせて全体を引き延ばすと、BASE 面をクリアした人が次の面を易しく感じる
 */
const BASE = 30;

export function levelFor(n: number): Stage {
  const level = Math.min(meta.levels, Math.max(1, n));
  const d = difficulty(level, BASE);
  const e = difficulty(level - BASE + 1, meta.levels - BASE + 1);
  const kinds: Kind[] = [];
  for (let l = 1; l <= level; l++) kinds.push(kindFor(l, new Rng(l * 101), kinds));
  const kind = kinds[level - 1];
  const rng = new Rng(level * 1000);
  const layout = LAYOUTS[kind](rng);
  const count = d < 0.2 ? 1 : d < 0.55 ? 2 : 3;
  return {
    kind,
    pets: layout.pets.map((p, i): Pet => ({ ...p, kind: (level + i) % 2 === 0 ? 'cat' : 'dog' })),
    walls: [...layout.walls, [0, GROUND, 1, GROUND]],
    noDraw: layout.noDraw,
    hives: layout.hives?.slice(0, count) ?? hives(rng, count, layout),
    solution: layout.solution,
    // インクのゆとりは BASE 面より削らない。テストは理想の線を引くが、指ではそこまで無駄なく引けない
    ink: length(layout.solution) * lerp(1.6, 1.12, d) + 0.02,
    bees: Math.round(lerp(6, 34, d) + 14 * e),
    speed: lerp(0.42, 0.72, d) + 0.15 * e,
    duration: Math.round(lerp(8, 15, d) + 3 * e),
    // 先の面ではハチが早く出そろい、まとめて押し寄せる
    spawn: lerp(2, 6, d) - 1.5 * e,
    fast: d < 0.19 ? 0 : lerp(0, 0.45, d) + 0.1 * e,
    big: d < 0.29 ? 0 : lerp(0, 0.35, d) + 0.05 * e,
    tip: layout.tip
  };
}
