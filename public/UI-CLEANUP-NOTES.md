# KibbleGuard customer UI: cleanup notes (Nov 2026)

## What changed
- **Design system** at the end of `style.css`: colour tokens, one radius scale (16 / 10 / 6 px), readable minimum text sizes (rem), sentence case instead of ALL CAPS, focus rings, reduced-motion handling, and a dark theme that is readable.
- **Markup cleanup on all 22 pages:**
  - Removed highlighter marks, eyebrow pills, blurred blobs, the ticker, floating fake badges, the grid-paper background, and filler sidebar boxes.
  - Rewrote titles and labels in plain language (for example "Scan a label", "Scan history", "My pets").
  - Made the scan action the main feature on both home pages.
  - Linked form labels to their fields and added autofill hints (`autocomplete`).
  - Replaced hard-coded sample data with "Loading…" placeholders, which the scripts then fill in.
- **Images** recompressed with the same filenames (29 MB down to 2.6 MB).
- Removed stray `[cite: 8, 11]` text from the mobile emergency modal.

## Colour system (60 / 30 / 10)
- **60% cream** (`#fbf9f6`): page background.
- **30% forest green** (`#45671d`, dark `#182811`): sidebar, headings, normal buttons and links.
- **10% butter yellow** (`#F2C14E`, dark text `#182811`): reserved for "start a scan" inside the app. That covers the "New scan" header buttons, "Start a scan" on the dashboard, the scan card on the mobile home, and the scan button in the mobile nav.
- **Marketing pages stay all-green:** landing, public wiki and sign-in.
- **Don't put yellow on badges or labels.** Status colours keep their meaning: green = safe, amber = caution, red = toxic, purple = allergy.
- The accent rules are in the "ACCENT" section at the end of `style.css`.

## Pagination (`pagination.js`)
- **Adding it to a list:** put `data-paginate="N"` on the list container (optionally with `data-paginate-label="scans"`), and include `<script src="pagination.js"></script>` after the page's other scripts.
- **Where it's on now:**

  | List | Desktop | Mobile |
  |---|---|---|
  | Scan history | 10 per page | 8 per page |
  | Ingredient wiki and public wiki | 9 per page | 8 per page |
  | Notifications | 10 per page | 8 per page |
  | My pets | 6 per page | 5 per page |
  | Your reports (Settings) | 5 per page | 5 per page |

- **How it works:** it never edits the list's data. It only hides off-page items with the `.kg-page-hidden` class, and every item still prints.
- **Filters and search:** these still work. The pager counts only the matching items, and a new filter starts again at page 1.
- **Scan results aren't paginated.** They are grouped instead (see below), so a toxic ingredient can never end up on page 2.
- **Dashboard lists are short** (3 recent scans and the pet cards), so they don't need paging.

## Scan results: grouped ingredient list (`results-groups.js`)
Used on `results.html` and `mobile-results.html`. The script rearranges the cards that `results.js` draws into these parts, in order:
1. **Shortcut chips:** counts like "1 Toxic · 2 Caution · 15 Safe". Tapping a chip jumps to that group.
2. **Needs attention:** allergy, toxic and caution ingredients, always open, shown as full cards.
3. **Not rated:** shown as slim rows.
4. **Safe ingredients:** slim rows, collapsed behind "Show" when there are more than 3. On wide screens they sit in two columns.

Other notes:
- Tapping any row still opens the existing detail drawer.
- Printing shows every group expanded.
- The old count row (`#tokenCountsRow`) and the cycling filter button (`#filterFindingsBtn`) are hidden by CSS while the grouped view is active. They still exist, so `results.js` is unaffected.
- Each card's group comes from its `data-hazard` attribute and its left-border colour class, which `results.js` sets. If those colours change in `results.js`, update `levelOf()` in `results-groups.js` to match.

## Organisation pass
- **Dashboard:** one scan action. The "Pets" stat tile is hidden, not deleted, because `app.js` expects three tiles. The pet cards show that information.
- **Desktop sidebar:**
  - "Home" replaces "Overview".
  - Notifications and Settings sit below a divider.
  - Pet corner moved to the bottom, above the profile badge.
