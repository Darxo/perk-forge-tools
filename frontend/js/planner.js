// Perk Tree Planner (FRONTEND_PLAN.md, "Perk Tree Planner"): the perk tree in the centre, the chooser on the right,
// the derived information below the tree (planner/analysis.js).
// The tree is derived from the build (planner/model.js): active perk groups and free lancer perks. A click on a perk in the
// tree opens its detail panel (core/panel.js) with the planner's actions; a second click on the perk the panel shows unlocks
// or refunds it. The chooser is always open; "Lock tree" hides it, and a click unlocks or refunds directly.
// "My builds" (like "My tier lists"): every build is saved in local storage on every change, once it differs from a new
// tree (FRONTEND_PLAN.md, "Stored build record"); the URL names it (&build=<id>). Title, author, description and perk
// notes are part of the build, and so are the three checkboxes: a build opens as it was left.
// A build with perks belongs to its dataset: the header's switcher is locked then, and a build opened with another dataset
// reloads with its own; a build without perks moves to the dataset chosen (FRONTEND_PLAN.md, "Dataset lock").
// Sharing (planner/share.js): a link #v1.… opens a build unsaved until the first change, as in the Tier List Maker; JSON
// export and import.
// Wording: the page says unlock / refund, like the game; the code and the build record say taken
import { startPage } from "./core/page.js";
import { lockDatasetSwitcher } from "./core/header.js";
import { findDataset } from "./core/data.js";
import { perkTile, image } from "./core/perkview.js";
import { setPanelExtension, showPerk, closePanel } from "./core/panel.js";
import { setTooltipCompanion } from "./core/tooltip.js";
import { PerkIndex } from "./core/filters.js";
import { button, searchInput, switchButtons, savingHint } from "./core/controls.js";
import { datasetUrl } from "./core/tools.js";
import { noteField, renderNote, noteIcon } from "./core/notes.js";
import { el } from "./core/dom.js";
import * as model from "./planner/model.js";
import { analyze } from "./planner/analysis.js";
import * as storage from "./planner/storage.js";
import { choose } from "./planner/dialog.js";
import { DISCORD_LIMIT, ShareError, isShareHash, shareUrl, buildFromHash, buildToJson, buildFromJson } from "./planner/share.js";
import { perkTreePng } from "./planner/png.js";
import { fileName, download } from "./core/share.js";

const TABS = [["groups", "Perk groups"], ["perks", "Perks"]];
const PREF_DEFAULTS = { tab: "groups" };	// page settings; the checkboxes belong to each build (model.VIEW_DEFAULTS)
const OLD_PREFS = ["chooserOpen", "enforceTierOrder", "locked", "showWarnings", "showAnalysis"];	// stored by earlier versions
const SAVE_DELAY = 400;	// ms after the last change
const STATUS_TIME = 5000;	// ms a message next to "Copy link" stays
// The tier order is always checked; "Show warnings" hides the result. Kept apart, to come back as the checkbox
// "Enforce tier order" once there are other warnings to show
const ENFORCE_TIER_ORDER = true;
const FREE_LANCER_MARK = "◆";
const WARNING_MARK = "!";
const CATEGORY_ORDER = ["mandatory", "interchangeable", "optional"];
const CATEGORY_LABELS = { mandatory: "Mandatory", interchangeable: "Interchangeable", optional: "Optional" };
const LEGEND = [
	["Active perk group", "a perk group that is currently part of this perk tree"],
	[`${FREE_LANCER_MARK} Free lancer`, "a single perk, independent of perk groups"],
	["Mandatory", "the only source of an unlocked perk"],
	["Interchangeable", "every unlocked perk it gives also comes from another source"],
	["Optional", "gives no unlocked perk"],
	["Redundant, removable for free", "removing it alone changes nothing in the tree"],
];

startPage({
	tool: "planner",
	title: "Perk Tree Planner",
	async render({ ds, index, main }) {
		const page = new PlannerPage(ds, index, main);
		await page.load();
		if (!page.redirect) page.start();	// else the build's own dataset is loading
	},
});

class PlannerPage {
	constructor(ds, index, main) {
		this.ds = ds;
		this.main = main;
		this.datasetIndex = index;
		this.perkIndex = new PerkIndex(ds);
		this.prefs = storage.loadPrefs(PREF_DEFAULTS);
		if (!TABS.some(([id]) => id === this.prefs.tab)) this.prefs.tab = PREF_DEFAULTS.tab;
		for (const key of OLD_PREFS) delete this.prefs[key];
		this.tree = null;
		this.analysis = null;
		this.query = "";	// chooser search
		this.treeQuery = "";	// tree search
		this.saveTimer = 0;
		this.saveFailed = false;
		this.statusTimer = 0;
		this.fromLink = false;	// opened from a shared link and not saved yet
		this.loadError = null;	// a link or file that could not be opened
		this.panelPerk = null;	// the perk the detail panel shows (set whenever it opens, see panelExtension)
	}

