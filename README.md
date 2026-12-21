# Perk Forge Tools

Tools behind **Battle Brothers Perk Forge**, a website about the perks of [Battle Brothers](https://store.steampowered.com/app/365360/Battle_Brothers/). It shows perks exactly as they are in a given mod setup (e.g. Vanilla, Reforged or Hardened), with their full in-game descriptions and nested tooltips.

You can find the site here: https://darxo.github.io/perk-forge/

This repository contains the four parts that produce it:

| Part | Folder | Purpose |
|---|---|---|
| **Perk Export** | `mod_perk_export/` | Battle Brothers mod: exports every perk, perk group and linked tooltip from the running game |
| **Data builder** | `tools/build_data.py` | Python script: turns an export into a website dataset |
| **Website** | `frontend/` | The Perk Forge website itself |
| **Deploy script** | `tools/deploy_frontend.py` | Python script: copies the website into a separate site folder for hosting |

## Why an in-game export?

Mods like Reforged and Hardened change perks and rewrite their descriptions at runtime. The final texts only exist inside the running game, after every mod has applied its changes, so they cannot be read from the mod sources. Perk Export runs inside the game and writes out exactly what the game would show, including every nested tooltip the perk texts link to.

## Website

Tools:

- **Perk Browser**: every perk as a card with its in-game description. Nested tooltips open on hover, like in the game. Search by name and text; filter by perk group, effect type (active, passive, one-time effect) and requirement. A Trees view shows all perk groups with their perks per tier and grouped by category. Each perk has a link that opens it directly
- **Tier List Maker**: drag perks from a pool into tier rows. Rows can be renamed, recolored, added and reordered. Notes for the whole list, per tier and per perk; notes can mention perks, which then show their tooltip on hover. Lists are saved in the browser
	- Share link: the whole list, compressed into the link (no server involved). A list of all Reforged perks with a few notes takes about 550 characters; Discord allows 2,000 per message
	- JSON file: export and import, readable, with full perk IDs
	- PNG image: the list as a picture, for posting
- **Perk Tree Planner**: plan a brother's perk tree. Turn perk groups on, add single perks on any tier, and unlock the perks you want. Below the tree: perk points spent, a warning if the unlocked perks cannot be reached in tier order, and which perk groups are mandatory, interchangeable or optional. Notes for the build and per perk. Builds are saved in the browser
	- Share link, JSON file and PNG image, like tier lists
- **Compare**: 2 or 3 datasets side by side, e.g. two versions of a mod, or Vanilla, Reforged and Hardened. One row per perk, filtered by status (missing, different, equal). Differences are highlighted in the cards and in their nested tooltips; a summary lists them as text, step by step from column to column

Every tool has a dataset switcher (Compare one per column). A dataset is named by three parts:

- **Family**: the main mod, e.g. Hardened, Reforged or Vanilla
- **Version**: that main mod's version (for Vanilla, the game version), e.g. Hardened 1.27.1
- **Mod hash**: a short hash over the game version and the installed mods with their versions (without a few tools and DLCs that never change perks), e.g. `36ae226d`. Two exports with the same family and version but other mods or mod versions get different hashes, so they become separate datasets

The mod list next to the switcher shows every mod of a dataset and its mod hash.

### Privacy

The site collects nothing: no telemetry, no analytics, no cookies, no accounts and no requests to third parties. It loads only its own files.

- Your tier lists, perk trees and settings stay in your browser's local storage, on your device
- The host keeps standard server logs like any web host. For the official site that is GitHub Pages (see [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement))

What the site does make public:

- Every dataset shows
  - the owned DLCs
  - all installed mods and their versions
  - the build time

Make sure to remove mods you don't want others to know you are using before publishing datasets. Owned DLCs are always listed.

## Trust and safety

All code was written by an AI. I planned and tested it, but I have not read every line, so to some degree you have to trust it, and me. Not blindly, though: each part runs in a restricted environment, and the few places where it could do harm are small enough to check yourself or with AI.

My understanding of each part:

**Website.** Your browser keeps it in a sandbox: it can't read your files, start programs or touch other websites' data.

- It only sees files you pick (JSON import) and saves files only as downloads (JSON, PNG)
- It keeps tier lists, perk trees and settings in the browser's local storage, which other websites can't read
- It loads only its own files: the code sends requests in one place, `fetch` in `frontend/js/core/data.js`
- Game texts are never inserted as HTML, so a dataset can't add scripts to the page

**Perk Export (the mod).** Battle Brothers mods have two parts.
- Squirrel scripts (the game's scripting language) have no general file or web access
- JavaScript files run in the game's interface and can reach the internet. Squirrel can register them and call into the interface through a `JSHandle`
  - **Perk Export** does neither: searching its folder for `.js`, `registerJS` and `JSHandle` finds nothing

**Data builder (`tools/build_data.py`).** The part that can do the most: it creates, overwrites and deletes files. It is restricted:

- It imports only Python's standard library (see the top of the file): no network modules (`urllib`, `http`, `socket`) and no `subprocess`, so it can't download, upload or start programs
- It reads the log, the game's `data` folder (archives read-only) and `--site`
- It writes and deletes only inside `--site`: every such path comes from `site_path()`, which refuses anything outside. Search the file for `unlink`, `rmtree`, `rename` and `write` to check
- Image paths from the log must match a strict pattern (no `..`, drive letters or absolute paths), so even a tampered export can't point outside the game's image folder

**Deploy script (`tools/deploy_frontend.py`).** Only needed to host your own copy, and at 200 lines short enough to read in full. It copies `frontend/` into `--site` and deletes files there that `frontend/` no longer has, so the risk is a wrong folder: it refuses one without `data/datasets.json`, and `--dry-run` shows every change first. It starts one other program, `git status`, to warn about uncommitted changes.

**Local server.** `python -m http.server` serves every file in the folder it is started in to anyone who can reach it. So only start it in `frontend/`.

## Running Perk Forge locally

From a game export to the website on your own computer, in three steps. You need:

- Battle Brothers
- This repository: clone it, or download "Source code" of a [release](https://github.com/Darxo/perk-forge-tools/releases). The mod, the data builder and the website of one release always match
- Python 3.10 or newer, no packages

### 1. Export from the game

The mod **Perk Export** writes every perk, perk group and linked tooltip of the running game into its log.

Requirements:

- [Modern Hooks](https://www.nexusmods.com/battlebrothers/mods/685)
- [MSU](https://github.com/MSUTeam/MSU): optional; adds the hotkey and the in-game popup

Supported mod setups:

- Any mod setup: every perk with its description; without perk groups (Vanilla), the default perk tree as one perk group
- With Dynamic Perks and Nested Tooltips (e.g. Reforged, Hardened): also perk groups and nested tooltips
- Legends: also its perk trees, exported as perk groups

1. Install the mod:
- Either copy the contents of `mod_perk_export/` (the folders `scripts/` and `mod_perk_export/`, not the outer folder) into the game's `data` folder.
- Or zip those two folders and put the zip there instead (a zip is easier to remove again)
2. Start or load a campaign
3. On the world map press **Ctrl+Shift+P**

Without MSU there is no hotkey: the export runs by itself once per game session, at the first campaign start or load. This is how game versions before 1.5.0.13 are exported, which current MSU does not support.

The export is written into `Documents/Battle Brothers/log.html`. When it is complete, a popup in the game shows the counts (perks, perk groups, tooltips) and any problems: tooltips the game failed to produce, or the tooltip limit reached. A failed export is reported there as well. Without MSU, these messages go only into `log.html`.

The export lists every installed mod. For a dataset that represents one mod setup, export from a clean mod profile: the main mod, its requirements and Perk Export only. Keep mod settings consistent between releases as they can influence how tooltips are rendered and cause false positives during comparisons.

### 2. Build a dataset

The script `tools/build_data.py` turns the export into a website dataset:

```
python tools/build_data.py --data "<game folder>/data" --site frontend/data
```

It reads the last export from `log.html`, copies every image the data references out of the game's archives, writes the dataset (e.g. `frontend/data/hardened-1.27.1-36ae226d/`) and registers it in `frontend/data/datasets.json`. `frontend/data/` is ignored by git.

The dataset ID ends with a mod hash: a short hash over all installed mods and their versions, without a few known tools that never change perks (listed in EXPORT_FORMAT.md). Another mod setup therefore becomes its own dataset.

To build another overhaul as its own family, add it to `tools/families.json` (see [EXPORT_FORMAT.md](EXPORT_FORMAT.md#datasets)).

Build every dataset of a website into the same data folder. All datasets share the index `datasets.json` and the image pool `gfx/`, and each build updates both. A dataset folder copied over from another data folder does not appear on the website: the index does not list it, and its images may be missing from the pool.

| Argument | Content |
|---|---|
| `--data` | The game's `data` folder. Required |
| `--site` | The website's data folder. Required |
| `--log` | The game's `log.html`. Default: `Documents/Battle Brothers/log.html` |
| `--family` | Dataset family. Default: detected from the mod list, using `tools/families.json` (Hardened, Reforged, Legends; else Vanilla) |
| `--default-family` | The family the website opens with. Default: kept from `datasets.json`; Vanilla on the first build |
| `--version` | Dataset version. Default: the version of the family's `versionFrom` mod; the game version for Vanilla |
| `--label` | Display name. Default: `<Family> <version>` |

The builder refuses exports of another format version: use the mod and the builder of the same release.

### 3. Serve the website

Plain HTML, CSS and JavaScript (ES modules), no build step, no dependencies. The site must be served over HTTP; opening the files directly does not work.

```
cd frontend
python -m http.server 8000
```

Then open `http://localhost:8000/`.

## Publishing

### Asking for permission

A dataset contains the full perk texts and icons of every mod in its setup. They are the work of those mods' authors, and not every author wants their work shown on another website. Before you publish a dataset that contains someone else's mod, ask its authors for permission, and accept a no.

This covers every mod in the setup, not only the main one: a Hardened dataset also contains the texts of Reforged and its other requirements. Perk Export lists every installed mod in the export, so `mods` in the dataset shows exactly whose work it contains.

The official Perk Forge site only publishes datasets whose mod authors agreed.

### Keep published datasets stable

Share links of tier lists and perk trees address perks and perk groups by their position in a dataset. If a dataset that people already use is deleted, or rebuilt with a changed perk or perk group list, the website refuses those links.

Recommendation for a public site:

- Never delete a dataset once it is online
- Rebuild a dataset only if its perk IDs and names and its perk group IDs and names stay the same (for example to fix a text)

`build_data.py` enforces the second point: it refuses to replace a dataset whose perk or perk group list would change.

### Hosting

The site works from any static host, also under a sub-path (all paths are relative). The public site is hosted on GitHub Pages from a separate repository, which holds a copy of `frontend/` and all datasets in `data/`.

```
python tools/deploy_frontend.py --site "<site folder>" [--dry-run] [--force]
```

- Copies every file of `frontend/` into the site folder and deletes site files the frontend no longer has
- Never touches the site's `data/` folder and repository files (`.git`, `.gitattributes`, `.gitignore`, `.nojekyll`, `README.md`, `LICENSE`, `LICENSE.md`, `CNAME`); adds `.nojekyll` for GitHub Pages
- Refuses a site folder without `data/datasets.json`
- Checks references in HTML, CSS and JS first: absolute paths and a wrong letter case in file names (which work on Windows but fail on the host) stop the deploy, unless `--force`
- `--dry-run` shows the changes without making them

## Data format

[EXPORT_FORMAT.md](EXPORT_FORMAT.md) describes the export, the datasets and every field of the data.

## Releases

Releases are tagged with a version (e.g. `0.4.0`). The mod has its own version, which changes only when the mod does. A release has no files of its own: its "Source code" archive contains the mod, the data builder, the deploy script and the website source, without data. Use the mod and the data builder of the same release.

The website at <https://darxo.github.io/perk-forge/> is deployed from this repository between releases, so it may be newer than the latest release.

## License

Perk Forge's code (the mod, the Python scripts and the website) is licensed under the [Zero-Money License](LICENSE.md): CC BY-NC-SA 4.0 with additional terms. You may copy, change and share it with credit and under the same license, but not earn money with it: no sales, no ads, no paid access and no donations, also for changed versions and copies of the website. Videos, streams, guides, articles and images made with or about Perk Forge may be monetized.

Perk texts, icons and other game content in the datasets are not covered; see Credits.

## Credits

Battle Brothers © Overhype Studios. Perk texts and icons in the generated data belong to Overhype Studios and to the authors of the respective mods. This is a fan project, not affiliated with Overhype Studios.

All code in this repository (the mod, the Python scripts and the website) was written by Claude, an AI model by Anthropic, through Claude Code. I planned the project, made the design decisions, and tested the results in the game and in the browser.