- **Phone headers:** the page's own action (if any), then the bell, then the profile button. Settings and Sign out live on the profile page. The home page's sign-out button is hidden because `app.js` binds to it.
- **Scan page:** "Which pet is this for?" comes before the photo on desktop and phone.
- **Phone scan page after a scan:** nothing reorders and nothing scrolls by itself (`ui-enhance.js`).
  - The camera box shrinks to a slim "Label photo" row with a thumbnail.
  - The score card shows a "Label" thumbnail.
  - Either thumbnail opens the label full-screen with pinch-to-zoom, so users can compare the label with the ingredient list without scrolling back.
  - Camera or Upload brings the full camera box back.
  - "Dispute this result" sits below the ingredient list.
- **My pets (desktop):** secondary facts (sex, birth date, vaccines, deworming) sit behind "More details" (`ui-enhance.js`).
- **Wiki:** the counts are one summary line, the filters are one row, the duplicate category is hidden, and scores read "Risk N/100".
- **Profile:** in view mode the disabled fields are styled as a read-only summary, with empty fields showing "Not set". Edit mode is unchanged.

## Wording inside the scripts
79 display strings in the `.js` files and inline scripts were reworded, for example "Drill down" to "Details", "tokens parsed" to "ingredients" and "CANINE" to "Dog". A parser check (`jstext_check.js`) confirmed the edits change wording only, and that none of the changed strings is used in a comparison, regex, selector or lookup.

The one logic change is in `app.js`: the sidebar location line no longer shows "No Pets • 2 Pets", and no longer shows a made-up "Las Piñas City" when no city is set.

## Fixed: desktop pet edit
The edit (pencil) button on a pet used to open a blank "Register" form, and saving it created a duplicate pet. This happened because `pets.js` compared the API's numeric `p.id` with the button's text `data-id`, so the two never matched. Both lookups (edit at line 226, delete confirmation at line 480) now compare `String(p.id) === String(...)`. Edit now fills in the pet's details and saves with the same id, so the pet is updated instead of duplicated. The delete prompt now names the pet. The request payload and endpoints are unchanged. This bug was also in the original.

## What did not change (backend contract)
- Script logic is unchanged apart from the sidebar location fix and the pet id lookup fix described above. All API calls, endpoints, storage keys and lookups are the same. Only display wording changed.
- Every element id, class, `data-*` attribute and form `name` that a script reads is still present on the same page.
- `<script src>` order is the same on every page. The only additions are `pagination.js`, `results-groups.js` and `ui-enhance.js`, loaded after the existing scripts. The API endpoints and localStorage keys are unchanged.

## Hooks that depend on text or structure (keep these when editing)
`app.js` finds some elements by their **text** or **position**, not by id:
- **Dashboards** (`index.html`, `mobile-index.html`):
  - It looks for a `<span>` whose text is exactly "Evaluated scans" (any case). Its `.tactile-card` must sit in a parent whose children are, in order: pets tile, scans tile, caution tile.
  - Each tile's value is the tile's first `<strong>` on desktop or `<h3>` on mobile. The element right after the value is the sub-line, and `.border-t > span` is the status line.
  - It looks for an `<h3>` containing "Household companions". Its closest `.space-y-3` must contain a `.grid`.
  - It looks for an `<h3>` whose text is exactly "Recent scans" or "Recent Inspections". Its `.tactile-card` must contain the list: `.space-y-3` on desktop, `.space-y-2` on mobile.
- **`mobile-history.html`:**
  - The scan list is the first `main .space-y-2.5`.
  - The four stats are `main .grid.grid-cols-2 strong`.
  - The script writes "N AUDITED" into a `header span` that contains "AUDITED". That span is now hidden.
- **`history.html`:** each stat number's parent must contain the `.h-full` progress bar.
- **`auth.html` inline script:** it writes into `#chipEmoji`, `#chipTitle` and `#chipSubtitle`, so the old floating chip is kept but hidden.

Renaming any of these needs a matching change in `app.js`.

## Text still written by scripts (left as is)
Some ALL CAPS and jargon comes from the scripts themselves, for example "CRITICAL LETHAL", "Read Clinical Dossier", "Active Clinical Sensitivities & Watches", "tokens parsed", "VERIFIED OWNER" and "Toxicity Risk: 02 / 100". The CSS shows them in sentence case where it can. Changing the words themselves needs a JS edit.

