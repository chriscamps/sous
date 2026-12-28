import type { KitItem } from './kit.js';
import type { RowBody, StepRow, StepTimer } from './recipes.js';

// Seven recipes in the two-column format, written by hand from docs/cook-screen/mockup-seven-recipes.html.
// The left is what stays the same through the lines on the right, so what the cook is focused on.
// Only the wording is here. Amounts always come from the stored recipe, so they scale:
//   {id}    the ingredient, with its amount
//   {#id}   only its amount, wherever in the recipe it is used
//   {=12}   a number that goes up and down with the servings
//   ~line   left out when cooking only the essentials

export interface HandStep {
	from: string[]; // the stored steps it replaces
	section: string;
	rows: StepRow[];
	/** What an ingredient is called here. "# x" is the step's amount then x, "@ x" the shopping list's amount, anything else is the whole label. */
	as?: Record<string, string>;
	/** Pans used, the one the food ends up in first: what is inside from now on, '' for empty, 0 for no change. */
	use?: Record<string, string | 0>;
	joined?: boolean; // carries straight on from the step before, in the same pan
	optional?: boolean;
	essential?: boolean;
	wait?: string; // nothing to do but wait: its length on the timeline
	waitFor?: { id: string; left?: number; title?: string; ready: string; hint?: string };
}
export interface HandRecipe { level: 'standard'; kit: KitItem[]; steps: HandStep[] }

const row = (left: string, lines: string[], more: Omit<RowBody, 'lines'> = {}): StepRow => ({ left, lines, ...more });
const timer = (id: string, name: string, minutes: number, more: Partial<StepTimer> = {}): StepTimer => ({ id, name, seconds: minutes * 60, ...more });
const prep = (from: string | string[], left: string, ...lines: string[]): HandStep => ({ from: [from].flat(), section: 'Prep', rows: [row(left, lines)] });

