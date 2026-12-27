<script lang="ts">
	import { scaleQty as scaleQtyShared, scaleQtyDetail } from '../../../../lib/scale';
	import { forServings, jointWarnings } from '../../../../lib/servings';
	import { onMount } from 'svelte';
	import KitIcon from '../../../../lib/KitIcon.svelte';
	import { equipment, kitFor } from '../../../../lib/kit';
	import { needsHomeScreen } from '../../../../lib/alerts';
	import { page } from '$app/state';
	import { replaceState, afterNavigate } from '$app/navigation';
	import { RECIPES, type Recipe } from '../../../../lib/recipes.js';

	const recipe = $derived([...RECIPES, ...((page.data.imported as Recipe[]) ?? [])].find(r => r.id === page.params.id));
	const level = $derived(
		(page.url.searchParams.get('level') ?? 'standard') as 'simple' | 'standard' | 'premium'
	);
	const levelLabel = $derived(level.charAt(0).toUpperCase() + level.slice(1));

	// Serving size scaling
	// Choices are kept in the address, so coming back from the cook view does not lose them
	const params = page.url.searchParams;
	const listParam = (key: string) => (params.get(key) ?? '').split(',').filter(Boolean);
	let serves = $state(parseInt(params.get('serves') ?? '0', 10) || 0); // 0 = as the recipe says
	$effect(() => { if (recipe && serves === 0) serves = recipe.serves; });
	const multiplier = $derived(recipe && serves > 0 ? serves / recipe.serves : 1);

	// Optional/essential flags are only trusted for hand-checked recipes (those with levels)
	const ingredients = $derived(
		((recipe && forServings(recipe, multiplier))?.ingredients?.[level] ?? []).map(i => recipe?.levels ? i : { ...i, essential: true })
	);

	function adjustServes(delta: number) {
		const next = serves + delta;
		if (next >= 1) serves = next;
	}

	// Quantity scaling utility
	function scaleQty(qty: string, name = ''): string {
		return scaleQtyShared(qty, multiplier, name);
	}

	function startingMissing(): Record<string, boolean | undefined> {
		const missing = listParam('missing');
		const essentials = params.get('essentials') === '1';
		const out: Record<string, boolean | undefined> = {};
		for (const ing of ingredients) {
			const gone = missing.includes(ing.id);
			if (essentials && !ing.essential) { if (!gone) out[ing.id] = false; }
			else if (gone) out[ing.id] = true;
		}
		return out;
	}

	let simplified = $state(params.get('essentials') === '1');
	// explicit user toggles: true = manually excluded, false = manually re-included (overrides simplify)
	let userMissing = $state<Record<string, boolean | undefined>>(startingMissing());
	let missingSub = $state<Record<string, boolean>>(Object.fromEntries(listParam('missingSub').map(id => [id, true])));

	// Effective state for each ingredient
	function isMissing(ing: { id: string; essential: boolean }): boolean {
		const u = userMissing[ing.id];
		if (u === true) return true;              // user explicitly excluded
		if (u === false) return false;             // user explicitly re-included
		return simplified && !ing.essential;       // auto-excluded by simplify
	}

	function isAutoExcluded(ing: { id: string; essential: boolean }): boolean {
		return simplified && !ing.essential && userMissing[ing.id] === undefined;
	}

	function toggleSimplify() {
		simplified = !simplified;
		// When turning simplify off, clear any "re-include" overrides on non-essentials
		// (they were only meaningful while in simplified mode)
		if (!simplified) {
			for (const ing of ingredients) {
				if (!ing.essential && userMissing[ing.id] === false) {
					userMissing[ing.id] = undefined;
				}
			}
		}
	}

	function toggleItem(id: string, essential: boolean) {
		const currently = isMissing({ id, essential });
		if (currently) {
			// Bring it back in
			userMissing[id] = simplified && !essential ? false : undefined;
			missingSub[id] = false;
		} else {
			// Exclude it
			userMissing[id] = true;
		}
	}

	function toggleSub(id: string) {
		missingSub[id] = !missingSub[id];
	}

	// iPhones only sound a timer on a locked phone if Sous is on the Home Screen
	const TIP = 'sous-hide-home-tip';
	let showTip = $state(false);
	const steps = $derived(recipe?.steps?.[level] ?? recipe?.steps?.standard ?? []);
	const warnings = $derived(recipe ? jointWarnings(recipe.ingredients?.[level] ?? [], steps, multiplier) : []);
	const usesTimers = $derived(steps.some(s => s.timer));
	const kit = $derived(kitFor(recipe, steps));
	onMount(() => { try { showTip = needsHomeScreen() && !localStorage.getItem(TIP); } catch { /* blocked */ } });
	function hideTip() {
		showTip = false;
		try { localStorage.setItem(TIP, '1'); } catch { /* blocked */ }
	}

	// Derived counts for CTA
	const essentialGaps = $derived(
		ingredients.filter(ing => {
			if (!isMissing(ing)) return false;
			if (ing.substitute && !missingSub[ing.id]) return false;
			return ing.essential;
		}).length
	);

	const adjustments = $derived(ingredients.filter(ing => isMissing(ing)));

	const ctaLabel = $derived(
		adjustments.length === 0 ? "Let's cook →" :
		essentialGaps > 0 ? `Cook with ${essentialGaps} gap${essentialGaps > 1 ? 's' : ''} →` :
		'Cook with subs →'
	);

	const choices = $derived((() => {
		const missingIds = ingredients.filter(ing => isMissing(ing)).map(ing => ing.id);
		const missingSubIds = Object.keys(missingSub).filter(k => missingSub[k]);
		const params = new URLSearchParams({ level });
		if (missingIds.length) params.set('missing', missingIds.join(','));
		if (missingSubIds.length) params.set('missingSub', missingSubIds.join(','));
		if (recipe && serves > 0 && serves !== recipe.serves) params.set('serves', String(serves));
		if (simplified) params.set('essentials', '1');
		return params.toString();
	})());
	const cookHref = $derived(`/recipe/${page.params.id}/cook?${choices}`);

	let routerReady = $state(false);
	afterNavigate(() => { routerReady = true; });
	$effect(() => {
		const search = `?${choices}`;
		if (routerReady && location.search !== search) replaceState(search, {});
	});

	const hasNonEssential = $derived(ingredients.some(ing => !ing.essential));
