<script lang="ts">
	import KitIcon from './KitIcon.svelte';
	import { timers, timerMenu, isNudging, fmtCountdown, type Timer } from './timers.svelte';
	import { labelOf, type Kit, type Track } from './kit';

	// One row for each pan, dish or oven: what is in it now, and the steps it is used in.
	// `waits`: for every step, a few letters if it is a wait, which takes a narrow place of its own.
	let { kit, tracks, waits, current, timerFor, onopen }: { kit: Kit; tracks: Track[]; waits: string[]; current: number; timerFor: Map<string, Timer>; onopen: (timer: Timer) => void } = $props();

	const isReady = (timer: Timer) => timers.now >= timer.endsAt;

	// With more pans than fit, the one in use is kept in view
	let rows = $state<HTMLElement | null>(null);
	$effect(() => {
		const at = tracks.findIndex(t => t.cells[current] === 'use');
		const row = rows?.children[at] as HTMLElement | undefined;
		if (!rows || !row || rows.scrollHeight <= rows.clientHeight) return;
		rows.scrollTo({ top: row.offsetTop - rows.offsetTop - (rows.clientHeight - row.offsetHeight) / 2 });
	});
</script>

<div class="tracks" style="--n: {tracks.length}" role="group" aria-label="Equipment">
	<div class="lengths" aria-hidden="true">{#each waits as wait, i}<span class:wait class:now={i === current}>{wait}</span>{/each}</div>
	<div class="rows" bind:this={rows}>
	{#each tracks as { item, cells, holds } (item.id)}
	{@const timer = timerFor.get(item.id)}
	{@const lit = cells[current] === 'use'}
	{@const name = labelOf(kit, item)}
	<div class="row" class:lit class:full={holds[current]}>
		<KitIcon type={item.type} size={30} />
		<div class="what" role="img" aria-label="{name} {item.type}: {holds[current] || 'empty'}{lit ? ', used in this step' : ''}">
			<div class="holds" class:timed={timer}>{name && name !== holds[current] ? `${name}: ` : ''}{holds[current] || 'empty'}</div>
			<div class="cells">{#each cells as cell, i}<i class={cell} class:wait={waits[i]} class:now={lit && i === current} class:here={!lit && i === current}></i>{/each}</div>
		</div>
		{#if timer}
		<button class="time" class:alert={isReady(timer) || isNudging(timer)} aria-label="{timer.label} {isReady(timer) ? 'ready. Go to step' : 'timer running. Go to step, add time or stop'}" onclick={() => timerMenu.open(timer, () => onopen(timer))}><span>{isReady(timer) ? 'ready' : fmtCountdown(timer, timers.now)}</span></button>
		{/if}
	</div>
	{/each}
	</div>
</div>

<style>
	/* Four rows fill a quarter of the screen. More share the same space until they get too small to read. */
	.tracks {
		--h: clamp(28px, min(25svh / var(--n), 6.3svh), 50px);
		max-width: 412px;
		margin: 0 auto;
		font: 500 13px/18px 'Chivo Mono', ui-monospace, monospace;
	}

	/* These widths match the cells below: the icon and its gap, then one place for each step */
	.lengths { display: flex; gap: 2px; height: 18px; padding-left: 43px; font-size: 11px; line-height: 18px; color: #c3ccd2; }
	.lengths span { display: flex; flex: 1 1 0; min-width: 0; justify-content: center; white-space: nowrap; }
	.lengths .wait { flex: 0 0 32px; }
	.lengths .now { color: #ffd91a; }

	.rows { max-height: calc(var(--h) * 7.5); overflow: hidden auto; scrollbar-width: none; }
	.row { position: relative; display: flex; align-items: center; gap: 13px; height: var(--h); color: #98a5ae; }
	.row + .row { border-top: 1px solid #333d44; }
	.row :global(svg) { flex: none; width: 30px; height: min(30px, var(--h) - 6px); }
	.what { flex: 1; min-width: 0; }

	.holds { overflow: hidden; line-height: min(18px, var(--h) - 12px); white-space: nowrap; text-overflow: ellipsis; }
	.timed { margin-right: 70px; }
	.full .holds { color: #fff; }

	.cells { display: flex; gap: 2px; margin-top: min(4px, var(--h) - 26px); }
	.cells i { flex: 1 1 0; height: min(8px, var(--h) - 22px); background: #262f35; }
	.cells .hold { background: repeating-linear-gradient(135deg, #7d8b94 0 1.5px, #262f35 1.5px 4px); }
	.cells .use { background: #7d8b94; }
	.cells .here { box-shadow: 0 0 0 1px #98a5ae; }
	/* A wait is a thin line through a pan that is busy, and nothing through one that is not */
	.cells .wait { flex: 0 0 32px; background: none; }
	.cells .wait.hold, .cells .wait.use { background: linear-gradient(#7d8b94, #7d8b94) center / 100% 2px no-repeat; }
	.cells .now, .cells .wait.now { background: #ffd91a; }

	.row.lit, .row.lit .holds { color: #ffd91a; }

	.time {
		position: absolute;
		inset: 0 0 0 auto;
		display: flex;
		justify-content: flex-end;
		align-items: flex-start;
		min-width: 78px;
		padding-top: calc((var(--h) - min(30px, var(--h) - 2px)) / 2 - 1px);
		font: inherit;
		font-size: 15px;
		font-variant-numeric: tabular-nums;
		color: #fff;
	}

	.alert span { padding: 0 6px; color: #101418; background: #ffd91a; }
</style>