## New feature 1: home-cooked meal check
The scan page is now "Check food", with two tabs: **Pet food label** (the existing scan, unchanged) and **Home-cooked meal**. The sidebar item and the phone Scan button's screen-reader label were renamed from "Scan a label" to "Check food".

How it works:
- The owner picks a pet, adds ingredients (typed, from suggestions, or quick-add buttons) and answers five cooking questions: bones; onion/garlic/leeks/chives in the cooking; seasoning; oil, butter, lard or fatty skin; meat and eggs fully cooked.
- Each ingredient is rated with the pet's species row from `GET /api/wiki-ingredients`: toxic or highly toxic → Toxic, caution → Caution, safe → Safe, anything else → Caution.
- The pet's allergies from `GET /api/pets` are flagged as Allergy.
- Anything not in the database, or not rated for that species, shows as Unknown ("ask your vet"), never Safe.
- When a typed name only partly matches (e.g. "Grilled pork" → "Pork"), the riskiest match is used and the card says what it was compared with. Names and `aliases` are both used for matching.
- An unanswered cooking question is flagged "Not sure", never treated as "No".
- "Make it safer" tips use the database's `alternatives_guidance` where it exists.
- On the phone, the inputs fold into one "Mochi · 6 ingredients · Edit" row after checking. The verdict appears where the Check button was, so the page doesn't jump.
- `?mode=meal` (optionally with `&pet=<id or name>`) opens the page straight on this tab.

Backend:
- **It reads only and saves nothing.** It uses only the two GET endpoints above, both of which already exist, and makes no changes to results.js.
- **Save to history is left out for now.** It would need a new `type` column on the history table, or a new table.
- **Tip for the database:** add everyday foods (rice, egg, squash, malunggay and so on) with aliases, including Filipino names (e.g. Kalabasa, Kanin). The more of these the database has, the fewer "Unknown" results owners see.

Files:
- New: `meal-check.js` (appended after the other scripts on results.html and mobile-results.html).
- Changed: the "HOME-COOKED MEAL CHECK" section in style.css, and markup on both scan pages.
- New ids: mealCheck, mealModeLabelTab, mealModeMealTab, mealInputs, mealPetList, mealPetNote, mealIngredientInput, mealAddBtn, mealSuggest, mealChips, mealQuickAdd, mealCheckBtn, mealCheckBtnText, mealHint, mealResult, mealSummary, mealSummaryIco, mealSummaryTitle, mealSummaryText, mealEditBtn.
- New radio names: meal_bones, meal_allium, meal_seasoned, meal_fat, meal_cooked.

## New feature 2: daily portion calculator
A third tab on the Check food page: **Daily portion** ("Portion" on phones; the phone tabs now read Label / Home-cooked / Portion).

How it works:
- The owner picks a pet. The weight fills in from the profile and can be changed here, but changes aren't saved to the profile.
- The owner answers body shape (thin / ideal / overweight), spayed/neutered and activity (low / normal / high), and can tick "pregnant, nursing or has a health condition".
- For the food, the owner enters the label calories as kcal/kg, kcal/g, kcal/cup or kcal per can/pouch, and picks meals a day.
- The result updates live as anything changes; there's no button.
- It shows calories a day, the amount of food a day and per meal, a treat limit (10%), and a "How we worked this out" breakdown.

Formula and multipliers (2021 AAHA Nutrition and Weight Management Guidelines, Box 1). They're kept in `FACTORS` at the top of portion-calc.js, so a vet can check or change them in one place.
- **Resting energy** = 70 × weight_kg^0.75. **Daily energy** = resting energy × factor.
- **Cat:** spayed/neutered 1.2–1.4; intact 1.4–1.6; low activity 1.0; high activity uses the normal range (no separate cat factor); overweight 0.8 × resting energy at the target weight.
- **Dog:** spayed/neutered 1.4–1.6; intact 1.6–1.8; low activity 1.0–1.2; high activity (light work) 1.6–2.0; overweight 1.0 × resting energy at the target weight.
- Treats are 10% of the lower daily figure.

Safety rules agreed with the owner:
- **No number, "ask your vet" instead:**
  - puppies and kittens (life stage "Puppy/Kitten", or a birthdate under 12 months);
  - pets marked pregnant, nursing or with a health condition.
