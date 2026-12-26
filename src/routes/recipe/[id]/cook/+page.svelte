<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { scaleQty, amountAndName, preparedAmount } from '../../../../lib/scale';
	import { timers, place, fmtDuration, fmtCountdown, type Timer } from '../../../../lib/timers.svelte';
	import { recipeEmoji } from '../../../../lib/emoji';
	import TimerBar from '../../../../lib/TimerBar.svelte';
	import { page } from '$app/state';
	import { RECIPES, type Recipe } from '../../../../lib/recipes.js';
	import type { StepRef, Step } from '../../../../lib/recipes.js';

	const recipe = $derived([...RECIPES, ...((page.data.imported as Recipe[]) ?? [])].find(r => r.id === page.params.id));
	const level = $derived(
		(page.url.searchParams.get('level') ?? 'standard') as 'simple' | 'standard' | 'premium'
	);
	const steps = $derived(recipe?.steps?.[level] ?? (recipe as any)?.steps?.standard ?? []);

	const missingIds = $derived(new Set((page.url.searchParams.get('missing') ?? '').split(',').filter(Boolean)));
	const missingSubIds = $derived(new Set((page.url.searchParams.get('missingSub') ?? '').split(',').filter(Boolean)));
	const essentialsOnly = $derived(page.url.searchParams.get('essentials') === '1');

	const servesParam = $derived(parseInt(page.url.searchParams.get('serves') ?? '0', 10));
	const multiplier = $derived(recipe && servesParam > 0 ? servesParam / recipe.serves : 1);

	const ingredientById = $derived(new Map((recipe?.ingredients?.[level] ?? recipe?.ingredients?.standard ?? []).map(i => [i.id, i])));
	// Same choices (servings, missing items) when going back to the ingredients
	const backHref = $derived(`/recipe/${page.params.id}/ingredients${page.url.search || `?level=${level}`}`);

	let currentIndex = $state(0);  // scroll-driven, for progress bar
	let pendingTarget = $state(-1); // tap-driven target; -1 = follow scroll
	let done = $state(false);

	// Keep the screen on while cooking. The phone drops the lock whenever the page is hidden.
	$effect(() => {
		if (done || !('wakeLock' in navigator)) return;
		let lock: WakeLockSentinel | null = null;
		let stopped = false;
		const request = async () => {
			if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
			try {
				lock = await navigator.wakeLock.request('screen');
				if (stopped) void lock.release();
			} catch { /* refused, e.g. in low power mode */ }
		};
		void request();
		document.addEventListener('visibilitychange', request);
		document.addEventListener('pointerdown', request); // some phones only allow it after a tap
		return () => {
			stopped = true;
			document.removeEventListener('visibilitychange', request);
			document.removeEventListener('pointerdown', request);
			void lock?.release();
		};
	});

	// Return to the step the cook had reached, after a refresh or a trip to another page
	let ready = $state(false);
	let resumed = $state(false);
	const itemHas = (item: DisplayItem, stepId: string) => (item.type === 'single' ? [item.step] : item.steps).some(s => s.id === stepId);
	const itemId = (item: DisplayItem) => (item.type === 'single' ? item.step.id : item.steps[0].id);

	onMount(async () => {
		await tick();
		const saved = place.get(page.params.id!);
		const index = saved ? displayItems.findIndex(item => itemHas(item, saved)) : -1;
		if (index > 0 && containerEl) {
			containerEl.scrollTop = cardTop(index) - PEEK;
			currentIndex = index;
			resumed = true;
			setTimeout(() => { resumed = false; }, 8000);
		}
		ready = true;
	});

	$effect(() => {
		if (ready && !done && displayItems[currentIndex]) place.save(page.params.id!, itemId(displayItems[currentIndex]));
	});

	function finish() {
		done = true;
		place.clear(page.params.id!);
	}

	function openTimer(timer: Timer) {
		const index = timer.recipeId === recipe?.id ? displayItems.findIndex(item => itemHas(item, timer.stepId)) : -1;
		if (index >= 0) { done = false; tick().then(() => scrollToCard(index)); return; }
		place.save(timer.recipeId, timer.stepId);
		location.href = timer.href; // full load, so the cook view starts afresh for the other recipe
	}

	let containerEl: HTMLElement | null = $state(null);
	let cardEls = $state<(HTMLElement | null)[]>([]);

	// Cards rest PEEK px below the top of the container, so the previous card peeks above.
	// A card is at least (container - 300px) tall and grows to fit its text, so positions
	// are always measured from the cards rather than assumed to be equal.
	const PEEK = 80;
	const CARD_GAP = 32; // blank space at the bottom of a card (matches .card-snap padding)
	const minCardH = () => containerEl!.clientHeight - 300;
	const cardTop = (i: number) => cardEls[i]?.offsetTop ?? 0;
	const cardBottom = (i: number) => cardTop(i) + (cardEls[i]?.offsetHeight ?? 0);

	let moreBelow = $state(false); // current card has text below the screen

	function syncScroll() {
		if (!containerEl || minCardH() <= 0) return;
		const top = containerEl.scrollTop;
		const h = minCardH();

		// Current card: the last one that has reached the middle of the resting area
		let idx = 0;
		for (let i = 1; i < displayItems.length; i++) {
			if (cardEls[i] && cardTop(i) <= top + PEEK + h / 2) idx = i;
		}
		currentIndex = idx;
		if (idx === pendingTarget) pendingTarget = -1;
		moreBelow = cardBottom(idx) - top > containerEl.clientHeight + CARD_GAP;

		// Fade and shrink cards as they leave the resting area. Applied to the card's
		// contents, because scaling the card itself shifts where scroll-snap lands.
		cardEls.forEach((card, i) => {
			if (!card) return;
			const below = (cardTop(i) - top - PEEK) / h;
			const above = (PEEK + h - (cardBottom(i) - top)) / h;
			const offset = Math.min(1.2, Math.max(0, below, above));
			const inner = card.firstElementChild as HTMLElement;
			inner.style.opacity = `${Math.max(0.1, 1 - offset * (above > below ? 0.9 : 0.7))}`;
			inner.style.transform = `scale(${Math.max(0.9, 1 - offset * 0.08)})`;
		});
	}

	$effect(() => {
		if (!containerEl) return;
		const el = containerEl;
		el.addEventListener('scroll', syncScroll, { passive: true });
		// Card heights change on rotation, font load and when a timer starts
		const observer = new ResizeObserver(syncScroll);
		observer.observe(el);
		cardEls.forEach(card => card && observer.observe(card));
		return () => {
			el.removeEventListener('scroll', syncScroll);
			observer.disconnect();
		};
	});

	function scrollToCard(index: number) {
		containerEl?.scrollTo({ top: cardTop(index) - PEEK, behavior: 'smooth' });
	}

	function advance() {
		if (!containerEl) return;
		const base = pendingTarget >= 0 ? pendingTarget : currentIndex;
		// Long step: reveal the rest of it before moving on
		const top = Math.max(containerEl.scrollTop, cardTop(base) - PEEK);
		const maxTop = cardBottom(base) - containerEl.clientHeight;
		if (maxTop - top > CARD_GAP) {
			containerEl.scrollTo({ top: Math.min(top + containerEl.clientHeight * 0.6, maxTop), behavior: 'smooth' });
			return;
		}
		if (base >= displayItems.length - 1) { finish(); return; }
		pendingTarget = base + 1;
		scrollToCard(pendingTarget);
	}

	function goBack() {
		if (!containerEl) return;
		const base = pendingTarget >= 0 ? pendingTarget : currentIndex;
		// Part-way down a long step: return to its start first
		if (pendingTarget < 0 && containerEl.scrollTop - (cardTop(base) - PEEK) > 40) { scrollToCard(base); return; }
		if (base <= 0) return;
		pendingTarget = base - 1;
		scrollToCard(pendingTarget);
	}

	function handleTap(e: MouseEvent) {
		if ((e.target as HTMLElement).closest('button, a')) return;
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const relY = (e.clientY - rect.top) / rect.height;
		if (relY > 0.5) advance();
		else goBack();
	}

	const visibleSteps = $derived(
		(steps as Step[]).filter(step => {
			if (essentialsOnly && step.essential === false) return false;
			// Prep for something you don't have is the only thing left out. Any other step may
			// also turn the heat down or set a time, so it stays and says what to skip.
			const lines = step.instructions ?? [step.text ?? ''];
			const onlyPreps = step.action === 'prep' && lines.every(t => /\{[^}]+\}/.test(t));
			return !(onlyPreps && step.refs?.length && step.refs.every(ref => refStatus(ref) === 'missing-gap'));
		})
	);

	type DisplayItem = { type: 'single'; step: Step } | { type: 'merged'; steps: Step[] };

	const displayItems = $derived((() => {
		const result: DisplayItem[] = [];
		let i = 0;
		while (i < visibleSteps.length) {
			const step = visibleSteps[i];
			if (step.dirtyHands) {
				const group: Step[] = [step];
				while (i + 1 < visibleSteps.length && visibleSteps[i + 1].dirtyHands) {
					i++;
					group.push(visibleSteps[i]);
				}
				result.push(group.length > 1 ? { type: 'merged', steps: group } : { type: 'single', step: group[0] });
			} else {
				result.push({ type: 'single', step });
			}
			i++;
		}
		return result;
	})());

	const sectionOf = $derived.by(() => {
		const out: number[] = [];
		let n = -1, prev: string | undefined;
		for (const item of displayItems) {
			const name = (item.type === 'single' ? item.step : item.steps[0]).section;
			if (name !== prev || n < 0) n++;
			prev = name;
			out.push(n);
		}
		return out;
	});
	const sections = $derived.by(() => {
		if (!displayItems.length || !displayItems.every(it => (it.type === 'single' ? it.step : it.steps[0]).section)) return null;
		const list: { name: string; start: number; count: number }[] = [];
		displayItems.forEach((it, i) => {
			const name = (it.type === 'single' ? it.step : it.steps[0]).section!;
			if (sectionOf[i] === list.length) list.push({ name, start: i, count: 1 });
			else list[list.length - 1].count++;
		});
		return list;
	});

	function resolveStepAdaptations(step: Step) {
		let refs = [...(step.refs ?? [])];
		const removedIds = new Set<string>();
		let instructions = step.instructions ? [...step.instructions] : step.text ? [step.text] : undefined;
		for (const adaptation of (step.adaptations ?? [])) {
			const fires =
				(adaptation.whenMissing?.some(id => missingIds.has(id)) ?? false) ||
				(adaptation.whenGap?.some(id => idStatus(id) === 'missing-gap') ?? false);
			if (!fires) continue;
			for (const id of (adaptation.removeRefs ?? [])) removedIds.add(id);
			if (adaptation.adjustRefs) {
				refs = refs.map(r => {
					const newQty = r.ingredientId ? adaptation.adjustRefs![r.ingredientId] : undefined;
					if (!newQty) return r;
					return { ...r, qty: newQty, inline: `${newQty} ${r.name.toLowerCase()}` };
				});
			}
			if (adaptation.overrideInstructions && instructions) {
				instructions = instructions.map((instr, j) =>
					adaptation.overrideInstructions![j] ?? instr
				);
			}
		}
		return { refs, removedIds, instructions };
	}

	type InstrLine = { text: string; refs: StepRef[]; removedIds: Set<string> };

	function getCardContent(item: DisplayItem) {
		const stepId = item.type === 'single' ? item.step.id : item.steps[0].id;
		if (item.type === 'single') {
			const r = resolveStepAdaptations(item.step);
			const instructions: InstrLine[] = (r.instructions ?? []).map(text => ({ text, refs: r.refs, removedIds: r.removedIds }));
			const goal = item.step.goal ?? null;
			return {
				stepId,
				action: item.step.action ?? 'prep',
				goal,
				section: item.step.section ?? null,
				instructions,
				notes: item.step.note ? [item.step.note] : [],
				missing: missingNotes(r.refs, r.removedIds),
				timer: item.step.timer ?? null,
				timerLabel: item.step.timerName ?? goal ?? (instructions[0]?.text.replace(/\{[^}]+\}/g, '…').slice(0, 50) ?? ''),
			};
		}
		const instructions: InstrLine[] = [];
		const notes: string[] = [];
		const missing: string[] = [];
		let timer: number | null = null;
		item.steps.forEach((step, si) => {
			const r = resolveStepAdaptations(step);
			if (si > 0 && step.goal) instructions.push({ text: step.goal, refs: r.refs, removedIds: r.removedIds });
			for (const text of (r.instructions ?? [])) instructions.push({ text, refs: r.refs, removedIds: r.removedIds });
			if (step.note) notes.push(step.note);
			for (const m of missingNotes(r.refs, r.removedIds)) if (!missing.includes(m)) missing.push(m);
			if (!timer && step.timer) timer = step.timer;
		});
		const goal = item.steps[0].goal ?? null;
		return {
			stepId,
			action: item.steps[0].action ?? 'prep',
			goal,
			section: item.steps[0].section ?? null,
			instructions,
			notes,
			missing,
			timer,
			timerLabel: item.steps.find(s => s.timer)?.timerName ?? goal ?? (instructions[0]?.text.replace(/\{[^}]+\}/g, '…').slice(0, 50) ?? ''),
		};
	}

	type Token = { type: 'text'; value: string } | { type: 'ref'; ref: StepRef; status: 'ok' | 'missing-sub' | 'missing-gap'; removed: boolean };

	function tokenize(text: string, refs: StepRef[] | undefined, removedIds: Set<string> | undefined): Token[] {
		if (!refs?.length) return [{ type: 'text', value: text }];
		const removed = removedIds ?? new Set<string>();
		const tokens: Token[] = [];
		const pattern = /\{([^}]+)\}/g;
		let lastIndex = 0;
		let match: RegExpExecArray | null;
		pattern.lastIndex = 0;
		while ((match = pattern.exec(text)) !== null) {
			if (match.index > lastIndex) tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
			const id = match[1];
			const ref = refs.find(r => r.ingredientId === id);
			if (ref) {
				tokens.push({ type: 'ref', ref, status: refStatus(ref), removed: removed.has(id) });
			} else {
				tokens.push({ type: 'text', value: match[0] });
			}
			lastIndex = pattern.lastIndex;
		}
		if (lastIndex < text.length) tokens.push({ type: 'text', value: text.slice(lastIndex) });
		return tidyAroundPills(tokens);
	}

	const LEADING_AMOUNT = /(?:(?<=\S\s+)\b(?:half|all)\s+(?:of\s+)?(?:the\s+)?|\b\d+(?:[.,]\d+)?\s*(?:ml|g|kg|l|tbsp|tsp|cups?)\s+(?:of\s+)?(?:the\s+)?)$/i;

	// "the 2 crushed [2 crushed garlic cloves]" or "4 of the [4 onion quarters]": say it once
	function dropRepeat(text: string, label: string[]): string {
		const words = text.trimEnd().split(/\s+/);
		for (let n = Math.min(3, label.length - 1, words.length - 1); n > 0; n--) {
			if (words.slice(-n).join(' ').toLowerCase() === label.slice(0, n).join(' ').toLowerCase()) return `${words.slice(0, -n).join(' ')} `;
		}
		const count = text.match(/\s(\d+)\s+(?:of\s+the\s+)?$/);
		return count && count[1] === label[0] ? text.slice(0, count.index! + 1) : text;
	}

	function tidyAroundPills(tokens: Token[]): Token[] {
		for (let i = 0; i < tokens.length; i++) {
			const t = tokens[i];
			if (t.type !== 'ref') continue;
			const prev = tokens[i - 1];
			const label = (t.ref.mix && !t.ref.of ? t.ref.name : pillText(t.ref).replace(/\s*\([^)]*\)$/, '')).trim().split(/\s+/);
			if (prev?.type === 'text') prev.value = dropRepeat(prev.value.replace(LEADING_AMOUNT, ''), label);
			const next = tokens[i + 1];
			if (next?.type === 'text') {
				const last = label.pop()!.replace(/[.,;:]+$/, '').replace(/s$/i, '');
				const escaped = last.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
				next.value = next.value.replace(new RegExp(`^\\s*${escaped}s?(?![\\p{L}])`, 'iu'), '');
				if (next.value && !/^[\s,.;:!?)]/.test(next.value)) next.value = ' ' + next.value;
			}
		}
		return tokens;
	}

	type Status = 'ok' | 'missing-sub' | 'missing-gap';

	function idStatus(id?: string): Status {
		if (!id || !missingIds.has(id)) return 'ok';
		const ingredient = ingredientById.get(id);
		if (missingSubIds.has(id) || !ingredient?.substitute) return 'missing-gap';
		if (essentialsOnly && !ingredient.essential) return 'missing-gap'; // left out on purpose
		return 'missing-sub';
	}

	// "Chopped onion" is missing when the onion is
	const refStatus = (ref: StepRef) => idStatus(ref.of ?? ref.ingredientId);

	function missingNotes(refs: StepRef[], removedIds: Set<string>): string[] {
		const notes = new Set<string>();
		for (const ref of refs) {
			const ingredient = ingredientById.get(ref.of ?? ref.ingredientId ?? '');
			const status = refStatus(ref);
			if (!ingredient || status === 'ok' || removedIds.has(ingredient.id)) continue;
			const name = ingredient.name.toLowerCase();
			notes.add(status === 'missing-sub' ? `No ${name}? Use this instead: ${ingredient.substitute}` : `You don't have ${name}. Skip that part.`);
		}
		return [...notes];
	}

	function pillText(ref: StepRef): string {
		if (ref.mix) {
			return ref.inline ?? preparedAmount(ref.qty, ref.name.toLowerCase(), ingredientById.get(ref.of ?? '')?.name.toLowerCase(), multiplier);
		}
		return ref.inline ? scaleQty(ref.inline, multiplier) : amountAndName(ref.qty, ref.name.toLowerCase(), multiplier);
	}

	function pillStyle(status: 'ok' | 'missing-sub' | 'missing-gap', ref?: StepRef) {
		if (status === 'missing-gap') return 'background-color: color-mix(in srgb, var(--color-red) 12%, transparent); color: var(--color-red)';
		if (status === 'missing-sub') return 'background-color: color-mix(in srgb, var(--color-amber) 12%, transparent); color: var(--color-amber)';
		if (ref?.mix) return 'background-color: color-mix(in srgb, var(--color-mix) 12%, transparent); color: var(--color-mix)';
		return 'background-color: color-mix(in srgb, var(--color-accent) 10%, transparent); color: var(--color-pill)';
	}

	const actionIcons: Record<string, string> = {
		prep: `<g>
<path d="M5.5 20L19.5 5"/>
<path d="M19.5 5c.8-1.2 2.3-.8 2.8.6-.3 1.4-1.6 2-2.5 1.4"/>
<path d="M5.5 20L4 21.5" stroke-width="2" stroke-linecap="round"/>
<animateTransform attributeName="transform" type="rotate" values="0 6 20;-6 6 20;0 6 20;6 6 20;0 6 20" keyTimes="0;0.2;0.5;0.7;1" calcMode="spline" keySplines=".4 0 .6 1;.4 0 .6 1;.4 0 .6 1;.4 0 .6 1" dur="3s" repeatCount="indefinite"/>
</g>`,
		mix: `<g>
<path d="M9.5 4.5Q8 8 10 11Q11 12 12 12.5"/>
<path d="M14.5 4.5Q16 8 14 11Q13 12 12 12.5"/>
<path d="M7 6.5Q5 10 7.5 12Q9.5 13 12 12.5"/>
<path d="M17 6.5Q19 10 16.5 12Q14.5 13 12 12.5"/>
<path d="M12 12.5V21"/>
<animateTransform attributeName="transform" type="rotate" from="0 12 16" to="360 12 16" dur="2.5s" repeatCount="indefinite"/>
</g>`,
		cook: `<g>
<path d="M12 21a7 7 0 01-7-7c0-4 2.5-6 2.5-9.5C9 6 10 8 12 8c-1-2.5 0-5 0-5 3 3 7 5.5 7 9a7 7 0 01-7 9z" fill="currentColor" fill-opacity="0.12"/>
<animate attributeName="opacity" values="1;0.7;1;0.85;1" dur="2s" repeatCount="indefinite"/>
</g>`,
		add: `<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>`,
		boil: `<path d="M7 12h10l-1.5 8h-7L7 12z"/>
<path d="M5 12h14"/>
<path d="M9 12V10h6v2"/>
<path d="M5 12H3.5M18.5 12H21"/>
<path d="M9.5 10C9 8.5 10 7 9.5 5.5"><animate attributeName="opacity" values="0;1;0" dur="2s" repeatCount="indefinite" begin="0s"/></path>
<path d="M12 10C11.5 8.5 12.5 7 12 5.5"><animate attributeName="opacity" values="0;1;0" dur="2s" repeatCount="indefinite" begin="0.65s"/></path>
<path d="M14.5 10C14 8.5 15 7 14.5 5.5"><animate attributeName="opacity" values="0;1;0" dur="2s" repeatCount="indefinite" begin="1.3s"/></path>`,
		rest: `<circle cx="12" cy="13" r="8"/>
<path d="M12 9v4l2.5 2" stroke-linecap="round"/>
<path d="M9 3h6M12 3v2"/>
<line x1="12" y1="13" x2="12" y2="8" stroke-opacity="0.4" stroke-width="1"><animateTransform attributeName="transform" type="rotate" from="0 12 13" to="360 12 13" dur="6s" repeatCount="indefinite"/></line>`,
		serve: `<ellipse cx="12" cy="17.5" rx="9" ry="2"/>
<path d="M3 17.5Q3 8 12 8Q21 8 21 17.5"/>
<circle cx="12" cy="6" r="1.5" fill="currentColor" fill-opacity="0.2"/>
<path d="M12 7.5V12.5"/>`,
	};
