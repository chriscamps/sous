<script lang="ts">
	import { page } from '$app/state';
	import { invalidateAll } from '$app/navigation';
	import { recipeEmoji } from '../lib/emoji';
	import { RECIPES, type Recipe } from '../lib/recipes.js';

	function formatTime(mins: number): string {
		if (mins < 60) return `${mins} min`;
		const h = Math.floor(mins / 60);
		const m = mins % 60;
		return m > 0 ? `${h} hr ${m} min` : `${h} hr`;
	}

	const levelLabels = ['Simple', 'Standard', 'Premium'] as const;

	// Newest imports first, then the built-in recipes
	const allRecipes = $derived([...((page.data.imported as Recipe[]) ?? [])].reverse().concat(RECIPES.filter(r => r.steps))); // no steps yet = nothing to cook

	const importedIds = $derived(new Set(((page.data.imported as Recipe[]) ?? []).map(r => r.id)));
	let menuId = $state<string | null>(null);
	let confirmingId = $state<string | null>(null);
	let regeneratingId = $state<string | null>(null);

	let failed = $state<{ id: string; message: string } | null>(null);

	async function send(id: string, path: string, method: string, fallback: string) {
		failed = null;
		try {
			const res = await fetch(`/api/recipes/${id}${path}`, { method });
			if (res.ok) { await invalidateAll(); return; }
			const err = await res.json().catch(() => null);
			failed = { id, message: `${fallback} ${err?.message ?? ''}`.trim() };
		} catch {
			failed = { id, message: `${fallback} Check your connection and try again.` };
		}
	}

	async function regenerateRecipe(id: string) {
		regeneratingId = id;
		await send(id, '/regenerate', 'POST', "Couldn't regenerate this recipe, so it hasn't changed.");
		regeneratingId = null;
	}

	async function deleteRecipe(id: string) {
		confirmingId = null;
		await send(id, '', 'DELETE', "Couldn't delete this recipe.");
	}

	// Sheet state
	let sheetOpen = $state(false);
	let importMode = $state<'url' | 'paste'>('url');
	let importUrl = $state('');
	let importText = $state('');
	let importState = $state<'idle' | 'loading' | 'success' | 'error'>('idle');
	let importError = $state('');
	let blockedUrl = $state(''); // a page that would not let Sous read it

	async function handleImport() {
		const payload: { url?: string; text?: string } = importMode === 'url'
			? { url: importUrl.trim() }
			: { text: importText.trim(), ...(blockedUrl ? { url: blockedUrl } : {}) };
		if (!payload.text && !payload.url) return;
		importState = 'loading';
		importError = '';
		try {
			const res = await fetch('/api/import', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload)
			});
			if (!res.ok) {
				if (res.status === 424) { // the site refuses to be read, but the cook's own browser can open it
					blockedUrl = /^https?:/i.test(importUrl.trim()) ? importUrl.trim() : `https://${importUrl.trim()}`;
					importMode = 'paste';
					importState = 'idle';
					sheetOpen = true;
					return;
				}
				const err = await res.json().catch(() => ({ message: res.statusText }));
				throw new Error(err.message ?? 'Import failed');
			}
			importState = 'success';
			await invalidateAll();
			setTimeout(() => {
				sheetOpen = false;
				importUrl = '';
				importText = '';
				importState = 'idle';
			}, 1200);
		} catch (e: unknown) {
			importError = e instanceof TypeError ? 'No connection. Check your signal and try again.' : e instanceof Error ? e.message : 'Something went wrong';
			sheetOpen = true; // in case it was closed while waiting
			importState = 'error';
		}
	}

	function openSheet() {
		sheetOpen = true;
		if (importState === 'loading') return; // still working on the last one
		importMode = 'url';
		importUrl = '';
		importText = '';
		blockedUrl = '';
		importState = 'idle';
		importError = '';
	}

	function closeSheet() {
		sheetOpen = false;
	}
</script>

<svelte:head>
	<title>Sous</title>
</svelte:head>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape') menuId = null; }} />

