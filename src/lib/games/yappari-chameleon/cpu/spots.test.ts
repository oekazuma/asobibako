import { describe, expect, it } from 'vitest';
import type { V3 } from '#asobibako/lib/sculpt.ts';
import { embedded } from '../embed';
import { levelOf, mansion, placeOf, SIZES, type Piece } from '../mansion/layout';
import { place, SETS } from '../mansion/props';
import { EYE_HEIGHT, idle, newBody, RADIUS, rampHeight, step, wallNear, type Box } from '../move';
import { poseById } from '../poses';
import { bodyPoints } from '../oversight';
import { capsules, placement, rayLevel } from '../shots';
import { NEAR } from './hider';
import { rng } from '../rng';
import { SKILLS } from './levels';
import { NODES, ROOMS } from './paths';
import { SEEN } from './spot-seen';
import { PETIT } from '../referee';
import { pickSpot, shifted, SHIFT, spotKey, SPOTS, SPOTS_OF, viewOf, type Spot } from './spots';

const boxOf = (q: Piece): Box | null => {
  const s = SIZES[q.kind];
  if (!s) return null;
  const [w, h, d] = q.turn % 2 ? [s[2], s[1], s[0]] : s;
  return { min: [q.at[0] - w / 2, q.at[1], q.at[2] - d / 2], max: [q.at[0] + w / 2, q.at[1] + h, q.at[2] + d / 2] };
};
const hits = (a: Box, b: Box) => [0, 1, 2].every((i) => a.min[i] < b.max[i] - 1e-6 && b.min[i] < a.max[i] - 1e-6);
const inside = (p: V3, b: Box) => [0, 1, 2].every((i) => p[i] > b.min[i] && p[i] < b.max[i]);
/** 近くに面が無く、見られる位置から見た向こうの色で塗る候補（spots.ts の行のコメントに理由） */
const OPEN = ['9.00,0.00,4.60 stand floor 1,0,0', '-19.00,0.00,9.50 crouch floor -1,0,0'];
const SEEDS = [null, ...Array.from({ length: 30 }, (_, i) => i + 1)];
const name = (s: Spot) => `${placeOf(s.pos)} ${s.pos.map((v) => v.toFixed(2)).join(',')} ${s.pose}`;
const caps = (s: Spot) => capsules(poseById(s.pose), placement(s));
/**
 * 候補と、slack の半分の刻み（SHIFT でも 0.125m）でずらした全部の置き方。体を包む箱はどの向きにも 0.3m より大きいので、
 * この刻みで調べれば、刻みのあいだのずれで初めてかかる箱は無い
 */
const STEPS = [-1, -0.5, 0, 0.5, 1];
const shifts = (list: Spot[]) => list.flatMap((s) => STEPS.flatMap((a) => STEPS.map((b) => shifted(s, a, b))));
const ALL = shifts(SPOTS);
const PETITS = shifts(SPOTS_OF.petit);

/** 体の当たりの円すいを包む箱 */
function hull(s: Spot): Box {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const k of caps(s))
    for (const p of [k.a, k.b])
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], p[i] - k.r);
        max[i] = Math.max(max[i], p[i] + k.r);
      }
  return { min, max };
}