	// Chooses the build: a shared link in the hash first, else pickBuild
	async load() {
		if (isShareHash(location.hash)) {
			try {
				this.build = await buildFromHash(location.hash, this.ds);
				this.saved = false;
				this.foreign = null;
				this.fromLink = true;
				return;
			} catch (error) {
				if (!(error instanceof ShareError)) console.error(error);
				this.loadError = error instanceof ShareError ? error.message : "This perk tree link could not be opened.";
				history.replaceState(null, "", location.pathname + location.search);	// drop the broken link
			}
		}
		Object.assign(this, pickBuild(this.ds, this.datasetIndex));	// build, saved, foreign; or redirect
	}

	start() {
		this.treeBox = el("div", "plan-tree");
		this.treeBox.addEventListener("click", event => this.treeClick(event));
		this.info = el("div", "plan-info-area");
		this.notices = el("div", "planner-notices");
		const treeSearch = searchInput("Search the tree", "", value => {
			this.treeQuery = value;
			this.markTree();
		});
		const lock = checkbox("Lock tree", this.build.view.locked, on => this.setLocked(on));
		lock.title = "Hides the chooser; a click on a perk unlocks or refunds it";
		const warnings = this.viewCheckbox("Show warnings", "showWarnings");
		warnings.title = "Warns if the unlocked perks cannot be unlocked in any order (a perk on tier N needs N−1 perks before it): below the tree, and with a ! on the perks";
		const analysis = this.viewCheckbox("Show analysis", "showAnalysis");
		analysis.title = "The active perk groups and free lancers with their state, below the tree";

		this.main.replaceChildren(
			el("h1", "page-title", "Perk Tree Planner"),
			el("p", "page-intro", [
				"Plan a brother's perk tree: turn perk groups on in the chooser, add single perks, and unlock the perks you want.",
				el("br"),
				"Click a perk in the tree for its details; click it again to unlock or refund it.",
			]),
			this.buildsToolbar(),
			this.notices,
			this.heading(),
			this.description(),
			el("div", "planner-toolbar", [treeSearch, lock, warnings, analysis]),
			this.treeBox,
			this.info,
		);
		this.chooser = this.buildChooser();
		document.body.append(this.chooser);
		setPanelExtension(perk => this.panelExtension(perk));
		setTooltipCompanion(anchor => this.noteTooltip(anchor.dataset.perk));
		// The panel closes without telling (Esc, ×): the marks that depend on it follow the body's panel-open class
		new MutationObserver(() => this.markTree()).observe(document.body, { attributes: true, attributeFilter: ["class"] });
		window.addEventListener("pagehide", () => this.flush());
		this.applyLayout();
		this.render();
		this.renderNotices();
		this.updateLinkLength();
	}

	// After every change of the tree: show it, refresh the open detail panel, then save
	changed() {
		this.render();
		if (this.panelPerk && document.body.classList.contains("panel-open")) {
			const perk = this.ds.perkById.get(this.panelPerk);
			if (perk) showPerk(this.ds, perk);
		}
		this.scheduleSave();
	}

	render() {
		this.tree = model.deriveTree(this.ds, this.build);
		model.pruneTaken(this.ds, this.build, this.tree);
		this.analysis = analyze(this.ds, this.build, this.tree);
		this.renderTree();
		this.renderChooserState();
		this.renderInfo();
		lockDatasetSwitcher(model.hasPerks(this.build)
			? `This build uses ${this.ds.entry.label}. Start a new build (+ New) to use another dataset.`
			: null);
	}

	// The pinned perk (its tile carries is-selected while the panel is open) stays marked across the re-render.
	// Badges sit in one corner box per tile: free lancer, unreachable by the tier order (a warning), perk note
	renderTree() {
		const selected = this.treeBox.querySelector(".is-selected")?.dataset.perk;
		const taken = new Set(this.build.taken);
		const unreachable = new Set(this.warnTierOrder() ? this.analysis.tierOrder.map(p => p.id) : []);
		const rows = this.tree.rows.map((ids, i) => {
			const tiles = ids.map(id => {
				const tile = perkTile(this.ds, this.ds.perkById.get(id));
				tile.classList.toggle("is-taken", taken.has(id));
				tile.classList.toggle("is-selected", id === selected);
				const badges = [];
				if (this.tree.entries.get(id).freeLancer != null) badges.push(el("span", "badge badge-lancer", FREE_LANCER_MARK));
				if (unreachable.has(id)) badges.push(el("span", "badge badge-warn", WARNING_MARK));
				if (this.build.perkNotes[id]) badges.push(noteIcon("badge"));
				if (badges.length) tile.append(el("span", "perk-badges", badges));
				return tile;
			});
			return el("div", "plan-row", [el("div", "plan-tier", `Tier ${i + 1}`), el("div", "plan-perks", tiles)]);
		});
		this.treeBox.replaceChildren(...rows);
		this.markTree();
	}

	// Marks that change without a re-render: the tree search (non-matching perks dimmed), and the perks sharing an active
	// group with the perk the detail panel shows (the default group left out: it holds every perk)
	markTree() {
		if (!this.tree) return;
		const match = this.treeQuery.trim() ? this.perkIndex.matcher({ query: this.treeQuery }) : null;
		const fellows = this.fellowPerks();
		for (const tile of this.treeBox.querySelectorAll(".perk-tile")) {
			const id = tile.dataset.perk;
			tile.classList.toggle("is-dimmed", match ? !match(this.ds.perkById.get(id)) : false);
			tile.classList.toggle("is-fellow", fellows.has(id));
		}
	}