- **Overweight** needs the target weight from the vet. There's no number without it, and the target must be lower than the current weight.
- **Thin** shows a red warning ("may be underweight, see your vet before feeding more") plus the normal amount for the current weight as a baseline only.
- **Unusual entries** are flagged:
  - weights outside 0.5–15 kg for cats or 0.5–100 kg for dogs ask the owner to double-check;
  - label calories that look wrong for the chosen unit get a warning.
- **Seniors** get a note to check portions with the vet.

Backend:
- **It reads only and saves nothing.** It uses only `GET /api/pets?user_id=` (weight, species, life_stage, birthdate).
- **Possible later improvement:** add `neutered` (and maybe `health_conditions`) columns to the pets table, so owners don't answer them every time.

Files:
- New: `portion-calc.js` (appended after meal-check.js on results.html and mobile-results.html).
- Changed:
  - the "DAILY PORTION CALCULATOR" section in style.css;
  - the tab switch in meal-check.js, which now handles three tabs and sends a `kg:checkfood-mode` event;
  - markup on both scan pages.
- `?mode=portion[&pet=<id or name>]` opens the tab directly.
- New ids: portionModeTab, portionCalc, portionPetList, portionPetNote, portionWeight, portionTargetRow, portionTarget, portionHealth, portionKcal, portionUnit, portionResult, portionHealthKind (optional).
- New radio names: portion_shape, portion_fixed, portion_activity, portion_meals.

## Accessibility and modern-web pass (Google modern-web-guidance + axe)
Checked with Google's modern-web-guidance (the legacy-pattern scan plus the tabs, forms, motion, dark-mode and performance guides) and the axe accessibility checker, on 12 pages for both desktop and phone.

Results:
- **axe:** serious/critical issues went from 7 types (about 100 elements) to **0**. One moderate item remains: heading levels skip in cards built by the original scripts. app.js finds some headings by tag and text, so they're left alone.
- **Google legacy scan:** 45 → 39 findings. The rest are:
  - CDN integrity (22): part of the next step, the Tailwind build;
  - patterns inside the original scripts (hands-off);
  - one false positive: the sign-up password field, whose hint now changes at runtime.

What changed. No original script was edited.
- **Phone Check food:**
  - the Scan button's label now includes the visible word ("Scan and check food");
  - the tabs stay on one row and are at least 44px tall;
  - Yes/No buttons and chip ✕ buttons have bigger tap areas.
- **Contrast:**
  - muted grey text #788673 → #5c6857 (3.9:1 → 5.9:1);
  - "Feed a treat" button #4caf50 → #2e7d32;
  - avatar initials, orange "Dog" badges, a purple pet line and the demo risk score are darker;
  - the unselected pet on the scan page fades less.
- **High-contrast (forced colours) mode:** the selected tab, Yes/No answers and the selected pet get an outline, since backgrounds disappear in that mode.
- **Dark mode:** `color-scheme: dark`, so built-in controls (dropdowns, checkboxes, scrollbars) turn dark too.
- **Reduced motion:** chevron rotations only animate when the device allows motion.
- **Forms:**
  - the ingredient search has autocorrect off;
  - the portion fields get `enterkeyhint`, `aria-describedby` (label tip) and `aria-invalid` when flagged;
  - screen readers hear one short result summary after a field is finished, not on every keystroke.
- **Portion calculator:** a `medical_conditions` value on the pet profile pre-ticks "has a health condition" (→ ask your vet). The owner can untick it.
- **Bell button:** its accessible name is now "Notifications" plus the visible count.
- **Landmarks and headings:** the sidebar is labelled "Main menu" and the ingredient drawer "Ingredient details"; the phone sign-in heading is now an `<h1>`; the sign-in side panel is a named region.
- **Scrollbars:** the standard `scrollbar-width`/`scrollbar-color` properties are added; the `-webkit-` rules stay as a fallback.
- **JS tidy-ups in my add-ons:** `replaceChildren()` and `toSorted()`.
- **New add-on `a11y-fixes.js`** (loaded last on mobile-pets, mobile-index, auth and mobile-auth):
  - names the icon-only Edit/Delete pet buttons ("Edit Mochi");
  - makes the shared password box say `new-password` on "Create account" and `current-password` on "Log in";
  - puts the avatar's initials in its label.
- **Tap targets:** the Edit/Delete pet buttons are now 40px or larger, the delete icon is a darker red, and the show-password button is larger.