</script>

<svelte:head>
	<title>{recipe?.title ?? 'Ingredients'} — Sous</title>
</svelte:head>

{#if !recipe}
	<div class="flex h-svh items-center justify-center text-[var(--color-muted)]">Recipe not found</div>
{:else}
<div class="flex min-h-svh flex-col px-6 py-10 md:px-10">
	<div class="mx-auto w-full max-w-xl flex-1 flex flex-col">

		<!-- Header -->
		<div class="mb-8">
			<a href={recipe.levels ? `/recipe/${recipe.id}` : '/'} class="mb-6 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--color-muted)] transition-colors hover:text-[var(--color-ink)]">
				<svg class="h-4 w-4" viewBox="0 0 16 16" fill="none">
					<path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
				</svg>
				Back
			</a>
			<h1 class="mb-3 text-[30px] font-bold leading-[1.05] tracking-[-0.03em]">Check ingredients</h1>
			<div class="flex items-center justify-between gap-4">
				<div class="flex items-center gap-2.5 min-w-0">
					<p class="text-[15px] font-semibold leading-snug text-[var(--color-muted)]">{recipe.title}</p>
					{#if recipe.levels}
					<span class="flex-shrink-0 rounded-full bg-[var(--color-soft)] px-2.5 py-0.5 text-[12px] font-semibold tracking-[.04em] text-[var(--color-muted)]">{levelLabel}</span>
					{/if}
				</div>
				<!-- Serves control -->
				<div class="flex-shrink-0 flex items-center gap-1 rounded-[10px] border border-[var(--color-line)] bg-[var(--color-soft)] p-1">
					<button
						onclick={() => adjustServes(-1)}
						disabled={serves <= 1}
						aria-label="Fewer servings"
						class="flex h-9 w-9 items-center justify-center rounded-[7px] text-[18px] font-light leading-none transition-all disabled:opacity-25"
						style="color: var(--color-ink);"
					>−</button>
					<div class="min-w-[3.5rem] text-center">
						<span class="text-[15px] font-bold tabular-nums" style="color: var(--color-ink)">{serves}</span>
						<span class="ml-0.5 text-[11px]" style="color: var(--color-muted)">serves</span>
					</div>
					<button
						onclick={() => adjustServes(1)}
						aria-label="More servings"
						class="flex h-9 w-9 items-center justify-center rounded-[7px] text-[18px] font-light leading-none transition-all"
						style="color: var(--color-ink);"
					>+</button>
				</div>
			</div>
		</div>

		{#if recipe && serves > 0 && serves !== recipe.serves}
		<p class="mb-6 rounded-[10px] bg-[var(--color-soft)] px-3 py-2 text-[13px] leading-snug text-[var(--color-muted)]">
			Amounts are now for {serves}. Cooking times and dish sizes are still for {recipe.serves}. {serves < recipe.serves ? 'Smaller amounts can cook faster, so start checking early' : 'Bigger amounts can take longer, so do not stop until it is done'}, using the signs in each step.
		</p>
		{#each warnings as warning}
		<p class="-mt-4 mb-6 rounded-[10px] bg-[var(--color-gap)] px-3 py-2 text-[14px] font-semibold leading-snug text-[var(--color-on-gap)]">{warning.text}</p>
		{/each}
		{/if}

		{#if kit}
		<section class="mb-8" aria-labelledby="equipment">
			<h2 id="equipment" class="mb-3 text-[11px] font-bold tracking-[.08em] uppercase text-[var(--color-muted)]">Equipment</h2>
			<ul class="flex flex-wrap gap-y-4">
				{#each equipment(kit, steps) as item}
				<li class="flex w-1/5 flex-col items-center gap-1.5 text-center text-[13px] font-semibold leading-tight">
					<span style="color: var(--color-kit)"><KitIcon type={item.type} size={34} /></span>
					{item.label}
				</li>
				{/each}
			</ul>
		</section>
		{/if}

		{#if ingredients.length > 0}

		<!-- Controls row -->
		<div class="mb-3 flex items-center justify-between">
			<div class="text-[11px] font-bold tracking-[.08em] uppercase text-[var(--color-muted)]">
				Tap to cross off what you don't have
			</div>
			{#if hasNonEssential}
			<button
				onclick={toggleSimplify}
				class="flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold transition-all"
				style="{simplified
					? 'background-color: var(--color-accent); color: var(--color-on-accent);'
					: 'background-color: var(--color-soft); color: var(--color-muted); border: 1px solid var(--color-line);'}"
			>
				<svg class="h-3 w-3" viewBox="0 0 12 12" fill="none">
					<path d="M1 3h10M3 6h6M5 9h2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
				</svg>
				Essentials only
			</button>
			{/if}
		</div>

		<!-- Ingredient list -->
		<div class="mb-6 grid flex-1 grid-cols-2 content-start gap-2">
			{#each ingredients as ing}
			{@const off = isMissing(ing)}
			{@const hint = scaleQtyDetail(ing.qty, multiplier, ing.name).hint}
			<div class="flex min-w-0 flex-col gap-1">
				<button class="tile" class:off aria-pressed={!off} onclick={() => toggleItem(ing.id, ing.essential)}>
					<span class="name">{ing.name}</span>{#if !ing.essential}<span class="ml-1.5 text-[11px] font-semibold uppercase tracking-[.06em] text-[var(--color-muted)]">opt</span>{/if}
					<span class="amount">{scaleQty(ing.qty, ing.name)}{#if hint}<span class="block text-[11px]">{hint}</span>{/if}</span>
				</button>
				<!-- Offered when the original is tapped off, not when "Essentials only" leaves it out -->
				{#if off && !isAutoExcluded(ing) && ing.substitute}
				<button class="tile sub" class:off={missingSub[ing.id]} aria-pressed={!missingSub[ing.id]} onclick={() => toggleSub(ing.id)}>
					<span class="amount">Use instead</span>
					<span class="name">{ing.substitute}</span>
				</button>
				{/if}
			</div>
			{/each}
		</div>

		{#if showTip && usesTimers}
		<div class="mb-4 flex items-start gap-3 text-[13px] leading-snug text-[var(--color-muted)]">
			<p class="flex-1">To hear timers when your phone is locked: tap Share, then Add to Home Screen. Open Sous from there.</p>
			<button onclick={hideTip} class="-m-2 p-2 font-semibold text-[var(--color-ink)]">Hide</button>
		</div>
		{/if}

		<!-- CTA -->
		<a
			href={cookHref}
			class="block w-full rounded-[12px] py-4 text-center text-[17px] font-semibold transition-colors"
			style="background-color: {essentialGaps > 0 ? 'var(--color-gap)' : 'var(--color-accent)'}; color: {essentialGaps > 0 ? 'var(--color-on-gap)' : 'var(--color-on-accent)'}"
		>
			{ctaLabel}
		</a>

		{:else}
		<div class="flex flex-1 flex-col items-center justify-center gap-3 text-center">
			<p class="text-[15px] text-[var(--color-muted)]">Ingredient list coming soon.</p>
			<a href="/recipe/{recipe.id}/cook?level={level}"
				class="rounded-[12px] bg-[var(--color-accent)] px-6 py-3 text-[15px] font-semibold text-[var(--color-on-accent)]">
				Go to cook view →
			</a>
		</div>
		{/if}

	</div>
</div>
{/if}

<style>
	.tile {
		flex: 1 0 auto;
		width: 100%;
		padding: 7px 12px;
		border: 1px solid color-mix(in srgb, var(--color-pill) 35%, transparent);
		border-radius: 12px;
		background-color: color-mix(in srgb, var(--color-pill) 10%, transparent);
		color: var(--color-ink);
		font-size: 15px;
		line-height: 1.25;
		text-align: left;
		overflow-wrap: anywhere;
		transition: background-color 0.2s, border-color 0.2s, color 0.2s, transform 0.1s;
	}
	.tile:active { transform: scale(0.97); }
	.name { font-weight: 600; }
	.amount { display: block; margin-top: 2px; font-size: 13px; color: var(--color-muted); }

	.off { border: 1px dashed var(--color-line); background-color: transparent; color: var(--color-muted); }
	.off .name { font-weight: 500; text-decoration: line-through; }
	.off .amount { opacity: 0.6; }

	.sub { flex: none; font-size: 13px; }
	.sub .amount { margin: 0; font-size: 11px; }

	@media (prefers-reduced-motion: reduce) {
		.tile { transition: none; }
		.tile:active { transform: none; }
	}
</style>