export const BY_HAND: Record<string, HandRecipe> = {
	'chicken-leek-and-parsley-pie-3': {
		level: 'standard',
		kit: [
			{ id: 'pot', type: 'pot', name: 'chicken' },
			{ id: 'pan', type: 'pan', name: 'filling' },
			{ id: 'dish', type: 'dish', name: 'pie' },
			{ id: 'oven', type: 'oven', name: 'oven' }
		],
		steps: [
			prep('prep-onions', '{onions}', 'peel', 'cut {#mix-quartered-onion} into quarters', 'chop {#mix-chopped-onion} finely'),
			prep('prep-carrot', '{carrot}', 'peel', 'cut into 3cm chunks'),
			prep('prep-leeks', '{leeks}', 'trim', 'wash well', 'cut into 1cm pieces'),
			{ ...prep('prep-parsley', '{parsley}', 'wash', 'chop finely', 'measure {#mix-chopped-parsley}'), as: { parsley: 'fresh parsley' } },
			{
				from: ['fill-pan'], section: 'Cook the chicken', use: { pot: 'chicken, onion, carrot' },
				rows: [row('Large pot', ['put in', '{chicken}', 'cover with water', 'add', '{mix-quartered-onion}', '{mix-carrot-chunks}', '{bouquet-garni}', '{salt}', '{black-peppercorns}'])]
			},
			{
				from: ['simmer-chicken'], section: 'Cook the chicken', joined: true, use: { pot: 0 },
				rows: [row('Large pot', ['bring to the boil', 'cover with a lid', 'turn the heat to low'], { until: 'the juices run clear', timer: timer('chicken', 'Chicken', 60) })]
			},
			{
				from: ['cook-leeks'], section: 'While the chicken simmers', use: { pan: 'butter, leeks, onion' },
				as: { 'mix-leek-pieces': '# leeks, in pieces' },
				rows: [row('Second pan', ['melt {butter}', 'add', '{mix-leek-pieces}', '{mix-chopped-onion}', 'cook gently'], { until: 'the onion is soft and clear', timer: timer('leeks', 'Leeks', 10), then: { lines: ['take off the heat'] } })]
			},
			{
				from: ['cool-chicken'], section: 'Cook the chicken', wait: 'cool', use: { pot: 0 },
				waitFor: { id: 'simmer-chicken', ready: 'Check the chicken', hint: 'the juices should run clear' },
				rows: [row('Large pot', ['turn off the heat', 'leave the chicken in its liquid'], { until: 'cool' })]
			},
			{
				from: ['strip-chicken'], section: 'Cook the chicken', use: { dish: 'chicken', pot: 'stock' },
				rows: [row('Chicken', ['lift out of the pot', 'take all the meat off the bones', 'put the meat in a deep 2 litre pie dish'])]
			},
			{
				from: ['add-flour'], section: 'Make the sauce', use: { pan: 'leeks, onion, flour' },
				rows: [row('Second pan', ['put back on a low heat', 'stir in', '{curry-powder}', '{plain-flour}', 'cook for 1–2 min'], { timer: timer('flour', 'Flour', 1) })]
			},
			{
				from: ['make-sauce'], section: 'Make the sauce', joined: true, use: { pan: 'leek sauce' },
				rows: [row('Second pan', ['stir in, a little at a time', '{milk}', '{chicken-stock}', 'keep stirring'], { until: 'the sauce boils' })]
			},
			{
				from: ['season-sauce'], section: 'Make the sauce', joined: true, use: { pan: 0 },
				rows: [row('Second pan', ['stir in', '{salt}', '{black-pepper}', '{mix-chopped-parsley}'])]
			},
			{
				from: ['fill-dish'], section: 'Build the pie', use: { dish: 'chicken, sauce', pan: '' },
				rows: [row('Leek sauce', ['pour over the chicken in the dish', 'mix well'])]
			},
			{ from: ['heat-oven'], section: 'Build the pie', use: { oven: '220°C' }, rows: [row('Oven', ['heat to 220°C, Gas 7'])] },
			{
				from: ['cover-pie', 'decorate-pie', 'glaze-pie'], section: 'Build the pie', use: { dish: 'pie' },
				rows: [row('{puff-pastry}', ['roll out', 'cover the pie with it', '~cut leaf shapes from the trimmings', '~put the leaves on the pie', 'brush with {milk}'])]
			},
			{
				from: ['bake-hot', 'bake-lower'], section: 'Bake', wait: '40m', use: { oven: 'pie, 220°C, then 180°C', dish: 'in the oven' },
				rows: [row('Pie', ['put in the oven'], {
					timer: timer('pie-hot', 'Pie', 20),
					then: { lines: ['lower the oven to 180°C, Gas 4'], until: 'golden brown', timer: timer('pie-lower', 'Pie', 20) }
				})]
			}
		]
	},

	'courgette-pasta-bake': {
		level: 'standard',
		kit: [
			{ id: 'pan', type: 'pan', name: 'sauce' },
			{ id: 'pot', type: 'pot', name: 'penne' },
			{ id: 'dish', type: 'dish', name: 'pasta bake' },
			{ id: 'oven', type: 'oven', name: 'oven' }
		],
		steps: [
			prep('chop-onion', '{onion}', 'peel', 'chop finely'),
			prep('crush-garlic', '{garlic}', 'peel', 'crush'),
			prep('cut-courgettes', '{courgettes}', 'wash', 'trim off the ends', 'cut into 2cm chunks'),
			prep('slice-mozzarella', '{mozzarella}', 'drain', 'cut into 5mm slices'),
			prep('wash-basil', '{basil}', 'wash', 'pick off the leaves'),
			{
				from: ['fry-onion'], section: 'Make the sauce', use: { pan: 'onion' },
				rows: [row('Large pan', ['heat {olive-oil} on medium heat', 'add {mix-chopped-onion}', 'fry'], { until: 'soft', timer: timer('onion', 'Onion', 8) })]
			},
			{
				from: ['fry-courgettes'], section: 'Make the sauce', joined: true, use: { pan: 'onion, garlic, courgettes' },
				rows: [row('Large pan', ['add', '{mix-crushed-garlic}', '{mix-courgette-chunks}', 'fry'], { timer: timer('courgettes', 'Courgettes', 5) })]
			},
			{
				from: ['simmer-sauce'], section: 'Make the sauce', joined: true, use: { pan: 'tomato sauce' },
				rows: [row('Large pan', ['add', '{tomatoes}', '{oregano}', '{thyme}', '{vegetable-stock}', 'bring to the boil', 'turn the heat to low'], { timer: timer('sauce', 'Sauce', 20) })]
			},
			{ from: ['heat-oven'], section: 'While the sauce simmers', use: { oven: '200°C' }, rows: [row('Oven', ['heat to 200°C'])] },
			{
				from: ['boil-water', 'cook-penne', 'drain-penne'], section: 'While the sauce simmers', use: { pot: 'penne' },
				rows: [row('Second pan', ['use a large one, fill with water', 'add {salt}', 'bring to the boil', 'add {penne}'], { timer: timer('penne', 'Penne', 10), then: { lines: ['drain'] } })]
			},
			{
				from: ['finish-sauce'], section: 'Finish the sauce', use: { pan: 0 },
				waitFor: { id: 'simmer-sauce', ready: 'The sauce is ready' },
				rows: [row('Large pan', ['stir in', '{milk}', '{salt}', '{pepper}'])]
			},
			{
				from: ['mix-pasta', 'add-mozzarella'], section: 'Fill the dish', use: { dish: 'penne, sauce, cheese', pan: '', pot: '' },
				as: { 'mix-mozzarella-slices': '# sliced mozzarella' },
				rows: [row('Penne', ['mix into the sauce', 'tip into a large baking dish', 'put on top', '{mix-mozzarella-slices}'])]
			},
			{
				from: ['bake-pasta'], section: 'Bake', wait: '20m', use: { oven: 'pasta bake, 200°C', dish: 'in the oven' },
				rows: [row('Pasta bake', ['put in the oven'], { until: 'golden', timer: timer('bake', 'Pasta bake', 20) })]
			},
			{
				from: ['serve'], section: 'Bake', use: { dish: 'pasta bake', oven: '' }, as: { basil: 'a handful of basil leaves' },
				rows: [row('Pasta bake', ['scatter over the top', '{basil}', 'serve'])]
			}
		]
	},

	'roast-lamb-with-potatoes': {
		level: 'standard',
		kit: [
			{ id: 'tin', type: 'tin', name: 'tin' },
			{ id: 'oven', type: 'oven', name: 'oven' },
			{ id: 'bowl', type: 'bowl', name: 'bowl' },
			{ id: 'board', type: 'board', name: 'board' }
		],
		steps: [
			prep('slice-garlic', '{garlic}', 'peel', 'cut into 2mm slices'),
			prep('prep-rosemary', '{rosemary}', 'wash', 'break into 2cm sprigs'),
			prep('cut-potatoes', '{potatoes}', 'peel', 'cut into 4cm chunks'),
			prep('cut-carrots', '{carrots}', 'wash', 'peel', 'cut into 3cm pieces'),
			{ from: ['heat-oven'], section: 'Prepare the lamb', use: { oven: '200°C' }, rows: [row('Oven', ['heat to 200°C'])] },
			{
				from: ['cut-slits'], section: 'Prepare the lamb',
				rows: [row('{leg-of-lamb}', ['cut small slits all over', 'push into the slits', '{mix-sliced-garlic}', '{mix-rosemary-sprigs}'])]
			},
			{
				from: ['season-lamb'], section: 'Prepare the lamb', joined: true, use: { tin: 'lamb' },
				rows: [row('Lamb', ['put in a roasting tin', 'rub on', '{olive-oil}', '{salt}', '{pepper}'])]
			},
			{
				from: ['roast-lamb'], section: 'Roast the lamb', use: { oven: 'lamb, 200°C', tin: 'in the oven' },
				rows: [row('Lamb', ['put in the oven'], { timer: timer('roast', 'Lamb', 40) })]
			},
			{
				from: ['oil-vegetables'], section: 'While the lamb roasts', use: { bowl: 'potatoes, carrots' },
				rows: [row('Bowl', ['put in', '{mix-potato-chunks}', '{mix-carrot-pieces}', '{olive-oil}', 'toss'], { until: 'coated in oil' })],
				as: { 'mix-carrot-pieces': '# carrots, in pieces' }
			},
			{
				from: ['add-vegetables'], section: 'Roast the lamb', wait: '50m', use: { oven: 'lamb, vegetables', tin: 0, bowl: '' },
				waitFor: { id: 'roast-lamb', ready: 'Add the vegetables now', hint: 'the lamb is not cooked yet' },
				rows: [row('Roasting tin', ['add the potatoes and carrots', 'roast'], { timer: timer('vegetables', 'Lamb and vegetables', 50) })]
			},
			{
				from: ['rest-lamb'], section: 'Roast the lamb', use: { board: 'lamb', tin: 'vegetables, juices', oven: '' },
				rows: [row('Lamb', ['move to a board', 'leave to rest'], { timer: timer('rest', 'Lamb', 20) })]
			},
			{
				from: ['move-vegetables'], section: 'While the lamb rests', use: { tin: 'juices' },
				rows: [row('Vegetables', ['move to a dish', 'cover to keep warm'])]
			},
			{
				from: ['stir-flour'], section: 'While the lamb rests', use: { tin: 'juices, flour' },
				rows: [row('Roasting tin', ['put on the hob, medium heat', 'stir {plain-flour} into the juices'])]
			},
			{
				from: ['simmer-gravy', 'season-gravy'], section: 'While the lamb rests', joined: true, use: { tin: 'gravy' },
				rows: [row('Roasting tin', ['add', '{lamb-stock}', '{redcurrant-jelly}', 'stir, then simmer'], { timer: timer('gravy', 'Gravy', 5), then: { lines: ['taste, add salt and pepper if needed'] } })]
			},
			{
				from: ['carve-lamb', 'serve-lamb'], section: 'Serve', use: { board: 0 },
				waitFor: { id: 'rest-lamb', ready: 'The lamb is ready to carve' },
				rows: [row('Lamb', ['cut into 1cm slices', 'serve with the potatoes, carrots and gravy'])]
			}
		]
	},

	'spaghetti-meatballs': {
		level: 'standard',
		kit: [
			{ id: 'bowl', type: 'bowl', name: 'bowl' },
			{ id: 'pan', type: 'pan', name: 'sauce' },
			{ id: 'fry', type: 'pan', name: 'meatballs' },
			{ id: 'pot', type: 'pot', name: 'spaghetti' }
		],
		steps: [
			prep('p-1', 'Stale bread', 'tear into chunks', 'blitz in a food processor, or grate', 'put {#breadcrumbs} in a small bowl'),
			{ ...prep('p-2', '{onion}', 'peel', 'chop finely'), as: { onion: '# onion' } },
			{ ...prep('p-3', '{garlic}', 'peel', 'mince', 'divide in half: meatballs and sauce'), as: { garlic: '# garlic' } },
			{
				from: ['p-4', 'p-5'], section: 'Make the meatballs', use: { bowl: 'meatball mix' },
				as: { breadcrumbs: '# breadcrumbs', garlic: '# minced garlic', egg: '# egg' },
				rows: [row('Large bowl', ['put in', '{pork-mince}', '{beef-mince}', '{breadcrumbs}', '{egg}', '{garlic}', 'salt and pepper', 'mix with your hands'], { until: 'just combined' })]
			},
			{
				from: ['p-6'], section: 'Make the meatballs', joined: true, use: { bowl: '' },
				rows: [row('Meatball mix', ['roll into {=12–14} balls, golf-ball size', 'set aside on a plate'])]
			},
			{
				from: ['p-7', 'p-8'], section: 'Make the sauce', use: { pan: 'onion' },
				as: { 'olive-oil': '# olive oil', onion: '# onion, chopped' },
				rows: [row('Wide pan', ['heat {olive-oil} on medium heat', 'add {onion}', 'cook for 8–10 min, stir now and then'], { until: 'soft and golden', timer: timer('onion', 'Onion', 9) })]
			},
			{
				from: ['p-9'], section: 'Make the sauce', joined: true, use: { pan: 'onion, garlic' }, as: { garlic: '# minced garlic' },
				rows: [row('Wide pan', ['add {garlic}', 'cook'], { until: 'fragrant', timer: timer('garlic', 'Garlic', 1) })]
			},
			{
				from: ['p-10'], section: 'Make the sauce', joined: true, use: { pan: 0 }, as: { 'tomato-paste': '# tomato paste' },
				rows: [row('Wide pan', ['stir in {tomato-paste}', 'cook'], { timer: timer('paste', 'Tomato paste', 2) })]
			},
			{
				from: ['p-11', 'p-12'], section: 'Make the sauce', joined: true, use: { pan: 'tomato sauce' }, as: { 'canned-tomatoes': '# tomatoes' },
				rows: [row('Wide pan', ['add {canned-tomatoes}', 'crush with a spoon', 'season well with salt', 'bring to a simmer', 'turn the heat to low, stir now and then'], { timer: timer('sauce', 'Sauce', 20) })]
			},
			{
				from: ['p-13', 'p-14'], section: 'While the sauce simmers', use: { fry: 'meatballs' }, as: { 'olive-oil': '# olive oil' },
				rows: [row('Frying pan', ['heat {olive-oil} on medium-high heat', 'add the meatballs in one layer, not crowded', 'leave until they come away from the pan', 'brown on all sides, 6–8 min in total'], { timer: timer('brown', 'Meatballs', 7) })]
			},
			{
				from: ['p-15'], section: 'Cook the meatballs', use: { pan: 'sauce, meatballs', fry: '' },
				waitFor: { id: 'p-12', ready: 'Add the meatballs now' },
				rows: [row('Meatballs', ['move into the sauce', 'simmer together for 10–15 min'], { timer: timer('meatballs', 'Meatballs', 10) })]
			},
			{
				from: ['p-16'], section: 'While the meatballs simmer', use: { pot: 'water' },
				rows: [row('Large pot', ['fill with water', 'salt it generously', 'bring to the boil'])]
			},
			{
				from: ['p-17', 'p-18'], section: 'While the meatballs simmer', joined: true, use: { pot: 'spaghetti' }, as: { spaghetti: '# spaghetti' },
				rows: [row('Large pot', ['add {spaghetti}', 'cook for 1 min less than the packet says'], { timer: timer('spaghetti', 'Spaghetti', 8), then: { lines: ['scoop out a mug of the water', 'drain'] } })]
			},
			{
				from: ['p-19'], section: 'Serve', use: { pan: 'sauce, meatballs, pasta', pot: '' },
				waitFor: { id: 'p-15', ready: 'The meatballs are ready' },
				rows: [row('Spaghetti', ['add to the sauce', 'toss, add pasta water a splash at a time'], { until: 'the sauce coats the pasta' })]
			},
			{
				from: ['p-20'], section: 'Serve', use: { pan: 0 }, as: { 'fresh-basil': 'torn basil leaves' },
				rows: [row('Spaghetti', ['top with', '{parmesan}', '{fresh-basil}', 'serve straight away'])]
			}
		]
	},

	'home-style-lamb-curry': {
		level: 'standard',
		kit: [
			{ id: 'blend', type: 'blender', name: 'food processor' },
			{ id: 'pan', type: 'pan', name: 'curry' },
			{ id: 'pot', type: 'pot', name: 'rice' }
		],
		steps: [
			prep(['peel-ginger', 'cut-ginger'], '{ginger}', 'peel', 'cut in half', 'cut one half into matchsticks', 'keep the other half whole'),
			prep('prep-onions', '{onions}', 'peel', 'cut into quarters'),
			prep('peel-garlic', '{garlic}', 'peel'),
			prep('wash-chilli', '{chilli}', 'wash', 'leave whole'),
			prep(['separate-coriander', 'chop-stalks', 'chop-leaves'], '{coriander}', 'wash', 'pull the leaves off the stalks', 'chop the stalks finely', 'chop the leaves roughly'),
			{
				from: ['blitz-puree', 'blitz-again'], section: 'Make the base', use: { blend: 'purée' },
				as: { 'mix-ginger-halves': '½ the ginger, whole', onions: '# onions, in quarters', garlic: '# peeled garlic' },
				rows: [row('Food processor', ['put in', '{mix-ginger-halves}', '{onions}', '{garlic}', '{water}', 'blitz, scrape down the sides, blitz again'], { until: 'completely smooth' })]
			},
			{
				from: ['simmer-puree', 'reduce-puree'], section: 'Make the base', wait: 'wait', use: { pan: 'purée', blend: '' },
				rows: [row('{mix-puree}', ['put in a deep sauté pan', 'cover with a lid and simmer', 'take off the lid, stir now and then'], { until: 'the liquid has gone' })]
			},
			{
				from: ['fry-ginger'], section: 'Make the curry', use: { pan: 'purée, ginger' }, as: { 'mix-ginger-sticks': '½ the ginger, in matchsticks' },
				rows: [row('Sauté pan', ['add', '{rapeseed-oil}', '{mix-ginger-sticks}', 'turn up the heat', 'fry, keep stirring'], { until: 'starting to colour' })]
			},
			{
				from: ['fry-spices'], section: 'Make the curry', joined: true, use: { pan: 'purée, spices' },
				rows: [row('Sauté pan', ['add', '{cinnamon-stick}', '{ground-coriander}', '{ground-cumin}', '{ground-turmeric}', '{fennel-seeds}', 'stir and cook'], { until: 'fragrant', timer: timer('spices', 'Spices', 1) })]
			},
			{
				from: ['fry-lamb'], section: 'Make the curry', joined: true, use: { pan: 'lamb, spices' },
				rows: [row('Sauté pan', ['add', '{lamb}', 'stir-fry'], { until: 'the meat changes colour' })]
			},
			{
				from: ['add-liquids', 'simmer-curry'], section: 'Make the curry', joined: true, wait: '1 hr', use: { pan: 'lamb curry' },
				as: { salt: 'salt', 'black-pepper': 'black pepper', chilli: '# washed chilli', water: '# water' },
				rows: [row('Sauté pan', ['add', '{tomatoes}', '{water}', '{chilli}', 'plenty of {salt} and {black-pepper}', 'cover with the lid and simmer'], { timer: timer('curry', 'Curry', 60) })]
			},
			{
				from: ['add-stalks'], section: 'Make the curry', joined: true, use: { pan: 0 }, as: { 'mix-coriander-stalks': 'coriander stalks' },
				rows: [row('Sauté pan', ['stir in', '{mix-coriander-stalks}', 'cover again'], { until: 'the lamb is tender', timer: timer('lamb', 'Lamb', 30) })]
			},
			{
				from: ['cook-rice'], section: 'While the lamb cooks', use: { pot: 'rice' },
				waitFor: { id: 'add-stalks', left: 20 * 60, title: 'Wait to start the rice', ready: 'Start the rice now', hint: 'the lamb has 20 min left' },
				rows: [row('{basmati-rice}', ['cook following the packet'])]
			},
			{
				from: ['check-curry', 'add-leaves', 'serve-curry', 'serve-chutney'], section: 'Serve', use: { pan: 0, pot: 0 },
				waitFor: { id: 'add-stalks', ready: 'Check the lamb is tender', hint: 'too thick? add a splash of water' },
				as: { 'mix-coriander-leaves': 'coriander leaves' },
				rows: [row('Curry', ['stir in', '{mix-coriander-leaves}', 'serve with the rice', '~{mango-chutney} on the side'])]
			}
		]
	},

	'roast-turkey-with-rosemary-thyme-lemon-butter': {
		level: 'standard',
		kit: [
			{ id: 'bowl', type: 'bowl', name: 'bowl' },
			{ id: 'tin', type: 'tin', name: 'tin' },
			{ id: 'oven', type: 'oven', name: 'oven' },
			{ id: 'board', type: 'board', name: 'board' }
		],
		steps: [
			{ from: ['soften-butter'], section: 'Prep', rows: [row('{butter}', ['take out of the fridge'], { until: 'soft' })] },
			prep(['zest-lemons', 'quarter-lemons'], '{lemons}', 'wash', 'grate off the yellow zest', 'cut into quarters'),
			prep(['prep-thyme', 'prep-rosemary'], '{thyme} {rosemary}', 'wash and dry', 'pull off the leaves', 'chop the leaves finely', 'keep the stalks'),
			prep('quarter-onions', '{onions}', 'peel', 'cut into quarters'),
			prep('cut-carrots', '{carrots}', 'peel', 'cut into 5cm chunks'),
			prep('cut-celery', '{celery}', 'wash and trim', 'cut into 5cm chunks'),
			{ ...prep('halve-garlic', '{garlic}', 'cut in half crossways'), as: { garlic: '# garlic bulb' } },
			{
				from: ['make-butter'], section: 'Prepare the turkey', use: { bowl: 'herb butter' }, as: { butter: '# soft butter' },
				rows: [row('Bowl', ['put in', '{butter}', '{mix-thyme-leaves}', '{mix-rosemary-leaves}', '{mix-lemon-zest}', 'mix'])]
			},
			{
				from: ['trim-turkey'], section: 'Prepare the turkey', essential: true, as: { turkey: '@ turkey' },
				rows: [row('{turkey}', ['cut off the fleshy tail bump', 'keep it in the fridge, for gravy'], { tip: 'Optional: cut off the wingtips and the feather tips on the drumsticks, and keep them too' })]
			},
			{
				from: ['stuff-turkey', 'tie-legs'], section: 'Prepare the turkey', joined: true,
				rows: [row('Turkey', ['put inside', '{mix-lemon-quarters}', '{mix-thyme-stalks}', '{mix-rosemary-stalks}', '{mix-stuffing-onions}'], { tip: 'Optional: tie the legs together with string' })]
			},
			{
				from: ['butter-turkey', 'add-bacon'], section: 'Prepare the turkey', joined: true, use: { bowl: '' },
				as: { salt: 'salt', pepper: 'black pepper' },
				rows: [row('Turkey', ['pat the skin dry with kitchen paper', 'spread {mix-herb-butter} all over', 'add {salt} and {pepper}', 'lay over the breasts and legs', '{bacon}'])]
			},
			{
				from: ['line-tin'], section: 'Fill the tin', use: { tin: 'foil' },
				rows: [row('Roasting tin', ['use a large one', 'lay 2 large sheets of foil across it', 'leave the ends hanging over'])]
			},
			{
				from: ['fill-tin'], section: 'Fill the tin', joined: true, use: { tin: 'turkey, vegetables' }, as: { 'mix-halved-garlic': '# garlic, halved' },
				rows: [row('Roasting tin', ['add', '{mix-tin-onions}', '{mix-carrot-chunks}', '{mix-celery-chunks}', '{mix-halved-garlic}', 'put the turkey on top'])]
			},
			{
				from: ['wrap-turkey', 'add-thermometer'], section: 'Fill the tin', joined: true, use: { tin: 0 },
				rows: [row('Foil', ['fold over to close everything in', 'leave a large air gap at the top'], { tip: 'Optional: first push a non-digital thermometer into the thickest part of the thigh' })]
			},
			{
				from: ['chill-overnight'], section: 'Fill the tin', joined: true, optional: true, use: { tin: 0 },
				rows: [row('Roasting tin', ['keep in the fridge overnight, cook the next day'])]
			},
			{ from: ['heat-oven'], section: 'Roast', use: { oven: '160°C' }, rows: [row('Oven', ['heat to 160°C, Gas 3'])] },
			{
				from: ['roast-turkey', 'baste-turkey', 'raise-heat'], section: 'Roast', wait: '2h45', use: { oven: 'turkey, 160°C', tin: 'in the oven' },
				rows: [row('Turkey', ['put in the oven', 'a few times: open the foil, spoon over the juices, close it'], {
					timer: timer('turkey', 'Turkey', 165, {
						choices: [{ label: '4kg', seconds: 9900 }, { label: '6kg', seconds: 12600 }],
						reminders: [{ every: 45 * 60, text: 'Spoon over the juices' }]
					}),
					then: { lines: ['turn the oven up to 220°C, Gas 7'] }
				})]
			},
			{
				from: ['remove-bacon', 'brown-turkey'], section: 'Roast', wait: '20m', use: { oven: 'turkey, 220°C', tin: 0 },
				rows: [row('Turkey', ['take out of the oven, fold back the foil', 'take off the bacon, save it', 'spoon over the juices', 'back in the oven for 20–30 min'], { until: 'brown and crisp', timer: timer('brown', 'Turkey', 20) })]
			},
			{
				from: ['check-temperature', 'check-juices', 'cook-longer'], section: 'Roast', use: { oven: 0 },
				rows: [row('Turkey', ['check the thickest part of the thigh is 75–80°C', 'the juices run clear', 'no pink meat'], { until: 'if not, roast for longer. Cover with foil if it is brown enough' })]
			},
			{
				from: ['rest-turkey', 'keep-tin', 'carve-turkey'], section: 'Serve', wait: '30m', use: { board: 'turkey', tin: 'vegetables, juices', oven: '' },
				rows: [row('Turkey', ['move to a board', 'cover loosely with foil', 'keep the tin and vegetables, for gravy', 'rest for at least 30 min'], { timer: timer('rest', 'Turkey', 30), then: { lines: ['carve'] } })]
			}
		]
	},

	'microwave-orange-soy-salmon-parcels': {
		level: 'standard',
		kit: [
			{ id: 'bowl', type: 'bowl', name: 'bowl' },
			{ id: 'plate', type: 'dish', name: 'plate' },
			{ id: 'micro', type: 'microwave', name: 'microwave' },
			{ id: 'pot', type: 'pot', name: 'rice' }
		],
		steps: [
			{ from: ['slice-chilli'], section: 'Prep', rows: [row('{chilli}', ['wash', 'slice finely'], { tip: 'Optional: remove the seeds first' })] },
			prep('cut-ginger', '{ginger}', 'peel', 'cut into matchsticks'),
			prep('slice-spring-onions', '{spring-onions}', 'wash', 'trim the ends', 'slice finely'),
			{ ...prep('juice-orange', '{orange}', 'cut in half', 'squeeze the juice into a bowl'), use: { bowl: 'orange juice' } },
			prep('quarter-pak-choi', '{pak-choi}', 'wash', 'trim the tough ends', 'cut into quarters'),
			{ from: ['cook-rice'], section: 'Make the sauce', optional: true, use: { pot: 'rice' }, rows: [row('{sticky-rice}', ['cook following the packet'])] },
			{
				from: ['mix-sauce'], section: 'Make the sauce', use: { bowl: 'sauce' },
				as: { 'mix-ginger': '# ginger matchsticks', 'mix-orange-juice': 'orange juice' },
				rows: [row('Bowl', ['add to the {mix-orange-juice}', '{soy-sauce}', '{honey}', '{mix-sliced-chilli}', '{mix-ginger}', '{mix-spring-onions}', 'mix'])]
			},
			{
				from: ['cut-parchment', 'fill-parchment'], section: 'Make the parcels',
				rows: [row('Parchment', ['cut a large square for each fillet', 'divide between the middles', '{salmon}', '{mix-pak-choi}'])]
			},
			{
				from: ['fold-corners', 'seal-parcels'], section: 'Make the parcels', joined: true, use: { plate: 'parcels', bowl: '' },
				rows: [row('Parchment', ['bring up over the salmon', 'pinch and fold the corners together', 'move the parcels to a plate', 'divide {mix-sauce} between them', 'fold in the ends to seal'])]
			},
			{
				from: ['microwave-parcels', 'pour-sauce'], section: 'Cook', wait: '4m', use: { micro: 'parcels', plate: 0 },
				rows: [row('Parcels', ['put the plate in the microwave', 'cook on high for 4–5 min'], { until: 'the salmon is tender', timer: timer('salmon', 'Salmon', 4), then: { lines: ['open the parcels', 'pour the sauce over the salmon'] } })]
			},
			{ from: ['serve-rice'], section: 'Cook', optional: true, use: { plate: 0, micro: '', pot: 0 }, rows: [row('Parcels', ['serve with the sticky rice'])] }
		]
	}
};
