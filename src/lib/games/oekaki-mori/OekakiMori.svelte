<script lang="ts">
  import { onDestroy } from 'svelte';
  import { resolve } from '$app/paths';
  import { audio, toggleMute, wake } from '#asobibako/lib/audio.svelte.ts';
  import Icon from '#asobibako/lib/components/Icon.svelte';
  import { MISMATCH, type Party, type Seat } from '#asobibako/lib/net/party.svelte.ts';
  import type { Chars, Length, Mode } from './engine';
  import Invite from './Invite.svelte';
  import Lobby from './Lobby.svelte';
  import Menu from './Menu.svelte';
  import ModeSelect from './ModeSelect.svelte';
  import Play from './Play.svelte';
  import { readChars, readLength, saveChars, saveLength } from './prefs';
  import { Referee } from './referee';
  import Relay from './Relay.svelte';
  import { RelayReferee } from './relay-referee';
  import Result from './Result.svelte';
  import { Round } from './round.svelte';
  import Together from './Together.svelte';
  import { catchUp } from './sync';
  import type { Ink } from './strokes';

  let party = $state.raw<Party | null>(null);
  const round = new Round();
  let inviting = $state(false);
  let length = $state<Length>(readLength());
  let chars = $state<Chars>(readChars());
  /** 親とのつながりが切れた子の、切れる前の番号。ロビーで「もういちど つなぐ」を出し、同じ番号で戻る */
  let was = $state<Seat>();
  let note = $state('');
  let referee: { stop(): void } | null = null;

  function joined(next: Party) {
    round.reset();
    note = '';
    party = next;
    next.onTell((m) => round.receive(m));
    if (next.host)
      next.onAct((m, from) => {
        if (m.t !== 'join') return;
        for (const message of catchUp(round.screen, round.strokes, round.gallery, round.misses))
          next.tell(from, message);
      });
  }

  function ink(i: Ink) {
    round.ink(i);
    party?.act({ t: 'ink', ink: i });
  }

  function begin(mode: Mode | 'together' | 'relay') {
    referee?.stop();
    referee = null;
    if (mode === 'together') return party?.tell('all', { t: 'screen', screen: 'together' });
    saveLength(length);
    saveChars(chars);
    if (mode === 'relay') {
      party?.tell('all', { t: 'screen', screen: 'relay' });
      const relay = new RelayReferee(party!);
      relay.start(length, chars);
      referee = relay;
      return;
    }
    const quiz = new Referee(party!);
    quiz.start(mode, length, chars);
    referee = quiz;
  }

  function toMode() {
    referee?.stop();
    referee = null;
    party?.tell('all', { t: 'screen', screen: 'mode' });
  }

  // 親とのつながりが切れた子は、ロビーからつなぎ直す
  $effect(() => {
    if (!party?.lost) return;
    // 版ちがいで切られた子は、同じ番号で戻っても遊べないので、もういちど つなぐ を出さない
    // me が 1 のままなら席をもらう前に切れたので、前の番号を覚えたままにする（子の番号は 2 か 3）
    was = party.mismatch ? undefined : party.me === 1 ? was : party.me;
    note = party.mismatch ? MISMATCH : 'つながりが きれました';
    party = null;
    round.screen = 'lobby';
  });

  onDestroy(() => {
    referee?.stop();
    party?.close();
  });
</script>

<svelte:window onpagehide={() => party?.close()} />

<!-- 当てる人は盤面に触れずに 50 音盤だけを押すので、どこに触れても音を起こす（iOS は操作の中でしか鳴らし始められない） -->
<main class="stage mori" onpointerdown={wake}>
  {#if round.screen === 'lobby' || !party}
    <Lobby {party} {note} retry={was !== undefined} {was} onparty={joined} onstart={toMode} />
  {:else if round.screen === 'mode'}
    <ModeSelect {party} onpick={begin} bind:length bind:chars />
  {:else if round.screen === 'relay'}
    <Relay {party} looks={party.looks} onagain={toMode} />
  {:else if round.screen === 'together'}
    <Together {party} onagain={toMode} />
  {:else if round.screen === 'play' && round.view}
    <Play
      view={round.view}
      me={party.me}
      strokes={round.strokes}
      bubbles={round.bubbles}
      close={round.close}
      onink={ink}
      act={(m) => party?.act(m)}
      typing={round.typing}
      ontype={(text) => party?.act({ t: 'typing', text })}
      looks={party.looks}
      stamps={round.stamps}
      onstamp={(id) => party?.act({ t: 'stamp', id })}
    />
  {:else if round.screen === 'result' && round.view}
    <Result
      view={round.view}
      me={party.me}
      gallery={round.gallery}
      host={party.host}
      onagain={toMode}
      looks={party.looks}
    />
  {/if}
  {#if party}
    <Menu {party} oninvite={() => (inviting = true)} />
    {#if party.host}<Invite
        away={party.away}
        looks={party.looks}
        wait={round.wait}
        onlink={async (link) => party?.add(link)}
        bind:open={inviting}
      />{/if}
  {:else}
    <a class="round back" href={resolve('/')} aria-label="ゲーム選択へ戻る">✕</a>
    <button class="round mute" onclick={toggleMute} aria-label="ミュート" aria-pressed={audio.muted}>
      <Icon name={audio.muted ? 'mute' : 'speaker'} size="26px" />
    </button>
  {/if}
</main>

<style>
  .mori {
    background: var(--paper);
  }

  .back,
  .mute {
    position: absolute;
    top: max(10px, var(--safe-top));
  }

  .back {
    left: max(10px, var(--safe-left));
  }

  .mute {
    right: max(10px, var(--safe-right));
  }
</style>