	fellowPerks() {
		const open = document.body.classList.contains("panel-open") ? this.panelPerk : null;
		const fellows = new Set();
		for (const groupId of (open && this.tree.entries.get(open)?.sources) || []) {
			if (groupId === this.ds.defaultPerkGroup) continue;
			for (const id of model.groupPerks(this.ds, this.ds.groupById.get(groupId))) if (id !== open) fellows.add(id);
		}
		return fellows;
	}

	// The tier order is checked (ENFORCE_TIER_ORDER) and its warnings shown ("Show warnings")
	warnTierOrder() {
		return ENFORCE_TIER_ORDER && this.build.view.showWarnings;
	}

	// Below the tree: perk points, always; the tier order warning ("Show warnings"). Then the analysis ("Show analysis"),
	// three columns on parchment: active perk groups, free lancers (each hidden when empty; the one left takes the left
	// column), the legend on the right. It shows once the tree has a free lancer or an active group other than the default
	// perk group: an empty tree and an untouched Vanilla tree have nothing to list, so nothing to explain
	renderInfo() {
		const { points, tierOrder, groups, lancers, alsoComplete } = this.analysis;
		const name = id => this.ds.perkById.get(id)?.name ?? id;
		const parts = [];

		const pointsLine = el("p", "plan-points", `Perk points spent: ${points.spent} of ${points.max}`);
		if (points.extra) pointsLine.append(` (${points.extra} extra ${points.extra === 1 ? "perk point" : "perk points"} needed)`);
		parts.push(pointsLine);

		if (this.warnTierOrder() && tierOrder.length) {
			const list = el("ul", "plan-warning-list");
			for (const p of tierOrder) {
				const needed = p.tier - 1;
				list.append(el("li", null,
					`${name(p.id)} (tier ${p.tier}): needs ${needed} unlocked ${needed === 1 ? "perk" : "perks"} on lower tiers, has ${p.below}`));
			}
			parts.push(el("div", "notice plan-warning", [
				el("p", null, `${WARNING_MARK} Tier order: these unlocked perks cannot be reached`),
				list,
			]));
		}

		const listed = this.build.view.showAnalysis
			&& (lancers.length > 0 || groups.some(({ group }) => group.id !== this.ds.defaultPerkGroup));
		if (listed) {
			const columns = [];
			if (groups.length || alsoComplete.length) {
				const column = el("section", null, el("h3", null, "Active perk groups"));
				if (groups.length) {
					const sorted = [...groups].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category)
						|| this.groupLabel(a.group).localeCompare(this.groupLabel(b.group)));
					const table = el("table", "plan-table");
					for (const { group, category, redundant } of sorted) {
						table.append(tableRow(this.groupName(group), tags(category, redundant ? "redundant" : null)));
					}
					column.append(table);
				}
				if (alsoComplete.length) {
					const names = alsoComplete.flatMap((group, i) => i ? [", ", this.groupName(group)] : [this.groupName(group)]);
					column.append(el("p", "plan-also", ["Complete, though not active: ", ...names]));
				}
				columns.push(column);
			}
			if (lancers.length) {
				const sorted = [...lancers].sort((a, b) => a.tier - b.tier || name(a.perk).localeCompare(name(b.perk)));
				const table = el("table", "plan-table");
				for (const { perk, tier, category, free } of sorted) {
					const link = el("span", "tt-link", `${FREE_LANCER_MARK} ${name(perk)} (Tier ${tier})`);
					link.dataset.perk = perk;
					table.append(tableRow(link, tags(category, free ? "removable for free" : null)));
				}
				columns.push(el("section", null, [el("h3", null, "Free lancers"), table]));
			}
			const legend = el("dl", "plan-info-legend", LEGEND.flatMap(([term, meaning]) => [el("dt", null, term), el("dd", null, meaning)]));
			columns.push(el("section", "plan-info-key", [el("h3", null, "Legend"), legend]));
			parts.push(el("div", "plan-info parchment", columns));
		}
		this.info.replaceChildren(...parts);
	}

	groupLabel(group) {
		return this.perkIndex.groupLabels.get(group.id) ?? group.name;
	}

	// A group's name; hovering shows its tooltip, except for the default group (too tall to show)
	groupName(group) {
		const node = el("span", null, this.groupLabel(group));
		if (group.id !== this.ds.defaultPerkGroup) {
			node.className = "tt-link";
			node.dataset.group = group.id;
		}
		return node;
	}

	// Locked: a click unlocks or refunds directly, no detail panel. Otherwise the panel opens on every click on a perk
	// (core/panel.js, on the document, after this handler); a click on the perk it already shows unlocks or refunds it instead
	treeClick(event) {
		const tile = event.target.closest(".perk-tile");
		if (!tile) return;
		if (this.build.view.locked) {
			event.stopPropagation();
		} else if (!tile.classList.contains("is-selected") || !document.body.classList.contains("panel-open")) {
			return;
		}
		model.toggleTaken(this.build, tile.dataset.perk);
		this.changed();
	}

	// My builds (like "My tier lists"): the menu, new, duplicate, delete; sharing on the right. The menus are dropdowns
	// (page.js closes them)

	buildsToolbar() {
		const popup = el("div", "list-popup parchment");
		const menu = el("details", "list-menu dropdown", [el("summary", "control", "My builds ▾"), popup]);
		menu.addEventListener("toggle", () => {
			if (menu.open) this.fillBuildMenu(popup);
		});

		this.linkLength = el("span", "link-length");
		this.linkStatus = el("span", "link-status");
		const jsonMenu = el("details", "list-menu json-menu dropdown", [
			el("summary", "control", "JSON ▾"),
			el("div", "list-popup menu-actions parchment", [
				button("Export as file", () => this.exportJson()),
				button("Import a file…", () => this.importJson()),
			]),
		]);

		return el("div", "planner-builds", [
			menu,
			button("+ New", () => location.assign(`${datasetUrl("planner.html", this.ds.entry.id)}&new`)),
			button("Duplicate", () => this.duplicate()),
			button("Delete", () => this.remove()),
			el("span", "toolbar-spacer"),
			this.linkStatus,
			button("Copy link", () => this.copyLink()),
			this.linkLength,
			jsonMenu,
			button("Save as PNG", () => this.savePng()),
		]);
	}

	fillBuildMenu(popup) {
		this.flush();	// so the menu shows the current title
		const builds = storage.allBuilds();
		if (!builds.length) {
			popup.replaceChildren(el("p", "list-empty", "No saved builds yet. A build is saved as soon as it differs from a new tree."));
			return;
		}
		const table = el("table");
		for (const build of builds) {
			const link = el("a", build.id === this.build.id ? "current" : null, buildName(build));
			link.href = buildUrl(build);
			table.append(el("tr", null, [
				el("td", null, link),
				el("td", "list-meta", this.datasetLabel(build.dataset, build.datasetInfo?.label)),
				el("td", "list-meta", `${build.taken.length} unlocked`),
				el("td", "list-meta", (build.updated ?? "").slice(0, 10)),
			]));
		}
		popup.replaceChildren(el("div", "list-popup-title", `My builds (${builds.length})`), savingHint(), table);
	}

	duplicate() {
		this.flush();
		const copy = model.copyBuild(this.build);
		copy.title = `${buildName(this.build)} (copy)`;
		if (!storage.saveBuild(copy)) {
			this.saveFailed = true;
			this.renderNotices();
			return;
		}
		location.assign(buildUrl(copy));
	}

	async remove() {
		if (this.saved) {
			const choice = await choose({
				title: `Delete "${buildName(this.build)}"?`,
				text: "It is removed from My builds. This cannot be undone.",
				choices: [{ value: "delete", label: "Delete" }],
			});
			if (choice !== "delete") return;
		}
		clearTimeout(this.saveTimer);
		this.saveTimer = 0;
		if (this.saved) storage.deleteBuild(this.build.id);
		this.saved = false;
		this.build = model.newBuild(this.ds);	// nothing left to save on pagehide
		location.assign(`${datasetUrl("planner.html", this.ds.entry.id)}&new`);
	}

	// Sharing (like the Tier List Maker's): the link with its length, JSON export and import, the PNG

	async copyLink() {
		this.flush();
		let url;
		try {
			url = await shareUrl(this.build, this.ds);
		} catch (error) {
			console.error(error);
			this.setStatus("This browser cannot build share links. Share the JSON file instead.");
			return;
		}
		this.lengthRun = (this.lengthRun ?? 0) + 1;	// cancels updates still running: this URL is the newest
		this.showLinkLength(url.length);
		const tooLong = url.length > DISCORD_LIMIT;
		try {
			await navigator.clipboard.writeText(url);
			this.setStatus(tooLong ? "Copied, but too long for one Discord message. Shorten notes or share the JSON file." : "Link copied.");
		} catch {
			window.prompt("Copy this link:", url);	// clipboard blocked
		}
	}

	async updateLinkLength() {
		try {
			const run = this.lengthRun = (this.lengthRun ?? 0) + 1;
			const length = (await shareUrl(this.build, this.ds)).length;
			if (run === this.lengthRun) this.showLinkLength(length);	// an older, slower run must not overwrite a newer one
		} catch {
			this.linkLength.textContent = "";
		}
	}

	showLinkLength(length) {
		const tooLong = length > DISCORD_LIMIT;
		this.linkLength.textContent = `${length} / ${DISCORD_LIMIT}`;
		this.linkLength.classList.toggle("too-long", tooLong);
		this.linkLength.title = tooLong
			? "Longer than one Discord message allows. Shorten notes or share the JSON file."
			: "Length of the share link. Discord allows 2,000 characters per message.";
	}

	setStatus(text) {
		clearTimeout(this.statusTimer);
		this.linkStatus.textContent = text;
		this.statusTimer = setTimeout(() => this.linkStatus.textContent = "", STATUS_TIME);
	}

	exportJson() {
		this.flush();
		download(new Blob([buildToJson(this.build)], { type: "application/json" }), `${fileName(this.build.title, "perk-tree")}.json`);
	}

	async savePng() {
		this.flush();
		try {
			const png = await perkTreePng(this.build, this.ds, this.tree, this.analysis, group => this.groupLabel(group));
			download(png, `${fileName(this.build.title, "perk-tree")}.png`);
		} catch (error) {
			console.error(error);
			this.setStatus("The picture could not be made.");
		}
	}

	// Saves the file's build as a new entry and opens it with its own dataset (the current one if that is not hosted)
	importJson() {
		const input = el("input");
		input.type = "file";
		input.accept = ".json,application/json";
		input.addEventListener("change", async () => {
			const file = input.files?.[0];
			if (!file) return;
			try {
				const build = buildFromJson(await file.text());
				const home = findDataset(this.datasetIndex, build.dataset) ?? this.ds.entry;
				build.dataset = home.id;
				build.datasetInfo = { ...build.datasetInfo, family: home.family, version: home.version, label: home.label };
				if (!storage.saveBuild(build)) {
					this.saveFailed = true;
					this.renderNotices();
					return;
				}
				location.assign(buildUrl(build));
			} catch (error) {
				if (!(error instanceof ShareError)) console.error(error);
				this.loadError = error instanceof ShareError ? error.message : "This file could not be read.";
				this.renderNotices();
			}
		});
		input.click();
	}

	// Title, author and description, above the tree

	heading() {
		return el("div", "planner-heading", [
			this.textField("title-input", "Untitled perk tree", this.build.title, 120, value => this.build.title = value),
			el("span", "by", "by"),
			this.textField("author-input", "Author", this.build.author, 60, value => this.build.author = value),
		]);
	}

	textField(className, placeholder, value, maxLength, set) {
		const input = el("input", className);
		input.type = "text";
		input.placeholder = placeholder;
		input.value = value;
		input.maxLength = maxLength;
		input.setAttribute("aria-label", placeholder);
		input.addEventListener("input", () => {
			set(input.value);
			this.scheduleSave();
		});
		return input;
	}

	description() {
		return noteField(this.ds, {
			value: this.build.description,
			className: "build-note",
			addLabel: "+ Add a description",
			placeholder: "What this perk tree is for: the brother, his role, the plan. Mention perks as [Name].",
			onInput: text => {
				this.build.description = text;
				this.scheduleSave();
			},
		});
	}

	renderNotices() {
		const notes = [];
		if (this.loadError) notes.push(this.loadError);
		if (this.fromLink) {
			notes.push([
				"Opened from a shared link. Your first change saves it to My builds.",
				button("Save to My builds", () => this.save()),
			]);
		}
		if (this.foreign) {
			notes.push(`This build was made with ${this.datasetLabel(this.foreign, this.build.datasetInfo?.label)}, `
				+ `which this site does not have (any more). It is shown with ${this.ds.entry.label}.`);
		}
		const missing = this.build.groups.filter(id => !this.ds.groupById.has(id)).length
			+ this.build.freeLancers.filter(lancer => !this.ds.perkById.has(lancer.perk)).length;
		if (missing) {
			notes.push(`${missing} ${missing === 1 ? "perk group or free lancer is" : "perk groups or free lancers are"} not in ${this.ds.entry.label}. `
				+ "They stay in the build, unused, and return with a dataset that has them.");
		}
		if (this.saveFailed) notes.push("Could not save: the browser's storage is full or disabled. Changes on this page will be lost.");
		this.notices.replaceChildren(...notes.map(content => el("p", "notice", content)));
	}

	datasetLabel(id, fallback) {
		return this.datasetIndex.datasets.find(d => d.id === id)?.label ?? findDataset(this.datasetIndex, id)?.label ?? fallback ?? id;
	}

	// Saving: shortly after the last change; a new build only once it differs from a new tree (a build from a link
	// at its first change, or with the notice's button). The link length follows every change

	scheduleSave() {
		clearTimeout(this.saveTimer);
		this.saveTimer = setTimeout(() => {
			this.saveTimer = 0;
			this.save();
			this.updateLinkLength();
		}, SAVE_DELAY);
	}

	flush() {
		if (!this.saveTimer) return;
		clearTimeout(this.saveTimer);
		this.saveTimer = 0;
		this.save();
	}

	save() {
		if (!this.saved && !this.fromLink && model.isUntouched(this.ds, this.build)) return;
		const failed = !storage.saveBuild(this.build);
		if (failed !== this.saveFailed) {
			this.saveFailed = failed;
			this.renderNotices();
		}
		if (!failed && !this.saved) {
			this.saved = true;
			this.fromLink = false;
			setUrlBuild(this.build.id);
			this.renderNotices();
		}
	}

	// Perk notes: an editor in the detail panel, a dot on the tile, the note beside the perk tooltip

	panelNote(perk) {
		return el("section", "panel-note", [
			el("h3", "panel-note-title", "Your note"),
			noteField(this.ds, {
				value: this.build.perkNotes[perk.id] ?? "",
				className: "perk-note-field",
				addLabel: "+ Add a note to this perk",
				placeholder: "Why this perk is in the tree. Mention perks as [Name].",
				onInput: text => {
					if (text) this.build.perkNotes[perk.id] = text;
					else delete this.build.perkNotes[perk.id];
					this.scheduleSave();
				},
				onDone: () => this.renderTree(),
			}),
		]);
	}

	// The perk note beside the perk tooltip; null without a note
	noteTooltip(perkId) {
		const note = perkId ? this.build.perkNotes[perkId] : null;
		if (!note) return null;
		return el("div", null, [el("div", "tt-title", "Note"), el("div", "note-text", renderNote(this.ds, note))]);
	}

	// Detail panel: below the perk, its state and what the planner can do with it, then the perk note. Built anew on every
	// change (changed()). A perk from groups does not repeat its groups: the perk group lines above name them

	panelExtension(perk) {
		this.panelPerk = perk.id;
		queueMicrotask(() => this.markTree());	// after showPerk has finished: the panel is open then
		const box = el("section", "plan-panel");
		this.panelActions(box, perk);
		box.append(this.panelNote(perk));
		return box;
	}

	panelActions(box, perk) {
		const entry = this.tree?.entries.get(perk.id);
		if (!entry) {
			box.append(
				el("p", "plan-panel-hint", "Not in the tree."),
				button("Add as free lancer", () => {
					model.addFreeLancer(this.ds, this.build, perk.id);
					this.changed();
				}),
			);
			return;
		}

		// The state as a banner; planner.css also gives the panel's perk icon the tree's look (grey, or the gold glow)
		const unlocked = this.build.taken.includes(perk.id);
		box.append(el("div", unlocked ? "plan-state is-unlocked" : "plan-state", [
			el("span", "plan-state-text", unlocked ? "✓ Unlocked" : "Not unlocked"),
			button(unlocked ? "Refund" : "Unlock", () => {
				model.toggleTaken(this.build, perk.id);
				this.changed();
			}),
		]), el("hr", "plan-rule"));

		const tiers = Array.from({ length: model.ROWS }, (_, i) => [String(i + 1), String(i + 1)]);
		const tierSwitch = switchButtons(tiers, String(entry.tier), value => {
			if (Number(value) === entry.tier && entry.freeLancer != null) return;
			model.setTier(this.build, perk.id, Number(value));
			this.changed();
		});
		tierSwitch.classList.add("plan-tiers");
		box.append(el("div", "plan-panel-row", [el("span", null, "Tier"), tierSwitch]));

		if (entry.freeLancer != null) {
			box.append(el("div", "plan-panel-row", [
				el("span", null, `${FREE_LANCER_MARK} Free lancer`),
				button("Remove", () => this.removeFreeLancer(perk)),
			]));
			if (this.analysis.lancers.find(lancer => lancer.perk === perk.id)?.free) {
				box.append(el("p", "plan-panel-hint", "Removable for free: an active perk group gives it on the same or a lower tier."));
			}
			const groups = this.lancerGroups(perk);
			if (groups) box.append(el("p", "plan-panel-label", "Its perk groups"), groups);
		} else {
			box.append(el("p", "plan-panel-hint", "Choosing another tier makes it a free lancer on that tier."));
		}
	}

	// A free lancer's named perk groups (the default group left out: it holds every perk), each with the perk's tier in it and
	// a button: "Add" and "Remove" turn the group on or off as in the chooser. The perk stays a free lancer either way:
	// once a group gives it, "Remove" on the free lancer row ends that (shown as "removable for free")
	lancerGroups(perk) {
		const groups = this.ds.groupsOf(perk).filter(group => group.name && group.id !== this.ds.defaultPerkGroup);
		if (!groups.length) return null;
		const list = el("ul", "plan-groups");
		for (const group of groups) {
			const active = this.build.groups.includes(group.id);
			const tier = model.tierInGroup(group, perk.id);
			const label = el("span", null, this.groupName(group));
			if (tier != null) label.append(` (Tier ${tier})`);
			list.append(el("li", active ? "is-active" : null, [
				label,
				active
					? button("Remove", () => this.toggleGroup(group.id))
					: button("Add", () => {
						model.turnOnGroup(this.build, group.id);
						this.changed();
					}),
			]));
		}
		return list;
	}

	// Removing an unlocked free lancer that no active group gives asks first: the perk leaves the tree
	async removeFreeLancer(perk) {
		if (this.build.taken.includes(perk.id) && model.leavesWithoutLancer(this.ds, this.build, perk.id)) {
			const choice = await choose({
				title: `Remove ${perk.name}?`,
				text: "It leaves the tree, and its perk point is refunded.",
				choices: [{ value: "remove", label: "Remove" }],
			});
			if (choice !== "remove") return;
		}
		model.removeFreeLancer(this.build, perk.id);
		this.changed();
	}

	// Chooser

	buildChooser() {
		const tabs = { perks: this.perksTab(), groups: this.groupsTab() };
		const showTab = tab => {
			for (const [id, node] of Object.entries(tabs)) node.hidden = id !== tab;
		};
		const tabSwitch = switchButtons(TABS, this.prefs.tab, tab => {
			this.prefs.tab = tab;
			storage.savePrefs(this.prefs);
			showTab(tab);
		});
		showTab(this.prefs.tab);

		const chooser = el("aside", "chooser parchment", [
			el("div", "chooser-head", tabSwitch),
			tabs.perks,
			tabs.groups,
		]);
		chooser.setAttribute("aria-label", "Chooser");
		chooser.addEventListener("click", event => this.chooserClick(event));
		chooser.addEventListener("mouseover", event => this.hint(this.hintedPerks(event.target)));
		chooser.addEventListener("mouseleave", () => this.hint([]));
		return chooser;
	}

	// Every perk by name, those outside the perk trees in a section at the bottom; filtered by the search only
	perksTab() {
		const list = el("div", "chooser-list");
		const outside = el("div", "chooser-list");
		this.perkRows = [];
		for (const perk of this.ds.perks) {	// sorted by name in the dataset
			const row = el("div", "chooser-perk", [
				image(this.ds, perk.icon, "", "perk-icon"),
				el("span", null, perk.name),
				el("span", "chooser-lancer", FREE_LANCER_MARK),	// shown on free lancers only (planner.css)
			]);
			row.dataset.perk = perk.id;	// hover: the perk tooltip
			(this.ds.hasPerkGroups && !this.ds.isTreePerk(perk) ? outside : list).append(row);
			this.perkRows.push({ perk, row });
		}
		const outsideSection = el("details", "chooser-outside", [el("summary", null, "Outside the perk trees"), outside]);
		outsideSection.hidden = !outside.childElementCount;
		const search = searchInput("Search names and descriptions", "", value => {
			this.query = value;
			const match = this.perkIndex.matcher({ query: value });
			for (const { perk, row } of this.perkRows) row.hidden = !match(perk);
		});
		return el("div", "chooser-tab", [search, list, outsideSection]);
	}

	// The named perk groups under their categories, as in the Trees view: name, then its perks by tier and name in one run.
	// The search works like the Perk Browser's Trees view: it searches the perks, and shows the groups with at least one
	// matching perk (a category without such a group hides its heading). Matching perks are not marked: the goal is the group
	groupsTab() {
		const box = el("div", "chooser-tab");
		this.groupRows = [];
		const sections = [];
		for (const [heading, groups] of this.perkIndex.groupSections()) {
			const headingNode = el("h3", "chooser-heading", heading);
			const rows = [];
			sections.push({ heading: headingNode, rows });
			box.append(headingNode);
			for (const group of groups) {
				const name = el("div", "chooser-group-name");
				if (this.ds.gfx(group.icon)) name.append(image(this.ds, group.icon, "", "group-icon"));
				name.append(this.groupName(group));

				const perks = el("div", "chooser-group-perks");
				for (const id of model.groupPerks(this.ds, group)) {
					const icon = image(this.ds, this.ds.perkById.get(id).icon, "", null);
					icon.dataset.perk = id;	// hover: the perk tooltip
					perks.append(icon);
				}
				const row = el("div", "chooser-group", [name, perks]);
				row.dataset.groupRow = group.id;
				box.append(row);
				rows.push(row);
				this.groupRows.push({ group, row });
			}
		}
		if (!this.groupRows.length) {
			box.append(el("p", "status", "This dataset has no perk groups."));
			return box;
		}
		const empty = el("p", "status", "No perk matches.");
		empty.hidden = true;
		const search = searchInput("Search names and descriptions", "", value => {
			const filtering = Boolean(value.trim());
			const match = this.perkIndex.matcher({ query: value });
			for (const { group, row } of this.groupRows) {
				row.hidden = filtering && !model.groupPerks(this.ds, group).some(id => match(this.ds.perkById.get(id)));
			}
			for (const { heading, rows } of sections) heading.hidden = rows.every(row => row.hidden);
			empty.hidden = this.groupRows.some(({ row }) => !row.hidden);
		});
		box.prepend(search);
		box.append(empty);
		return box;
	}

	// A click in the chooser never opens the detail panel: it would cover the chooser. A perk row adds its perk as a free
	// lancer, or removes that free lancer again; a perk only perk groups give does nothing
	chooserClick(event) {
		event.stopPropagation();
		const groupRow = event.target.closest("[data-group-row]");
		if (groupRow) {
			this.toggleGroup(groupRow.dataset.groupRow);
			return;
		}
		const perkRow = event.target.closest(".chooser-perk");
		if (!perkRow) return;
		const id = perkRow.dataset.perk;
		const entry = this.tree.entries.get(id);
		if (!entry) {
			model.addFreeLancer(this.ds, this.build, id);
			this.changed();
		} else if (entry.freeLancer != null) {
			this.removeFreeLancer(this.ds.perkById.get(id));
		}
	}

	// Turns a group on, or off if it is active; turning off asks first if unlocked perks would leave the tree (they are
	// refunded; free lancers and perks another active group gives stay)
	async toggleGroup(groupId) {
		if (!this.build.groups.includes(groupId)) {
			model.turnOnGroup(this.build, groupId);
			this.changed();
			return;
		}
		const leaving = model.takenLeaving(this.ds, this.build, groupId);
		if (leaving.length) {
			const label = this.perkIndex.groupLabels.get(groupId) ?? this.ds.groupById.get(groupId)?.name ?? groupId;
			const names = leaving.map(id => this.ds.perkById.get(id)?.name ?? id).join(", ");
			const choice = await choose({
				title: `Turn off ${label}?`,
				text: `These unlocked perks would leave the tree and be refunded: ${names}.`,
				choices: [{ value: "off", label: "Turn off and refund" }],
			});
			if (choice !== "off") return;
		}
		model.turnOffGroup(this.ds, this.build, groupId);
		this.changed();
	}

	// Perks already in the tree are dimmed, the free lancers among them marked (a click removes those). Active groups are marked
	renderChooserState() {
		for (const { perk, row } of this.perkRows) {
			const entry = this.tree.entries.get(perk.id);
			row.classList.toggle("in-tree", Boolean(entry));
			row.classList.toggle("is-lancer", entry?.freeLancer != null);
		}
		const active = new Set(this.build.groups);
		for (const { group, row } of this.groupRows) row.classList.toggle("is-active", active.has(group.id));
	}

	// What hovering in the chooser marks in the tree: a perk row its perk, a group row all perks of that group
	hintedPerks(target) {
		const perkRow = target.closest(".chooser-perk");
		if (perkRow) return [perkRow.dataset.perk];
		const groupRow = target.closest("[data-group-row]");
		const group = groupRow ? this.ds.groupById.get(groupRow.dataset.groupRow) : null;
		return group ? model.groupPerks(this.ds, group) : [];
	}

	// Marks perks in the tree the same way as the perk the detail panel shows
	hint(ids) {
		for (const node of this.treeBox.querySelectorAll(".is-hinted")) node.classList.remove("is-hinted");
		for (const id of ids) this.treeBox.querySelector(`.perk-tile[data-perk="${CSS.escape(id)}"]`)?.classList.add("is-hinted");
	}

	setLocked(on) {
		this.build.view.locked = on;
		this.scheduleSave();
		if (on) closePanel();
		this.applyLayout();
	}

	// A checkbox for a display setting of the build: saved with it, then the page drawn anew
	viewCheckbox(label, key) {
		return checkbox(label, this.build.view[key], on => {
			this.build.view[key] = on;
			this.scheduleSave();
			this.render();
		});
	}

	// The chooser shows unless the tree is locked
	applyLayout() {
		const open = !this.build.view.locked;
		this.chooser.hidden = !open;
		document.body.classList.toggle("chooser-open", open);
		document.body.classList.toggle("tree-locked", this.build.view.locked);
	}
}

