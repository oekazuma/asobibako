import * as THREE from 'three';
import type { V3 } from '#asobibako/lib/sculpt.ts';
import type { Atlas } from './atlas';
import { BONES, JOINTS, PARENT, type Bone, type DollSurface } from './doll';
import type { Hit } from './paint';
import { PaintSurface } from './paint-gpu';
import { STAND, type Pose } from './poses';

export interface DollRig {
  root: THREE.Group;
  mesh: THREE.SkinnedMesh;
  /** 今のポーズに焼いた見えない体。塗る指の当たり判定と体の中心を、毎回骨で曲げ直さずに出す */
  pick: THREE.Mesh;
  /** 体の面の頂点ごとに 1 つ選んだ角。角は面ごとに重なっているので、真ん中を出すにはこれだけ曲げれば足りる */
  reps: Uint32Array;
  bones: Record<Bone, THREE.Bone>;
  paint: PaintSurface;
  material: THREE.MeshStandardMaterial;
}

/** 三角形ごとに UV が違うので、頂点を共有せず角ごとに分けた面にする（法線は元の頂点のままなので丸く見える） */
export function makeDoll(renderer: THREE.WebGLRenderer, s: DollSurface, a: Atlas): DollRig {
  const n = a.corner.length;
  const pos = new Float32Array(n * 3);
  const nrm = new Float32Array(n * 3);
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  for (let k = 0; k < n; k++) {
    const v = a.corner[k];
    pos.set(s.pos.subarray(v * 3, v * 3 + 3), k * 3);
    nrm.set(s.nrm.subarray(v * 3, v * 3 + 3), k * 3);
    skinIndex.set(s.skinIndex.subarray(v * 4, v * 4 + 4), k * 4);
    skinWeight.set(s.skinWeight.subarray(v * 4, v * 4 + 4), k * 4);
  }
  const first = new Int32Array(s.pos.length / 3).fill(-1);
  for (let k = 0; k < n; k++) if (first[a.corner[k]] < 0) first[a.corner[k]] = k;
  const reps = Uint32Array.from(first.filter((k) => k >= 0));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(a.uv, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));

  const paintGeo = new THREE.BufferGeometry();
  // three は position の数から描く数を決めるので、UV の位置を position に入れる
  paintGeo.setAttribute('position', new THREE.BufferAttribute(a.paintUv, 2));
  paintGeo.setAttribute('ppos', new THREE.BufferAttribute(a.paintPos, 3));
  paintGeo.setAttribute('pnrm', new THREE.BufferAttribute(nrm, 3));
  paintGeo.setAttribute('pbound', new THREE.BufferAttribute(a.paintBound, 4));
  const paint = new PaintSurface(renderer, paintGeo);

  const root = new THREE.Group();
  const bones = Object.fromEntries(BONES.map((b) => [b, new THREE.Bone()])) as Record<Bone, THREE.Bone>;
  for (const b of BONES) {
    const p = PARENT[b];
    const at = JOINTS[b];
    bones[b].name = b;
    if (p) {
      const pa = JOINTS[p];
      bones[b].position.set(at[0] - pa[0], at[1] - pa[1], at[2] - pa[2]);
      bones[p].add(bones[b]);
    } else {
      bones[b].position.set(...at);
      root.add(bones[b]);
    }
  }
  root.updateMatrixWorld(true);
  const material = new THREE.MeshStandardMaterial({
    map: paint.color.texture,
    roughnessMap: paint.gloss.texture,
    metalnessMap: paint.gloss.texture,
    roughness: 1,
    metalness: 1
  });
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.bind(new THREE.Skeleton(BONES.map((b) => bones[b])), new THREE.Matrix4());
  // 骨で曲げた形は元の外接球からはみ出すので、画面の端で消えないよう切り捨てない
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);
  // 面の並びは mesh と同じなので、当たった面の番号がそのまま restHit で休みの形の位置に引ける
  const pickGeo = new THREE.BufferGeometry();
  pickGeo.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3));
  pickGeo.setAttribute('normal', geo.attributes.normal);
  pickGeo.setAttribute('uv', geo.attributes.uv);
  const pick = new THREE.Mesh(pickGeo, material);
  pick.visible = false;
  root.add(pick);
  return { root, mesh, pick, reps, bones, paint, material };
}

