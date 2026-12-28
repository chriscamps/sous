<script lang="ts">
	import { timers, timerMenu, nudgeText, fmtCountdown, fmtDuration } from './timers.svelte';
	import { moreFor } from './times';

	let dialog: HTMLDialogElement | null = $state(null);
	const timer = $derived(timerMenu.timer);
	const add = $derived(timer && timer.total <= 120 ? [30, 60] : [60, 300]);
	const call = $derived(timers.calls[0]);

	$effect(() => {
		if (timer && !dialog?.open) dialog?.showModal();
		if (!timer && dialog?.open) dialog.close();
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_noninteractive_element_interactions -->
<dialog bind:this={dialog} aria-label="Timer" onclose={() => timerMenu.close()} onclick={e => { if (e.target === dialog) timerMenu.close(); }}>
	{#if timer}
	<div class="sheet">
		<p><span class="name">{nudgeText(timer) ?? timer.label}</span><span class="clock">{fmtCountdown(timer, timers.now)}</span></p>
		<div class="choices">
			{#each add as secs}<button onclick={() => timerMenu.extend(secs)}>+{fmtDuration(secs)}</button>{/each}
		</div>
		<div class="choices">
			{#if timerMenu.canGo}<button onclick={() => timerMenu.go()}>Go to step</button>{/if}
			<button class="stop" onclick={() => timerMenu.stop()}>{timerMenu.fresh ? 'Undo start' : 'Stop timer'}</button>
		</div>
		<button class="close" onclick={() => timerMenu.close()}>Close</button>
	</div>
	{/if}
</dialog>

{#if call}
<div class="call" role="alert">
	<div class="in">
		<p><b>{call.text}</b>{#if timers.calls.length > 1}<span>and {timers.calls.length - 1} more</span>{/if}</p>
		<div class="choices">
			{#if call.over}
			<button class="line" onclick={() => timers.extend(call.timer.id, moreFor(call.timer))}>+{fmtDuration(moreFor(call.timer))}</button>
			<button class="line" onclick={() => timers.stop(call.timer.id)}>Done</button>
			{:else}
			<button class="line" onclick={() => timers.remindedOf(call.timer.id)}>Done</button>
			{/if}
			<button class="solid" onclick={() => timerMenu.answer(call.timer)}>Go to step</button>
		</div>
	</div>
</div>
{/if}

<style>
	dialog {
		width: 100%;
		max-width: 460px;
		margin: auto auto 0;
		padding: 0;
		border: 0;
		color: #fff;
		background: #12161a;
	}

	dialog[open], .call { animation: rise 0.2s ease-out; }
	dialog::backdrop { background: rgb(0 0 0 / 0.4); }
	@keyframes rise { from { transform: translateY(100%); } }

	.sheet { padding: 20px 24px max(12px, env(safe-area-inset-bottom, 0px)); font-family: Archivo, ui-sans-serif, system-ui, sans-serif; }

	.sheet p { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 16px; }
	.name { min-width: 0; font-size: 19px; line-height: 25px; font-weight: 700; }
	.clock { flex: none; font: 500 26px/1 'Chivo Mono', ui-monospace, monospace; font-variant-numeric: tabular-nums; }
	.choices { display: flex; gap: 8px; }
	.sheet .choices { margin-bottom: 8px; }

	button {
		flex: 1;
		min-height: 54px;
		padding: 0 8px;
		font-size: 17px;
		font-weight: 700;
		white-space: nowrap;
		touch-action: manipulation;
	}

	button:active { opacity: 0.75; }
	.sheet button { color: #fff; background: #2b363e; }
	.sheet .stop { color: #101418; background: #fff; }
	.sheet .close { width: 100%; color: #c3ccd2; background: none; }

	/* Over the kitchen panel, whatever page or step the cook is on */
	.call {
		position: fixed;
		inset: auto 0 0;
		z-index: 60;
		padding: 18px 24px max(18px, env(safe-area-inset-bottom, 0px));
		font-family: Archivo, ui-sans-serif, system-ui, sans-serif;
		color: #101418;
		background: #ffd91a;
		box-shadow: 0 -6px 24px rgb(0 0 0 / 0.25);
	}

	.in { max-width: 412px; margin: 0 auto; }
	.call p { margin-bottom: 14px; }
	.call span { font-size: 16px; line-height: 21px; font-weight: 600; }
	.call b { display: block; font-size: 26px; line-height: 31px; font-weight: 800; }
	.solid { flex: 1.4; color: #fff; background: #101418; }
	.line { box-shadow: inset 0 0 0 2px #101418; }

	@media (prefers-reduced-motion: reduce) {
		dialog[open], .call { animation: none; }
	}
</style>
