<script lang="ts">
  import { onMount } from 'svelte';
  import { sfx } from '#asobibako/lib/audio.svelte.ts';
  import { BoardInput } from '#asobibako/lib/board-input.ts';
  import type { SoloProps } from '#asobibako/lib/games.ts';
  import { animate } from '#asobibako/lib/loop.ts';
  import Icon from '#asobibako/lib/components/Icon.svelte';
  import { CONFETTI, Floaters, Particles, Shake } from '#asobibako/lib/fx.ts';
  import { createState, foes, steer, step, type RunEvent } from './engine';
  import { paint, project, signed } from './paint';
  import { sounds } from './sounds';

  let { level, onfinish }: SoloProps = $props();

  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null = null;
  // level はゲームごと作り直されるので、最初の値だけ使えばよい
  const fresh = () => createState(level);
  const game = fresh();
  /** 指を置いた位置と、そのときの群れの位置。指を動かした分だけ群れを動かす */
  let grab: { id: number; from: number; x: number } | null = null;
  let hits = 0;
  let left = $state(foes(game));
  let now = 0;
  const particles = new Particles();
  const floaters = new Floaters();
  const shake = new Shake();
  let finishTimer: ReturnType<typeof setTimeout> | undefined;

  const input = new BoardInput({
    down: (event, x) => (grab = { id: event.pointerId, from: x, x: game.x }),
    up: (event) => {
      if (grab?.id === event.pointerId) grab = null;
    }
  });

  function resize() {
    const [w, h] = input.px(1, 1);
    const dpr = devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx = canvas.getContext('2d');
  }

  function play(event: RunEvent, w: number, h: number) {
    const v = { w, h };
    if (event.type === 'gate') {
      const good = event.n >= 0;
      (good ? sounds.good : sounds.bad)();
      const [x, y] = project(v, event.x, 0.05);
      floaters.add(signed(event.n), x, y - h * 0.12, w * 0.12, good ? '#1f9bff' : '#ff4d5e');
      particles.burst(x, y - h * 0.1, {
        count: 24,
        color: good ? ['#9fd8ff', '#fff', '#1f9bff'] : ['#ffb3ba', '#ff4d5e'],
        speed: w * 0.5,
        size: w * 0.012,
        life: 0.6,
        gravity: h * 0.8
      });
    } else if (event.type === 'bump') {
      // 門の数・撃ち倒す・ぶつかるの音と火花は、人数が多いと毎秒何十回も出るので間引く
      if (hits++ % 3 !== 0) return;
      sounds.bump();
    } else if (event.type === 'kill') {
      if (hits++ % 2 !== 0) return;
      sounds.pop();
      const [x, y, s] = project(v, event.x, event.at - game.dist);
      particles.burst(x, y - w * 0.04 * s, {
        count: 4,
        color: ['#ffb3ba', '#ff4d5e', '#fff3c4'],
        speed: w * 0.3 * s,
        size: w * 0.012 * s,
        life: 0.35,
        gravity: h * 0.6
      });
    } else if (event.type === 'loot') {
      sounds.loot();
      const [x, y] = project(v, event.x, event.at - game.dist);
      const text = event.reward.kind === 'power' ? 'パワー アップ' : `+${event.reward.n}`;
      floaters.add(text, x, y - h * 0.1, w * 0.08, '#ff9f1c');
      particles.burst(x, y - h * 0.04, {
        count: 22,
        color: ['#e0a060', '#8a4b2a', '#ffe066'],
        speed: w * 0.5,
        size: w * 0.013,
        life: 0.6,
        gravity: h * 0.9
      });
    } else if (event.type === 'hit') {
      if (hits++ % 3 !== 0) return;
      sounds.hit();
      const [x, y] = project(v, game.x, 0.15);
      particles.burst(x, y - h * 0.03, {
        count: 4,
        color: ['#fff3c4', '#ffc233'],
        speed: w * 0.4,
        size: w * 0.01,
        glow: true,
        life: 0.3
      });
      shake.add(0.08);
    } else {
      (event.type === 'clear' ? sfx.finish : sounds.fail)();
      if (event.type === 'clear')
        for (let i = 0; i < 5; i++)
          particles.burst(w * (0.1 + i * 0.2), h * 0.35, {
            count: 30,
            color: CONFETTI,
            speed: w * 0.7,
            size: w * 0.012,
            life: 1.6,
            gravity: h * 0.9
          });
      else shake.add(0.6);
      finishTimer = setTimeout(() => onfinish(event.type === 'clear'), 1500);
    }
  }

  function frame(dt: number) {
    now += dt;
    const [w, h] = input.px(1, 1);
    const finger = grab && input.fingers.all.get(grab.id);
    if (grab && finger) steer(game, grab.x + (finger.x - grab.from) * 1.3);
    for (const event of step(game, dt)) play(event, w, h);
    left = foes(game);
    particles.step(dt);
    floaters.step(dt);
    if (!ctx) return;
    const [sx, sy] = shake.offset(dt, w * 0.02);
    const dpr = devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, sx * dpr, sy * dpr);
    ctx.clearRect(-w, -h, w * 3, h * 3);
    paint(ctx, game, { w, h }, now);
    particles.draw(ctx);
    floaters.draw(ctx);
  }

  onMount(() => {
    const stop = animate(frame);
    return () => {
      stop();
      clearTimeout(finishTimer);
    };
  });
</script>

<div class="board" use:input.board={resize} role="application" aria-label="数のゲートの道">
  <canvas bind:this={canvas}></canvas>
  <span class="level sticker">レベル {level}</span>
  <span class="foes"><Icon name="skull" />{left}</span>
</div>

<style>
  .board {
    position: absolute;
    inset: 0;
    overflow: hidden;
    touch-action: none;
    background: #fff;
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .level {
    position: absolute;
    top: max(18px, var(--safe-top));
    left: 50%;
    translate: -50% 0;
    font-size: 26px;
  }

  .foes {
    position: absolute;
    top: calc(max(18px, var(--safe-top)) + 42px);
    left: 50%;
    translate: -50% 0;
    display: flex;
    gap: 6px;
    align-items: center;
    padding: 2px 16px 2px 8px;
    border: 3px solid #fff;
    border-radius: 999px;
    background: #d02c3e;
    box-shadow: var(--lift);
    font-size: 26px;
    font-weight: 800;
    color: #fff;
  }
</style>