</script>

<svelte:head>
	<title>{recipe?.title ?? 'Cook'} — Sous</title>
</svelte:head>

{#if !recipe || displayItems.length === 0}
<div class="flex h-svh flex-col items-center justify-center gap-4 px-6 text-center">
	<p class="text-[16px]" style="color: var(--color-muted)">No steps for this recipe yet.</p>
	<a href="/recipe/{recipe?.id}" class="text-[14px] font-semibold" style="color: var(--color-accent)">← Back</a>
</div>

{:else if done}
<div class="flex h-svh flex-col items-center justify-center gap-6 px-8 text-center">
	<div class="text-[64px] leading-none">{recipeEmoji(recipe)}</div>
	<div>
		<h1 class="mb-2 text-[32px] font-bold tracking-[-0.03em]" style="color: var(--color-ink)">That's it.</h1>
		<p class="text-[16px]" style="color: var(--color-muted)">{recipe.title} — {displayItems.length} steps done.</p>
	</div>
	{#if timers.list.length}
	<TimerBar onopen={openTimer} />
	{/if}
	<a href="/" class="mt-4 rounded-[12px] px-8 py-4 text-[17px] font-semibold text-white" style="background-color: var(--color-accent)">
		Back to recipes
	</a>
</div>

{:else}
<div class="flex h-svh flex-col overflow-hidden" style="background-color: var(--color-bg)">

	<!-- Header: progress + back + floating timers -->
	<div class="flex-shrink-0 px-5 pb-2" style="padding-top: max(20px, env(safe-area-inset-top, 0px))">
		<div class="flex items-center gap-2.5">
			<a
				href={backHref}
				class="-m-2 flex-shrink-0 rounded-full p-3"
				style="color: var(--color-muted)"
				aria-label="Back to ingredients"
			>
				<svg class="h-5 w-5" viewBox="0 0 20 20" fill="none">
					<path d="M12 5l-5 5 5 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
				</svg>
			</a>
			{#if sections}
			<div class="flex flex-1 items-center gap-[5px]">
				{#each sections as sec, si}
				<button
					onclick={() => scrollToCard(sec.start)}
					class="py-2"
					style="flex: {sec.count} 1 0; min-width: 0"
					aria-label="Go to {sec.name}"
				>
					<div class="relative h-[3px] w-full overflow-hidden rounded-full" style="background-color: var(--color-line)">
						<div class="absolute inset-y-0 left-0 rounded-full transition-all duration-300" style="width: {si < sectionOf[currentIndex] ? 100 : si > sectionOf[currentIndex] ? 0 : Math.round((currentIndex - sec.start + 1) / sec.count * 100)}%; background-color: var(--color-ink)"></div>
					</div>
				</button>
				{/each}
			</div>
			{:else}
			<div class="flex flex-1 items-center gap-[3px]">
				{#each displayItems as _, i}
				<div
					class="h-[3px] flex-1 rounded-full transition-all duration-300"
					style="background-color: {i < currentIndex ? 'var(--color-accent)' : i === currentIndex ? 'var(--color-ink)' : 'var(--color-line)'}"
				></div>
				{/each}
			</div>
			{/if}
			{#if !sections}
			<span class="flex-shrink-0 text-[12px] font-semibold tabular-nums" style="color: var(--color-muted)">
				{currentIndex + 1}<span style="opacity:.4">/{displayItems.length}</span>
			</span>
			{/if}
		</div>
		{#if sections}
		<p class="mt-0.5 pl-[30px] text-[12px] font-semibold" style="color: var(--color-muted)">{sections[sectionOf[currentIndex]]?.name}</p>
		{/if}

		{#if timers.list.length > 0}
		<div class="mt-2"><TimerBar onopen={openTimer} /></div>
		{/if}
	</div>

	<!-- Step carousel — vertical scroll snap -->
	<div class="relative min-h-0 flex-1">
	<div
		bind:this={containerEl}
		onclick={handleTap}
		class="relative h-full overflow-y-scroll overflow-x-hidden"
		style="scroll-snap-type: y mandatory; scroll-padding-top: {PEEK}px; -webkit-overflow-scrolling: touch; overscroll-behavior: none"
	>
		<!-- Leading spacer so card 0 can scroll to show prev-card peek area above -->
		<div style="height: {PEEK}px; flex-shrink: 0"></div>

		{#each displayItems as item, i}
		{@const content = getCardContent(item)}
		{@const running = timers.find(recipe.id, content.stepId)}
		<div
			bind:this={cardEls[i]}
			class="card-snap"
			style="scroll-snap-align: start; scroll-snap-stop: always"
		>
			<div class="card-inner mx-auto w-full max-w-[420px] px-6">

				<!-- Step label — always at top (visible in next card's peek) -->
				{#if !sections}
				<div class="mb-5 flex items-center gap-2 pt-5">
					<svg class="h-[13px] w-[13px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="color: var(--color-accent); opacity: 0.65">
						{@html actionIcons[content.action]}
					</svg>
					<span class="text-[10px] font-bold tracking-[.12em] uppercase" style="color: var(--color-accent)">Step {i + 1}</span>
				</div>
				{:else}
				<div class="pt-5"></div>
				{/if}

				<!-- Goal — de-emphasised context -->
				{#if !sections && content.goal}
				<p class="mb-3 text-[13px] font-semibold tracking-[.01em]" style="color: var(--color-muted)">{content.goal}</p>
				{/if}

				<!-- First instruction: BIG — the immediate action -->
				{#if content.instructions.length > 0}
				{@const first = content.instructions[0]}
				{@const rest = content.instructions.slice(1)}
				{@const long = first.text.length > 160}
				{@const bigSize = long ? '19px' : (sections || !content.goal) && rest.length === 0 ? '28px' : '22px'}
				<p class="mb-4 font-semibold leading-[1.25]" style="font-size: {bigSize}; color: var(--color-ink); overflow-wrap: break-word">
					{#each tokenize(first.text, first.refs, first.removedIds) as token}
						{#if token.type === 'text'}{token.value}{:else if token.removed}{:else}<span class="pill" style={pillStyle(token.status, token.ref)}>{pillText(token.ref)}</span>{/if}
					{/each}
				</p>

				<!-- Remaining instructions — smaller bullet list -->
				{#if rest.length > 0}
				<ul class="mb-4 space-y-2.5">
					{#each rest as instr}
					<li class="flex items-start gap-2.5 leading-[1.5]" style="font-size: 15px; color: var(--color-ink)">
						<span class="mt-[8px] h-[4px] w-[4px] flex-shrink-0 rounded-full" style="background-color: var(--color-accent); opacity: 0.4"></span>
						<span>
							{#each tokenize(instr.text, instr.refs, instr.removedIds) as token}
								{#if token.type === 'text'}{token.value}{:else if token.removed}{:else}<span class="pill" style={pillStyle(token.status, token.ref)}>{pillText(token.ref)}</span>{/if}
							{/each}
						</span>
					</li>
					{/each}
				</ul>
				{/if}
				{/if}

				<!-- What to do about ingredients the cook doesn't have -->
				{#each content.missing as text}
				<p class="mb-3 rounded-[10px] px-3 py-2 text-[15px] font-semibold leading-snug" style="background-color: color-mix(in srgb, var(--color-amber) 12%, transparent); color: var(--color-ink)">{text}</p>
				{/each}

				<!-- Notes — italic annotation -->
				{#each content.notes as note}
				<p class="mb-2 text-[13px] italic leading-snug" style="color: var(--color-muted)">— {note}</p>
				{/each}

				<!-- Timer: tap to start -->
				{#if content.timer}
				<div class="mt-4">
					{#if running}
					<p class="text-[15px] font-semibold tabular-nums" style="color: var(--color-muted)">{timers.now >= running.endsAt ? 'Timer finished' : `Timer running: ${fmtCountdown(running, timers.now)} left`}</p>
					{:else}
					<button
						onclick={() => timers.start({ recipeId: recipe.id, stepId: content.stepId, label: content.timerLabel, total: content.timer!, href: page.url.pathname + page.url.search })}
						class="inline-flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-semibold transition-colors"
						style="background-color: var(--color-soft); color: var(--color-ink); border: 1px solid var(--color-line)"
					>
						<svg class="h-3.5 w-3.5" viewBox="0 0 14 14" fill="none">
							<circle cx="7" cy="7" r="6" stroke="currentColor" stroke-width="1.3"/>
							<path d="M7 4v3l2 2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
						</svg>
						Start {fmtDuration(content.timer)} timer
					</button>
					{/if}
				</div>
				{/if}

			</div>
		</div>
		{/each}

		<!-- Trailing spacer -->
		<div style="height: 220px; flex-shrink: 0"></div>
	</div>

	{#if resumed && !moreBelow}
	<div class="absolute inset-x-0 bottom-0 flex justify-center pb-5">
		<div class="flex items-center gap-3 rounded-full px-4 py-2.5 text-[13px] font-semibold" style="background-color: var(--color-soft); color: var(--color-ink); border: 1px solid var(--color-line)">
			Back where you left off
			<button style="color: var(--color-pill)" onclick={() => { resumed = false; scrollToCard(0); }}>Start from step 1</button>
		</div>
	</div>
	{/if}

	<!-- Long step: more text below -->
	{#if moreBelow}
	<div class="pointer-events-none absolute inset-x-0 bottom-0 flex h-24 items-end justify-center pb-4" style="background: linear-gradient(to top, var(--color-bg) 35%, transparent)">
		<button
			onclick={advance}
			class="pointer-events-auto rounded-full px-4 py-2 text-[13px] font-semibold"
			style="background-color: var(--color-soft); color: var(--color-ink); border: 1px solid var(--color-line)"
		>More ↓</button>
	</div>
	{/if}
	</div>

</div>
{/if}

<style>
	.card-snap {
		/* Leaves 300px for the neighbouring cards to peek; grows when a step is long */
		padding-bottom: 32px;
		min-height: calc(100% - 300px);
		display: flex;
		flex-direction: column;
	}

	.card-inner {
		will-change: opacity, transform;
	}

	.pill {
		display: inline;
		border-radius: 5px;
		padding: 1px 5px;
		font-weight: 600;
		font-size: 0.95em;
	}
</style>