// A labelled checkbox; onChange(checked) after every change
function checkbox(label, checked, onChange) {
	const box = el("input");
	box.type = "checkbox";
	box.checked = checked;
	box.addEventListener("change", () => onChange(box.checked));
	return el("label", "plan-check", [box, label]);
}

// One entry's tags: its category (mandatory in bold), then an extra tag if any
function tags(category, extra) {
	const node = el("span", "plan-tags", el("span", `is-${category}`, CATEGORY_LABELS[category]));
	if (extra) node.append(` · ${extra}`);
	return node;
}

// A row of the group and free lancer tables: the name, then its state
function tableRow(name, state) {
	return el("tr", null, [el("td", null, name), el("td", null, state)]);
}

// The build to show (like the tier list's pickList): ?build=<id> if saved, &new for a new one, else the newest saved build
// of this dataset (an old ID of this build counts), else a new one. A saved build of another dataset: one without perks
// moves here (the switcher was free for it); one with perks reloads with its own dataset ({ redirect: true }), or, if
// this site lacks that dataset, shows here unmoved (foreign)
function pickBuild(ds, index) {
	const params = new URLSearchParams(location.search);
	const fresh = () => ({ build: model.newBuild(ds), saved: false, foreign: null });
	if (params.has("new")) return fresh();

	const builds = storage.allBuilds();	// newest first
	const wanted = builds.find(b => b.id === params.get("build"));
	if (wanted) {
		const home = findDataset(index, wanted.dataset);
		if (home?.id === ds.entry.id) return { build: wanted, saved: true, foreign: null };
		if (!model.hasPerks(wanted)) {
			model.moveEmptyBuild(wanted, ds);
			storage.saveBuild(wanted);
			return { build: wanted, saved: true, foreign: null };
		}
		if (home) {
			location.replace(buildUrl({ ...wanted, dataset: home.id }));
			return { redirect: true };
		}
		return { build: wanted, saved: true, foreign: wanted.dataset };
	}
	const recent = builds.find(b => findDataset(index, b.dataset)?.id === ds.entry.id);
	if (recent) {
		recent.dataset = ds.entry.id;	// an old ID of this build: stored with the next change
		setUrlBuild(recent.id);
		return { build: recent, saved: true, foreign: null };
	}
	return fresh();
}

function buildName(build) {
	return build.title.trim() || "Untitled perk tree";
}

function buildUrl(build) {
	return `${datasetUrl("planner.html", build.dataset)}&build=${encodeURIComponent(build.id)}`;
}

// The saved build in the URL; a shared link's hash goes, so a reload opens the saved build
function setUrlBuild(id) {
	const url = new URL(location.href);
	url.searchParams.set("build", id);
	url.searchParams.delete("new");
	url.hash = "";
	history.replaceState(null, "", url);
}
