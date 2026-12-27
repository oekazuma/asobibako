<script lang="ts">
  import Icon from '#asobibako/lib/components/Icon.svelte';
  import { saveImage } from '#asobibako/lib/share.ts';
  import { MAX_PHOTOS, type Save } from './engine';
  import Stamps from './Stamps.svelte';

  let { save }: { save: Save } = $props();

  let tab = $state<'photo' | 'stamp'>('photo');
  // 同じ絵の写真が 2 枚あると each の鍵がぶつかるので 1 枚にまとめる
  const shots = $derived([...new Set(save.photos)]);
  let big = $state<number | null>(null);
</script>

<div class="tabs">
  {#each [['photo', 'しゃしん'], ['stamp', 'スタンプ']] as const as [id, name] (id)}
    <button class="tab" class:on={tab === id} aria-pressed={tab === id} onclick={() => ((tab = id), (big = null))}>
      {name}
    </button>
  {/each}
</div>

{#if tab === 'stamp'}
  <Stamps {save} />
{:else if big !== null && shots[big]}
  {@const n = big}
  <div class="big">
    <img src={shots[n]} width="480" height="640" alt="{n + 1}まいめの しゃしん" />
    <div class="row">
      <button class="pill" onclick={() => saveImage(shots[n], `asobibako-pet-${n + 1}.jpg`)}>
        <Icon name="download" size="20px" />ほぞん
      </button>
      <button class="pill" onclick={() => (big = null)}>もどる</button>
    </div>
  </div>
{:else if shots.length === 0}
  <p class="empty">
    まだ しゃしんが ないよ。<br />ひだりの <Icon name="camera" /> で とってみよう
  </p>
{:else}
  <p class="lead">あたらしい じゅんに {MAX_PHOTOS}まいまで のこるよ</p>
  <div class="grid">
    {#each shots as url, i (url)}
      <button class="thumb" onclick={() => (big = i)} aria-label="{i + 1}まいめを おおきく みる">
        <img src={url} width="480" height="640" alt="" />
      </button>
    {/each}
  </div>
{/if}

<style>
  .tabs {
    display: flex;
    justify-content: center;
    gap: 8px;
    margin-bottom: 12px;
  }

  .tab {
    padding: 6px 20px;
    border: 3px solid var(--line);
    border-radius: 999px;
    background: #fff;
    color: var(--line);
    font-size: 16px;
    font-weight: 800;
    cursor: pointer;
  }

  .tab.on {
    background: var(--pastel-gold);
  }

  .lead,
  .empty {
    margin-bottom: 12px;
    font-size: 15px;
    font-weight: 700;
    text-align: center;
  }

  .empty {
    padding: 24px 0;
    line-height: 1.8;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
  }

  .thumb {
    overflow: hidden;
    aspect-ratio: 3 / 4;
    padding: 0;
    border: 3px solid var(--line);
    border-radius: 14px;
    background: #fff;
    box-shadow: var(--soft-shadow);
    cursor: pointer;
  }

  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .big {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .row {
    display: flex;
    gap: 10px;
  }

  .big img {
    width: auto;
    max-width: 100%;
    height: auto;
    max-height: 48cqh;
    border: 4px solid #fff;
    border-radius: 16px;
    box-shadow: var(--soft-shadow);
  }
</style>
