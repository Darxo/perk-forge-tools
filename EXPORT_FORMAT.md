# Introduction

This export contains every perk of Battle Brothers, as it exists in a specific mod setup, together with every nested tooltip those perks link to.
It is the data source for a **Perk Tier List Maker**: a website where users rank perks into tiers.

The primary target is the mod **Hardened**.
- **Battle Brothers** (Vanilla) is the base game.
- **Reforged** is an overhaul mod for Battle Brothers. It adds and reworks many perks.
- **Hardened** is a submod of Reforged. It adds and reworks further perks, and rewrites most perk descriptions.

The final perk descriptions only exist inside a running game, after all mods have applied their changes. Reading them from the mod source code is not possible. The export therefore runs inside the game and writes the finished texts out.

The export also works with Vanilla or Legends. Then perk groups and nested tooltips are absent (see [Optional Parts](#optional-parts)).

# Goal of the Website

- Show all perks with **Name**, **Icon** and **Description**
- Let the user sort perks into tiers
- Support **nested tooltips** like the game does:
	- A perk description contains links (e.g. "[Reach]", "[Stunned]", "[Adrenaline]")
	- Hovering a link opens a tooltip with a **Name** and a **Description**
	- That tooltip can contain further links, to any depth
	- Nested tooltips have no main icon. Their content lines can have small icons, like in the game

# Overview

Numbers from the export of Hardened 1.27.0:
- 191 perks
- 49 perk groups
- 188 nested tooltips
- 261 images

# How the Data is Produced

1. The mod `mod_perk_export` runs inside a started campaign (keybind `Ctrl+Shift+P` on the world map)
2. It reads every perk definition (`::Const.Perks.LookupMap`) and, with Dynamic Perks, every perk group and perk group category
3. It finds every nested tooltip link in the descriptions and queries that tooltip the same way the game does on hover. It repeats this for links in those tooltips, until no new links appear
4. It writes everything as JSON records into the game's `log.html`
5. `tools/build_data.py` reassembles the records, writes `perks.json`, stores every referenced image from the game's data archives in the shared image pool, and registers the result as a **dataset** in the website's `datasets.json`

The website consumes only the output of step 5.

Usage:

```
python tools/build_data.py --data "<game>/data" --site "<website>/data"
```

Within one build, an image present in several archives is taken like the game does: the archive loaded last (by name) wins.

| Argument | Content |
|---|---|
| `--data` | The game's `data` folder. Required |
| `--site` | The website's data folder, holding `datasets.json`, the image pool `gfx/` and one folder per dataset. Required |
| `--log` | The game's `log.html`. Default: `Documents/Battle Brothers/log.html` |
| `--family` | Dataset family. Default: detected from the mod list (see [Datasets](#datasets)) |
| `--version` | Dataset version. Default: version of the family's main mod; the game version for Vanilla |
| `--label` | Display name. Default: `<Family> <version>`, e.g. `Hardened 1.27.0` |

# Files

```
data/							The website's data folder (--site)
	datasets.json				Index of all datasets
	gfx/						Shared image pool of all datasets, one file per distinct image content
		3f/3f2a9c61d0e4b7a5.png
		a1/a17be0c2f5d39e48.png
		...
	hardened-1.27.0/			One folder per dataset
		perks.json				All data of this dataset, UTF-8
	reforged-0.9.3/
		perks.json
```

## Images

Images live in a shared, **content-addressed pool**: each file is named after the hash of its bytes, so every distinct image is stored once, whatever its in-game path and however many datasets use it.
Two datasets with different images under the same in-game path (e.g. a mod that changes a vanilla icon) simply get two pool files.

- The data refers to images by their **in-game path**, relative to `gfx/` (e.g. `ui/perks/perk_37.png`)
	- Exception: `[img]` tags inside texts contain the `gfx/` prefix (see [Text Markup](#text-markup))
	- Exception: the `image` field of `image` entries is relative to `gfx/ui/items/`, and these files are not exported (see [Known Issues](#known-issues))
- The `images` table of `perks.json` maps each in-game path to its pool file, relative to `data/gfx/`: `"ui/perks/perk_37.png": "3f/3f2a9c61d0e4b7a5.png"` is the file `data/gfx/3f/3f2a9c61d0e4b7a5.png`
	- A path missing from `images` has no image (not found in the game's archives): show none
- Pool file name: the first 16 hex characters of the SHA-256 of the file's bytes, in a folder named after its first 2 characters, with the original extension. All images are PNG
- Every build deletes pool files that no dataset listed in `datasets.json` references. To remove a dataset: delete its folder and its `datasets.json` entry; the next build cleans up its images

# Format Version

One integer versions the whole format: the log records (mod → `build_data.py`) and `perks.json` / `datasets.json` (`build_data.py` → website).
Current version: **1**.

- The mod writes it into its meta record (`::PerkExport.FormatVersion`); `build_data.py` refuses exports with another version (`FORMAT_VERSION`)
- `perks.json` and each `datasets.json` entry record it, so the website knows a dataset's format before loading it
- Published datasets stay online and cannot be re-exported once a mod version is gone. The website must therefore read **every** format version that has been published
- On every format change:
	1. Bump `FormatVersion` in the mod and `FORMAT_VERSION` in `build_data.py` together
	2. Document the change here, with a note in [Format History](#format-history)
	3. Teach the website to read the new version without dropping the old ones

## Format History

| Version | Changes |
|---|---|
| 1 | First versioned format: `formatVersion`, `gameVersion`, `dataset`, `mods` as a full list, `datasets.json`. Amended before the first publication: perk group `description` and `entries`, tooltip `perkGroupId`, shared image pool with the `images` table, `perkGroupCategories` |

Until the first dataset is published, format 1 may still be amended in place (no published data to stay compatible with). From the first publication on, every change bumps the version.

# Datasets

Each run of `build_data.py` produces one dataset: one export of one mod setup.
Datasets belong to a **family** (the main mod setup) and have a **version**.

Family detection: the first of these mods that is installed decides; its version becomes the dataset version.

| Mod ID | Family | Label |
|---|---|---|
| `mod_hardened` | `hardened` | Hardened |
| `mod_reforged` | `reforged` | Reforged |
| `mod_legends` | `legends` | Legends |
| none of these | `vanilla` | Vanilla (version: the game version, `gameVersion`) |

- Dataset ID: `<family>-<version>`, lowercase, characters other than `a-z 0-9 . _ -` replaced by `-`
- Building a dataset whose ID exists replaces it completely

**Published datasets are permanent and keep their perk list.** Tier list share links refer to perks by their position in a dataset's `perks` array (sorted by name, then ID), and links live forever (Discord, forums).
- A published dataset is never deleted
- It may be rebuilt (e.g. to fix an export bug) only if its set of perk IDs and their names stay the same. Text changes are fine
- A different perk list (other mods, a new mod version) is a new dataset with its own ID
- The website checks this: a share link carries a checksum of the dataset's perk ID list and warns if it no longer matches

## datasets.json

```json
{
	"defaultFamily": "hardened",
	"families": [
		{ "id": "hardened", "label": "Hardened" },
		{ "id": "reforged", "label": "Reforged" }
	],
	"datasets": [
		{ "id": "hardened-1.28.0", "family": "hardened", "version": "1.28.0", "label": "Hardened 1.28.0", "generated": "2027-01-10T12:00:00+00:00", "formatVersion": 1 },
		{ "id": "hardened-1.27.0", "family": "hardened", "version": "1.27.0", "label": "Hardened 1.27.0", "generated": "2026-12-16T19:34:31+00:00", "formatVersion": 1 },
		{ "id": "reforged-0.9.3", "family": "reforged", "version": "0.9.3", "label": "Reforged 0.9.3", "generated": "2026-12-16T20:10:00+00:00", "formatVersion": 1 }
	]
}
```

| Field | Type | Content |
|---|---|---|
| `defaultFamily` | string | Family shown by default: the first family with a dataset, in the order Hardened, Reforged, Legends, Vanilla, others |
| `families` | array | Families that have at least one dataset, in that order. `id`, `label` |
| `datasets` | array | All datasets, grouped by family in that order, newest version first within a family (semantic version order; a pre-release sorts below its release) |

Dataset fields: `id` (folder name), `family`, `version`, `label`, `generated` and `formatVersion` (as in `perks.json`).
The newest dataset of a family is that family's default.

# perks.json

Top level:

```json
{
	"formatVersion": 1,
	"generated": "2026-12-16T19:34:31+00:00",
	"gameVersion": "1.5.1.7",
	"dataset": { "id": "hardened-1.27.0", "family": "hardened", "version": "1.27.0", "label": "Hardened 1.27.0" },
	"mods": [
		{ "id": "mod_hardened", "name": "Hardened", "version": "1.27.0" },
		{ "id": "mod_msu", "name": "Modding Standards & Utilities (MSU)", "version": "1.9.0" },
		{ "id": "mod_reforged", "name": "Reforged", "version": "0.9.3" }
	],
	"images": {
		"ui/perks/perk_37.png": "3f/3f2a9c61d0e4b7a5.png",
		...
	},
	"perks": [ ... ],
	"perkGroups": [ ... ],
	"perkGroupCategories": [ ... ],
	"tooltips": { ... }
}
```

| Field | Type | Content |
|---|---|---|
| `formatVersion` | integer | Version of this format, see [Format Version](#format-version) |
| `generated` | string | ISO 8601 UTC time of the build script run |
| `gameVersion` | string | Battle Brothers version, as the game reports it (`::GameInfo.getVersionNumber()`, e.g. `1.5.1.7`) |
| `dataset` | object | This dataset's `id`, `family`, `version`, `label` (as in `datasets.json`) |
| `mods` | array | Every mod registered with Modern Hooks during the export, sorted by name (case-insensitive). See [Mod](#mod) |
| `images` | object | In-game image path -> file in the image pool, sorted by path. See [Images](#images) |
| `perks` | array | All perks, sorted by name, then ID |
| `perkGroups` | array | All perk groups, sorted by name, then ID. Empty without Dynamic Perks |
| `perkGroupCategories` | array | All perk group categories, sorted by `order`, then ID. See [Perk Group Category](#perk-group-category). Empty without Dynamic Perks |
| `tooltips` | object | Tooltip key -> tooltip, sorted by key. Empty without Nested Tooltips |

The file is written with a fixed key order inside every object and LF line endings, so a rebuild with unchanged data changes only `generated`.

## Mod

| Field | Type | Content |
|---|---|---|
| `id` | string | Mod ID as registered with Modern Hooks (e.g. `mod_reforged`) |
| `name` | string | Display name |
| `version` | string | Version string. Usually semantic (e.g. `1.0.0-beta.2`); old-style mods may have a plain number (e.g. `19.1`) |

- Includes mods registered the old way (`::mods_registerMod`), because Modern Hooks takes those over
- Mods that never register (pure file replacements) cannot be detected and are missing
- Includes Perk Export itself (`mod_perk_export`) and Modern Hooks (`mod_modern_hooks`)
- Includes entries that Modern Hooks registers on its own:
	- `vanilla`: the base game. Its version is reshaped to fit semantic versioning (`1.5.1.7` becomes `1.5.1-7`); use `gameVersion` for display
	- One entry per owned DLC, e.g. `dlc_warriors_of_the_north`, always version `1.0.0`

## Perk

```json
{
	"id": "perk.adrenaline",
	"name": "Adrenaline",
	"icon": "ui/perks/perk_37.png",
	"description": "Feel the adrenaline rushing through your veins!\n\n[color=#000ec1][u]Active:[/u][/color]\n• Unlock [tooltip=mod_msu.Skill+adrenaline_skill]Adrenaline[/tooltip]",
	"perkGroups": ["pg.rf_unstoppable"],
	"script": "scripts/skills/perks/perk_adrenalin"
}
```

| Field | Type | Content |
|---|---|---|
| `id` | string | Unique perk ID. Stable across exports and game versions; use it as the key for saved tier lists |
| `name` | string | Display name |
| `icon` | string | Image path, relative to `gfx/` |
| `description` | string | Description in [Text Markup](#text-markup) |
| `perkGroups` | string[] | IDs of the perk groups containing this perk. May be empty |
| `script` | string or null | Script path of the perk in the game. Not needed for display |

- 35 perks have an empty `perkGroups` (e.g. Mentor, Recover, Sergeant, Ethereal). They are obtained outside of perk groups, e.g. by enemies only or from other sources. The export does not say which; do not assume they are unavailable to players
	- Most are NPC-only (e.g. Hardened gives Sergeant to enemy leaders, Forestbond to the Schrat)
	- Some reach players in other ways (e.g. Realized Potential and Failed Potential, granted by Promised Potential)
	- Some are leftovers a mod removed from all trees (e.g. Bear Down in Hardened). Do not confuse them with renamed perks: Hardened's "Shockwave" is `perk.rf_concussive_strikes`, renamed; Bear Down is a different perk
	- A perk counts as a **tree perk** if it is in at least one perk group with a non-empty `name`
- Perk descriptions of Hardened share a common structure, produced by the mod Unified Perk Descriptions:
	- A flavor sentence first
	- Then one or more sections, each headed by an underlined, colored label: `Passive:`, `Active:`, `One-Time Effect:`, `Clarification:` (e.g. `[color=#000ec1][u]Active:[/u][/color]`)
	- Section lines start with `•` (U+2022)
	- Optional requirement section: `[color=#8f1e1e][u]Requires:[/u][/color][color=#8f1e1e] Axe[/color]`

## Perk Group

```json
{
	"id": "pg.rf_cleaver",
	"name": "Cleaver",
	"icon": "ui/perk_groups/rf_cleaver.png",
	"description": "...",
	"tree": [["perk.crippling_strikes"], [], [], ["perk.mastery.cleaver"], [], ["perk.rf_mauler"], []],
	"entries": [
		{ "id": 1, "type": "title", "text": "Cleaver" },
		{ "id": 2, "type": "description", "text": "..." },
		{ "id": 3, "type": "text", "text": "Tier 1:", "children": [
			{ "id": 10, "type": "text", "icon": "ui/perks/perk_rf_crippling_strikes.png", "text": "Crippling Strikes" }
		] },
		{ "id": 4, "type": "text", "text": "Tier 2:", "children": [] }
	]
}
```

| Field | Type | Content |
|---|---|---|
| `id` | string | Unique perk group ID |
| `name` | string | Display name. Can be empty (e.g. enemy-only groups like `pg.rf_cleaver_enemy`) |
| `icon` | string or null | Image path, relative to `gfx/` |
| `description` | string | Group description in [Text Markup](#text-markup). Can be empty |
| `tree` | string[][] | Perk IDs per perk tree row. Index 0 is the first row (earliest perks). Usually 7 rows; rows can be empty |
| `entries` | array | The group's tooltip as the game shows it on hover (Dynamic Perks: title, description, one `Tier N:` line per tree row with the row's perks as `children`), see [Tooltip Entries](#tooltip-entries). Empty if the game failed to produce it |

- In the game, a perk's tooltip lists the perk's named groups as hint lines (group icon, "`<name>` perk group"); hovering one opens the group tooltip. These lines are added at display time and are not part of the perk `description`: the website builds them from the perk's `perkGroups`
- A perk can belong to several groups
- Perk groups are a natural filter or grouping for the website (e.g. "show all Sword perks")
- The `tree` tier is the perk's row in the perk tree. It has nothing to do with the user's tier list

## Perk Group Category

Dynamic Perks sorts perk groups into categories (in code: perk group collections, `::DynamicPerks.PerkGroupCategories`). When the game builds a brother's perk tree, it picks groups category by category. Its perk group overview screen shows the groups under their categories.

```json
{
	"id": "pgc.rf_weapon",
	"name": "Weapon",
	"order": 3,
	"min": 3,
	"groups": ["pg.rf_axe", "pg.rf_bow", "pg.rf_cleaver", ...]
}
```

| Field | Type | Content |
|---|---|---|
| `id` | string | Unique category ID |
| `name` | string | Display name |
| `order` | integer | Order of assignment: categories are filled in this order when the game builds a perk tree. Several categories can share a value |
| `min` | integer | Default minimum number of this category's groups in a brother's perk tree. A background can set its own minimum, which the export does not contain |
| `groups` | string[] | IDs of the perk groups in this category, in the mod's order. Only groups present in `perkGroups` |

- Sorted by `order`, then `id`: the game's own order is unstable for equal `order` values
- A group is usually in one category. Named groups in no category are the special groups (e.g. Reforged's `pg.special.*`, granted by traits or events); the game's overview lists them under "Special"
- Mods change categories after Reforged creates them: Hardened moves Tactician out of `pgc.rf_shared_1` and Leadership (`pg.special.rf_leadership`) in
- Reforged's categories: General (`pgc.rf_always`), Exclusive (`pgc.rf_exclusive_1`), Shared (`pgc.rf_shared_1`), Weapon (`pgc.rf_weapon`), Armor (`pgc.rf_armor`), Fighting Style (`pgc.rf_fighting_style`)

## Tooltip

Key of the `tooltips` object: the link target, exactly as it appears in `[tooltip=KEY]` (see [Text Markup](#text-markup)).
The key format is `<modID>.<tooltipID>`, e.g. `mod_reforged.Concept.Reach`, `mod_msu.Skill+adrenaline_skill`. Treat keys as opaque strings.

```json
"mod_reforged.Concept.Reach": {
	"name": "Reach",
	"description": "Reach is a depiction of how far ...\n\nGain [color=#135213]15%[/color] more [tooltip=mod_reforged.Concept.MeleeSkill]Melee Skill[/tooltip] when ...",
	"entries": [
		{ "id": 1, "type": "title", "text": "Reach" },
		{ "id": 2, "type": "description", "text": "Reach is a depiction of how far ..." }
	]
}
```

| Field | Type | Content |
|---|---|---|
| `name` | string or null | Tooltip title. For perk links: the perk name. For perk group links: the group name |
| `description` | string | Text of all `description` entries, joined by `\n\n`. Empty for perk links, perk group links and errors |
| `entries` | array | All content lines of the tooltip, in display order (see [Tooltip Entries](#tooltip-entries)). Absent for perk links, perk group links and errors |
| `contentType` | string | Optional. Kind of tooltip: `skill` (skill or effect), `ui-item` (item). Absent for concepts |
| `perkId` | string | Only for links to a perk. Then the tooltip has no content of its own: show the perk with this ID from `perks` |
| `perkGroupId` | string | Only for links to a perk group. Then the tooltip has no content of its own: show the `entries` of the perk group with this ID from `perkGroups` |
| `error` | string | Only if the game failed to produce this tooltip. Message of the game error |

Kinds of tooltips, by key:
- `mod_reforged.Concept.*`: game concepts (e.g. Reach, Fatigue, Surrounding). Title and description only
- `mod_msu.Skill+*`: skills and effects (e.g. an active skill a perk unlocks, an effect it applies). Usually title, description and several icon lines
- `mod_msu.Item+*`: items. Title, description, item picture and stat lines
- `mod_msu.Perk+*`: links to another perk. Carry `perkId`
- `*.PerkGroup+*`: links to a perk group, with any mod prefix (e.g. `mod_reforged.PerkGroup+pg.rf_cleaver`). Carry `perkGroupId`
- Others are possible from other mods (e.g. `mod_hardened.*`)

`name` and `description` are enough for a simple display.
For a display that matches the game, render `entries` instead: skill tooltips put most of their information (costs, effects) into `text` entries, not into the description.

### Tooltip Entries

Each entry is one line or block of a tooltip, in the game's tooltip format.

| Field | Type | Content |
|---|---|---|
| `type` | string | `title`, `description`, `text`, `hint`, `image`, `progressbar` |
| `id` | integer | Game-internal line ID. Not unique, not needed for display. Absent in some child entries |
| `text` | string | Text in [Text Markup](#text-markup). Absent for `image` |
| `icon` | string | Optional. Small icon shown left of the text. Relative to `gfx/` |
| `children` | array | Optional. Nested entries, displayed indented below this entry |

Entry types:
- `title`: tooltip heading. Always the first entry
- `description`: the main paragraph below the title
- `text`: a line, usually with an `icon`. The bulk of skill and item tooltips
	- Special case: `text` exactly `rf_divider` (no icon) is Reforged's separator. Display a horizontal line, not the text
- `hint`: like `text`, styled differently in the game
- `image`: a picture (item tooltips only). Fields: `image` (path relative to `gfx/ui/items/`), `isLarge` (bool)
- `progressbar`: a bar (item tooltips only, e.g. durability or ammo). Fields: `value`, `valueMax`, `text`, `style`, `icon`

Entries with `children`:
```json
{
	"id": 10, "type": "text", "icon": "ui/icons/special.png",
	"text": "Gain the [tooltip=mod_msu.Skill+rf_between_the_eyes_effect]Between the Eyes[/tooltip] effect",
	"children": [
		{ "type": "text", "icon": "ui/icons/chance_to_hit_head.png", "id": 10, "text": "The next melee attack has ..." },
		{ "type": "text", "icon": "ui/icons/warning.png", "id": 20, "text": "Will expire upon ..." }
	]
}
```

# Text Markup

All texts (`description`, `text`) use the game's BBCode dialect. Newlines are `\n`.

| Tag | Meaning |
|---|---|
| `[tooltip=KEY]text[/tooltip]` | Nested tooltip link. Display `text` as a link; on hover, show `tooltips[KEY]` |
| `[imgtooltip=KEY]path[/imgtooltip]` | Image link: show the image at `path`; on hover, show `tooltips[KEY]`. Not present in the current export |
| `[color=#rrggbb]...[/color]` | Text color |
| `[b]...[/b]` | Bold |
| `[i]...[/i]` | Italic |
| `[u]...[/u]` | Underline |
| `[img]gfx/...png[/img]` | Inline image. Path includes the `gfx/` prefix (e.g. `[img]gfx/ui/tooltips/money.png[/img]`) |

- Tags nest (e.g. `[i]Costs [b][color=#8f1e1e]2 AP[/color][/b] to use[/i]`)
- Link text can contain other tags
- Every `KEY` in a `[tooltip=KEY]` exists in `tooltips`
- **HTML character references**: the game displays texts as HTML, so references in the text are decoded there, and the export keeps them as they are. Decode them like an HTML parser does, including legacy forms without `;`
	- Hardened writes `&nbsp–&nbsp` (no semicolons) for a minus as wide as `+`, e.g. `[color=#8f1e1e]&nbsp–&nbsp10%[/color]`
- Colors in use:
	- `#135213`: green, positive values
	- `#8f1e1e`: red, negative values
	- `#000ec1`, `#4f1800`: section headings in perk descriptions (e.g. "Active:", "Passive:"). Detect sections by their label text, not by color
	- `#1e468f`: other highlights
	- These colors are chosen for the game's light parchment tooltip background. On a dark background, they need adjusting

# Nested Tooltip Behavior in the Game

For reference, when imitating the game:
- Hovering a link opens its tooltip after a short delay
- After a further delay, the tooltip **locks**: the mouse can then move into it and hover its links, which opens the next tooltip on top
- This forms a stack. Leaving a tooltip closes it and every tooltip above it
- Links can form cycles (A links to B, B links to A). Opening the same tooltip again is allowed; the stack only grows by user action

# Optional Parts

The export needs only **Modern Hooks** and **MSU**. It adapts to the other installed mods:
- Without **Dynamic Perks** (e.g. Vanilla, Legends): `perkGroups` and `perkGroupCategories` are empty, and every perk's `perkGroups` is `[]`
- Without **Nested Tooltips**: `tooltips` is empty, and texts contain no `[tooltip]` tags
- `mods` lists what was installed

The website must work in all cases.

# Known Issues

- Tooltips can fail in the game; they then carry an `error`. Display their links as plain text
	- Former case, fixed in the export: Hardened's `[Cleaver|PerkGroup+pg.rf_cleaver]` links get Reforged's prefix (`mod_reforged.PerkGroup+...`), but only Dynamic Perks defines that tooltip, so the game query failed. The export now resolves every `PerkGroup+` link to `perkGroupId`, whatever its prefix
- Skill and item tooltips are generated for a placeholder character, not a real one. Some lines reflect that character's state (e.g. "Is content for now with being in reserve", "Was received on Round 0"). These lines are in the game data and are not filtered
- Pictures of `image` entries (item tooltips, currently 2) are not exported. Skip `image` entries, or show a placeholder
