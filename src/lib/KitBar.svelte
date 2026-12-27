<script lang="ts">
	import KitIcon from './KitIcon.svelte';
	import { timers, timerMenu, isNudging, fmtCountdown, type Timer } from './timers.svelte';
	import { labelOf, type Kit, type KitItem } from './kit';

	let { kit, inUse, timerFor, onopen }: { kit: Kit; inUse: string[]; timerFor: Map<string, Timer>; onopen: (timer: Timer) => void } = $props();

	const isReady = (timer: Timer) => timers.now >= timer.endsAt;

	// Going to a finished timer's step also clears it. A running one asks first.
	function open(timer: Timer) {
		if (!isReady(timer)) { timerMenu.open(timer, () => onopen(timer)); return; }
		onopen(timer);
		timers.stop(timer.id);
	}

	const spoken = (item: KitItem, timer: Timer | undefined) => [
		item.name === item.type ? item.type : `${item.name} ${item.type}`,
		inUse.includes(item.id) && 'used in this step',
		timer && (isReady(timer) ? `${timer.label} ready. Go to step` : `${timer.label} timer running. Go to step or stop`)
	].filter(Boolean).join(', ');
</script>

{#snippet inside(item: KitItem, timer: Timer | undefined)}
	<span class="icon">
		<KitIcon type={item.type} />
	</span>
	{#if labelOf(kit, item)}<span class="name">{item.name}</span>{/if}
	{#if timer}<span class="time" role={isReady(timer) ? 'alert' : undefined}>{isReady(timer) ? 'ready' : fmtCountdown(timer, timers.now)}</span>{/if}
{/snippet}

<div class="bar" class:named={kit.items.some(i => labelOf(kit, i))} role="group" aria-label="Equipment">
	{#each kit.items as item (item.id)}
	{@const timer = timerFor.get(item.id)}
	{#if timer}
	<button class="item" class:lit={inUse.includes(item.id)} class:ready={isReady(timer)} class:nudge={isNudging(timer)} aria-label={spoken(item, timer)} onclick={() => open(timer)}>{@render inside(item, timer)}</button>
	{:else}
	<div class="item" class:lit={inUse.includes(item.id)} role="img" aria-label={spoken(item, timer)}>{@render inside(item, timer)}</div>
	{/if}
	{/each}
</div>

<style>
	.bar { display: flex; max-width: 412px; margin: 0 auto; }

	/* Always tall enough for a time, and a name if there are any, so the bar never changes height */
	.item {
		display: flex;
		flex: 1 1 0;
		min-width: 0;
		min-height: 57px;
		flex-direction: column;
		align-items: center;
		justify-content: flex-start;
		font-size: 14px;
		line-height: 17px;
		font-weight: 600;
		color: var(--color-muted);
	}

	.named .item { min-height: 74px; }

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

	div.item:not(.lit) .icon { opacity: 0.5; }
	.time { font-variant-numeric: tabular-nums; color: var(--color-ink); }

	.lit { color: var(--color-kit); }
	.lit .icon { background-color: color-mix(in srgb, var(--color-kit) 15%, transparent); }

	.ready, .ready .time { color: var(--color-red); }
	.ready .icon { background-color: color-mix(in srgb, var(--color-red) 13%, transparent); }

	.nudge .icon { color: var(--color-on-gap); background-color: var(--color-gap); }

	@media (prefers-reduced-motion: reduce) {
		.icon { transition: none; }
	}
</style>