/** pick を今のポーズの形に焼き直し、メッシュの座標での体の真ん中を返す */
export function bakePose(rig: DollRig): THREE.Vector3 {
  // 骨の行列は描画のときに更新されるので、その前に呼ばれても今の骨で曲げる
  rig.root.updateMatrixWorld(true);
  const at = rig.pick.geometry.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) {
    rig.mesh.getVertexPosition(i, v);
    at.setXYZ(i, v.x, v.y, v.z);
  }
  at.needsUpdate = true;
  // Mesh.raycast は外接の箱と球を作り直さず使い回すので、焼くたびに計算し直す
  rig.pick.geometry.computeBoundingBox();
  rig.pick.geometry.computeBoundingSphere();
  return rig.pick.geometry.boundingSphere!.center;
}

/** 今のポーズの体の真ん中（メッシュの座標）。bakePose と同じ点を、頂点ごとに 1 つの角だけ曲げて出す */
export function poseCenter(rig: DollRig): THREE.Vector3 {
  rig.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const i of rig.reps) box.expandByPoint(rig.mesh.getVertexPosition(i, v));
  return box.getCenter(new THREE.Vector3());
}

export function restHit(rig: DollRig, hit: THREE.Intersection): Hit | null {
  if (hit.object !== rig.pick || !hit.face || !hit.barycoord) return null;
  const { a, b, c } = hit.face;
  const w = hit.barycoord;
  const pos = rig.mesh.geometry.attributes.position;
  const nrm = rig.mesh.geometry.attributes.normal;
  const mix = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, j: number) =>
    attr.getComponent(a, j) * w.x + attr.getComponent(b, j) * w.y + attr.getComponent(c, j) * w.z;
  const p: V3 = [mix(pos, 0), mix(pos, 1), mix(pos, 2)];
  const nv = new THREE.Vector3(mix(nrm, 0), mix(nrm, 1), mix(nrm, 2)).normalize();
  return { p, n: [nv.x, nv.y, nv.z] };
}

const rest = new THREE.Quaternion();
const euler = new THREE.Euler();

/** ポーズのあいだを 0.25 秒ほどでなめらかにつなぐ。角度の表は回っていない骨からの回り */
export class PoseAnimator {
  readonly #rig: DollRig;
  #target: Pose = STAND;
  #want = new Map<Bone, THREE.Quaternion>();
  #moving = true;
  /** 骨を動かすたびに増える。ポーズに合わせて作り直す物が、変わったかどうかを見るのに使う */
  version = 0;

  constructor(rig: DollRig) {
    this.#rig = rig;
    this.snap(STAND);
  }

  get pose(): Pose {
    return this.#target;
  }

  to(p: Pose): void {
    this.#target = p;
    this.#want = new Map(
      BONES.map((b) => {
        const a = p.bones[b];
        return [b, a ? new THREE.Quaternion().setFromEuler(euler.set(a[0], a[1], a[2])) : rest.clone()];
      })
    );
    this.#moving = true;
  }

  snap(p: Pose): void {
    this.to(p);
    this.#apply(1);
  }

  step(dt: number): boolean {
    if (!this.#moving) return false;
    return this.#apply(1 - Math.exp(-12 * dt));
  }

  #apply(k: number): boolean {
    this.version++;
    let far = 0;
    for (const b of BONES) {
      const q = this.#rig.bones[b].quaternion;
      const w = this.#want.get(b)!;
      q.slerp(w, k);
      far = Math.max(far, q.angleTo(w));
    }
    const hips = this.#rig.bones.hips;
    const wantY = JOINTS.hips[1] + (this.#target.drop ?? 0);
    hips.position.y += (wantY - hips.position.y) * k;
    far = Math.max(far, Math.abs(wantY - hips.position.y));
    this.#moving = far > 1e-3;
    return true;
  }
}
