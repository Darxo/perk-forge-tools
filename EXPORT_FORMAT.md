# Perk Forge Data Format

This document describes the data behind Battle Brothers Perk Forge: every perk of one mod setup, with its perk groups and every nested tooltip its texts link to. It covers the whole path of the data:

1. **Perk Export** (`mod_perk_export/`), a Battle Brothers mod, writes records into the game's `log.html`
2. **`tools/build_data.py`** turns the records of one export into a **dataset** (`perks.json`) and stores its images in a shared image pool
3. The **website** (`frontend/`) reads `datasets.json`, the datasets and the images

Use it to read the published data, to write another tool for it, or to change the mod or the script.

## Why an In-Game Export

Mods like Reforged and Hardened change perks and rewrite their descriptions at runtime. The final texts only exist inside the running game, after every mod has applied its changes, so they cannot be read from the mod sources. Perk Export runs inside the game and writes out what the game would show: perk names, icons and descriptions, perk groups, and the tooltips behind every link, followed to any depth.

## Contents

- [Mod Setups](#mod-setups)
- [Producing a Dataset](#producing-a-dataset)
	- [Merging Datasets](#merging-datasets)
- [Export Records](#export-records)
- [Files](#files)
- [Datasets](#datasets)
- [perks.json](#perksjson)
- [Text Markup](#text-markup)
- [Nested Tooltip Behavior in the Game](#nested-tooltip-behavior-in-the-game)
- [Format Version](#format-version)
- [Known Issues](#known-issues)

# Mod Setups

Perk Export needs only **Modern Hooks**. **MSU** is optional: it adds the keybind and the in-game popup, and Nested Tooltips and Dynamic Perks require it. Without MSU (e.g. game versions older than MSU supports) the export runs on its own, see [Producing a Dataset](#producing-a-dataset).

What a dataset contains depends on the installed mods:

| Setup | Perks | Perk groups and categories | Default perk group | Nested tooltips |
|---|---|---|---|---|
| Reforged, Hardened (Dynamic Perks and Nested Tooltips) | yes | yes, from Dynamic Perks | no | yes |
| Legends | yes | yes, from Legends' perk trees (see [Legends](#legends)) | no | no |
| Vanilla | yes | one: the default perk tree (format 2 and later; none in format 1) | yes (format 2 and later) | no |

- Perk groups come from **Dynamic Perks** if installed, else from **Legends** if installed. Otherwise the export writes the game's **default perk tree** (`::Const.Perks.Perks`, the tree every brother has) as one perk group (format 2 and later), and `perkGroupCategories` is empty
- `defaultPerkGroup` names that group; with Dynamic Perks or Legends it is `null` (each brother's tree is built from groups there)
- Its tooltip lists every perk of the tree, one line each: far taller than a screen. The website never shows it, and leaves the group out of a perk's group lines (every tree perk is in it)
- Without **Nested Tooltips**, `tooltips` is empty and texts contain no `[tooltip]` tags
- The export checks Dynamic Perks and Nested Tooltips independently. In practice Dynamic Perks requires Nested Tooltips
- `mods` always lists every registered mod, so a dataset says which setup it represents

A reader must handle every setup: hide what a dataset has no data for.

# Producing a Dataset

1. Install Perk Export next to the wanted mods. For a dataset that represents one mod setup, use a clean mod profile: the main mod, its requirements and Perk Export only, with every mod setting at its default (see [Known Issues](#known-issues))
2. Start or load a campaign and press `Ctrl+Shift+P` on the world map
	- Without MSU there is no keybind: the export runs by itself, once per game session, when the first campaign starts or loads. Its result goes to `log.html` only (no popup)
3. The export reads every perk (`::Const.Perks.LookupMap`), every perk group and perk group category, and every tooltip the texts link to. It queries each tooltip the way the game does on hover, and repeats this for links in those tooltips until no new links appear
4. It writes everything as records into `log.html` (see [Export Records](#export-records)) and reports the result in an in-game popup (with MSU): counts, and tooltips the game failed to produce
5. Run `build_data.py`:

```
python tools/build_data.py --data "<game>/data" --site "<website>/data"
```

| Argument | Content |
|---|---|
| `--data` | The game's `data` folder. Required, except with `--reindex` |
| `--site` | The website's data folder, holding `datasets.json`, the image pool `gfx/` and one folder per dataset. Required |
| `--log` | The game's `log.html`. Default: `Documents/Battle Brothers/log.html` |
| `--family` | Dataset family. Default: detected from the mod list (see [Datasets](#datasets)) |
| `--version` | Dataset version. Default: version of the family's `versionFrom` mod (see [Datasets](#datasets)); the game version for Vanilla |
| `--label` | Display name. Default: `<Family> <version>`, e.g. `Hardened 1.27.1` |
| `--default-family` | Family the website shows by default (see [datasets.json](#datasetsjson)). Default: keep the current one |
| `--reindex` | Build nothing: regenerate `datasets.json` from the dataset folders in `--site` (see [Merging Datasets](#merging-datasets)). Takes only `--site` and `--default-family` |

The script:
- takes the **last** export in `log.html` and refuses it if a record is missing, or if its format version differs from the script's
- copies every image the export references out of the game's archives. A loose file in `data/` wins; among archives, the one loaded last (by name) wins, like in the game. Image paths must be plain `.png` / `.jpg` paths inside `gfx/`; others are skipped with a warning
- builds into `<id>.tmp` first, and replaces an existing dataset only when the new one is complete
- ends with a reindex (see [Merging Datasets](#merging-datasets)): updates `datasets.json` and deletes pool images no dataset uses any more
- warns about tooltips the game failed to produce, links whose tooltip was not exported, and categories that list groups that do not exist
- writes and deletes only inside `--site`

## Merging Datasets

The website finds datasets only through `datasets.json`, so a dataset folder alone does not show up. `--reindex` regenerates `datasets.json` from the dataset folders, without an export:

```
python tools/build_data.py --reindex --site "<website>/data"
```

To add a dataset built elsewhere (e.g. sent by someone else): it is built into an empty `--site` folder, and that folder's `<id>/` and `gfx/` are copied into the website's data folder. Pool files with the same name hold the same image, so overwriting them is fine. Then run `--reindex`.

The reindex:
- takes every entry from its folder's `perks.json`, so `datasets.json` always matches the folders: it adds new datasets, updates changed ones (e.g. a rebuild's new `generated`) and removes entries whose folder is gone. From the existing file it keeps only `defaultFamily` and the family fields (see [datasets.json](#datasetsjson))
- asks for the `label` and `versionFrom` of a family that is neither in the family list (see [Datasets](#datasets)) nor in the existing file. Enter takes the defaults: the ID capitalized, and none. Without a console it takes the defaults without asking
- skips `gfx/`, folders ending in `.tmp` (an unfinished build) and folders without `perks.json`
- changes nothing if a `perks.json` cannot be read, names another dataset than its folder, or names pool files that are not valid pool file names; or if a referenced pool file's bytes do not match the hash in its name
- warns about referenced images missing from the pool, and about datasets of a format version the script does not know
- deletes pool files no dataset references, and prints what changed: added, updated, removed and unchanged datasets, new families, skipped folders

# Export Records

The hop from the mod to `build_data.py`. Only needed to write another reader for the export; the website never sees these records.

Each record is one JSON object, written as one or more log lines:

```
PERKEXPORT <run> <seq> <part> <parts> <json chunk>
```

| Field | Content |
|---|---|
| `run` | Random number per export, so several exports in one log stay apart |
| `seq` | Record number within the export, from 0 |
| `part`, `parts` | A record longer than 8,000 characters is split into numbered parts; join them in order |
| `json chunk` | The record's JSON, or a part of it. The game writes the log as HTML: decode HTML character references after joining the parts |

Join the parts as bytes before decoding UTF-8: a split can fall inside a character.

Records, in order:

| `type` | Count | Content |
|---|---|---|
| `meta` | 1 | `formatVersion`, `gameVersion`, `mods`, `defaultPerkGroup`, `maxPerkPoints` (as in [perks.json](#perksjson)) |
| `perk` | per perk | As [Perk](#perk) |
| `perkGroup` | per perk group | As [Perk Group](#perk-group) |
| `perkGroupCategory` | per category | As [Perk Group Category](#perk-group-category) |
| `tooltip` | per tooltip | As [Tooltip](#tooltip), plus `key`; without `name` and `description` (the script derives them from `entries`) |
| `end` | 1 | `records` (number of records including this one), counts `perks`, `perkGroups`, `perkGroupCategories`, `tooltips`, `truncated` (tooltip limit of 5,000 reached), `images` (every image path the data references) |

An export is complete if its last record is `end` and `records` matches the number of records.

# Files

```
data/                     The website's data folder (--site)
	datasets.json         Index of all datasets
	gfx/                  Shared image pool of all datasets, one file per distinct image content
		3f/3f2a9c61d0e4b7a5.png
		a1/a17be0c2f5d39e48.png
		...
	hardened-1.27.1/      One folder per dataset
		perks.json        All data of this dataset, UTF-8
	vanilla-1.5.2.3/
		perks.json
```

## Images

Images live in a shared, **content-addressed pool**: each file is named after the hash of its bytes. Every distinct image is stored once, whatever its in-game path and however many datasets use it. Two datasets with different images under the same in-game path (e.g. a mod that changes a vanilla icon) get two pool files.

- The data refers to images by their **in-game path**, relative to `gfx/` (e.g. `ui/perks/perk_37.png`)
	- Exception: `[img]` tags inside texts contain the `gfx/` prefix (see [Text Markup](#text-markup))
	- Exception: the `image` field of `image` entries is relative to `gfx/ui/items/`, and these files are not exported (see [Known Issues](#known-issues))
- The `images` table of `perks.json` maps each in-game path to its pool file, relative to `data/gfx/`: `"ui/perks/perk_37.png": "3f/3f2a9c61d0e4b7a5.png"` is the file `data/gfx/3f/3f2a9c61d0e4b7a5.png`
	- A path missing from `images` was not found in the game's archives: show no image
- Pool file name: the first 16 hex characters of the SHA-256 of the file's bytes, in a folder named after its first 2 characters, with the original extension. All images are PNG
- Every build and every reindex deletes pool files that no dataset references

# Datasets

One dataset is one export of one mod setup. Datasets belong to a **family** (the main mod) and have a **version**.

Family detection: the first family in the list whose mod is installed decides, and that mod's version becomes the dataset version. The list comes from `tools/families.json` if that file exists, else from the same three entries built into `build_data.py`:

```json
{
	"families": [
		{ "id": "hardened", "label": "Hardened", "versionFrom": "mod_hardened" },
		{ "id": "reforged", "label": "Reforged", "versionFrom": "mod_reforged" },
		{ "id": "legends", "label": "Legends", "versionFrom": "mod_legends" }
	]
}
```

- `id`: the family's ID in dataset IDs and `datasets.json`; `a-z 0-9 . _ -` only. Never change it once datasets of the family exist
- `label`: its display name, for families that have no dataset yet (an existing family keeps the label in `datasets.json`)
- `versionFrom`: the mod ID whose presence selects the family and whose version becomes the dataset version
- Order is priority: a submod's family comes before the family of the mod it builds on (Hardened before Reforged)
- `vanilla` is always built in and comes last: no listed mod installed. Its version is the game version (`gameVersion`)

Add an entry to build another overhaul as its own family. Without one, `--family` and `--version` do the same for a single build.

- Dataset ID (format 2 and later): `<family>-<version>-<variant>`, lowercase, characters other than `a-z 0-9 . _ -` replaced by `-`
- **Variant**: 8 hex characters (4 bytes) of a hash over the dataset's mod setup: every mod ID and version in `mods`, except **neutral mods**: mods guaranteed never to change what a dataset contains (perks, perk groups, tooltips, images). A fixed list in `build_data.py`, not complete, covering commonly used mods: `mod_perk_export`, `mod_modern_hooks`, `mod_dynamic_spawns`, `mod_item_tables`, `mod_swifter`, `mod_combat_simulator`, `mod_time_stone`, `mod_streamlined_ui`, `mod_dev_console`, and every `dlc_*` entry. They are marked `neutral` in `mods` (see [Mod](#mod)). Computed as: one line `<id> <version>` per mod that is not neutral, sorted, joined by newlines (`\n`), SHA-256 of the UTF-8 bytes, the first 8 hex characters. Two exports of the same setup get the same ID, on any machine; any other change to the setup gives a new ID. The list only ever grows: removing an entry would give later exports of setups with that mod a new ID
- Datasets of format 1 have IDs `<family>-<version>`, without a variant
- Building a dataset whose ID exists replaces it completely, but only if its perk ID list and perk group ID list stay the same (texts may change). Otherwise `build_data.py` refuses: the replacement would break share links

**Published datasets are permanent and keep their perk and perk group lists.** Share links refer to perks and perk groups by their position in a dataset's `perks` and `perkGroups` arrays (both sorted by name, then ID), and shared links live on in forums and chats.
- A published dataset is never deleted
- It may be rebuilt (e.g. to fix an export bug) only if its perk IDs and names and its perk group IDs and names stay the same: then both arrays keep their order. Text changes are fine
- A different perk or perk group list (other mods, a new mod version) is a new dataset with its own ID
- A share link carries a checksum of the dataset's perk ID list (perk tree links also one of its perk group ID list); the website refuses the link if one no longer matches
- A share link or a saved tier list or perk tree whose dataset ID does not exist on a site opens with the newest dataset of the same family and version there that the site can read (e.g. an old link without a variant); the checksums decide whether it can be read
- A link may name a family ID alone instead of a dataset ID (`?ds=hardened`): it opens the newest dataset of that family that the site can read. Family IDs are therefore permanent too. The website's own share links always carry the full dataset ID
- Beta exception, December 2026: the published format 1 datasets were replaced by format 2 rebuilds (new IDs with a variant) and the format 1 folders deleted; old links reach the rebuilds through the fallback above, as their perk lists are unchanged. Afterwards the rules above apply again

## datasets.json

```json
{
	"defaultFamily": "vanilla",
	"families": [
		{ "id": "hardened", "label": "Hardened", "versionFrom": "mod_hardened" },
		{ "id": "vanilla", "label": "Vanilla", "versionFrom": null }
	],
	"datasets": [
		{ "id": "hardened-1.28.0-3f2a9c61", "family": "hardened", "version": "1.28.0", "variant": "3f2a9c61", "label": "Hardened 1.28.0", "generated": "2027-01-10T12:00:00+00:00", "formatVersion": 2 },
		{ "id": "hardened-1.27.1-36ae226d", "family": "hardened", "version": "1.27.1", "variant": "36ae226d", "label": "Hardened 1.27.1", "generated": "2026-12-19T01:35:39+00:00", "formatVersion": 2 },
		{ "id": "vanilla-1.5.2.3-aa5d2e5c", "family": "vanilla", "version": "1.5.2.3", "variant": "aa5d2e5c", "label": "Vanilla 1.5.2.3", "generated": "2026-12-19T00:26:07+00:00", "formatVersion": 2 }
	]
}
```

| Field | Type | Content |
|---|---|---|
| `defaultFamily` | string | Family shown to a first-time visitor. Kept from the existing file (it may be set by hand); `--default-family` changes it. On the first build: `vanilla` if it has a dataset, else the first family |
| `families` | array | Families that have at least one dataset: `id`, `label`, `versionFrom` (format 2 and later). Order: the families of the family list in their order, then Vanilla, then others by ID |
| `datasets` | array | All datasets, grouped by family in that order, newest version first within a family (semantic version order; a pre-release sorts below its release), newest `generated` first among variants of one version, then by ID |

`build_data.py` regenerates the whole file from the dataset folders on every build and every reindex (see [Merging Datasets](#merging-datasets)): the same folders and family list always give the same file. Only `defaultFamily` and the family labels may be changed by hand; they are kept.

Family fields: `label` is kept from the existing file, else taken from the family list, else asked. `versionFrom` is the family's mod from the family list (see [Datasets](#datasets)): the website shows these mods first and highlighted in a dataset's mod list. `null` for Vanilla (its version is the game version); a family missing from the family list keeps the value from the existing file, and a new one is asked (Enter: `null`). Default (`datasets.json` written before format 2): `null`.

Dataset fields: `id` (folder name), `family`, `version`, `variant` (format 2 and later; default for format 1: `null`), `label`, `generated` and `formatVersion` (as in `perks.json`).
The first dataset of a family is its newest and that family's default. Several variants of one family and version: newest `generated` first. The website offers a third dropdown only then, listing the variants newest first, each by its variant and build date (e.g. `36ae226d (2026-12-19)`); the header's mod list shows the variant as "Mod Hash".

# perks.json

```json
{
	"formatVersion": 2,
	"generated": "2026-12-19T01:35:39+00:00",
	"gameVersion": "1.5.2.3",
	"dataset": { "id": "hardened-1.27.1-36ae226d", "family": "hardened", "version": "1.27.1", "variant": "36ae226d", "label": "Hardened 1.27.1" },
	"mods": [
		{ "id": "mod_hardened", "name": "Hardened", "version": "1.27.1", "neutral": false },
		{ "id": "mod_msu", "name": "Modding Standards & Utilities (MSU)", "version": "1.9.0", "neutral": false },
		{ "id": "mod_reforged", "name": "Reforged", "version": "0.9.3", "neutral": false }
	],
	"images": {
		"ui/perks/perk_37.png": "3f/3f2a9c61d0e4b7a5.png",
		...
	},
	"perks": [ ... ],
	"perkGroups": [ ... ],
	"perkGroupCategories": [ ... ],
	"defaultPerkGroup": null,
	"maxPerkPoints": 10,
	"tooltips": { ... }
}
```

| Field | Type | Content |
|---|---|---|
| `formatVersion` | integer | Version of this format, see [Format Version](#format-version) |
| `generated` | string | ISO 8601 UTC time of the build |
| `gameVersion` | string | Battle Brothers version, as the game reports it (`::GameInfo.getVersionNumber()`, e.g. `1.5.2.3`) |
| `dataset` | object | This dataset's `id`, `family`, `version`, `variant` (format 2 and later), `label` (as in `datasets.json`) |
| `mods` | array | Every mod registered with Modern Hooks during the export, sorted by name (case-insensitive). See [Mod](#mod) |
| `images` | object | In-game image path → file in the image pool, sorted by path. See [Images](#images) |
| `perks` | array | All perks, sorted by name, then ID. See [Perk](#perk) |
| `perkGroups` | array | All perk groups, sorted by name, then ID. See [Perk Group](#perk-group) |
| `perkGroupCategories` | array | All perk group categories, sorted by `order`, then ID. See [Perk Group Category](#perk-group-category) |
| `defaultPerkGroup` | string or null | Format 2 and later. ID of the perk group that holds the default perk tree, in setups without perk groups (see [Mod Setups](#mod-setups)): `pg.perk_export.default`, named "Perk Tree", no icon, no description, its `tree` the rows of `::Const.Perks.Perks` (empty rows at the end left out), its tooltip built like Legends' groups. A tool may use it to pre-fill a new perk tree; otherwise it is an ordinary perk group. `null` with perk groups. Default (format 1): `null` |
| `maxPerkPoints` | integer | Format 2 and later. Perk points a brother gains from his regular level-ups, as the mod derives them from the game (`::Const.XP.MaxLevelWithPerkpoints` − 1: levels 2 to 11 give one each in Vanilla, so 10). Points from veteran levels, perks or events are not included. Default (format 1): `10` |
| `tooltips` | object | Tooltip key → tooltip, sorted by key. See [Tooltip](#tooltip) |

- Readers find fields by name, not by position: key order in the file is fixed but not part of the format
- The file is written with a fixed key order inside every object and LF line endings, so a rebuild with unchanged data changes only `generated`

## Mod

| Field | Type | Content |
|---|---|---|
| `id` | string | Mod ID as registered with Modern Hooks (e.g. `mod_reforged`) |
| `name` | string | Display name |
| `version` | string | Version string. Usually semantic (e.g. `1.0.0-beta.2`); old-style mods may have a plain number (e.g. `19.1`) |
| `neutral` | boolean | Format 2 and later. `true` for neutral mods: guaranteed never to change what a dataset contains, left out of the dataset variant (see [Datasets](#datasets)). Written by `build_data.py`, not by the mod. Default (format 1): `false` |

- Includes mods registered the old way (`::mods_registerMod`), because Modern Hooks takes those over
- Mods that never register (pure file replacements) cannot be detected and are missing
- Includes Perk Export itself (`mod_perk_export`), MSU and Modern Hooks
- Includes entries that Modern Hooks registers on its own. These are the base game, not mods:
	- `vanilla`: the game. Its version is reshaped to fit semantic versioning (`1.5.2.3` becomes `1.5.2-3`); use `gameVersion` for display
	- One `dlc_*` entry per owned DLC (e.g. `dlc_wildmen`), always with the placeholder version `1.0.0`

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
| `id` | string | Unique perk ID. Stable across exports and game versions |
| `name` | string | Display name |
| `icon` | string or null | Image path, relative to `gfx/` |
| `description` | string | Description in [Text Markup](#text-markup) |
| `perkGroups` | string[] | IDs of the perk groups containing this perk. May be empty |
| `script` | string or null | Script path of the perk in the game. Not needed for display |

- A perk counts as a **tree perk** if it is in at least one perk group with a non-empty `name`
- Other perks are **outside the perk trees**. The export does not say how they are obtained; do not assume they are unavailable to players:
	- many are for enemies only (e.g. Hardened gives Sergeant to enemy leaders)
	- some reach players in other ways (e.g. Realized Potential and Failed Potential, granted by Promised Potential)
	- some are leftovers a mod removed from all trees (e.g. Bear Down in Hardened)
- Perk descriptions of Hardened (produced by the mod Unified Perk Descriptions) and Reforged share a common structure:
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
| `name` | string | Display name. Empty for groups that only enemies get (e.g. `pg.rf_cleaver_enemy`) |
| `icon` | string or null | Image path, relative to `gfx/` |
| `description` | string | Group description in [Text Markup](#text-markup). Can be empty |
| `tree` | string[][] | Perk IDs per perk tree row. Index 0 is the first row (earliest perks). Usually 7 rows; rows can be empty |
| `entries` | array | The group's tooltip as the game shows it on hover: title, description, one `Tier N:` line per tree row with the row's perks as `children`. See [Tooltip Entries](#tooltip-entries). Empty if the game failed to produce it, and for unnamed groups of Legends |

- A perk can belong to several groups
- In the game, a perk's tooltip lists the perk's named groups as hint lines (group icon, "`<name>` perk group"); hovering one opens the group tooltip. With Dynamic Perks these lines are added at display time and are not part of the perk `description`: build them from the perk's `perkGroups`
- A `tree` row is the perk's tier in the perk tree. It has nothing to do with a user's tier list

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
- A group is usually in one category. Named groups in no category are special groups (e.g. Reforged's `pg.special.*`, granted by traits or events); the game's overview lists them under "Special"
- Categories reflect all installed mods: Hardened, for example, moves Tactician out of `pgc.rf_shared_1` and Leadership (`pg.special.rf_leadership`) in
- Reforged's categories: General (`pgc.rf_always`), Exclusive (`pgc.rf_exclusive_1`), Shared (`pgc.rf_shared_1`), Weapon (`pgc.rf_weapon`), Armor (`pgc.rf_armor`), Fighting Style (`pgc.rf_fighting_style`)

## Legends

Legends has no Dynamic Perks, but perk trees of its own. Without Dynamic Perks, the export reads them and writes them as the same records, following Legends' own rules (`mod_legends/afterHooks/perk_to_perk_groups_mapping.nut`):

- **Perk groups:** every table in `::Const.Perks` with a `Name` and a `Tree`. `id`, `name` and `icon` are Legends' own; `tree` holds the perk IDs of its rows. `description` is empty (Legends' `Descriptions` are nouns for background texts, e.g. "maces")
- **Group tooltips:** Legends shows none. The export builds `entries` in the layout above, without a description
- **Enemy groups** (`IsForEnemies`) get an empty `name` and no `entries`, like Reforged's enemy groups: their perks are outside the perk trees unless a named group has them
- **Categories:** the tables in `::Const.Perks` with a `GroupsCategory` (e.g. `WeaponTrees`). `id` and `name` are the category name (`Weapon`, `Defense`, `Traits`, `Class`, `Magic`); named groups in none of them form the category `Other`. `order` is the position in `::Legends.Perks.PerkGroupCategoriesOrder`; `min` is always 0
- **Professions** (`::Legends.Professions`) are a separate system and not exported as perk groups
- Legends appends "From the X perk group" lines to perk descriptions itself, so these lines are part of `description`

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
| `name` | string or null | Tooltip title (its `title` entry). For perk links: the perk name. For perk group links: the group name |
| `description` | string | Text of all `description` entries, joined by `\n\n`. Empty for perk links, perk group links and errors |
| `entries` | array | All content lines of the tooltip, in display order (see [Tooltip Entries](#tooltip-entries)). Absent for perk links, perk group links and errors |
| `contentType` | string | Optional. Kind of tooltip: `skill` (skill or effect), `ui-item` (item). Absent for concepts |
| `perkId` | string | Only for links to a perk. The tooltip has no content of its own: show the perk with this ID from `perks` |
| `perkGroupId` | string | Only for links to a perk group. The tooltip has no content of its own: show the `entries` of the perk group with this ID from `perkGroups` |
| `error` | string | Only if the game failed to produce this tooltip: the game's error message |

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

Each entry is one line or block of a tooltip, in the game's tooltip format. Perk group `entries` use the same format.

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
| `[imgtooltip=KEY]path[/imgtooltip]` | Image link: show the image at `path`; on hover, show `tooltips[KEY]`. Not found in any export so far |
| `[color=#rrggbb]...[/color]` | Text color |
| `[b]...[/b]` | Bold |
| `[i]...[/i]` | Italic |
| `[u]...[/u]` | Underline |
| `[img]gfx/...png[/img]` | Inline image. Path includes the `gfx/` prefix (e.g. `[img]gfx/ui/tooltips/money.png[/img]`) |

- Tags nest (e.g. `[i]Costs [b][color=#8f1e1e]2 AP[/color][/b] to use[/i]`)
- Link text can contain other tags
- A `KEY` missing from `tooltips` (tooltip limit reached) or a tooltip with `error`: display the link text as plain text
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

# Format Version

One integer versions the whole format: the export records (mod → `build_data.py`) and `perks.json` / `datasets.json` (`build_data.py` → website).
Current version: **2**. Published formats are frozen: any change is a new format version.

- The mod writes it into its `meta` record (`::PerkExport.FormatVersion`); `build_data.py` refuses exports with another version (`FORMAT_VERSION`). Use the mod and the script of the same release: mod and script of different releases work together only if their format versions match
- `perks.json` and each `datasets.json` entry record it, so a reader knows a dataset's format before loading it. The website lists a dataset of a format it cannot read (yet) greyed out and never opens it, so data published ahead of the website breaks nothing
- Published datasets stay online and cannot be re-exported once a mod version is gone. The website therefore reads **every** format version that has been published
- On every format change:
	1. Bump `FormatVersion` in the mod and `FORMAT_VERSION` in `build_data.py` together
	2. Document the change here, with a line in [Format History](#format-history). Every new field declares a **default value** for datasets of older formats
	3. Teach the website to read the new version without dropping the old ones

Adding a field that readers may ignore is still a format change: the version tells a reader what to expect.

**Older datasets get default values.** A reader fills every field an older format lacks with that field's declared default, so every dataset can be read like the newest format. A feature that needs a newer field still works on an older dataset, with the defaults (e.g. the Perk Tree Planner on a format 1 Vanilla dataset: no default perk group, so a new tree starts empty).

## Format History

| Version | Release | Changes |
|---|---|---|
| 1 | 0.3.0 | First published format |
| 2 | 0.5.0 | Setups without perk groups (Vanilla) get their default perk tree as one perk group. In `meta` and `perks.json`: `defaultPerkGroup`, naming that group; `maxPerkPoints`, the perk points of regular levels. Dataset IDs with a variant (hash of the mod setup), `variant` in `datasets.json` and `perks.json`; `neutral` per mod; `versionFrom` per family in `datasets.json` |

# Known Issues

- Tooltips can fail in the game; they then carry an `error`. Display their links as plain text
- Skill and item tooltips are generated for a placeholder character, not a real one. Some lines reflect that character's state (e.g. "Is content for now with being in reserve", "Was received on Round 0"). These lines are in the game data and are not filtered
- Pictures of `image` entries (item tooltips) are not exported. Skip `image` entries, or show a placeholder
- **Mod settings are not exported.** In-game settings (MSU's mod settings) can change what tooltips show, e.g. Hardened can hide the line of skill tags. An export reflects the settings of the game it ran in, and the dataset does not record them. Two exports of the same setup with different settings get the same ID but different texts, which shows when comparing them. Export official datasets with default settings. Settings are not known to change perks or perk groups themselves; if one did, `build_data.py` refuses to replace the dataset (its perk lists changed)
- Perk groups of Legends: the perk descriptions already name their groups (see [Legends](#legends)), so a display that adds group lines from `perkGroups` shows them twice
