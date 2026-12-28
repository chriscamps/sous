<script lang="ts">
	import KitIcon from './KitIcon.svelte';
	import { timers, timerMenu, isNudging, fmtCountdown, type Timer } from './timers.svelte';
	import { labelOf, type Kit, type Track } from './kit';

	// One row for each pan, dish or oven: what is in it now, and the steps it is used in
	let { kit, tracks, current, timerFor, onopen }: { kit: Kit; tracks: Track[]; current: number; timerFor: Map<string, Timer>; onopen: (timer: Timer) => void } = $props();

	const isReady = (timer: Timer) => timers.now >= timer.endsAt;

	// Going to a finished timer's step also clears it. A running one asks first.
	function open(timer: Timer) {
		if (!isReady(timer)) { timerMenu.open(timer, () => onopen(timer)); return; }
		onopen(timer);
		timers.stop(timer.id);
	}
</script>

<div class="tracks" role="group" aria-label="Equipment">
	{#each tracks as { item, cells, holds } (item.id)}
	{@const timer = timerFor.get(item.id)}
	{@const lit = cells[current] === 'use'}
	{@const name = labelOf(kit, item)}
	<div class="row" class:lit class:full={holds[current]} class:ready={timer && isReady(timer)} class:nudge={timer && isNudging(timer)}>
		<KitIcon type={item.type} size={30} />
		<div class="what" class:timed={timer} role="img" aria-label="{name} {item.type}: {holds[current] || 'empty'}{lit ? ', used in this step' : ''}">
			<div class="holds">{#if name}{name}: {/if}{holds[current] || 'empty'}</div>
			<div class="cells">{#each cells as cell, i}<i class={cell} class:now={lit && i === current} class:here={!lit && i === current}></i>{/each}</div>
		</div>
		{#if timer}
		<button class="time" aria-label="{timer.label} {isReady(timer) ? 'ready. Go to step' : 'timer running. Go to step or stop'}" onclick={() => open(timer)}><span role={isReady(timer) ? 'alert' : undefined}>{isReady(timer) ? 'ready' : fmtCountdown(timer, timers.now)}</span></button>
		{/if}
	</div>
	{/each}
</div>

<style>
	.tracks { max-width: 412px; margin: 0 auto; font-family: 'Chivo Mono', ui-monospace, monospace; }

	/* The timer sits above the timeline, never beside it, so the steps line up in every row */
	.row {
		position: relative;
		display: flex;
		align-items: center;
		gap: 13px;
		height: clamp(42px, 7.2svh, 62px);
		color: #98a5ae;
	}

	.row + .row { border-top: 1px solid #333d44; }
	.row :global(svg) { flex: none; }
	.what { flex: 1; min-width: 0; }

	.holds {
		overflow: hidden;
		font-size: 14px;
		line-height: 18px;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.timed .holds { padding-right: 78px; }
	.full .holds { color: #fff; }

	.cells { display: flex; gap: 2px; margin-top: 4px; }
	.cells i { flex: 1; height: clamp(6px, 1.2svh, 10px); background: #262f35; }
	.cells .hold { background: repeating-linear-gradient(135deg, #7d8b94 0 1.5px, #262f35 1.5px 4px); }
	.cells .use { background: #7d8b94; }
	.cells .here { box-shadow: 0 0 0 1px #98a5ae; }
	.cells .now, .ready .cells .now { background: #ffd91a; }

	.lit { color: #ffd91a; }

	.time {
		position: absolute;
		inset: 0 0 0 auto;
		display: flex;
		justify-content: flex-end;
		align-items: flex-start;
		min-width: 78px;
		padding-top: calc((clamp(42px, 7.2svh, 62px) - 22px - clamp(6px, 1.2svh, 10px)) / 2 - 1px);
		font-size: 16px;
		line-height: 20px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		color: #fff;
	}

	.ready { color: #ff8f9f; }
	.ready .time span { padding: 0 7px; color: #14181f; background: #ff8f9f; }
	.nudge .time span { padding: 0 7px; color: #14181f; background: #ffd91a; }
</style>
