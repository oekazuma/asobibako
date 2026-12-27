import * as THREE from 'three';
import type { Seat } from '#asobibako/lib/net/party.svelte.ts';
import type { V3 } from '#asobibako/lib/sculpt.ts';
import { HEIGHT } from '../doll';
import { bakePose, type DollRig } from '../doll3d';
import type { Me } from '../net';
import { placement } from '../shots';
import type { World } from '../world3d';
import type { Paint, Senses, SurfacePoint } from './senses';

/** CPU の目の絵の大きさ（画素） */
const SIZE = 96;
/**
 * 絵の半分の高さ（m、体の真ん中の距離で測る）。背の高さが絵の高さのおよそ 9 割に収まる。
 * 遠い体も同じ細かさで比べ、遠さは頭脳が別に数える
 */
const FRAME = HEIGHT / 2 / 0.9;
/** 最後に描いてからこれだけたった 3D は古い（縦持ちで描くのを止めている）ので答えない */
const STALE_MS = 250;
/** 体の点は三角形の角ごとに並び、隣どうしが同じ点なので、三角形ごとに 1 つめの角だけを渡す（いまの法線もその三角形から出す） */
const STRIDE = 3;
/** 体の画素がこれより少ない絵（体がほかの物の陰にほとんど隠れている）は、割合がぶれるので目立たないとする */
const MIN_BODY = 4;

/** 体の画素（体ありと体なしの 2 枚で少しでも違う画素）のうち、色が diff より違う画素の割合 */
export function standout(withBody: Uint8Array, without: Uint8Array, diff: number): number {
  const k = 255 * diff;
  let body = 0;
  let n = 0;
  for (let i = 0; i < withBody.length; i += 4) {
    const d = Math.max(
      Math.abs(withBody[i] - without[i]),
      Math.abs(withBody[i + 1] - without[i + 1]),
      Math.abs(withBody[i + 2] - without[i + 2])
    );
    if (d > 0) body++;
    if (d > k) n++;
  }
  return body < MIN_BODY ? 0 : n / body;
}

/** 親の端末の 3D で、CPU の頭脳に目立ち・面の色・体の表面を答える */
export class Senses3d implements Senses {
  readonly #world: World;
  readonly #rigOf: (seat: Seat) => DollRig | null;
  readonly #rt = new THREE.WebGLRenderTarget(SIZE, SIZE);
  readonly #cam = new THREE.PerspectiveCamera(30, 1, 0.05, 40);
  readonly #with = new Uint8Array(SIZE * SIZE * 4);
  readonly #without = new Uint8Array(SIZE * SIZE * 4);

  constructor(world: World, rigOf: (seat: Seat) => DollRig | null) {
    this.#world = world;
    this.#rigOf = rigOf;
  }

  #fresh(): boolean {
    return performance.now() - this.#world.renderedAt < STALE_MS;
  }

  visible(seat: Seat, by: Seat, eye: V3, at: V3, diff: number): number | null {
    const rig = this.#rigOf(seat);
    if (!this.#fresh() || !rig?.root.visible) return null;
    const cam = this.#cam;
    const far = Math.hypot(at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]);
    cam.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(FRAME / Math.max(far, 0.1))), 4, 72);
    cam.updateProjectionMatrix();
    cam.position.set(...eye);
    cam.lookAt(...at);
    cam.updateMatrixWorld();
    // 見ている CPU 自身の体（目の高さに頭と銃がある）は描かない
    const self = this.#rigOf(by);
    const shown = self?.root.visible ?? false;
    if (self) self.root.visible = false;
    this.#world.look(cam, this.#rt, this.#with);
    rig.root.visible = false;
    this.#world.look(cam, this.#rt, this.#without);
    rig.root.visible = true;
    if (self) self.root.visible = shown;
    return standout(this.#with, this.#without, diff);
  }

  /** 目で 1 枚だけ描く。目の絵は画面と別の shader を使うので、最初の 1 回は屋敷の全部の材質の shader を作って止まる。試合の前に済ませる口 */
  warm(): void {
    this.#world.look(this.#world.camera, this.#rt, this.#with);
  }

  colorAt(o: V3, d: V3): (Paint & { up: number }) | null {
    return this.#world.pickStage(o, d);
  }

  surface(seat: Seat, body: Me, scale: number): SurfacePoint[] | null {
    const rig = this.#rigOf(seat);
    if (!this.#fresh() || !rig?.root.visible) return null;
    const want = placement({ ...body, scale }).at;
    const p = rig.root.position;
    // 3D の体がまだ前の大きさのまま（様子を受けて置き直す前）なら、床の候補でも位置だけでは見分けられない
    if (Math.hypot(p.x - want[0], p.y - want[1], p.z - want[2]) > 0.01 || Math.abs(rig.root.scale.x - scale) > 1e-6)
      return null;
    bakePose(rig);
    const baked = rig.pick.geometry.attributes.position;
    const rest = rig.mesh.geometry.attributes.position;
    const nrm = rig.mesh.geometry.attributes.normal;
    const m = rig.mesh.matrixWorld;
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const [ra, rb, rc] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const n = new THREE.Vector3();
    const out: SurfacePoint[] = [];
    for (let i = 0; i + 2 < baked.count; i += STRIDE) {
      a.fromBufferAttribute(baked, i).applyMatrix4(m);
      b.fromBufferAttribute(baked, i + 1).applyMatrix4(m);
      c.fromBufferAttribute(baked, i + 2).applyMatrix4(m);
      // 三角形の巻きの向きは分からないので、休みの形の三角形の向きを休みの法線と比べて、表を向く側を選ぶ
      ra.fromBufferAttribute(rest, i);
      rb.fromBufferAttribute(rest, i + 1).sub(ra);
      rc.fromBufferAttribute(rest, i + 2).sub(ra);
      const side = Math.sign(rb.cross(rc).dot(n.fromBufferAttribute(nrm, i))) || 1;
      n.subVectors(b, a).cross(c.sub(a)).normalize().multiplyScalar(side);
      out.push({
        rest: [ra.x, ra.y, ra.z],
        normal: [nrm.getX(i), nrm.getY(i), nrm.getZ(i)],
        world: [a.x, a.y, a.z],
        wn: [n.x, n.y, n.z],
        up: n.y
      });
    }
    return out;
  }

  dispose(): void {
    this.#rt.dispose();
  }
}
