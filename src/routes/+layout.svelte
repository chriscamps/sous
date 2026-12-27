<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import TimerBar from '../lib/TimerBar.svelte';
	import TimerMenu from '../lib/TimerMenu.svelte';
	import { timerIdOf } from '../lib/alerts';
	import { timers, place, type Timer } from '../lib/timers.svelte';

	let { children } = $props();

	// The cook view shows the timers in its own header
	const inCookView = $derived(page.url.pathname.endsWith('/cook'));

	// Pages with their own fixed button sit above the timer bar
	let barHeight = $state(0);
	const timerBar = $derived(timers.list.length && !inCookView ? barHeight : 0);

	function openTimer(timer: Timer) {
		place.save(timer.recipeId, timer.stepId);
		goto(timer.href);
	}

	onMount(() => {
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.href = 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,200..800&display=swap';
		document.head.appendChild(link);
		// Tapping an alert while Sous is open goes to that timer's step
		const onMessage = (e: MessageEvent) => {
			const timer = timers.list.find(t => t.id === timerIdOf(String(e.data?.openTimer ?? '')));
			if (!timer) return;
			place.save(timer.recipeId, timer.stepId);
			location.href = timer.href;
		};
		navigator.serviceWorker?.addEventListener('message', onMessage);
		const stop = timers.run();
		return () => { stop(); navigator.serviceWorker?.removeEventListener('message', onMessage); };
	});
</script>

<div style="display: contents; --timer-bar: {timerBar}px">
	{@render children()}
</div>

<TimerMenu />

{#if timers.list.length && !inCookView}
<div class="h-16"></div>
<div bind:offsetHeight={barHeight} class="fixed inset-x-0 bottom-0 z-30 flex justify-center border-t border-[var(--color-line)] bg-[var(--color-bg)] px-5 pt-3" style="padding-bottom: max(12px, env(safe-area-inset-bottom, 0px))">
	<TimerBar onopen={openTimer} />
</div>
{/if}
