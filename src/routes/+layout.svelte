<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import TimerBar from '../lib/TimerBar.svelte';
	import { timers, place, type Timer } from '../lib/timers.svelte';

	let { children } = $props();

	// The cook view shows the timers in its own header
	const inCookView = $derived(page.url.pathname.endsWith('/cook'));

	function openTimer(timer: Timer) {
		place.save(timer.recipeId, timer.stepId);
		goto(timer.href);
	}

	onMount(() => {
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.href = 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,200..800&display=swap';
		document.head.appendChild(link);
		return timers.run();
	});
</script>

{@render children()}

{#if timers.list.length && !inCookView}
<div class="h-16"></div>
<div class="fixed inset-x-0 bottom-0 z-30 flex justify-center border-t border-[var(--color-line)] bg-[var(--color-bg)] px-5 pt-3" style="padding-bottom: max(12px, env(safe-area-inset-bottom, 0px))">
	<TimerBar onopen={openTimer} />
</div>
{/if}