<!-- Recipe selection -->
<section class="relative flex min-h-svh flex-col px-6 py-16 md:px-12">
	<div class="mx-auto w-full max-w-2xl flex-1">

		<!-- Header -->
		<header class="mb-10">
			<div class="mb-3 flex items-center justify-between">
				<div class="text-[13px] font-semibold tracking-[.08em] uppercase text-[var(--color-muted)]">
					Sous
				</div>
				<button
					onclick={openSheet}
					aria-label="Import a recipe"
					class="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full bg-[var(--color-accent)] text-[var(--color-on-accent)] transition-colors hover:bg-[var(--color-accent-hover)]"
				>
					<svg class="h-5 w-5" viewBox="0 0 16 16" fill="none">
						<path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
					</svg>
				</button>
			</div>
			<h1 class="text-[42px] font-bold leading-[1.05] tracking-[-0.03em] text-[var(--color-ink)]">
				What are we<br>cooking tonight?
			</h1>
		</header>

		<!-- Recipe cards -->
		<div class="mb-4 flex flex-col gap-3">
			{#each allRecipes as recipe (recipe.id)}
				<div class="relative {menuId === recipe.id ? 'z-20' : ''}">
				<a
					href="/recipe/{recipe.id}"
					class="group flex items-center gap-4 rounded-[16px] border border-[var(--color-line)] bg-[var(--color-card)] p-4 {importedIds.has(recipe.id) ? 'pr-14' : ''} transition-all duration-150 hover:border-[var(--color-accent)] hover:shadow-[0_4px_24px_var(--color-glow)]"
				>
					<div class="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-[10px] bg-[var(--color-soft)] text-2xl">
						{recipeEmoji(recipe)}
					</div>
					<div class="min-w-0 flex-1">
						<div class="mb-0.5 flex items-baseline gap-1.5">
							<h2 class="line-clamp-2 text-[16px] font-bold leading-[1.25] tracking-[-0.02em] text-[var(--color-ink)]">
								{recipe.title}
							</h2>
						</div>
						<p class="mb-2 truncate text-[13px] text-[var(--color-muted)]">
							{recipe.subtitle}
						</p>
						<div class="flex items-center gap-2 text-[12px] text-[var(--color-muted)]">
							{#if recipe.levelTimes}
								{@const times = Object.values(recipe.levelTimes) as number[]}
								<span class="whitespace-nowrap">{formatTime(times[0])}–{formatTime(times[times.length - 1])}</span>
							{:else}
								<span class="whitespace-nowrap">{formatTime(recipe.totalMins ?? 0)}</span>
							{/if}
							<span class="opacity-30">·</span>
							<span class="whitespace-nowrap">Serves {recipe.serves}</span>
						</div>
					</div>
					{#if !importedIds.has(recipe.id)}
					<svg class="h-4 w-4 flex-shrink-0 text-[var(--color-line)] transition-colors group-hover:text-[var(--color-accent)]" viewBox="0 0 20 20" fill="none">
						<path d="M7 5l5 5-5 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
					</svg>
					{/if}
				</a>
				{#if importedIds.has(recipe.id)}
					<button
						onclick={() => menuId = menuId === recipe.id ? null : recipe.id}
						disabled={regeneratingId === recipe.id}
						aria-label="Options for {recipe.title}"
						aria-expanded={menuId === recipe.id}
						class="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-[var(--color-muted)] transition-colors hover:bg-[var(--color-soft)]"
					>
						{#if regeneratingId === recipe.id}
						<svg class="h-4 w-4 animate-spin" viewBox="0 0 16 16" fill="none" aria-label="Regenerating">
							<path d="M13 8a5 5 0 1 1-1.5-3.5M13 2.5V5h-2.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
						</svg>
						{:else}
						<svg class="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
							<circle cx="4.5" cy="10" r="1.5"/><circle cx="10" cy="10" r="1.5"/><circle cx="15.5" cy="10" r="1.5"/>
						</svg>
						{/if}
					</button>
					{#if menuId === recipe.id}
					<button class="fixed inset-0 z-10 cursor-default" aria-label="Close options" onclick={() => menuId = null}></button>
					<div class="absolute right-3 top-[calc(50%+22px)] z-20 w-44 overflow-hidden rounded-[12px] border border-[var(--color-line)] bg-[var(--color-card)] shadow-[0_8px_32px_rgba(0,0,0,0.14)]">
						<button
							onclick={() => { menuId = null; regenerateRecipe(recipe.id); }}
							disabled={regeneratingId !== null}
							class="block w-full px-4 py-3 text-left text-[15px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-soft)] disabled:opacity-40"
						>Regenerate</button>
						<button
							onclick={() => { menuId = null; confirmingId = recipe.id; }}
							class="block w-full border-t border-[var(--color-line)] px-4 py-3 text-left text-[15px] font-medium text-[var(--color-red)] hover:bg-[var(--color-soft)]"
						>Delete</button>
					</div>
					{/if}
				{/if}
				{#if confirmingId === recipe.id}
					<div class="absolute inset-0 flex items-center justify-between gap-3 rounded-[16px] border border-[var(--color-red)] bg-[var(--color-card)] px-5">
						<span class="truncate text-[14px] font-semibold text-[var(--color-ink)]">Delete this recipe?</span>
						<div class="flex flex-shrink-0 gap-2">
							<button onclick={() => confirmingId = null} class="rounded-[10px] border border-[var(--color-line)] px-4 py-2 text-[13px] font-semibold text-[var(--color-muted)]">Cancel</button>
							<button onclick={() => deleteRecipe(recipe.id)} class="rounded-[10px] bg-[var(--color-red)] px-4 py-2 text-[13px] font-semibold text-[var(--color-on-red)]">Delete</button>
						</div>
					</div>
				{/if}
				</div>
				{#if regeneratingId === recipe.id}
				<p class="-mt-1 px-4 text-[13px] text-[var(--color-muted)]">Regenerating… this takes about a minute.</p>
				{/if}
				{#if failed?.id === recipe.id}
				<p role="alert" class="-mt-1 px-4 text-[13px] text-[var(--color-red)]">{failed.message}</p>
				{/if}
			{/each}
		</div>
	</div>

	<!-- Import sheet overlay -->
	{#if sheetOpen}
		<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
		<div
			class="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm"
			onclick={closeSheet}
		></div>
		<div class="fixed inset-x-0 bottom-0 z-50 flex flex-col rounded-t-[24px] bg-[var(--color-card)] px-6 pb-10 pt-6 shadow-[0_-8px_40px_rgba(0,0,0,0.2)]" style="max-height: 90dvh;">
			<!-- Handle -->
			<div class="mx-auto mb-6 h-1 w-10 rounded-full bg-[var(--color-line)]"></div>

			<h2 class="mb-1 text-[22px] font-bold tracking-[-0.02em] text-[var(--color-ink)]">Import a recipe</h2>
			<p class="mb-5 text-[14px] text-[var(--color-muted)]">Sous turns it into step-by-step instructions.</p>

			<!-- Mode toggle -->
			<div class="mb-4 flex rounded-[10px] border border-[var(--color-line)] bg-[var(--color-soft)] p-1">
				<button
					onclick={() => { importMode = 'url'; importError = ''; blockedUrl = ''; }}
					class="flex-1 rounded-[8px] py-2 text-[13px] font-semibold transition-all {importMode === 'url' ? 'bg-[var(--color-bg)] shadow-sm text-[var(--color-ink)]' : 'text-[var(--color-muted)]'}"
				>Paste URL</button>
				<button
					onclick={() => { importMode = 'paste'; importError = ''; }}
					class="flex-1 rounded-[8px] py-2 text-[13px] font-semibold transition-all {importMode === 'paste' ? 'bg-[var(--color-bg)] shadow-sm text-[var(--color-ink)]' : 'text-[var(--color-muted)]'}"
				>Paste text</button>
			</div>

			<div class="flex flex-col gap-3">
				{#if importMode === 'url'}
				<input
					type="url"
					autocapitalize="off"
					placeholder="https://www.bbcgoodfood.com/recipes/…"
					bind:value={importUrl}
					disabled={importState === 'loading'}
					onkeydown={(e) => e.key === 'Enter' && handleImport()}
					class="w-full rounded-[12px] border border-[var(--color-line)] bg-[var(--color-soft)] px-4 py-3 text-[16px] text-[var(--color-ink)] placeholder:text-[var(--color-muted)] outline-none focus:border-[var(--color-accent)] disabled:opacity-50"
				/>
				{:else}
				{#if blockedUrl}
				<div class="text-[15px] leading-snug text-[var(--color-ink)]">
					<p class="mb-2 font-semibold">This website doesn't let Sous read its pages.</p>
					<ol class="list-decimal space-y-1 pl-5">
						<li><a href={blockedUrl} target="_blank" rel="noreferrer" class="font-semibold underline" style="color: var(--color-pill)">Open the recipe page</a></li>
						<li>Select all the text and copy it.</li>
						<li>Come back and paste it below.</li>
					</ol>
				</div>
				{/if}
				<textarea
					placeholder="Paste the full recipe text here — ingredients, quantities, method…"
					bind:value={importText}
					disabled={importState === 'loading'}
					rows={7}
					class="w-full resize-none rounded-[12px] border border-[var(--color-line)] bg-[var(--color-soft)] px-4 py-3 text-[16px] text-[var(--color-ink)] placeholder:text-[var(--color-muted)] outline-none focus:border-[var(--color-accent)] disabled:opacity-50"
				></textarea>
				{/if}

				{#if importState === 'error'}
					<p class="text-[13px] text-[var(--color-red)]">{importError}</p>
				{/if}

				<button
					onclick={handleImport}
					disabled={(importMode === 'url' ? !importUrl.trim() : !importText.trim()) || importState === 'loading'}
					class="flex items-center justify-center gap-2 rounded-[12px] bg-[var(--color-accent)] px-5 py-3.5 text-[15px] font-semibold text-[var(--color-on-accent)] transition-opacity disabled:opacity-40"
				>
					{#if importState === 'loading'}
						<svg class="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
							<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2" opacity="0.25"/>
							<path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
						</svg>
						Converting… (about a minute)
					{:else if importState === 'success'}
						<svg class="h-4 w-4" viewBox="0 0 16 16" fill="none">
							<path d="M3 8l3.5 3.5L13 4.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
						</svg>
						Added!
					{:else}
						Import
					{/if}
				</button>
			</div>
		</div>
	{/if}

</section>
