<script lang="ts">
	import { timers, timerMenu, isNudging, fmtCountdown, type Timer } from './timers.svelte';

	let { onopen, list = timers.list }: { onopen: (timer: Timer) => void; list?: Timer[] } = $props();

	const sorted = $derived([...list].sort((a, b) => a.endsAt - b.endsAt));

	// Going to a finished timer's step also clears it. A running one asks first.
	function open(timer: Timer) {
		if (timers.now < timer.endsAt) { timerMenu.open(timer, () => onopen(timer)); return; }
		onopen(timer);
		timers.stop(timer.id);
	}
</script>

<div class="flex max-w-full gap-2 overflow-x-auto" style="scrollbar-width: none">
	{#each sorted as timer (timer.id)}
	{@const ready = timers.now >= timer.endsAt}
	{@const left = Math.max(0, Math.min(100, (timer.endsAt - timers.now) / timer.total / 10))}
	<button class="chip" class:ready class:nudge={isNudging(timer)} onclick={() => open(timer)} aria-label={ready ? `${timer.label} ready. Go to step` : `${timer.label} timer running. Go to step or stop`}>
		<span class="ring" style="--left: {left}%"></span>
		<span class="max-w-[150px] truncate">{timer.label}</span>
		<span role={ready ? 'alert' : undefined}>{ready ? 'ready' : fmtCountdown(timer, timers.now)}</span>
	</button>
	{/each}
</div>

<style>
	.chip {
		display: flex;
		flex: none;
		align-items: center;
		gap: 5px;
		height: 34px;
		padding: 0 9px 0 7px;
		border-radius: 7px;
		font-size: clamp(13.5px, 3.85vw, 15px);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		color: var(--color-ink);
		background-color: var(--color-time);
	}

	.ready {
		color: var(--color-red);
		background-color: color-mix(in srgb, var(--color-red) 12%, var(--color-bg));
	}

	.nudge { color: var(--color-on-gap); background-color: var(--color-gap); }

	/* An emptying ring, so timers never look like the progress line above them */
	.ring {
		width: 15px;
		height: 15px;
		flex: none;
		border-radius: 50%;
		background: conic-gradient(var(--color-ink) var(--left), var(--color-edge) 0);
		-webkit-mask: radial-gradient(circle, transparent 4px, black 4.6px);
		mask: radial-gradient(circle, transparent 4px, black 4.6px);
	}

	.ready .ring { background: var(--color-red); }
</style>
