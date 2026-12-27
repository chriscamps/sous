<script lang="ts">
	import { timers, timerMenu, isNudging, fmtCountdown } from './timers.svelte';

	let dialog: HTMLDialogElement | null = $state(null);
	const timer = $derived(timerMenu.timer);

	$effect(() => {
		if (timer && !dialog?.open) dialog?.showModal();
		if (!timer && dialog?.open) dialog.close();
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_noninteractive_element_interactions -->
<dialog bind:this={dialog} aria-label="Timer" onclose={() => timerMenu.close()} onclick={e => { if (e.target === dialog) timerMenu.close(); }}>
	{#if timer}
	<div class="sheet">
		<p>{isNudging(timer) ? timer.nudge!.text : timer.label}<span>{timers.now >= timer.endsAt ? 'ready' : `${fmtCountdown(timer, timers.now)} left`}</span></p>
		<div class="choices">
			<button onclick={() => timerMenu.go()}>Go to step</button>
			<button class="stop" onclick={() => timerMenu.stop()}>Stop timer</button>
		</div>
	</div>
	{/if}
</dialog>

<style>
	dialog {
		width: 100%;
		max-width: 460px;
		margin: auto auto 0;
		padding: 0;
		border: 0;
		border-radius: 16px 16px 0 0;
		color: var(--color-ink);
		background: var(--color-panel);
	}

	dialog[open] { animation: rise 0.2s ease-out; }
	dialog::backdrop { background: rgb(0 0 0 / 0.4); }
	@keyframes rise { from { transform: translateY(100%); } }

	.sheet { padding: 20px 24px max(20px, env(safe-area-inset-bottom, 0px)); }

	p {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 16px;
		font-size: 19px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	p span { flex: none; }
	.choices { display: flex; gap: 12px; }

	button {
		flex: 1;
		height: 52px;
		border: 1px solid var(--color-edge);
		border-radius: 8px;
		font-size: 17px;
		font-weight: 600;
		background: var(--color-button);
		box-shadow: 0 2px 0 var(--color-edge);
	}

	button:active { transform: translateY(2px); box-shadow: none; }
	.stop { color: var(--color-red); }

	@media (prefers-reduced-motion: reduce) {
		dialog[open] { animation: none; }
	}
</style>
