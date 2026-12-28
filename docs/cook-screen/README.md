# Cook screen: how a step is written and shown

Agreed on 28 December 2026. `mockup-seven-recipes.html` shows it on seven recipes: open it in a browser.

Goal: the cook understands the next action as fast as possible. Look: "robot cooking". Clean, technical, square corners, few words.

## Rules
1. **Two columns, always.** The left says what the lines on the right have in common: an ingredient ("2 onions"), an action ("Add") or a goal ("Simmer").
2. **As few labels as possible.** A new label needs a new ingredient or a new action. A follow-on ("cook gently", "keep stirring") goes on the right, under the ingredients.
3. **Never split a phrase** on its first word ("Bring / to the boil"). Give it a goal instead.
4. **One step** lasts while the cook stays on the same pan or ingredient. A new step starts when they move, have to wait, or it no longer fits the screen.
5. **When a timer ends**, what to do next stays in the same step, under the timer.
6. **Coming back to an earlier timer** is a full-width band with that timer live, not a step. It is the only thing that crosses the columns. It turns yellow and says what to do or check.
7. **Time ranges** are written in the line ("cook for 8-10 min"). The button alone hides them.
8. **Yellow** means a new ingredient to pick up, or something needing attention now. **Blue** means something already prepared in an earlier step: "4 cloves crushed garlic", "chopped onion", "herb butter". This holds in both columns. The mock-up shows everything in yellow, which is a mistake. In the data, a prepared ingredient is a `StepRef` with `mix` or `of`. A black line marks how you know it is done; a grey line marks a tip.
9. Simple technical English. Say things once.

## Timers
Every timer must be startable in one tap, readable from any step, and possible to stop, extend and clear.

The format is `StepRow` and `StepTimer` in `src/lib/recipes.ts`.
