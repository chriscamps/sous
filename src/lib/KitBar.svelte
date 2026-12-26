<script lang="ts">
	import { timers, fmtCountdown, type Timer } from './timers.svelte';
	import { needsName, type Kit, type KitItem } from './kit';

	let { kit, inUse, timerFor, onopen }: { kit: Kit; inUse: string[]; timerFor: Map<string, Timer>; onopen: (timer: Timer) => void } = $props();

	const isReady = (timer: Timer) => timers.now >= timer.endsAt;

	// Going to a finished timer's step also clears it
	function open(timer: Timer) {
		onopen(timer);
		if (isReady(timer)) timers.stop(timer.id);
	}

	const spoken = (item: KitItem, timer: Timer | undefined) => [
		item.name === item.type ? item.type : `${item.name} ${item.type}`,
		inUse.includes(item.id) && 'used in this step',
		timer && (isReady(timer) ? `${timer.label} ready. Go to step` : `${timer.label} timer running. Go to step`)
	].filter(Boolean).join(', ');
</script>

{#snippet inside(item: KitItem, timer: Timer | undefined)}
	<span class="icon">
		<svg width="29" height="29" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			{#if item.type === 'pan'}
			<path d="M1.5 10H15v5a3 3 0 0 1-3 3H4.500a3 3 0 0 1-3-3zM15 11.500h8M2.500 7H14M8.250 7V5" />
			{:else if item.type === 'dish'}
			<ellipse cx="12" cy="9" rx="10" ry="2.800" /><path d="M2.300 10l2 5.800A3 3 0 0 0 7.100 18h9.800a3 3 0 0 0 2.800-2.200l2-5.800" />
			{:else}
			<rect x="3" y="3" width="18" height="18" rx="2.500" /><path d="M3 8.500h18M7 5.800h.01M11 5.800h.01" /><rect x="7" y="12" width="10" height="5.500" rx="1" />
			{/if}
		</svg>
	</span>
	{#if needsName(kit, item)}<span class="name">{item.name}</span>{/if}
	{#if timer}<span class="time" role={isReady(timer) ? 'alert' : undefined}>{isReady(timer) ? 'ready' : fmtCountdown(timer, timers.now)}</span>{/if}
{/snippet}

<div class="bar" role="group" aria-label="Equipment">
	{#each kit.items as item (item.id)}
	{@const timer = timerFor.get(item.id)}
	{#if timer}
	<button class="item" class:lit={inUse.includes(item.id)} class:ready={isReady(timer)} aria-label={spoken(item, timer)} onclick={() => open(timer)}>{@render inside(item, timer)}</button>
	{:else}
	<div class="item" class:lit={inUse.includes(item.id)} role="img" aria-label={spoken(item, timer)}>{@render inside(item, timer)}</div>
	{/if}
	{/each}
</div>

<style>
	.bar { display: flex; max-width: 412px; margin: 0 auto; }

	/* Always tall enough for a name and a time, so the bar never changes height */
	.item {
		display: flex;
		flex: 1 1 0;
		min-width: 0;
		min-height: 74px;
		flex-direction: column;
		align-items: center;
		justify-content: flex-start;
		font-size: 14px;
		line-height: 17px;
		font-weight: 600;
		color: var(--color-muted);
	}

	.icon {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 60px;
		height: 37px;
		margin-bottom: 2px;
		border-radius: 8px;
		transition: background-color 0.25s, color 0.25s;
	}

	.item:not(.lit, .ready) svg { opacity: 0.5; }
	.time { font-variant-numeric: tabular-nums; color: var(--color-ink); }

	.lit { color: var(--color-mix); }
	.lit .icon { background-color: color-mix(in srgb, var(--color-mix) 15%, transparent); }

	.ready, .ready .time { color: var(--color-red); }
	.ready .icon { background-color: color-mix(in srgb, var(--color-red) 13%, transparent); }

	@media (prefers-reduced-motion: reduce) {
		.icon { transition: none; }
	}
</style>
