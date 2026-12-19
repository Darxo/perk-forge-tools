// Perk Tree Planner (FRONTEND_PLAN.md, "Perk Tree Planner"): the perk tree in the centre, the chooser on the right,
// the derived information below the tree (planner/analysis.js).
// The tree is derived from the build (planner/model.js): active perk groups and free lancer perks. A click on a perk in the
// tree opens its detail panel (core/panel.js) with the planner's actions; a second click on the perk the panel shows unlocks
// or refunds it. The chooser is always open; "Lock tree" hides it, and a click unlocks or refunds directly.
// The open tree is kept in local storage, written only when it changes (FRONTEND_PLAN.md, "Stored build record").
// Wording: the page says unlock / refund, like the game; the code and the build record say taken
import { startPage } from "./core/page.js";
import { findDataset } from "./core/data.js";
import { perkTile, image } from "./core/perkview.js";
import { setPanelExtension, showPerk, closePanel } from "./core/panel.js";
import { PerkIndex } from "./core/filters.js";
import { button, searchInput, switchButtons } from "./core/controls.js";
import { el } from "./core/dom.js";
import * as model from "./planner/model.js";
import { analyze } from "./planner/analysis.js";
import * as storage from "./planner/storage.js";
import { choose } from "./planner/dialog.js";

const TABS = [["groups", "Perk groups"], ["perks", "Perks"]];
const PREF_DEFAULTS = { tab: "groups", locked: false, showWarnings: true, showAnalysis: true };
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
	render({ ds, index, main }) {
		new PlannerPage(ds, index, main).start();
	},
});

class PlannerPage {
	constructor(ds, index, main) {
		this.ds = ds;
		this.main = main;
		this.perkIndex = new PerkIndex(ds);
		this.prefs = storage.loadPrefs(PREF_DEFAULTS);
		if (!TABS.some(([id]) => id === this.prefs.tab)) this.prefs.tab = PREF_DEFAULTS.tab;
		delete this.prefs.chooserOpen;	// stored by earlier versions: the chooser could be hidden then
		delete this.prefs.enforceTierOrder;	// stored by earlier versions: a checkbox then
		this.build = openBuild(ds, index);
		this.tree = null;
		this.analysis = null;
		this.query = "";	// chooser search
		this.treeQuery = "";	// tree search
		this.saveFailed = false;
		this.panelPerk = null;	// the perk the detail panel shows (set whenever it opens, see panelExtension)
	}

	start() {
		this.treeBox = el("div", "plan-tree");
		this.treeBox.addEventListener("click", event => this.treeClick(event));
		this.info = el("div", "plan-info-area");
		const treeSearch = searchInput("Search the tree", "", value => {
			this.treeQuery = value;
			this.markTree();
		});
		const lock = checkbox("Lock tree", this.prefs.locked, on => this.setLocked(on));
		lock.title = "Hides the chooser; a click on a perk unlocks or refunds it";
		const warnings = this.prefCheckbox("Show warnings", "showWarnings");
		warnings.title = "Warns if the unlocked perks cannot be unlocked in any order (a perk on tier N needs N−1 perks before it): below the tree, and with a ! on the perks";
		const analysis = this.prefCheckbox("Show analysis", "showAnalysis");
		analysis.title = "The active perk groups and free lancers with their state, below the tree";

		this.main.replaceChildren(
			el("h1", "page-title", "Perk Tree Planner"),
			el("p", "page-intro", [
				"Plan a brother's perk tree: turn perk groups on in the chooser, add single perks, and unlock the perks you want.",
				el("br"),
				"Click a perk in the tree for its details; click it again to unlock or refund it.",
			]),
			el("div", "planner-toolbar", [button("New tree", () => this.newTree()), treeSearch, lock, warnings, analysis]),
			this.treeBox,
			this.info,
		);
		this.chooser = this.buildChooser();
		document.body.append(this.chooser);
		setPanelExtension(perk => this.panelExtension(perk));
		// The panel closes without telling (Esc, ×): the marks that depend on it follow the body's panel-open class
		new MutationObserver(() => this.markTree()).observe(document.body, { attributes: true, attributeFilter: ["class"] });
		this.applyLayout();
		this.render();
	}

	// After every change of the build: show it, refresh the open detail panel, then store it
	changed() {
		this.render();
		if (this.panelPerk && document.body.classList.contains("panel-open")) {
			const perk = this.ds.perkById.get(this.panelPerk);
			if (perk) showPerk(this.ds, perk);
		}
		this.saveFailed = !storage.saveOpen(this.build);
		this.renderInfo();
	}

