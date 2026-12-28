<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { slide } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';
	import { scaleQty, amountAndName, preparedAmount } from '../../../../lib/scale';
	import { forServings } from '../../../../lib/servings';
	import { cookingOrder, whileHeading } from '../../../../lib/waits';
	import { stepGroups, listRow } from '../../../../lib/list';
	import { timers, timerMenu, isNudging, nudgeText, place, fmtDuration, fmtCountdown, type Timer } from '../../../../lib/timers.svelte';
	import { statesTime, tidyTimer } from '../../../../lib/times';
	import { recipeEmoji } from '../../../../lib/emoji';
	import TimerBar from '../../../../lib/TimerBar.svelte';
	import KitIcon from '../../../../lib/KitIcon.svelte';
	import KitBar from '../../../../lib/KitBar.svelte';
	import KitTracks from '../../../../lib/KitTracks.svelte';
	import CookStep from '../../../../lib/CookStep.svelte';
	import WaitBand from '../../../../lib/WaitBand.svelte';
	import { cookScreen } from '../../../../lib/rows';
	import { sentences, shortTimes, tokenize as readTokens, type Status, type Token } from '../../../../lib/tokens';
	import { kitFor, labelOf, timersByItem, tracksOf, type KitType } from '../../../../lib/kit';
	import { page } from '$app/state';
	import { RECIPES, type Recipe } from '../../../../lib/recipes.js';
	import type { StepRef, Step, StepAdaptation } from '../../../../lib/recipes.js';

	const written = $derived([...RECIPES, ...((page.data.imported as Recipe[]) ?? [])].find(r => r.id === page.params.id));
	const servesParam = $derived(parseInt(page.url.searchParams.get('serves') ?? '0', 10));
	const multiplier = $derived(written && servesParam > 0 ? servesParam / written.serves : 1);
	const recipe = $derived(written && forServings(written, multiplier));
	const level = $derived(
		(page.url.searchParams.get('level') ?? 'standard') as 'simple' | 'standard' | 'premium'
	);
	const steps = $derived(cookingOrder(recipe?.id ?? '', recipe?.steps?.[level] ?? (recipe as any)?.steps?.standard ?? []));

	const missingIds = $derived(new Set((page.url.searchParams.get('missing') ?? '').split(',').filter(Boolean)));
	const missingSubIds = $derived(new Set((page.url.searchParams.get('missingSub') ?? '').split(',').filter(Boolean)));
	const essentialsOnly = $derived(page.url.searchParams.get('essentials') === '1');

	const ingredientById = $derived(new Map((recipe?.ingredients?.[level] ?? recipe?.ingredients?.standard ?? []).map(i => [i.id, i])));
	// Same choices (servings, missing items) when going back to the ingredients
	const backHref = $derived(`/recipe/${page.params.id}/ingredients${page.url.search || `?level=${level}`}`);

	let currentIndex = $state(0);  // scroll-driven, for progress bar
	let pendingTarget = $state(-1); // tap-driven target; -1 = follow scroll
	let done = $state(false);
	let lesson = $state(true);
	const isLesson = $derived(lesson);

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
	let startedAt = 0;
	const itemId = (item: DisplayItem) => (item.type === 'single' ? item.step.id : item.steps[0].id);
	// The two looks group the recipe's steps differently, so a place is found by any step in it
	function locate(stepId: string): number {
		const at = shown.findIndex(s => s.id === stepId);
		if (at >= 0) return at;
		const inside = shown.findIndex(s => s.from.includes(stepId));
		return inside < 0 && stepId.startsWith('wait-') ? locate(stepId.slice(5)) : inside;
	}

	onMount(async () => {
		try { lesson = localStorage.getItem(LOOK) !== 'now'; } catch { /* blocked */ }
		await tick();
		const saved = place.get(page.params.id!);
		const index = saved ? locate(saved) : -1;
		const start = Math.max(0, index);
		startedAt = start;
		scrollToCard(start, 'instant');
		// The web font changes line breaks, so settle again once it has loaded
		document.fonts?.ready.then(() => { if (currentIndex === start) scrollToCard(start, 'instant'); });
		if (index > 0) {
			currentIndex = index;
			resumed = true;
			setTimeout(() => { resumed = false; }, 8000);
		}
		ready = true;
	});

	$effect(() => {
		if (ready && currentIndex !== startedAt) resumed = false; // moved on, so the note has done its job
		if (ready && !done && shown[currentIndex]) place.save(page.params.id!, shown[currentIndex].id);
	});

	function finish() {
		done = true;
		place.clear(page.params.id!);
	}

	function openTimer(timer: Timer) {
		const index = timer.recipeId === recipe?.id ? locate(timer.stepId) : -1;
		if (index >= 0) { done = false; tick().then(() => scrollToCard(index)); return; }
		place.save(timer.recipeId, timer.stepId);
		location.href = timer.href; // full load, so the cook view starts afresh for the other recipe
	}

	$effect(() => timerMenu.goWith(openTimer));

	let containerEl: HTMLElement | null = $state(null);
	let cardEls = $state<(HTMLElement | null)[]>([]);

	// Every step starts at the same height, a little below the header, with the step before
	// it still showing above. Heights vary, so positions are always measured.
	const cardTop = (i: number) => cardEls[i]?.offsetTop ?? 0;
	const cardHeight = (i: number) => cardEls[i]?.offsetHeight ?? 0;
	const restLine = () => parseFloat(getComputedStyle(containerEl!).scrollPaddingTop) || 0;

	let moreBelow = $state(false); // current step has text below the screen

	const restingScroll = (i: number) => cardTop(i) - restLine();

	// A band or timer above the current step can change height. The step the cook is reading stays put.
	// A finished band shrinks as the cook leaves it, so a scroll already on its way is sent to the new place.
	let resting = -1;
	let aim = -1;
	const letGo = () => { aim = -1; };
	function onResize() {
		if (aim >= 0) scrollToCard(aim);
		else if (resting >= 0 && Math.abs(containerEl!.scrollTop - restingScroll(resting)) >= 3) scrollToCard(resting, 'instant');
		syncScroll();
	}

	function syncScroll() {
		if (!containerEl || !containerEl.clientHeight) return;
		// Current step: the last one to have come up to the line. The slack is less than the
		// distance between two one-line steps (51px, or 80px in the old look), so it never picks two.
		const line = containerEl.scrollTop + restLine() + (isLesson ? 30 : 55);
		let idx = 0;
		for (let i = 1; i < shown.length; i++) if (cardEls[i] && cardTop(i) <= line) idx = i;
		currentIndex = idx;
		if (idx === pendingTarget) pendingTarget = -1;
		resting = Math.abs(containerEl.scrollTop - restingScroll(idx)) < 3 ? idx : -1;
		if (resting === aim) aim = -1;
		moreBelow = cardTop(idx) + cardHeight(idx) - containerEl.scrollTop > containerEl.clientHeight - barHeight - (barHeight ? 12 : 40);
	}

	$effect(() => {
		if (!containerEl) return;
		const el = containerEl;
		el.addEventListener('scroll', syncScroll, { passive: true });
		for (const by of ['pointerdown', 'touchstart', 'wheel']) el.addEventListener(by, letGo, { passive: true });
		// Step heights change on rotation, font load and when a timer starts
		const observer = new ResizeObserver(onResize);
		observer.observe(el);
		cardEls.forEach(card => card && observer.observe(card));
		return () => {
			el.removeEventListener('scroll', syncScroll);
			for (const by of ['pointerdown', 'touchstart', 'wheel']) el.removeEventListener(by, letGo);
			observer.disconnect();
		};
	});

	function scrollToCard(index: number, behavior: ScrollBehavior = 'smooth') {
		if (behavior === 'smooth') aim = index;
		containerEl?.scrollTo({ top: restingScroll(index), behavior });
	}

	function showMore() {
		if (!containerEl) return;
		const end = cardTop(currentIndex) + cardHeight(currentIndex) - containerEl.clientHeight + barHeight + 90;
		containerEl.scrollTo({ top: Math.min(containerEl.scrollTop + containerEl.clientHeight * 0.5, end), behavior: 'smooth' });
	}

	function step(by: 1 | -1) {
		const target = (pendingTarget >= 0 ? pendingTarget : currentIndex) + by;
		if (target < 0 || target >= shown.length) return;
		pendingTarget = target;
		scrollToCard(target);
	}

	// Scrolling is the main way to move. A tap on another step goes to it; below the current one goes on, above goes back.
	function handleTap(e: MouseEvent) {
		if ((e.target as HTMLElement).closest('button, a')) return;
		const tapped = isLesson ? cardEls.findIndex(card => card?.contains(e.target as Node)) : -1;
		if (tapped >= 0 && tapped !== currentIndex) { scrollToCard(tapped); return; }
		const rect = cardEls[currentIndex]?.getBoundingClientRect();
		if (!rect) return;
		if (e.clientY > rect.bottom + 10) {
			if (moreBelow) showMore(); else step(1);
		} else if (e.clientY < rect.top - 10) step(-1);
	}

	// The two-column look, worked out whole
	const screen = $derived(recipe && cookScreen(recipe, level, { servings: multiplier, status: ref => refStatus(ref), applies: a => applies(a), essentialsOnly }));

	// Equipment bar. A timer it has no room for stays in the row at the top.
	const oldKit = $derived(kitFor(recipe, steps));
	const kit = $derived(isLesson ? screen?.kit ?? null : oldKit);
	const kitTimers = $derived(kit ? timersByItem(kit, recipe!.id, timers.list) : new Map<string, Timer>());
	const topTimers = $derived(timers.list.filter(t => ![...kitTimers.values()].includes(t)));
	const inUse = $derived.by(() => {
		const item = isLesson ? undefined : displayItems[currentIndex];
		return !kit || !item ? [] : (item.type === 'single' ? [item.step] : item.steps).flatMap(s => kit.uses[isWait(s) ? s.waitFor!.id : s.id] ?? []);
	});
	let barHeight = $state(0);

	// The two-column look is shown unless the cook goes back to the old one
	const LOOK = 'sous-look';
	async function switchLook() {
		const stepId = shown[currentIndex]?.id;
		lesson = !lesson;
		try { localStorage.setItem(LOOK, lesson ? 'lesson' : 'now'); } catch { /* blocked */ }
		await tick();
		const at = Math.max(0, locate(stepId ?? ''));
		const settle = () => scrollToCard(at, 'instant');
		settle();
		requestAnimationFrame(() => { settle(); document.fonts?.ready.then(settle); });
	}

	// Neighbouring steps in the same pan form a run, with the pan's icon and name beside them
	type Run = { key: string; type: KitType | 'board'; label: string; items: number[] };
	const runs = $derived.by(() => {
		const list: Run[] = [];
		displayItems.forEach((item, i) => {
			const tool = kit?.items.find(k => k.id === kit.uses[itemId(item)]?.[0]);
			const key = item.type === 'single' && isWait(item.step) ? 'wait' : (tool?.id ?? 'board');
			if (list.at(-1)?.key === key) list.at(-1)!.items.push(i);
			else list.push({ key, type: tool?.type ?? 'board', label: kit && tool ? labelOf(kit, tool) : '', items: [i] });
		});
		return list;
	});
	const fadeOf = (ahead: number) => (ahead === 0 ? 1 : ahead === 1 ? 0.3 : ahead === -1 ? 0.24 : ahead === 2 ? 0.13 : 0);
	const runAhead = (run: Run) => (currentIndex < run.items[0] ? run.items[0] - currentIndex : Math.min(0, run.items.at(-1)! - currentIndex));

	// Tipping the filling into the dish: the pan it comes from shows above the dish, on that step only
	const sourceFor = (run: Run) => {
		const at = Math.max(run.items[0], Math.min(run.items.at(-1)!, currentIndex));
		return kit?.items.find(k => k.id === kit.uses[itemId(displayItems[at])]?.[1]);
	};

	// A heading that only names the pan says nothing the icon doesn't
	const namesTool = (title: string, run: Run) => !!kit && title.toLowerCase().split(' ').pop() === (run.type === 'pot' ? 'pan' : run.type);

	let stopping = $state<string | null>(null); // a running timer needs a second tap to stop

	function finishedText(timer: Timer): string {
		const mins = Math.floor((timers.now - timer.endsAt) / 60000);
		return mins >= 1 ? `Finished ${mins} min ago` : 'Timer finished';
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
			// Waiting is a step of its own, between the two it separates
			if (step.waitFor && i > 0 && visibleSteps.some(s => s.id === step.waitFor!.id)) {
				result.push({ type: 'single', step: { id: `wait-${step.id}`, waitFor: step.waitFor, during: step.waitFor.id, section: visibleSteps[i - 1].section } });
			}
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

	const shownSteps = $derived(displayItems.map(item => (item.type === 'single' ? item.step : item.steps[0])));

	/** What is on the screen in either look. */
	const shown = $derived<{ id: string; from: string[]; section?: string; during?: string }[]>(isLesson
		? screen?.steps ?? []
		: displayItems.map((item, i) => ({ ...shownSteps[i], from: (item.type === 'single' ? [item.step] : item.steps).map(s => s.id) })));
	const tracks = $derived(kit && isLesson ? tracksOf(kit, (screen?.steps ?? []).map(s => ({ id: s.id, waitingFor: s.band?.stepId }))) : []);
	const waits = $derived((screen?.steps ?? []).map(({ band, wait }) => {
		const timer = band && timers.find(recipe!.id, band.stepId, band.timer.id);
		return timer ? `${Math.max(0, Math.ceil((timer.endsAt - timers.now) / 60000 - (band.left ?? 0) / 60))}m` : wait;
	}));
	const heading = $derived(whileHeading(shown[currentIndex], steps));

	// Once a timer has rung and been cleared, there is nothing left to wait for
	const rung = new SvelteSet<string>();
	$effect(() => {
		for (const t of timers.list) if (t.recipeId === recipe?.id && timers.now >= t.endsAt) rung.add(t.stepId);
	});

	const isWait = (step: Step) => !!step.waitFor && step.id.startsWith('wait-');

	function waitContent(step: Step) {
		const from = shownSteps.find(s => s.id === step.waitFor!.id)!;
		const food = from.timerName?.toLowerCase() ?? 'timer';
		const timer = timers.find(recipe!.id, from.id);
		const left = step.waitFor!.left ?? 0;
		const over = timer ? timer.endsAt - timers.now <= left * 1000 : rung.has(from.id);
		const title = over ? (left ? 'Time for the next step' : `${from.timerName ?? 'The'} timer finished`) : left ? `Wait until the ${food} timer shows ${fmtDuration(left)}` : `Wait for the ${food}`;
		const nudging = !!timer && !over && isNudging(timer);
		return { from, timer, over, nudging, title: (nudging && nudgeText(timer)) || title };
	}

	// Going on from a finished timer also clears it, and so does food that is ready early
	function leaveWait(timer: Timer | undefined, i: number, early = false) {
		if (timer && early) rung.add(timer.stepId);
		if (timer && (early || timers.now >= timer.endsAt)) timers.stop(timer.id);
		tick().then(() => scrollToCard(i + 1));
	}

	const sectionOf = $derived.by(() => {
		const out: number[] = [];
		let n = -1, prev: string | undefined;
		for (const { section: name } of shown) {
			if (name !== prev || n < 0) n++;
			prev = name;
			out.push(n);
		}
		return out;
	});
	const sections = $derived.by(() => {
		if (!shown.length || !shown.every(s => s.section)) return null;
		const list: { name: string; start: number; count: number }[] = [];
		shown.forEach((s, i) => {
			const name = s.section!;
			if (sectionOf[i] === list.length) list.push({ name, start: i, count: 1 });
			else list[list.length - 1].count++;
		});
		return list;
	});

	const applies = (adaptation: StepAdaptation) =>
		(adaptation.whenMissing?.some(id => missingIds.has(id)) ?? false) ||
		(adaptation.whenGap?.some(id => idStatus(id) === 'missing-gap') ?? false);

	function resolveStepAdaptations(step: Step) {
		let refs = [...(step.refs ?? [])];
		const removedIds = new Set<string>();
		let instructions = step.instructions ? [...step.instructions] : step.text ? [step.text] : undefined;
		for (const adaptation of (step.adaptations ?? [])) {
			if (!applies(adaptation)) continue;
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
			const instructions: InstrLine[] = (r.instructions ?? []).flatMap(sentences).map(text => ({ text, refs: r.refs, removedIds: r.removedIds }));
			const timer = item.step.timer ? tidyTimer(item.step.timer) : null;
			if (timer && instructions.length && ![...instructions.map(line => line.text), item.step.note ?? ''].some(statesTime)) instructions.push({ text: `About ${fmtDuration(timer)}.`, refs: [], removedIds: r.removedIds });
			const goal = item.step.goal ?? null;
			return {
				stepId,
				action: item.step.action ?? 'prep',
				goal,
				section: item.step.section ?? null,
				instructions,
				notes: item.step.note ? [item.step.note] : [],
				missing: missingNotes(r.refs, r.removedIds),
				timer,
				nudge: item.step.nudge,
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
			for (const text of (r.instructions ?? []).flatMap(sentences)) instructions.push({ text, refs: r.refs, removedIds: r.removedIds });
			if (step.note) notes.push(step.note);
			for (const m of missingNotes(r.refs, r.removedIds)) if (!missing.includes(m)) missing.push(m);
			if (!timer && step.timer) timer = tidyTimer(step.timer);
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
			nudge: undefined,
			timerLabel: item.steps.find(s => s.timer)?.timerName ?? goal ?? (instructions[0]?.text.replace(/\{[^}]+\}/g, '…').slice(0, 50) ?? ''),
		};
	}

	const tokenize = (text: string, refs: StepRef[], removed: Set<string>) => readTokens(text, refs, removed, { label: pillText, status: refStatus });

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
		const shown = ref.inline ? scaleQty(ref.inline, multiplier) : amountAndName(ref.qty, ref.name.toLowerCase(), multiplier);
		return ref.ingredientId?.endsWith('--part2') ? shown.replace(/^1 /, '') : shown; // "the other onion"
	}

	// A highlight is an ingredient to use now, always with its amount: "75g butter". A food that is
	// only mentioned again ("the chicken", "the other onion") is plain text, unless it is missing.
	const highlighted = (ref: StepRef, status: Status) =>
		status !== 'ok' || (!ref.ingredientId?.endsWith('--part2') && (!!ref.qty.trim() || (!!ref.mix && !ref.inline)));

	const rowText = (row: { amount: string; name: string }) =>
		row.amount === 'to taste' ? `${row.name}, to taste` : `${row.amount} ${row.name}`.trim();

	// Rows of an ingredient list, without exact repeats
	function rowsOf(tokens: Token[]) {
		const rows = tokens.flatMap(token => {
			if (token.type !== 'ref') return [];
			const style = pillStyle(token.status, token.ref);
			return [{ on: highlighted(token.ref, token.status), ...listRow(token.ref, ingredientById.get(token.ref.of ?? '')?.name, multiplier), style, skip: token.status === 'missing-gap' }];
		});
		return rows.filter((row, i) => rows.findIndex(r => r.name === row.name && r.amount === row.amount) === i);
	}

	function pillStyle(status: Status, ref?: StepRef) {
		if (status === 'missing-gap') return 'background-color: color-mix(in srgb, var(--color-red) 12%, transparent); color: var(--color-red)';
		if (status === 'missing-sub') return 'background-color: var(--color-gap); color: var(--color-on-gap)';
		if (ref?.mix) return 'background-color: var(--color-mix-soft); color: var(--color-mix)';
		return 'background-color: var(--color-pill-soft); color: var(--color-pill)';
	}

