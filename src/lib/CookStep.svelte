<script lang="ts">
	import TimerButton from './TimerButton.svelte';
	import type { Bit, Part, Shown } from './rows';
	import type { Timer } from './timers.svelte';

	// One step in two columns: what the lines have in common on the left, what to do on the right
	let { step, missing, recipeId, href, current, onopen }: {
		step: Shown; missing: string[]; recipeId: string; href: string; current: boolean; onopen: (timer: Timer) => void;
	} = $props();

	const timerBefore = (parts: Part[], i: number) => parts.slice(0, i).findLast(p => p.kind === 'timer')?.timer;
</script>

{#snippet words(bits: Bit[])}{#each bits as bit, i}{#if !bit.tone || bit.tone === 'plain'}{bit.text}{:else}<mark class={bit.tone} class:lead={i === 0} class:whole={i > 0 && bit.text.length < 24}>{bit.text}</mark>{/if}{/each}{/snippet}

{#each step.rows as row, r}
<div class="row">
	<div class="key">
		{#if row.left.length > 1}{#each row.left as bit}<div>{@render words([bit])}</div>{/each}{:else}{@render words(row.left)}{/if}
		{#if step.optional && r === 0}<div><span class="optional">Optional</span></div>{/if}
	</div>
	<div class="val">
		{#each row.parts as part, i}
		{#if part.kind === 'line'}
		<div>{@render words(part.bits)}</div>
		{:else if part.kind === 'until'}
		<div class="until">{part.text}</div>
		{:else if part.kind === 'tip'}
		<div class="until tip">{#if part.optional}<span class="optional">Optional</span>{/if}{part.text}</div>
		{:else}
		<div class="timer"><TimerButton {recipeId} stepId={step.id} timer={part.timer} {href} {onopen} {current} after={timerBefore(row.parts, i)} /></div>
		{/if}
		{/each}
	</div>
</div>
{/each}
<!-- What to do about ingredients the cook doesn't have -->
{#each missing as text}
<div class="row"><div></div><div class="missing">{text}</div></div>
{/each}

<style>
	.row {
		display: grid;
		grid-template-columns: 100px minmax(0, 1fr);
		gap: 0 12px;
		padding: 4px 0;
		font-size: 18px;
		line-height: 27px;
		overflow-wrap: break-word;
	}

	.key { font-weight: 700; }
	.key > div + div { margin-top: 5px; }
	.val { font-weight: 500; text-wrap: balance; }
	.val > div + div { margin-top: 5px; }
	.val > .timer { margin-top: 8px; }
	.val > .timer + div { margin-top: 10px; }

	mark {
		padding: 1px 6px;
		font-weight: 700;
		color: #101418;
		background: #ffd91a;
		-webkit-box-decoration-break: clone;
		box-decoration-break: clone;
	}

	/* Lines its words up with the plain lines. Mid-sentence it keeps the space before it. */
	.lead { margin-left: -6px; }
	/* Short enough to move to the next line in one piece */
	.whole { white-space: nowrap; }
	.prepared { background: #c9e2fa; }
	/* Something else instead, or nothing: neither is the usual thing to pick up */
	.swap { color: var(--color-ink); background: none; box-shadow: inset 0 0 0 2px var(--color-gap); }
	.gap { color: var(--color-red); background: color-mix(in srgb, var(--color-red) 12%, transparent); text-decoration: line-through; }

	.until { padding-left: 12px; border-left: 2px solid var(--color-ink); line-height: 25px; }
	.tip { font-size: 16px; line-height: 23px; color: var(--color-muted); border-color: var(--color-edge); }

	.optional {
		display: inline-block;
		margin-right: 6px;
		padding: 0 6px;
		border: 1.5px dashed var(--color-muted);
		font-size: 13px;
		line-height: 19px;
		font-weight: 600;
		color: var(--color-ink);
	}

	/* Short phones: a little tighter, so a step still fits when its timer has something to say */
	@media (max-height: 700px) {
		.row { padding: 3px 0; line-height: 25px; }
		.val > div + div { margin-top: 3px; }
		.until { line-height: 24px; }
		.tip { line-height: 22px; }
		.val > .timer { margin-top: 6px; }
		.val > .timer + div { margin-top: 7px; }
	}

	.missing { padding: 7px 10px; font-size: 16px; line-height: 22px; font-weight: 500; background: color-mix(in srgb, var(--color-gap) 25%, transparent); }
</style>
