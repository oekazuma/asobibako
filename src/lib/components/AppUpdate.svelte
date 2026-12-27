<script lang="ts">
  import { onMount } from 'svelte';
  import { version } from '$app/environment';
  import { updated } from '$app/state';
  import { updateApp } from '#asobibako/lib/pwa.ts';
  import { forget, recall, type LastError } from '#asobibako/lib/last-error.ts';

  // version は「ビルド時刻(ms)-git の短いハッシュ」（vite.config.ts）
  const [stamp, hash = ''] = version.split('-');
  // プリレンダーは CI の UTC で走るので、時間帯を決めないと開いた直後だけ 9 時間ずれて見える
  const built = Number.isFinite(Number(stamp))
    ? new Date(Number(stamp)).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })
    : stamp;

  let checking = $state(false);
  let checked = $state(false);
  let updating = $state(false);
  let error = $state('');
  let lastError = $state<LastError | null>(null);

  // プリレンダーされるので、localStorage は mount 後に読む
  onMount(() => (lastError = recall()));

  function clearError() {
    forget();
    lastError = null;
  }

  async function check() {
    checking = true;
    error = '';
    try {
      // check() はネットワークに失敗しても false を返すだけなので、オフラインは自分で見分ける
      const fresh = await updated.check();
      if (!fresh && !navigator.onLine) error = 'インターネットに接続してから確認してください';
      else checked = true;
    } finally {
      checking = false;
    }
  }

  function update() {
    if (!navigator.onLine) {
      error = 'インターネットに接続してから押してください';
      return;
    }
    updating = true;
    error = '';
    updateApp().catch(() => {
      updating = false;
      error = '更新できませんでした。しばらくしてからもう一度押してください';
    });
  }
</script>

<div class="update" class:ready={updated.current} aria-live="polite">
  {#if updated.current}
    <p class="state">あたらしいバージョンがあります</p>
    <button class="pill gold" onclick={update} disabled={updating}>{updating ? '更新中…' : '最新版に更新'}</button>
  {:else}
    <p class="state">{checking ? '確認しています…' : checked ? '確認しました（最新版です）' : '最新版です'}</p>
    <button class="check" onclick={check} disabled={checking}>あたらしいバージョンがないか確認する</button>
  {/if}
  {#if error}<small class="error">{error}</small>{/if}
  <small class="version">いまのバージョン: {built}（{hash || version}）</small>
  {#if lastError}
    <small class="last-error">
      さいごのエラー: {new Date(lastError.at).toLocaleString('ja-JP')}
      {lastError.message}
      <button class="clear" onclick={clearError}>けす</button>
    </small>
  {/if}
</div>

<style>
  .update {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 8px 14px;
    padding: 12px;
    border-radius: 16px;
    color: var(--line-soft);
    font-size: 13px;
    font-weight: 700;
    text-align: center;
  }

  /* 新版があるときだけ目立たせる */
  .ready {
    background: #fff3c4;
    color: var(--line);
  }

  .ready .state {
    font-size: 15px;
    font-weight: 800;
  }

  .ready .pill {
    padding: 10px 24px;
    font-size: 16px;
  }

  .check {
    padding: 6px 14px;
    border: 2px solid var(--line);
    border-radius: 999px;
    background: #fff;
    color: var(--line);
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }

  button:disabled {
    cursor: default;
    opacity: 0.6;
  }

  .version {
    flex-basis: 100%;
    font-size: 11px;
    opacity: 0.7;
  }

  .error {
    flex-basis: 100%;
    color: var(--p2-deep);
  }

  .last-error {
    flex-basis: 100%;
    color: var(--ink-soft);
    font-size: 11px;
  }

  .clear {
    padding: 2px 10px;
    border: 2px solid var(--line);
    border-radius: 999px;
    background: #fff;
    color: var(--line);
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
  }
</style>
