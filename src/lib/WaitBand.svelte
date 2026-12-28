<script lang="ts">
	import type { StepTimer } from './recipes';
	import { timers, timerMenu, onScreen, nudgeText } from './timers.svelte';
	import { fmtClock, fmtDuration, isOver, keyOf, moreFor, startOf } from './times';

	// `stepId` is the step that holds the timer. `at` is the id of this band, so an alert can lead to it.
	// `left`: finish when the timer shows this many seconds. `current`: the cook is here.
	let { recipeId, stepId, timer, left = 0, title, doneTitle, hint, href, oncontinue, current = true, at }: {
		recipeId: string; stepId: string; timer: StepTimer; left?: number; title: string; doneTitle: string; hint?: string; href: string; oncontinue: () => void; current?: boolean; at?: string;
	} = $props();

	const from = $derived({ recipeId, stepId, href });
	const key = $derived(keyOf({ recipeId, stepId, timerId: timer.id }));
	const live = $derived(timers.find(recipeId, stepId, timer.id));
	const wait = $derived(live ? (live.endsAt - timers.now) / 1000 - left : 0);
	const over = $derived(live ? wait <= 0 : timers.isDone(recipeId, stepId, timer.id));
	const reminder = $derived(live && !over ? nudgeText(live) : undefined);
	const more = $derived(fmtDuration(moreFor(live ?? { more: timer.more, total: timer.seconds })));
	const choices = $derived(timer.choices?.length ? timer.choices : [{ label: '', seconds: timer.seconds }]);

	let visible = $state(false);
	$effect(() => timers.mount(key));
	$effect(() => { if (visible && current) return timers.show(key); });
	// Once for each run of the timer, however often it ticks or is extended
	const run = $derived(live ? `${Math.round(startOf(live) / 1000)} ${live.id}` : '');
	$effect(() => { if (run) timers.cue(run.slice(run.indexOf(' ') + 1), { left, text: doneTitle, stepId: at }); });

	const tap = (act: () => void) => (e: MouseEvent) => { e.stopPropagation(); act(); };

	function next() {
		if (live && isOver(live, timers.now)) timers.stop(live.id);
		else if (live) timers.remindedOf(live.id);
		oncontinue();
	}
</script>

<div class="band" class:over class:nudge={reminder} {@attach onScreen(v => (visible = v))}>
	<div class="text" role={over || reminder ? 'alert' : undefined}>
		<b>{over ? doneTitle : reminder ?? title}</b>
		{#if over ? hint : !live}<span>{over ? hint : 'timer not started'}</span>{/if}
	</div>
	{#if over}
	<div class="acts" class:two={!left && current}>
		{#if !left && current}<button class="line" onclick={tap(() => timers.more(timer, from))}>+{more}</button>{/if}
		<button class="dark" onclick={tap(next)}>Next</button>
	</div>
	{:else if live}
	<div class="acts" class:two={reminder && current}>
		{#if reminder && current}<button class="yellow" onclick={tap(() => timers.remindedOf(live.id))}>Done</button>{/if}
		<button class="clock" aria-label="{live.label}: {fmtClock(wait)} to go. Add time or stop" onclick={tap(() => timerMenu.open(live, null))}>{fmtClock(wait)}</button>
	</div>
	<div class="bar"><i style="width: {Math.max(0, Math.min(100, 100 - (wait / Math.max(1, live.total - left)) * 100))}%"></i></div>
	{:else}
	<div class="acts">
		{#each choices as choice}
		<button class="light" aria-label="Start {timer.name} timer, {choice.label} {fmtDuration(choice.seconds)}" onclick={tap(() => timers.startStep(timer, from, choice.seconds))}><i class="play"></i>{choice.label} {fmtDuration(choice.seconds)}</button>
		{/each}
	</div>
	{/if}
</div>

<style>
	.band {
		position: relative;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 88px;
		padding: 16px 24px 20px;
		color: #fff;
		background: #2b363e;
	}

	.text { flex: 1 1 150px; min-width: 0; }
	.text b { display: block; font-size: 19px; line-height: 25px; font-weight: 700; }
	.text span { font-size: 15px; line-height: 20px; color: #c3ccd2; }
	.acts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

	/* Room for two: a row of their own, big enough for messy hands */
	.two { flex: 1 0 100%; justify-content: space-between; }
	.over .two button { flex: 1; }

	button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		min-height: 48px;
		padding: 0 17px;
		font-size: 16px;
		font-weight: 700;
		white-space: nowrap;
		touch-action: manipulation;
	}

	button:active { opacity: 0.75; }
	.light { color: #101418; background: #fff; }
	.dark { color: #fff; background: #101418; }
	.yellow { color: #101418; background: #ffd91a; }
	.line { color: #101418; box-shadow: inset 0 0 0 2px #101418; }
	.play { border: solid transparent; border-width: 6px 0 6px 10px; border-left-color: currentColor; }

	.clock {
		padding: 0 0 0 8px;
		font: 500 26px/1 'Chivo Mono', ui-monospace, monospace;
		font-variant-numeric: tabular-nums;
		text-decoration: underline 2px #7d8b94;
		text-underline-offset: 7px;
	}

	.bar { position: absolute; inset: auto 0 0; height: 6px; background: #12161a; }
	.bar i { display: block; height: 100%; background: #ffd91a; }

	.nudge b { color: #ffd91a; }
	.over { color: #101418; background: #ffd91a; }
	.over .text span { color: #101418; }
</style>
