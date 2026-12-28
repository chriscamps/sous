<script lang="ts">
	import type { StepTimer } from './recipes';
	import { timers, timerMenu, onScreen, fmtCountdown, fmtDuration, nudgeText, type Timer } from './timers.svelte';
	import { endText, isOver, keyOf, moreFor } from './times';

	// `current`: the cook is on this step. `after`: the timer before it in the same step, which has to end first.
	let { recipeId, stepId, timer, href, onopen, current = true, after }: {
		recipeId: string; stepId: string; timer: StepTimer; href: string; onopen?: (timer: Timer) => void; current?: boolean; after?: StepTimer;
	} = $props();

	const from = $derived({ recipeId, stepId, href });
	const key = $derived(keyOf({ recipeId, stepId, timerId: timer.id }));
	const found = $derived(timers.find(recipeId, stepId, timer.id));
	const live = $derived(after && !found?.timerId ? undefined : found); // a timer from an older version is the step's first
	const over = $derived(!!live && isOver(live, timers.now));
	const reminder = $derived(live && nudgeText(live));
	const first = $derived(after && timers.find(recipeId, stepId, after.id));
	const blocked = $derived(!!first && !isOver(first, timers.now));
	const done = $derived(timers.isDone(recipeId, stepId, timer.id));
	const more = $derived(fmtDuration(moreFor(live ?? { more: timer.more, total: timer.seconds })));
	const choices = $derived(timer.choices?.length ? timer.choices : [{ label: '', seconds: timer.seconds }]);

	let visible = $state(false);
	$effect(() => timers.mount(key));
	$effect(() => { if (visible && current) return timers.show(key); });

	// The step itself scrolls into place when tapped; a timer must not need a second tap
	const tap = (act: () => void) => (e: MouseEvent) => { e.stopPropagation(); act(); };
</script>

<div class="timer" {@attach onScreen(v => (visible = v))}>
	<!-- Steps the cook is not on keep the same height, or the page would jump under them -->
	{#if live && over && !current}
	<button class="line now" onclick={tap(() => onopen?.(live))}>Time's up</button>
	{:else if live && over}
	<div class="over" role="alert">
		<b>{endText(live) ?? `${live.label}: time's up`}</b>
		<div class="pair">
			<button class="line" onclick={tap(() => timers.more(timer, from))}>+{more}</button>
			<button class="solid" onclick={tap(() => timers.stop(live.id))}>Done</button>
		</div>
	</div>
	{:else if live}
	<button class="line run" class:now={reminder} aria-label="{live.label}: {fmtCountdown(live, timers.now)} left. Add time or stop" onclick={tap(() => timerMenu.open(live, current ? null : () => onopen?.(live)))}>
		<span class="clock">{fmtCountdown(live, timers.now)}</span><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
		<span class="fill" style="width: {Math.min(100, 100 - (live.endsAt - timers.now) / live.total / 10)}%"></span>
	</button>
	{#if reminder && current}
	<div class="over" role="alert">
		<b>{reminder}</b>
		<div class="pair"><button class="solid" onclick={tap(() => timers.remindedOf(live.id))}>Done</button></div>
	</div>
	{/if}
	{:else if blocked}
	<button class="line" disabled>Next: {fmtDuration(timer.seconds)}</button>
	{:else if done}
	<div class="pair">
		{#if choices.length === 1}<button class="line" aria-label="Start {timer.name} timer again, {fmtDuration(timer.seconds)}" onclick={tap(() => timers.startStep(timer, from, timer.seconds, after?.id))}><i class="play"></i>Again</button>{/if}
		<button class="line" aria-label="Add {more} for {timer.name}" onclick={tap(() => timers.more(timer, from))}>+{more}</button>
	</div>
	{:else}
	{#each choices as choice}
	<button class="solid" aria-label="Start {timer.name} timer, {choice.label} {fmtDuration(choice.seconds)}" onclick={tap(() => timers.startStep(timer, from, choice.seconds, after?.id))}>
		<i class="play"></i>{#if choice.label}<span>{choice.label}</span>{/if}<span class:light={choice.label}>{fmtDuration(choice.seconds)}</span>
	</button>
	{/each}
	{/if}
</div>

<style>
	.timer { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }

	button {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		min-height: 48px;
		padding: 0 16px;
		font-size: 16px;
		font-weight: 700;
		line-height: 1.2;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
		touch-action: manipulation;
	}

	button:active { opacity: 0.75; }
	.solid { color: var(--color-bg); background: var(--color-ink); }
	.line { color: var(--color-ink); background: var(--color-bg); box-shadow: inset 0 0 0 2px var(--color-ink); }
	button:disabled { color: var(--color-muted); box-shadow: inset 0 0 0 2px var(--color-line); }
	.light { font-weight: 500; }

	.play { border: solid transparent; border-width: 6px 0 6px 10px; border-left-color: currentColor; }

	.now { color: #101418; background: #ffd91a; box-shadow: none; }
	.run { min-width: 148px; justify-content: space-between; overflow: hidden; }
	.clock { font: 500 20px/1 'Chivo Mono', ui-monospace, monospace; }
	.dots { display: flex; gap: 3px; }
	.dots i { width: 4px; height: 4px; background: currentColor; }
	.fill { position: absolute; inset: auto auto 0 0; height: 5px; background: var(--color-ink); }

	.pair { display: flex; gap: 8px; }
	.over { align-self: stretch; padding: 12px; color: #101418; background: #ffd91a; }
	.over b { display: block; margin-bottom: 10px; font-size: 18px; line-height: 23px; font-weight: 700; }
	.over .pair button { flex: 1; padding: 0 8px; }
	.over .solid { color: #fff; background: #101418; }
	.over .line { color: #101418; background: transparent; box-shadow: inset 0 0 0 2px #101418; }
</style>
