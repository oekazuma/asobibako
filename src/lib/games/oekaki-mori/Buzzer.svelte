<script lang="ts">
  import type { Message } from '#asobibako/lib/net/link.ts';
  import type { Seat } from '#asobibako/lib/net/party.svelte.ts';
  import type { View } from './engine';
  import { who } from './looks';

  let {
    view,
    me,
    act,
    looks = {}
  }: { view: View; me: Seat; act: (message: Message) => void; looks?: Record<number, string> } = $props();

  const out = $derived(view.out.includes(me));
  /**
   * 押した瞬間に沈める。preventDefault() した pointerdown では :active が付かないことがあり、
   * 答える番の知らせが親から届くまで押せたかどうか分からないため
   */
  let pressed = $state(false);
  let release: ReturnType<typeof setTimeout> | undefined;
</script>

<div class="buzzer">
  {#if view.options}
    <p class="ask">どれかな？ <b>{view.answerLeft}</b></p>
    <!-- iOS は、はやおしを押した指を離した位置に現れた候補へ合成 click を送るので、click ではなく触れた瞬間で選ぶ -->
    <div class="options">
      {#each view.options as word, i (word)}
        <button
          class="pill gold option"
          onpointerdown={(event) => {
            event.preventDefault();
            act({ t: 'answer', index: i });
          }}>{word}</button
        >
      {/each}
    </div>
  {:else if view.buzzer !== null}
    <p class="wait" role="status">{who(view.buzzer, looks)} が こたえています</p>
  {:else}
    <button
      class="buzz"
      class:pressed
      disabled={view.phase !== 'draw' || out}
      onpointerdown={(event) => {
        event.preventDefault();
        pressed = true;
        clearTimeout(release);
        release = setTimeout(() => (pressed = false), 600);
        act({ t: 'buzz' });
      }}>{out ? 'おてつき' : 'はやおし！'}</button
    >
  {/if}
</div>

<style>
  .buzzer {
    display: grid;
    place-items: center;
    gap: 10px;
    min-height: clamp(150px, 26cqh, 260px);
    padding: 12px max(12px, var(--safe-right)) max(12px, var(--safe-bottom)) max(12px, var(--safe-left));
    border-top: 3px solid var(--line);
    background: var(--paper);
    color: var(--line);
    font-weight: 800;
  }

  .buzz {
    width: min(80%, 420px);
    aspect-ratio: 3 / 1;
    border: 4px solid var(--line);
    border-radius: 999px;
    background: var(--p2);
    box-shadow: 0 8px 0 var(--p2-deep);
    color: #fff;
    font-size: clamp(28px, 6cqh, 48px);
    font-weight: 900;
    cursor: pointer;
  }

  .buzz:active,
  .buzz.pressed {
    translate: 0 6px;
    box-shadow: 0 2px 0 var(--p2-deep);
  }

  .buzz:disabled {
    background: #ccc;
    box-shadow: none;
    color: var(--line);
  }

  .ask,
  .wait {
    font-size: clamp(18px, 3.4cqh, 28px);
  }

  .options {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    width: min(100%, 560px);
  }

  .option {
    font-size: clamp(18px, 3.4cqh, 28px);
  }
</style>