</script>

<svelte:head>
	<title>{recipe?.title ?? 'Cook'} — Sous</title>
	{#if isLesson}<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700;800&family=Chivo+Mono:wght@500;700&display=swap" />{/if}
</svelte:head>

{#snippet sentence(tokens: Token[])}
	{#each tokens as token}{#if token.type === 'text'}{token.value}{:else if !token.removed}{#if highlighted(token.ref, token.status)}<span class="pill" style={pillStyle(token.status, token.ref)}>{pillText(token.ref)}</span>{:else}{pillText(token.ref)}{/if}{/if}{/each}
{/snippet}

{#if !recipe || shown.length === 0}
<div class="flex h-svh flex-col items-center justify-center gap-4 px-6 text-center">
	<p class="text-[16px]" style="color: var(--color-muted)">No steps for this recipe yet.</p>
	<a href="/recipe/{recipe?.id}" class="text-[14px] font-semibold" style="color: var(--color-pill)">← Back</a>
</div>

{:else if done}
<div class="flex h-svh flex-col items-center justify-center gap-6 px-8 text-center">
	<div class="text-[64px] leading-none">{recipeEmoji(recipe)}</div>
	<div>
		<h1 class="mb-2 text-[32px] font-bold tracking-[-0.03em]" style="color: var(--color-ink)">That's it.</h1>
		<p class="text-[16px]" style="color: var(--color-muted)">{recipe.title} — {shown.filter(s => !s.id.startsWith('wait-')).length} steps done.</p>
	</div>
	{#if timers.list.length}
	<TimerBar onopen={openTimer} />
	{/if}
	<a href="/" class="mt-4 rounded-[12px] px-8 py-4 text-[17px] font-semibold text-[var(--color-on-accent)]" style="background-color: var(--color-accent)">
		Back to recipes
	</a>
</div>

{:else}
<div class="cook" class:lesson={isLesson} style="--bar: {kit ? barHeight : 0}px">

	<!-- Header: where you are in the recipe, then any running timers -->
	<div class="head">
		<div class="mx-auto w-full max-w-[412px]">
			<div class="flex items-center gap-1">
				<a href={backHref} class="-ml-3 flex h-9 w-9 flex-shrink-0 items-center justify-center" style="color: var(--color-muted)" aria-label="Back to ingredients">
					<svg class="h-5 w-5" viewBox="0 0 20 20" fill="none">
						<path d="M12 5l-5 5 5 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
					</svg>
				</a>
				<div class="flex flex-1 items-center" style="gap: {sections ? 5 : 3}px">
					{#each sections ?? shown.map((_, i) => ({ name: `step ${i + 1}`, start: i, count: 1 })) as part}
					{@const filled = Math.max(0, Math.min(1, (currentIndex - part.start + 1) / part.count))}
					<button onclick={() => scrollToCard(part.start)} class="flex h-9 items-center" style="flex: {part.count} 1 0; min-width: 0" aria-label="Go to {part.name}">
						<span class="block h-[6px] w-full overflow-hidden rounded-full" style="background-color: var(--color-line)">
							<span class="block h-full rounded-full transition-all duration-300" style="width: {filled * 100}%; background-color: var(--color-ink)"></span>
						</span>
					</button>
					{/each}
				</div>
				<button class="look" onclick={switchLook}>{isLesson ? 'Old look' : 'New look'}</button>
			</div>
			<p class="title truncate text-[22px] font-bold leading-tight tracking-[-0.02em]" style="color: var(--color-ink)">
				{heading ?? (sections ? sections[sectionOf[currentIndex]]?.name : `Step ${currentIndex + 1} of ${shown.length}`)}
			</p>
			<!-- The steps have their own fixed position, so this row coming and going never moves them -->
			{#if topTimers.length}
			<div class="mt-2.5 h-[34px] max-[359px]:-mr-6"><TimerBar onopen={openTimer} list={topTimers} /></div>
			{/if}
		</div>
	</div>

	<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
	<div bind:this={containerEl} onclick={handleTap} class="steps" class:with-tools={kit && !isLesson}>
		{#if isLesson}
		<div class="mx-auto w-full max-w-[412px]">
		{#each screen?.steps ?? [] as step, i (step.id)}
		{@const ahead = i - currentIndex}
		<section
			bind:this={cardEls[i]}
			class="two"
			class:joined={step.joined}
			class:band={step.band}
			class:past={ahead < 0}
			class:next={ahead === 1}
			class:now={ahead === 0}
			aria-current={ahead === 0 ? 'step' : undefined}
		>
			{#if step.band}
			<WaitBand recipeId={recipe.id} {...step.band} href={page.url.pathname + page.url.search} current={ahead === 0} at={step.id} oncontinue={() => scrollToCard(i + 1)} />
			{:else}
			<CookStep {step} missing={missingNotes(step.refs, step.removed)} recipeId={recipe.id} href={page.url.pathname + page.url.search} current={ahead === 0} onopen={openTimer} />
			{/if}
			{#if i === shown.length - 1}<button class="finish" onclick={finish}>Finish</button>{/if}
		</section>
		{/each}
		</div>
		{:else}
		{#each runs as run (run.items[0])}
		<div class="run mx-auto w-full max-w-[412px]" class:waiting={run.key === 'wait'}>
		{#if kit && run.key !== 'wait'}
		{@const source = sourceFor(run)}
		<div class="rail" class:past={runAhead(run) < 0} style="opacity: {fadeOf(runAhead(run))}">
			<div class="tool" role="img" aria-label={source ? `from ${source.type} into ${run.type}` : run.type}>
				{#if source}
				<div class="source" transition:slide={{ duration: prefersReducedMotion.current ? 0 : 250 }}>
					<KitIcon type={source.type} size={30} />{#if labelOf(kit, source)}<span>{labelOf(kit, source)}</span>{/if}
					<svg width="16" height="20" viewBox="0 0 16 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v15M2.500 11.500L8 17l5.500-5.500" /></svg>
				</div>
				{/if}
				<KitIcon type={run.type} size={38} />{#if run.label}<span>{run.label}</span>{/if}
			</div>
		</div>
		{/if}
		<div class="run-steps">
		{#each run.items as i}
		{@const item = displayItems[i]}
		{@const content = getCardContent(item)}
		{@const running = timers.find(recipe.id, content.stepId)}
		{@const ahead = i - currentIndex}
		{@const groups = stepGroups(content.instructions.map(line => tokenize(line.text, line.refs, line.removedIds)), ref => ref.name)}
		<section
			bind:this={cardEls[i]}
			class="step"
			class:past={ahead < 0}
			style="opacity: {fadeOf(ahead)}"
			aria-current={ahead === 0 ? 'step' : undefined}
			class:wait={isWait(shownSteps[i])}
		>
			{#if isWait(shownSteps[i])}
			{@const wait = waitContent(shownSteps[i])}
			<p class="wait-title">{wait.title}</p>
			{#if wait.over}
			<button class="box raised" onclick={() => leaveWait(wait.timer, i)}>Next step</button>
			{:else if wait.timer}
			<button class="countdown" aria-label="{wait.timer.label} timer running. Go to step or stop" onclick={() => timerMenu.open(wait.timer!, () => openTimer(wait.timer!))}>{fmtCountdown(wait.timer, timers.now)}</button>
			{#if wait.nudging}
			{#if wait.timer.nudge?.sign}<p class="nudge">{wait.timer.nudge.sign}</p>{/if}
			<button class="box raised" onclick={() => leaveWait(wait.timer, i, true)}>It's ready</button>
			{:else if wait.timer.nudge}
			<p class="nudge">Nudge to check after {fmtDuration(wait.timer.nudge.after)}</p>
			{/if}
			{:else}
			<button class="box raised" onclick={() => scrollToCard(shownSteps.indexOf(wait.from))}>Go to its timer</button>
			{/if}
			{/if}
			{#each groups as group}
			{#if group.kind === 'plain' || (group.kind === 'thing' && namesTool(group.title, run))}
			{#each group.sentences.length ? group.sentences : group.lines as line}<p>{@render sentence(line)}</p>{/each}
			{:else}
			{#if group.food}
			{@const [head] = rowsOf([{ type: 'ref', ref: group.food, status: refStatus(group.food), removed: false }])}
			<p class="head-line" class:skip={head.skip}>{#if head.on}<span class="pill lead" style={head.style}>{rowText(head)}</span>{:else}{rowText(head)}{/if}</p>
			{:else if group.kind === 'action'}
			<p class="head-line">{@render sentence(group.heading)}</p>
			{:else if group.title}
			<p class="head-line">{group.title}</p>
			{/if}
			{#if group.rows.length}
			<ul class="list">
				{#each rowsOf(group.rows) as row}
				<li class:skip={row.skip}>{#if row.on}<span class="pill" style={row.style}>{rowText(row)}</span>{:else}{rowText(row)}{/if}</li>
				{/each}
			</ul>
			{/if}
			{#if group.lines.length}
			<ul class="actions">
				{#each group.lines as line}
				<li>{@render sentence(line)}</li>
				{/each}
			</ul>
			{/if}
			{/if}
			{/each}

			<!-- What to do about ingredients the cook doesn't have -->
			{#each content.missing as text}
			<p class="missing">{text}</p>
			{/each}

			{#each content.notes as note}
			<p class="note">{shortTimes(note)}</p>
			{/each}

			{#if content.timer}
				{#if !running}
				<button
					class="box raised"
					onclick={() => { if (ahead) { scrollToCard(i); return; } timers.start({ recipeId: recipe.id, stepId: content.stepId, label: content.timerLabel, total: content.timer!, nudge: content.nudge, href: page.url.pathname + page.url.search }); }}
				>
					<svg class="h-[11px] w-[11px]" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true"><path d="M1 0l8.5 5L1 10z"/></svg>
					Start {fmtDuration(content.timer)} timer
				</button>
				{:else if timers.now >= running.endsAt}
				<button class="box" style="color: var(--color-red); background-color: color-mix(in srgb, var(--color-red) 10%, transparent)" onclick={() => timers.stop(running.id)}>{finishedText(running)}</button>
				{:else if stopping === running.id}
				<div class="flex gap-2.5">
					<button class="box raised" style="color: var(--color-red)" onclick={() => { stopping = null; timers.stop(running.id); }}>Stop timer</button>
					<button class="box raised" onclick={() => stopping = null}>Keep</button>
				</div>
				{:else}
				<button class="box" class:invisible={ahead < 0} aria-label="{fmtCountdown(running, timers.now)} left. Stop timer" onclick={() => stopping = running.id}>{fmtCountdown(running, timers.now)} left</button>
				{/if}
				{#if content.nudge && !(running && timers.now >= running.endsAt)}
				<p class="nudge" class:now={running && isNudging(running)} role={running && isNudging(running) ? 'alert' : undefined}>{running && isNudging(running) ? content.nudge.text : `Nudge to check after ${fmtDuration(content.nudge.after)}`}</p>
				{#if content.nudge.sign && running && isNudging(running)}<p class="nudge">{content.nudge.sign}</p>{/if}
				{/if}
			{/if}

			{#if i === displayItems.length - 1}
			<button class="box raised" onclick={finish}>Finish</button>
			{/if}
		</section>
		{/each}
		</div>
		</div>
		{/each}
		{/if}
	</div>

	<div class="fade"></div>

	{#if moreBelow}
	<div class="float" style="justify-content: flex-end; padding-right: 24px"><button class="box raised" onclick={showMore}>More ↓</button></div>
	{:else if resumed}
	<div class="float">
		<div class="box raised">
			Back where you left off
			<button style="color: var(--color-pill)" onclick={() => { resumed = false; scrollToCard(0); }}>Go to step 1</button>
		</div>
	</div>
	{/if}

	{#if kit}
	<div class="kit" bind:offsetHeight={barHeight}>{#if isLesson}<KitTracks {kit} {tracks} {waits} current={currentIndex} timerFor={kitTimers} onopen={openTimer} />{:else}<KitBar {kit} {inUse} timerFor={kitTimers} onopen={openTimer} />{/if}</div>
	{/if}

</div>
{/if}

<style>
	.cook {
		position: relative;
		height: 100svh;
		overflow: clip; /* clip, not hidden, so nothing can scroll the header away */
		background-color: var(--color-bg);
	}

	.head {
		position: absolute;
		inset: 0 0 auto;
		z-index: 2;
		padding: max(12px, env(safe-area-inset-top, 0px)) 24px 12px;
		background: var(--color-bg);
		border-bottom: 1px solid var(--color-edge); /* steps slide under a clear edge */
	}

	.steps {
		position: relative;
		height: 100%;
		overflow: hidden auto;
		padding: 0 24px;
		--gap: 60px;
		--rest: max(158px, 29svh); /* where the current step starts */
		scroll-padding: var(--rest) 0 48px;
		scroll-snap-type: y mandatory;
		overscroll-behavior: none;
		scrollbar-width: none;
		-webkit-overflow-scrolling: touch;
	}

	/* The pan sits beside its steps and stays put while they scroll past. .run and .rail must not
	   be positioned: step positions are measured from .steps. */
	.steps.with-tools { padding-left: 12px; }
	.with-tools .run { display: grid; grid-template-columns: 58px minmax(0, 1fr); column-gap: 12px; }
	.run-steps { display: flow-root; }

	.rail {
		color: var(--color-kit);
		background: linear-gradient(color-mix(in srgb, var(--color-kit) 30%, transparent) 0 0) top / 2px calc(100% - 34px) no-repeat;
		margin-bottom: calc(var(--gap) - 34px); /* the 34px leaves room for the icon beside a one-line step */
		transition: opacity 0.25s;
	}

	.tool {
		position: sticky;
		top: var(--rest);
		display: flex;
		flex-direction: column;
		align-items: center;
		padding-bottom: 6px;
		font-size: 13px;
		line-height: 16px;
		font-weight: 600;
		background: var(--color-bg);
	}

	.source { display: flex; flex-direction: column; align-items: center; }
	.source svg:last-child { margin: 4px 0 3px; }

	/* Room for the first and last steps to reach that line. Not padding: that would make the
	   scrolling area taller than the screen. */
	.steps::before { content: ''; display: block; height: var(--rest); }
	.steps::after { content: ''; display: block; height: 80svh; }

	.step {
		margin-bottom: var(--gap);
		scroll-snap-align: start;
		scroll-snap-stop: always;
		transition: opacity 0.25s;
		font-size: clamp(19px, 5.15vw, 21px);
		line-height: 1.45;
		font-weight: 500;
		color: var(--color-ink);
		overflow-wrap: break-word;
	}

	/* Finished steps lose their colour, so they never look like something still to do */
	.past { filter: grayscale(1); }

	.step p { margin-bottom: 10px; }
	.step > :last-child { margin-bottom: 0; }
	/* Every step has the same shape: a bold heading, then its lines, all starting at one edge */
	.step .head-line { margin-bottom: 6px; font-weight: 700; }
	.head-line::first-letter { text-transform: uppercase; }
	.head-line.skip { text-decoration: line-through; }

	.actions { margin: 0 0 12px; padding-left: 20px; list-style: disc; }
	.actions li { margin-bottom: 5px; padding-left: 4px; }
	.actions li::marker { color: var(--color-muted); }

	.list { margin: 0 0 12px; padding-left: 14px; }
	.list li { margin-bottom: 7px; }
	.list .skip { text-decoration: line-through; }

	.step .note { color: var(--color-muted); font-weight: 400; }

	.step .missing {
		border-radius: 8px;
		padding: 9px 12px;
		font-size: 16px;
		background-color: color-mix(in srgb, var(--color-gap) 25%, transparent);
	}

	/* Centred on the screen, not on the column beside the pan */
	.with-tools .run.waiting { display: block; padding-left: 12px; }

	.wait {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
	}

	.step .wait-title { margin-bottom: 0; font-size: 24px; line-height: 1.3; font-weight: 700; letter-spacing: -0.02em; text-wrap: balance; }

	.step .nudge { margin-top: 10px; font-size: 16px; font-weight: 500; color: var(--color-muted); }

	.step .nudge.now {
		width: fit-content;
		border-radius: 6px;
		padding: 4px 10px;
		font-weight: 700;
		color: var(--color-on-gap);
		background-color: var(--color-gap);
	}

	.countdown {
		padding: 4px 16px;
		font-size: 60px;
		line-height: 1.2;
		font-weight: 700;
		letter-spacing: -0.03em;
		font-variant-numeric: tabular-nums;
		color: var(--color-pill);
	}

	.box {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 46px;
		margin-top: 20px;
		padding: 0 17px;
		border: 1px solid transparent;
		border-radius: 8px;
		font-size: 16px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		color: var(--color-ink);
		background-color: var(--color-time);
	}

	.raised {
		background-color: var(--color-button);
		border-color: var(--color-edge);
		box-shadow: 0 2px 0 var(--color-edge);
	}

	button.raised:active { transform: translateY(2px); box-shadow: none; }

	.pill {
		font-weight: 600;
		border-radius: 5px;
		padding: 1px 6px;
		-webkit-box-decoration-break: clone;
		box-decoration-break: clone;
	}

	.lead { margin-left: -6px; }

	.kit {
		position: absolute;
		inset: auto 0 0;
		z-index: 2;
		padding: 7px 14px max(7px, env(safe-area-inset-bottom, 0px));
		background: var(--color-bg);
		border-top: 1px solid var(--color-edge);
	}

	.fade {
		position: absolute;
		inset: auto 0 var(--bar);
		height: 48px;
		pointer-events: none;
		background: linear-gradient(transparent, var(--color-bg));
	}

	.float {
		position: absolute;
		inset: auto 0 max(18px, env(safe-area-inset-bottom, 0px), calc(var(--bar) + 12px));
		z-index: 2;
		display: flex;
		justify-content: center;
	}

	.float .box { margin: 0; font-size: 15px; height: 44px; }

	.look {
		flex: none;
		height: 36px;
		margin: 0 -6px 0 8px;
		padding: 0 6px;
		font-size: 14px;
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 3px;
		color: var(--color-muted);
	}

	/* The lesson look: square, plain sentences, and a dark panel showing the kitchen. Only colours,
	   corners and type change here; how steps scroll and timers work is shared. */
	.lesson { font-family: Archivo, ui-sans-serif, system-ui, sans-serif; }
	.lesson .head { border-bottom: 2px solid var(--color-ink); }
	.lesson .head span { border-radius: 0; }
	.lesson .title { font-size: 21px; font-weight: 800; letter-spacing: -0.01em; }
	/* Room above the current step for the one before it */
	.lesson .steps { --rest: calc(max(12px, env(safe-area-inset-top, 0px)) + 162px); }
	.lesson .fade { height: 24px; }

	.two { margin-top: 46px; scroll-snap-align: start; scroll-snap-stop: always; opacity: 0.28; transition: opacity 0.2s; cursor: pointer; }
	.two.joined { margin-top: 16px; }
	.two:first-child { margin-top: 0; }
	.two.next { opacity: 0.38; }
	.two.band { margin-inline: calc(50% - 50vw); opacity: 0.4; }
	.two.now { opacity: 1; cursor: auto; }

	.finish { height: 48px; margin: 12px 0 0 112px; padding: 0 20px; font-size: 16px; font-weight: 700; color: var(--color-bg); background: var(--color-ink); }
	.band .finish { margin-left: 24px; }

	.lesson .box { border-radius: 0; }
	.lesson .raised { color: var(--color-bg); background: var(--color-ink); border-color: var(--color-ink); box-shadow: none; font-weight: 700; }
	.lesson .float .raised button { color: inherit !important; text-decoration: underline; text-underline-offset: 3px; }
	.lesson button.raised:active { transform: none; opacity: 0.8; }
	.lesson .kit { padding: 5px 24px max(8px, env(safe-area-inset-bottom, 0px)); background: #12161a; border-top: 0; }

	@media (max-height: 700px) {
		.lesson .steps { --rest: calc(max(12px, env(safe-area-inset-top, 0px)) + 114px); }
	}

	/* Short phones: closer steps, so the one before still shows */
	@media (max-height: 640px) {
		.steps { --gap: 40px; }
	}

	@media (prefers-reduced-motion: reduce) {
		.step, .rail, .two { transition: none; }
	}
</style>