describe('隠れ場所の候補', () => {
  const m = mansion();
  const fixed = levelOf({ ...m, pieces: m.pieces.slice(0, m.pieces.length - m.moving) });

  it('屋敷の 6 部屋にあり、どの部屋にも段 0 と段 1 の候補がある。ポーズは本家の輪のもの', () => {
    const rooms = ROOMS.map((r) => r.name);
    for (const s of SPOTS) {
      expect(rooms, name(s)).toContain(placeOf(s.pos));
      expect(poseById(s.pose).id, name(s)).toBe(s.pose);
    }
    for (const r of rooms)
      for (const tier of [0, 1])
        expect(
          SPOTS.some((s) => placeOf(s.pos) === r && s.tier === tier),
          `${r} ${tier}`
        ).toBe(true);
    expect(SPOTS.filter((s) => s.tier === 2).every((s) => s.cling)).toBe(true);
    expect(SPOTS.filter((s) => s.tier < 2).every((s) => !s.cling)).toBe(true);
    expect(SPOTS.filter((s) => s.cling?.kind === 'ceiling').every((s) => s.pose === 'curl')).toBe(true);
    expect(SPOTS.every((s) => s.slack >= 0 && s.slack <= SHIFT)).toBe(true);
  });

  it('背の向きは長さ 1 で、壁の張り付きは壁へ、天井の張り付きは真上', () => {
    for (const s of SPOTS) {
      expect(Math.hypot(...s.back), name(s)).toBeCloseTo(1);
      if (s.cling?.kind === 'wall') expect(s.back, name(s)).toEqual([-s.cling.nx, 0, -s.cling.nz]);
      if (s.cling?.kind === 'ceiling') expect(s.back, name(s)).toEqual([0, 1, 0]);
    }
  });

  it('壁や家具を背にする候補は、体の真ん中から背の向きに NEAR までのところに面がある', () => {
    const lv = levelOf(mansion());
    const far = SPOTS.filter(
      (s) => Math.abs(s.back[1]) < 0.9 && !rayLevel(lv, bodyPoints(s)[0], s.back, NEAR) && !OPEN.includes(spotKey(s))
    ).map(name);
    expect(far).toEqual([]);
  });

  it('ずらしても同じ部屋にある', () => {
    for (const s of SPOTS)
      for (const a of STEPS) for (const b of STEPS) expect(placeOf(shifted(s, a, b).pos), name(s)).toBe(placeOf(s.pos));
  });

  // 候補 × ずらし 25 通り × 種 31 通りを調べるので、ほかのテストと並んで走ると数秒かかる
  it.each([
    ['通常', ALL],
    ['プチ', PETITS]
  ])(
    '%sの体で、どの種の置き方でも、どれだけずらしても埋まらない',
    (_, list) => {
      const bad: string[] = [];
      for (const seed of SEEDS) {
        const lv = levelOf(mansion(seed));
        for (const s of list) if (embedded(lv, s)) bad.push(`${seed} ${name(s)}`);
      }
      expect(bad).toEqual([]);
    },
    30_000
  );

  it.each([
    ['通常', ALL],
    ['プチ', PETITS]
  ])('%sの体で、ずらしても、動く物の置き場所の候補のどれにもかからない', (_, list) => {
    const boxes = SETS.flatMap((set) =>
      set.slots.flatMap((slot) => set.units.flatMap((unit) => unit.map((q) => boxOf(place(slot, q)))))
    ).filter((b): b is Box => b !== null);
    const bad = list
      .filter((s) => {
        const h = hull(s);
        return boxes.some((b) => hits(h, b));
      })
      .map(name);
    expect(bad).toEqual([]);
  });

  it.each([
    ['通常', ALL],
    ['プチ', PETITS]
  ])('%sの体で、ずらしても、壁や動かない家具の中と階段の坂の下に体の当たりの軸が入らない', (_, list) => {
    const bad: string[] = [];
    for (const s of list)
      for (const k of caps(s)) {
        const mid: V3 = [(k.a[0] + k.b[0]) / 2, (k.a[1] + k.b[1]) / 2, (k.a[2] + k.b[2]) / 2];
        if ([k.a, k.b, mid].some((p) => fixed.boxes.some((b) => inside(p, b)))) bad.push(name(s));
        // 階段は坂の当たりで、坂の下に入った体は段の絵に隠れて見えなくなる
        if ([k.a, k.b, mid].some((p) => fixed.ramps.some((r) => (rampHeight(r, p[0], p[2]) ?? -Infinity) > p[1])))
          bad.push(name(s));
      }
    expect([...new Set(bad)]).toEqual([]);
  });

  it.each([
    ['通常', ALL],
    ['プチ', PETITS]
  ])('%sの体で、置いてもその場から動かず、張り付きはそのまま。壁の張り付きは壁を向く', (_, list) => {
    const lv = levelOf(mansion());
    const bad: string[] = [];
    for (const s of list) {
      const b = { ...newBody(s.pos, s.scale), yaw: s.yaw, cling: s.cling, ground: !s.cling };
      for (let i = 0; i < 10; i++) step(b, idle(), lv, 1 / 30);
      const moved = Math.hypot(b.pos[0] - s.pos[0], b.pos[1] - s.pos[1], b.pos[2] - s.pos[2]);
      if (moved > 0.01 || b.cling?.kind !== s.cling?.kind) bad.push(name(s));
      if (s.cling?.kind === 'wall') {
        expect(wallNear(b, lv, s.cling), name(s)).not.toBeNull();
        expect(s.yaw).toBeCloseTo(Math.atan2(-s.cling.nx, -s.cling.nz));
      }
    }
    expect(bad).toEqual([]);
  });

  it('見られる位置は、その部屋の戸口あたりの網の点の目の高さ', () => {
    for (const s of SPOTS) {
      const v = viewOf(s);
      const node = Object.values(NODES).find((n) => n[0] === v[0] && n[2] === v[2]);
      expect(node, name(s)).toBeDefined();
      expect(v[1]).toBeCloseTo(node![1] + EYE_HEIGHT);
    }
  });

  it('同じ種なら同じ置き方、CPU の 1 人めと 2 人めは別々の部屋で、強さの段の候補を slack までずらして選ぶ', () => {
    for (const skill of [SKILLS.weak, SKILLS.normal, SKILLS.strong])
      for (let seed = 1; seed <= 50; seed++) {
        const a = pickSpot(seed, 0, skill, () => 0.3);
        const b = pickSpot(seed, 1, skill, () => 0.3);
        expect(pickSpot(seed, 0, skill, () => 0.3)).toEqual(a);
        expect(placeOf(a.pos)).not.toBe(placeOf(b.pos));
        for (const s of [a, b]) {
          expect(skill.tiers).toContain(s.tier);
          // どれかの候補から、どの向きにも slack までしかずれていない
          const near = (o: Spot) =>
            o.pose === s.pose && o.pos.every((v, i) => Math.abs(v - s.pos[i]) <= o.slack + 1e-9);
          expect(SPOTS.some(near), name(s)).toBe(true);
        }
      }
    const moved = new Set(Array.from({ length: 20 }, (_, i) => pickSpot(i + 1, 0, SKILLS.weak, () => 0).pos.join(',')));
    expect(moved.size).toBeGreaterThan(1);
  });

  it.each(['normal', 'petit'] as const)(
    '%s の体のどの候補にも pnpm spots で測った目立ち（0..1）があり、表に候補の無い行は無い',
    (body) => {
      SPOTS_OF[body].forEach((s, i) => {
        const key = spotKey(SPOTS[i]);
        expect(SEEN[body][key], name(s)).toBeTypeOf('number');
        expect(s.seen).toBe(SEEN[body][key]);
        expect(s.seen).toBeGreaterThanOrEqual(0);
        expect(s.seen).toBeLessThanOrEqual(1);
      });
      expect(Object.keys(SEEN[body]).sort()).toEqual(SPOTS.map(spotKey).sort());
    }
  );

  it('プチの候補は通常と同じ並びで、壁の候補だけ半径の差だけ壁へ寄せ、人形は壁に付く', () => {
    const lv = levelOf(mansion());
    SPOTS_OF.petit.forEach((s, i) => {
      const n = SPOTS[i];
      expect(s.scale).toBe(PETIT);
      expect({ ...s, pos: n.pos, seen: n.seen, scale: n.scale }).toEqual(n);
      if (n.cling?.kind !== 'wall') return expect(s.pos).toEqual(n.pos);
      const k = RADIUS * (1 - PETIT);
      expect(s.pos[0]).toBeCloseTo(n.pos[0] - n.cling.nx * k, 9);
      expect(s.pos[2]).toBeCloseTo(n.pos[2] - n.cling.nz * k, 9);
      // 体の真ん中から壁の向きへ、プチの体の半径ほどで壁に当たる
      const t = rayLevel(lv, [s.pos[0], s.pos[1] + 0.3, s.pos[2]], s.back, 1)?.t;
      expect(t, name(s)).toBeCloseTo(RADIUS * PETIT, 2);
    });
  });

  it('プチを選ぶと、プチの表の目立ちで選び、壁の候補は壁へ寄せた位置からずらす', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = pickSpot(seed, 0, SKILLS.strong, () => 0.5, 'petit');
      expect(s.scale).toBe(PETIT);
      const near = (o: Spot) => o.pose === s.pose && o.pos.every((v, i) => Math.abs(v - s.pos[i]) <= o.slack + 1e-9);
      expect(SPOTS_OF.petit.some(near), name(s)).toBe(true);
    }
    expect(pickSpot(3, 0, SKILLS.weak, () => 0.5).scale).toBe(1);
  });

  it('部屋の中では、強さの段の候補を目立たないほうから skill.pick の割合だけ（少なくとも 1 つ）残して選ぶ', () => {
    for (const skill of [SKILLS.weak, SKILLS.normal, SKILLS.strong])
      for (let seed = 1; seed <= 40; seed++)
        for (const index of [0, 1])
          for (const roll of [0, 0.5, 0.999]) {
            const s = pickSpot(seed, index, skill, () => roll);
            const room = SPOTS.filter((o) => skill.tiers.includes(o.tier) && placeOf(o.pos) === placeOf(s.pos));
            const seens = room.map((o) => o.seen).sort((x, y) => x - y);
            const n = Math.max(1, Math.floor(seens.length * skill.pick));
            expect(s.seen, name(s)).toBeLessThanOrEqual(seens[n - 1]);
          }
  });

  it('強いが選ぶ場所は、普通が選ぶ場所より平均の目立ちが小さい', () => {
    const mean = (skill: typeof SKILLS.weak) => {
      const list = Array.from({ length: 200 }, (_, i) => pickSpot(i + 1, i % 2, skill, rng(i)).seen);
      return list.reduce((a, v) => a + v, 0) / list.length;
    };
    expect(mean(SKILLS.strong)).toBeLessThan(mean(SKILLS.normal));
  });
});