	render() {
		this.tree = model.deriveTree(this.ds, this.build);
		model.pruneTaken(this.build, this.tree);
		this.analysis = analyze(this.ds, this.build, this.tree);
		this.renderTree();
		this.renderChooserState();
		this.renderInfo();
	}

	// The pinned perk (its tile carries is-selected while the panel is open) stays marked across the re-render.
	// Badges sit in one corner box per tile: free lancer, unreachable by the tier order (a warning; a note mark later)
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
				if (this.tree.entries.get(id).freeLancer != null) badges.push(el("span", "badge", FREE_LANCER_MARK));
				if (unreachable.has(id)) badges.push(el("span", "badge badge-warn", WARNING_MARK));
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
		return ENFORCE_TIER_ORDER && this.prefs.showWarnings;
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
		if (this.saveFailed) parts.push(el("p", "notice", "Could not save: the browser's storage is full or disabled. This tree is lost on reload."));

		const listed = this.prefs.showAnalysis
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
		if (this.prefs.locked) {
			event.stopPropagation();
		} else if (!tile.classList.contains("is-selected") || !document.body.classList.contains("panel-open")) {
			return;
		}
		model.toggleTaken(this.build, tile.dataset.perk);
		this.changed();
	}

	async newTree() {
		if (!model.isUntouched(this.ds, this.build)) {
			const choice = await choose({
				title: "Start a new tree?",
				text: "The current tree is not saved anywhere else and will be lost.",
				choices: [{ value: "new", label: "Start a new tree" }],
			});
			if (choice !== "new") return;
		}
		this.build = model.newBuild(this.ds);
		this.changed();
	}

	// Detail panel: below the perk, its state and what the planner can do with it. Built anew on every change (changed()).
	// The perk's groups are not repeated here: the perk group lines above name them; they are turned off in the chooser

	panelExtension(perk) {
		this.panelPerk = perk.id;
		queueMicrotask(() => this.markTree());	// after showPerk has finished: the panel is open then
		const box = el("section", "plan-panel");
		const entry = this.tree?.entries.get(perk.id);
		if (!entry) {
			box.append(
				el("p", "plan-panel-hint", "Not in the tree."),
				button("Add as free lancer", () => {
					model.addFreeLancer(this.ds, this.build, perk.id);
					this.changed();
				}),
			);
			return box;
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
		return box;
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
			const row = el("div", "chooser-perk", [image(this.ds, perk.icon, "", "perk-icon"), el("span", null, perk.name)]);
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

	// A click in the chooser never opens the detail panel: it would cover the chooser
	chooserClick(event) {
		event.stopPropagation();
		const groupRow = event.target.closest("[data-group-row]");
		if (groupRow) {
			this.toggleGroup(groupRow.dataset.groupRow);
			return;
		}
		const perkRow = event.target.closest(".chooser-perk");
		if (perkRow && !this.tree.entries.has(perkRow.dataset.perk)) {
			model.addFreeLancer(this.ds, this.build, perkRow.dataset.perk);
			this.changed();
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

	// Perks already in the tree cannot be added; their rows are dimmed. Active groups are marked
	renderChooserState() {
		for (const { perk, row } of this.perkRows) row.classList.toggle("in-tree", this.tree.entries.has(perk.id));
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
		this.prefs.locked = on;
		storage.savePrefs(this.prefs);
		if (on) closePanel();
		this.applyLayout();
	}

	// A checkbox for a display setting: stored, then the page drawn anew
	prefCheckbox(label, key) {
		return checkbox(label, this.prefs[key], on => {
			this.prefs[key] = on;
			storage.savePrefs(this.prefs);
			this.render();
		});
	}

	// The chooser shows unless the tree is locked
	applyLayout() {
		const open = !this.prefs.locked;
		this.chooser.hidden = !open;
		document.body.classList.toggle("chooser-open", open);
		document.body.classList.toggle("tree-locked", this.prefs.locked);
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

// The stored open tree if it belongs to this dataset (an old ID of this build counts), else a new tree.
// A new tree is not stored before its first change, so the stored one survives a visit with another dataset
function openBuild(ds, index) {
	const stored = storage.loadOpen();
	if (stored && findDataset(index, stored.dataset)?.id === ds.entry.id) {
		stored.dataset = ds.entry.id;
		return stored;
	}
	return model.newBuild(ds);
}
