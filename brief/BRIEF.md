# Herobinder v1.38: the seven-question builder

Keith has approved the drawings in this folder: build the builder exactly as drawn. This branch (`builder-brief`) only holds the brief. Never merge it. Work on `claude/builder`, which already has a painting for every class (`img/<class>.webp`, 560x700, listed in `sw.js`, credited in the README).

`build2.py` made the drawings (with `gen.py`). Reuse its CSS, its twelve class icons (`CI`) and its one-line texts for classes, races, backgrounds and fighting styles.

## What to build
| # | Question | Notes |
|---|---|---|
| 1 | What kind of hero do you want? | Groups "Good for a First Hero" (Fighter suggested, Barbarian, Rogue) and "More to Learn" (the other nine). "Start Higher" opens level, hit points, levelling, subclass, multiclass. A subclass due at level 1 (Cleric, Sorcerer, Warlock) must show here without opening that. |
| 2 | What people are you from? | Human suggested. Follow-ups (which kind, extra language, half-elf points, variant human feat) sit inside the chosen row. |
| 3 | What did you do before this? | Blue line = the two skills. Follow-ups inside the chosen row. |
| 4 | What is your Fighter good at? | The number shown includes the race bonus. Knobs and typing both work. "Roll for These Instead", "Start Over". |
| 5 | What has your Fighter trained in? / What magic does your Wizard know? | Class picks (fighting style and so on), skills, spells, feats and improvements, all on this page. |
| 6 | What will your Fighter carry? | One choice per pair; "Shop with Gold Instead". |
| 7 | What is your Fighter called? | Name, "Suggest a Name" (new), "Add a Photo", "Choose a Painting" (the twelve class paintings), then the optional folds. |
| - | Brannoc is ready to play | The seven answers with "Change". |

- Phone: a page hung from three rings; "Question N of 7" opens the list of answers; leather bar with Back and "Looks Good, Next". From 1000 px: the open binder, "Your Hero So Far" on the left, the question on the right.
- A sensible answer is always picked, so a new Player can press Next as far as the name. Questions not reached yet say "Not yet".
- After changing class, race or background, picks that no longer fit get new suggestions, after the existing "these will be cleared" question.
- Home may then say: "Seven questions. We suggest a good answer to each one."

## Must keep working
Levels above 1, multiclass, homebrew, table rules (including limited score methods, point budget, gold only), feats, XP or milestone, rolled hit points, full descriptions, manual overrides, Quick mode, links from the sheet and the level-up window to `build/<id>/spells`, `/skills`, `/feats` and the other old step names.

**Never fill in or change a hero that already exists just because its builder page was opened.** Suggestions are only for a new hero's unvisited questions, or straight after the Player changes class, race or background. No change to the saved hero format, `supabase/schema.sql` or `boot.js`. If you think you need one, stop and say so.

## Also in this batch
- Dark mode: the builder's dark-blue option cards become dark paper like the rest.
- Buttons on the rules, homebrew and profiles pages: capitals on main words.
- The blurred "Add photo" label on the phone sheet (`.cf-porthint`).

## What I found in the code (line numbers of main `2e68394`)
- `app.js`: builder shell `nw` 35044, summary `tw` 34780, steps `xm` 34988, issues `Dm` 29625, choices `Cm` 26002 and `fc` 28067, option card `zs` 25941, full descriptions `useCfFull` about 47060, loss question `pc` 28116, change patches `Sj`/`kj`/`Nj` about 30430-30560, ready-made heroes `xj` 29870. `useWide()` 44532 gives the 1000 px switch; `.cf-binder`, `.cf-page`, `.cf-spine` in `app.css` are the binder.
- `Cm`, `hv` and `bv` are also used by the level-up window: check it after any restyle.
- `Dm` still sorts issues by the old steps. One function from old step to new question keeps every existing link and to-do working.
- "Steps already left" is kept in `cfp.left.<id>`. With nothing stored, a hero with a class counts as fully visited, so a new hero needs an empty list stored before its first suggestion is saved.
- The standard array costs exactly 27 points. So with the normal budget a "standard" hero can become "pointbuy" at the first edit, and both can share one screen. Rolled scores can swap instead.
- `u0` (22671) lists good first spells per class, but not enough for every class at level 1. Fill the rest from the class list and respect the school limits.

These are suggestions. If you see a simpler way to the same result, take it.

## Look and words
Real materials lit from the top left, not flat cards; nothing cartoonish. Buttons and headings capitalise main words; questions and descriptions are sentences. Class names and "Player" capitalised, key terms bold, US spelling. Text contrast at least AA in light and dark.

## Done means
1. Version "Herobinder v1.38", CHANGELOG, README where it describes the builder.
2. Tests updated for the new flow, plus new ones: every class can go from "new hero" to a hero with no errors by only pressing Next and typing a name; opening the builder leaves an existing hero byte for byte the same; levels above 1, multiclass, homebrew and the limited table rules.
3. One full test run. The online suites need their local database, otherwise they skip silently: run them, and report skipped tests as skipped.
4. Checked with your own eyes at 390 and 1280 px, light and dark, against the drawings.
5. Pushed to `claude/builder`. **No pull request and no merge**: the coordinator reviews the code first.
6. Finish with "For the coordinator:" in your own session: the commit, what differs from the drawings and why, test numbers including skips, and anything you are unsure of.

There are no users yet: no work for old versions, and prefer simple code over clever code. Remove what the new builder makes unused. The repository is public: no secrets, personal details or security weaknesses.
