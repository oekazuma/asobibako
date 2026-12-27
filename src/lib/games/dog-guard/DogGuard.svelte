<script lang="ts">
  import { onMount } from 'svelte';
  import { sfx } from '#asobibako/lib/audio.svelte.ts';
  import { BoardInput } from '#asobibako/lib/board-input.ts';
  import type { SoloProps } from '#asobibako/lib/games.ts';
  import { animate } from '#asobibako/lib/loop.ts';
  import { addPoint, createState, finishStroke, LINE, step, WORLD_H } from './engine';
  import { levelFor } from './levels';
  import { CONFETTI, Particles, Shake } from '#asobibako/lib/fx.ts';
  import Hud from './Hud.svelte';
  import { backdrop, paint } from './paint';
  import { sounds } from './sounds';

  let { level, onfinish, onhint }: SoloProps = $props();

  const TOP = 90;
  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null = null;
  // level はゲームごと作り直されるので、最初の値だけ使えばよい
  const fresh = () => createState(levelFor(level));
  let game = fresh();
  /** 画面の表示に要る分だけを Svelte の状態に写す。ハチや線は毎フレーム canvas に描く */
  let phase = $state(game.phase);
  let ink = $state(1);
  let view = { scale: 1, ox: 0, oy: 0 };
  /** 線を引いている指。2 本目の指は無視する */
  let drawing: number | null = null;
  let now = 0;
  let inked = 0;
  /** 着地の音は倒れながら何フレームも続けて当たっても 1 回にまとめる */
  let landed = -1;
  let left = $state(game.level.duration);
  const particles = new Particles();
  const shake = new Shake();
  let finishTimer: ReturnType<typeof setTimeout> | undefined;

  const toWorld = (bx: number, by: number) => {
    const [px, py] = input.px(bx, by);
    return [(px - view.ox) / view.scale, (py - view.oy) / view.scale] as const;
  };

  const input = new BoardInput({
    down: (event, x, y) => {
      if (drawing !== null || game.phase !== 'draw') return;
      drawing = event.pointerId;
      addPoint(game, ...toWorld(x, y));
    },
    up: (event) => {
      if (event.pointerId !== drawing) return;
      drawing = null;
      if (finishStroke(game)) {
        sounds.go();
        onhint?.('');
      }
    }
  });

  function resize() {
    const [w, h] = input.px(1, 1);
    const dpr = devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const scale = Math.max(1, Math.min(w, (h - TOP) / WORLD_H));
    view = { scale, ox: (w - scale) / 2, oy: TOP + (h - TOP - scale * WORLD_H) / 2 };
    ctx = canvas.getContext('2d');
  }

  function frame(dt: number) {
    now += dt;
    const finger = drawing === null ? undefined : input.fingers.all.get(drawing);
    if (finger && addPoint(game, ...toWorld(finger.x, finger.y)) && inked++ % 4 === 0) {
      sounds.ink();
      const tip = game.stroke[game.stroke.length - 1];
      particles.burst(tip.x, tip.y, {
        count: 2,
        color: ['#fff', '#ffe27a'],
        speed: 0.15,
        size: 0.006,
        life: 0.4,
        glow: true
      });
    }
    for (const event of step(game, dt)) {
      if (event.type === 'bump') {
        sounds.bump();
        particles.burst(event.x, event.y, {
          count: 5,
          color: ['#fff3c4', '#ffc233'],
          speed: 0.3,
          size: 0.006,
          life: 0.3,
          glow: true
        });
      } else if (event.type === 'land') {
        const power = Math.min(1, Math.max(...event.hits.map((hit) => hit.speed)) / 1.5);
        if (now - landed > 0.15) sounds.land(power);
        landed = now;
        const every = Math.ceil(event.hits.length / 8);
        for (const [i, hit] of event.hits.entries())
          if (i % every === 0)
            particles.burst(hit.x, hit.y + LINE, {
              count: 4 + Math.round(power * 6),
              color: ['#fff', '#eadfcb', '#d6c3a1'],
              speed: 0.15 + power * 0.3,
              size: 0.02,
              life: 0.6,
              angle: -Math.PI / 2,
              spread: 2.8
            });
      } else if (event.type === 'stung' || event.type === 'clear') {
        if (event.type === 'clear') {
          sfx.finish();
          for (let k = 0; k < 4; k++)
            particles.burst(0.15 + k * 0.23, 0.35, {
              count: 26,
              color: CONFETTI,
              speed: 0.7,
              size: 0.01,
              life: 1.6,
              gravity: 0.9
            });
        } else {
          sounds.stung();
          shake.add(0.8);
          particles.burst(event.x, event.y, {
            count: 24,
            color: ['#fff', '#ffc233', '#ff4d5e'],
            speed: 0.5,
            size: 0.012,
            life: 0.6
          });
        }
        finishTimer = setTimeout(() => onfinish(event.type === 'clear'), 1500);
      }
    }
    particles.step(dt);
    if (phase !== game.phase) phase = game.phase;
    const inkLeft = Math.round((game.ink / game.level.ink) * 50) / 50;
    if (ink !== inkLeft) ink = inkLeft;
    if (game.phase === 'defend') {
      const next = Math.ceil(game.level.duration - game.time);
      if (next !== left) left = next;
      if (Math.random() < dt * 4) sounds.buzz();
    }
    if (!ctx) return;
    const dpr = devicePixelRatio || 1;
    const [w, h] = input.px(1, 1);
    const [sx, sy] = shake.offset(dt, 14);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    backdrop(ctx, w, h);
    const s = view.scale * dpr;
    ctx.setTransform(s, 0, 0, s, (view.ox + sx) * dpr, (view.oy + sy) * dpr);
    paint(ctx, game, now);
    particles.draw(ctx);
  }

  onMount(() => {
    onhint?.(levelFor(level).tip);
    const stop = animate(frame);
    return () => {
      stop();
      clearTimeout(finishTimer);
    };
  });
</script>

<div class="board" use:input.board={resize} role="application" aria-label="線を引いて守るの画面">
  <canvas bind:this={canvas}></canvas>
  <Hud {level} {phase} {ink} {left} />
</div>

<style>
  .board {
    position: absolute;
    inset: 0;
    overflow: hidden;
    touch-action: none;
    background: #9fdcff;
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
</style>
