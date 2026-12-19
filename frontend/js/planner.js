// Perk Tree Planner (FRONTEND_PLAN.md, "Perk Tree Planner"): the perk tree in the centre, the chooser on the right.
// The tree is derived from the build (planner/model.js): active perk groups and free lancer perks. A click on a perk in the
// tree opens its detail panel (core/panel.js); a second click on the perk the panel shows toggles taken / not taken.
// The open tree is kept in local storage, written only when it changes (FRONTEND_PLAN.md, "Stored build record")
import { startPage } from "./core/page.js";
import { findDataset } from "./core/data.js";
import { perkTile, image } from "./core/perkview.js";
import { PerkIndex } from "./core/filters.js";
import { button, searchInput, switchButtons } from "./core/controls.js";
import { el } from "./core/dom.js";
import * as model from "./planner/model.js";
import * as storage from "./planner/storage.js";
import { choose } from "./planner/dialog.js";

const TABS = [["perks", "Perks"], ["groups", "Perk groups"]];
const PREF_DEFAULTS = { chooserOpen: true, tab: "groups" };
const FREE_LANCER_MARK = "◆";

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
		this.build = openBuild(ds, index);
		this.tree = null;
		this.query = "";
		this.saveFailed = false;
	}

	start() {
		this.treeBox = el("div", "plan-tree");
		this.treeBox.addEventListener("click", event => this.treeClick(event));
		this.summary = el("div", "plan-summary");
		this.showChooser = button("Show chooser", () => this.setChooser(true));
		this.main.replaceChildren(
			el("h1", "page-title", "Perk Tree Planner"),
			el("p", "page-intro", [
				"Plan a brother's perk tree: turn perk groups on in the chooser, add single perks, and mark the perks you take.",
				el("br"),
				"Click a perk in the tree for its details; click it again to take it or give it back.",
			]),
			el("div", "planner-toolbar", [button("New tree", () => this.newTree()), this.showChooser]),
			this.treeBox,
			el("p", "plan-legend", `${FREE_LANCER_MARK} Free lancer: a single perk, independent of perk groups`),
			this.summary,
		);
		this.chooser = this.buildChooser();
		document.body.append(this.chooser);
		this.setChooser(this.prefs.chooserOpen);
		this.render();
	}

	// After every change of the build: show it, then store it
	changed() {
		this.render();
		this.saveFailed = !storage.saveOpen(this.build);
		this.renderSummary();
	}

	render() {
		this.tree = model.deriveTree(this.ds, this.build);
		model.pruneTaken(this.build, this.tree);
		this.renderTree();
		this.renderChooserState();
		this.renderSummary();
	}

	// The pinned perk (its tile carries is-selected while the panel is open) stays marked across the re-render.
	// Badges sit in one corner box per tile: the free lancer mark now, a note mark later
	renderTree() {
		const selected = this.treeBox.querySelector(".is-selected")?.dataset.perk;
		const taken = new Set(this.build.taken);
		const rows = this.tree.rows.map((ids, i) => {
			const tiles = ids.map(id => {
				const tile = perkTile(this.ds, this.ds.perkById.get(id));
				tile.classList.toggle("is-taken", taken.has(id));
				tile.classList.toggle("is-selected", id === selected);
				const badges = [];
				if (this.tree.entries.get(id).freeLancer != null) badges.push(el("span", "badge", FREE_LANCER_MARK));
				if (badges.length) tile.append(el("span", "perk-badges", badges));
				return tile;
			});
			return el("div", "plan-row", [el("div", "plan-tier", `Tier ${i + 1}`), el("div", "plan-perks", tiles)]);
		});
		this.treeBox.replaceChildren(...rows);
	}

	renderSummary() {
		const lines = [el("p", null, `Perk points spent: ${this.build.taken.length} of ${this.ds.maxPerkPoints}`)];
		if (this.saveFailed) lines.push(el("p", "notice", "Could not save: the browser's storage is full or disabled. This tree is lost on reload."));
		this.summary.replaceChildren(...lines);
	}

	// The panel opens on every click on a perk (core/panel.js, on the document, after this handler).
	// A click on the perk it already shows toggles taken instead; the panel then shows it again
	treeClick(event) {
		const tile = event.target.closest(".perk-tile");
		if (!tile || !tile.classList.contains("is-selected") || !document.body.classList.contains("panel-open")) return;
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
			el("div", "chooser-head", [tabSwitch, button("Hide", () => this.setChooser(false))]),
			tabs.perks,
			tabs.groups,
		]);
		chooser.setAttribute("aria-label", "Chooser");
		chooser.addEventListener("click", event => this.chooserClick(event));
		chooser.addEventListener("mouseover", event => this.hint(event.target.closest(".chooser-perk")?.dataset.perk ?? null));
		chooser.addEventListener("mouseleave", () => this.hint(null));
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

	// The named perk groups under their categories, as in the Trees view: name, then its perks by tier and name in one run
	groupsTab() {
		const box = el("div", "chooser-tab");
		this.groupRows = [];
		for (const [heading, groups] of this.perkIndex.groupSections()) {
			box.append(el("h3", "chooser-heading", heading));
			for (const group of groups) {
				const name = el("div", "chooser-group-name");
				if (this.ds.gfx(group.icon)) name.append(image(this.ds, group.icon, "", "group-icon"));
				const label = el("span", null, this.perkIndex.groupLabels.get(group.id) ?? group.name);
				if (group.id !== this.ds.defaultPerkGroup) {	// the default group's tooltip is too tall to show
					label.className = "tt-link";
					label.dataset.group = group.id;
				}
				name.append(label);

				const perks = el("div", "chooser-group-perks");
				for (const id of model.groupPerks(this.ds, group)) {
					const icon = image(this.ds, this.ds.perkById.get(id).icon, "", null);
					icon.dataset.perk = id;	// hover: the perk tooltip
					perks.append(icon);
				}
				const row = el("div", "chooser-group", [name, perks]);
				row.dataset.groupRow = group.id;
				box.append(row);
				this.groupRows.push({ group, row });
			}
		}
		if (!this.groupRows.length) box.append(el("p", "status", "This dataset has no perk groups."));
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
				text: `These taken perks would leave the tree: ${names}. They can stay as free lancers, on the tier they have now.`,
				choices: [{ value: "keep", label: "Turn off, keep them as free lancers" }],
			});
			if (choice !== "keep") return;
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

	// Hovering a perk in the chooser marks it in the tree, the same way as the perk the detail panel shows
	hint(id) {
		for (const node of this.treeBox.querySelectorAll(".is-hinted")) node.classList.remove("is-hinted");
		if (id) this.treeBox.querySelector(`.perk-tile[data-perk="${CSS.escape(id)}"]`)?.classList.add("is-hinted");
	}

	setChooser(open) {
		this.prefs.chooserOpen = open;
		storage.savePrefs(this.prefs);
		this.chooser.hidden = !open;
		this.showChooser.hidden = open;
		document.body.classList.toggle("chooser-open", open);
	}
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
