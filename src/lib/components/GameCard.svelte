<script lang="ts">
  import { onMount } from 'svelte';
  import { asset, resolve } from '$app/paths';
  import type { GameMeta } from '#asobibako/lib/games.ts';
  import { savedLevel } from '#asobibako/lib/levels.ts';

  let { game }: { game: GameMeta } = $props();

  /** 到達レベル。プリレンダーでは分からないので mount 後に読む */
  let reached = $state<number | null>(null);
  onMount(() => {
    if (game.players === 1) reached = savedLevel(game.id, game.levels);
  });
</script>

<a class="card" href={resolve('/games/[id]', { id: game.id })}>
  <div class="frame">
    <img
      class="thumb"
      src={asset(`/thumbs/${game.id}.webp`)}
      alt=""
      width="680"
      height="400"
      loading="eager"
      decoding="async"
    />
    {#if reached !== null && reached > 1}
      {@const done = game.players === 1 && reached > game.levels}
      <span class="reached" class:done
        >{done ? 'ぜんぶクリア' : `${game.players === 1 && game.levelName ? game.levelName : 'Lv'} ${reached}`}</span
      >
    {/if}
    {#if 'party' in game}<span class="people">2〜3にん</span>{/if}
  </div>
  <h3>{game.name}</h3>
</a>

<style>
  .card {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    container-type: inline-size;
    border: 3px solid var(--line);
    border-radius: 20px;
    background: #fff;
    box-shadow: var(--soft-shadow);
    color: var(--line);
    text-decoration: none;
    transition:
      translate 90ms,
      box-shadow 90ms;
  }

  .card:active {
    translate: 0 3px;
    box-shadow: var(--soft-press);
  }

  .frame {
    position: relative;
  }

  .thumb {
    display: block;
    width: 100%;
    height: auto;
    aspect-ratio: 680 / 400;
    border-bottom: 3px solid var(--line);
    object-fit: cover;
  }

  .people {
    position: absolute;
    top: 6px;
    left: 6px;
    padding: 0.15em 0.8em;
    border: 2px solid var(--line);
    border-radius: 999px;
    background: var(--pastel-p3);
    color: var(--line);
    font-size: 13px;
    font-weight: 800;
  }

  .reached {
    position: absolute;
    top: 6px;
    right: 6px;
    padding: 0.15em 0.8em;
    border: 2px solid var(--line);
    border-radius: 999px;
    background: var(--pastel-p1);
    color: var(--line);
    font-size: clamp(9px, 6cqi, 12px);
    white-space: nowrap;
    font-weight: 800;
  }

  .reached.done {
    background: var(--pastel-gold);
  }

  /* スマホの最近の段では 3 枚を 1 行に詰めるので、文字はタイルの幅に合わせて縮める */
  h3 {
    padding: 8px 4px 10px;
    font-size: clamp(11px, 8cqi, 20px);
    font-weight: 800;
    letter-spacing: 0.04em;
    text-align: center;
  }

  @media (prefers-reduced-motion: reduce) {
    .card {
      transition: none;
    }
  }
</style>
