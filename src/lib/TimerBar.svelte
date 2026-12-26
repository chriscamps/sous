<script lang="ts">
	import { timers, fmtCountdown, type Timer } from './timers.svelte';

	let { onopen }: { onopen: (timer: Timer) => void } = $props();

	let confirming = $state<string | null>(null); // a running timer needs a second tap to stop

	function lateBy(timer: Timer): string {
		const mins = Math.floor((timers.now - timer.endsAt) / 60000);
		return mins >= 1 ? ` ${mins} min ago` : '!';
	}
</script>

<div class="flex flex-wrap gap-2">
	{#each timers.list as timer (timer.id)}
	{@const finished = timers.now >= timer.endsAt}
	<div
		class="flex max-w-full items-center rounded-full text-[14px] font-semibold"
		style="background-color: {finished ? 'var(--color-red)' : 'var(--color-soft)'}; color: {finished ? 'white' : 'var(--color-ink)'}; border: 1px solid {finished ? 'transparent' : 'var(--color-line)'}"
	>
		{#if confirming === timer.id && !finished}
		<button class="py-2 pl-4 pr-2" style="color: var(--color-red)" onclick={() => { confirming = null; timers.stop(timer.id); }}>Stop timer</button>
		<button class="py-2 pl-2 pr-4" onclick={() => confirming = null}>Keep</button>
		{:else}
		<button class="flex min-w-0 items-center gap-2 py-2 pl-3.5" onclick={() => onopen(timer)} aria-label="Go to {timer.label}">
			{#if finished}
			<span class="truncate" class:animate-pulse={finished} role="alert">{timer.label}: done{lateBy(timer)}</span>
			{:else}
			<span class="tabular-nums">{fmtCountdown(timer, timers.now)}</span>
			<span class="max-w-[130px] truncate" style="opacity: 0.65">{timer.label}</span>
			{/if}
		</button>
		<button
			class="flex-shrink-0 py-2 pl-2 pr-3.5 text-[16px] leading-none"
			aria-label={finished ? `Dismiss ${timer.label}` : `Stop ${timer.label} timer`}
			onclick={() => finished ? timers.stop(timer.id) : confirming = timer.id}
		>×</button>
		{/if}
	</div>
	{/each}
</div>
