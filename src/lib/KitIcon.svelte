<script lang="ts">
	import type { KitType } from './kit';

	let { type, size = 29 }: { type: KitType | 'board'; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
	{#if type === 'pan'}
	<path d="M1.5 10H15v5a3 3 0 0 1-3 3H4.500a3 3 0 0 1-3-3zM15 11.500h8M2.500 7H14M8.250 7V5" />
	{:else if type === 'pot'}
	<path d="M4 9.500h16V17a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3zM1.500 12.500H4M20 12.500h2.500M3 6.500h18M12 6.500V4" />
	{:else if type === 'board'}
	<rect x="2.500" y="5" width="19" height="14" rx="2.500" /><path d="M6 9.500v5" />
	{:else if type === 'dish'}
	<ellipse cx="12" cy="9" rx="10" ry="2.800" /><path d="M2.300 10l2 5.800A3 3 0 0 0 7.100 18h9.800a3 3 0 0 0 2.800-2.200l2-5.800" />
	{:else}
	<rect x="3" y="3" width="18" height="18" rx="2.500" /><path d="M3 8.500h18M7 5.800h.01M11 5.800h.01" /><rect x="7" y="12" width="10" height="5.500" rx="1" />
	{/if}
</svg>
