<script lang="ts">
  import Icon from '#asobibako/lib/components/Icon.svelte';
  import { onMount } from 'svelte';
  import { BoardInput } from '#asobibako/lib/board-input.ts';
  import type { SoloProps } from '#asobibako/lib/games.ts';
  import { animate } from '#asobibako/lib/loop.ts';
  import { createState, pinAt, pull, step, WORLD_H } from './engine';
  import { PinFx } from './effects';
  import { LiquidLayer } from './liquid';
  import { levelFor } from './levels';
  import { background, paint } from './paint';
  import { sounds } from './sounds';

  let { level, onfinish }: SoloProps = $props();

  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null = null;
  // level はゲームごと作り直されるので、最初の値だけ使えばよい
  const fresh = () => createState(levelFor(level));
  let game = fresh();
  let pulledAt: number[] = [];
  /** 画面のピクセルと engine の座標の対応。箱ごと盤面の真ん中に収める */
  let view = { scale: 1, ox: 0, oy: 0 };
  let now = 0;
  let done = false;
  /** 背景の石積みは大きさが変わったときだけ描き直す */
  let bg: HTMLCanvasElement | undefined;
  const fx = new PinFx();
  const liquid = new LiquidLayer();
  let progress = $state(0);
  let score = $state(0);
  let finishTimer: ReturnType<typeof setTimeout> | undefined;

  const input = new BoardInput({
    down: (_event, bx, by) => {
      const [px, py] = input.px(bx, by);
      const i = pinAt(game, (px - view.ox) / view.scale, (py - view.oy) / view.scale);
      if (i < 0 || !pull(game, i)) return;
      pulledAt[i] = now;
      sounds.pull();
      fx.pulled(game, i);
    }
  });

  function resize() {
    const [w, h] = input.px(1, 1);
    const dpr = devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const scale = Math.max(1, Math.min(w, (h - 96) / WORLD_H));
    view = { scale, ox: (w - scale) / 2, oy: 76 + (h - 96 - scale * WORLD_H) / 2 };
    ctx = canvas.getContext('2d');
    bg ??= document.createElement('canvas');
    bg.width = canvas.width;
    bg.height = canvas.height;
    const b = bg.getContext('2d')!;
    b.scale(dpr, dpr);
    background(b, w, h);
  }

  function frame(dt: number) {
    now += dt;
    step(game, dt);
    ({ progress, score } = fx.update(game, dt));
    if (game.result && !done) {
      done = true;
      const cleared = game.result === 'clear';
      fx.finished(game);
      finishTimer = setTimeout(() => onfinish(cleared), 2000);
    }
    if (!ctx) return;
    const dpr = devicePixelRatio || 1;
    const [sx, sy] = fx.shake.offset(dt, 14);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (bg) ctx.drawImage(bg, 0, 0);
    const s = view.scale * dpr;
    ctx.setTransform(s, 0, 0, s, (view.ox + sx) * dpr, (view.oy + sy) * dpr);
    paint(ctx, game, pulledAt, now, liquid);
    fx.draw(ctx);
  }

  onMount(() => {
    const stop = animate(frame);
    return () => {
      stop();
      clearTimeout(finishTimer);
    };
  });
</script>

<div class="board" use:input.board={resize} role="application" aria-label="ピンぬきの盤面">
  <canvas bind:this={canvas}></canvas>
  <span class="level sticker">レベル {level}</span>
  <span class="score sticker" role="status"><Icon name="coin" /> {score}</span>
  {#if progress < 0}
    <span class="goal sticker">姫のもとへ</span>
  {:else}
    <span class="meter" role="img" aria-label="クリアまで {Math.round(progress * 100)}%"
      ><span class="fill" style:width="{progress * 100}%"></span></span
    >
  {/if}
</div>

<style>
  .board {
    position: absolute;
    inset: 0;
    overflow: hidden;
    touch-action: none;
    background: #e4c193;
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
    color: var(--ink);
  }

  .meter {
    position: absolute;
    top: calc(max(18px, var(--safe-top)) + 42px);
    left: 50%;
    width: 200px;
    height: 18px;
    border: 3px solid #fff;
    border-radius: 999px;
    background: rgb(90 50 20 / 0.25);
    translate: -50% 0;
  }

  .goal {
    position: absolute;
    top: calc(max(18px, var(--safe-top)) + 38px);
    left: 50%;
    translate: -50% 0;
    font-size: 20px;
    color: #d0587a;
  }

  .fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(to bottom, #fff3a0, #ffc233);
    transition: width 200ms;
  }

  .score {
    position: absolute;
    top: max(14px, var(--safe-top));
    left: 72px;
    font-size: 26px;
    color: var(--gold-deep);
  }
</style>
