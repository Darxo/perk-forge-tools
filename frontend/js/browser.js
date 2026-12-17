// Perk Browser: every perk of the dataset as cards (List) or in its perk group trees (Trees), with search and filters.
// View, search and filters are kept in the URL, so a filtered view can be shared; ?perk=<id> pins that perk in the panel.
import { startPage } from "./core/page.js";
import { perkCard, perkTile } from "./core/perkview.js";
import { showPerk } from "./core/panel.js";
import { PerkIndex, OUTSIDE } from "./core/filters.js";
import { el } from "./core/dom.js";

startPage({
	tool: "browser",
	title: "Perk Browser",
	render({ ds, main }) {
		const index = new PerkIndex(ds);
		const state = readState(ds, index);
		const list = listView(ds);
		const trees = ds.hasPerkGroups ? treesView(ds, index) : null;
		const count = el("p", "result-count");

		// Builds nothing: only hides and shows what listView and treesView built once
		const update = () => {
			writeState(state);
			const match = index.matcher(state);
			list.root.hidden = state.view !== "list";
			if (trees) trees.root.hidden = state.view !== "trees";
			const [shown, total] = state.view === "trees" ? updateTrees(trees, state, match) : updateList(list, match);
			count.textContent = shown === total ? `${total} perks` : `${shown} of ${total} perks`;
		};

		main.replaceChildren(
			el("h1", "page-title", "Perk Browser"),
			el("p", "page-intro", "Hover a link for details, click a perk to pin it."),
			toolbar(ds, index, state, update),
			count,
			list.root,
		);
		if (trees) main.append(trees.root);
		update();
		openLinkedPerk(ds, list);
	},
});

// URL parameters: view, q, group, type, req. Values the dataset does not know are dropped
function readState(ds, index) {
	const params = new URLSearchParams(location.search);
	const pick = (value, options) => options.some(o => o.value === value) ? value : "";
	return {
		view: params.get("view") === "trees" && ds.hasPerkGroups ? "trees" : "list",
		query: params.get("q") ?? "",
		group: pick(params.get("group"), index.groupOptions),
		section: index.sections.includes(params.get("type")) ? params.get("type") : "",
		requirement: pick(params.get("req"), index.requirementOptions),
	};
}

function writeState(state) {
	const url = new URL(location.href);
	const set = (key, value) => value ? url.searchParams.set(key, value) : url.searchParams.delete(key);
	set("view", state.view === "trees" ? "trees" : "");
	set("q", state.query.trim());
	set("group", state.group);
	set("type", state.section);
	set("req", state.requirement);
	history.replaceState(null, "", url);
}

// Search bar, view switch, filters (each only if the dataset has the data for it), reset
function toolbar(ds, index, state, update) {
	const search = el("input", "control search-input");
	search.type = "search";
	search.placeholder = "Search names and descriptions";
	search.setAttribute("aria-label", "Search");
	search.value = state.query;
	search.addEventListener("input", () => {
		state.query = search.value;
		update();
	});

	const bar = el("div", "browser-toolbar", search);
	if (ds.hasPerkGroups) bar.append(viewSwitch(state, update));
	if (index.groupOptions.length) {
		bar.append(filterSelect("Perk group", "All perk groups", index.groupOptions, state, "group", update));
	}
	if (index.sections.length) {
		const options = index.sections.map(s => ({ value: s, label: s }));
		bar.append(filterSelect("Effect type", "All effect types", options, state, "section", update));
	}
	if (index.requirementOptions.length) {
		bar.append(filterSelect("Requirement", "All requirements", index.requirementOptions, state, "requirement", update));
	}

	const reset = el("button", "control", "Reset");
	reset.type = "button";
	reset.addEventListener("click", () => {
		Object.assign(state, { query: "", group: "", section: "", requirement: "" });
		search.value = "";
		for (const select of bar.querySelectorAll("select")) select.value = "";
		update();
	});
	bar.append(reset);
	return bar;
}

function viewSwitch(state, update) {
	const box = el("div", "view-switch");
	for (const [value, label] of [["list", "List"], ["trees", "Trees"]]) {
		const button = el("button", "control", label);
		button.type = "button";
		button.dataset.view = value;
		button.setAttribute("aria-pressed", String(state.view === value));
		button.addEventListener("click", () => {
			state.view = value;
			for (const b of box.children) b.setAttribute("aria-pressed", String(b.dataset.view === value));
			update();
		});
		box.append(button);
	}
	return box;
}

function filterSelect(label, allLabel, options, state, key, update) {
	const select = el("select", "control");
	select.setAttribute("aria-label", label);
	select.append(new Option(allLabel, ""));
	for (const option of options) select.append(new Option(option.label, option.value));
	select.value = state[key];
	select.addEventListener("change", () => {
		state[key] = select.value;
		update();
	});
	return select;
}

// List view: tree perks as cards, perks outside the perk trees in a collapsible section
function listView(ds) {
	const treeList = el("div", "perk-list");
	const otherList = el("div", "perk-list");
	const entries = [];
	for (const perk of ds.perks) {
		const outside = ds.hasPerkGroups && !ds.isTreePerk(perk);
		const card = perkCard(ds, perk);
		(outside ? otherList : treeList).append(card);
		entries.push({ perk, card, outside });
	}
	const otherSummary = el("summary");
	const other = el("details", "other-perks", [otherSummary, otherList]);
	const empty = el("p", "status", "No perk matches.");
	return { root: el("div", null, [empty, treeList, other]), entries, treeList, other, otherSummary, empty };
}

function updateList(view, match) {
	let inTrees = 0;
	let outside = 0;
	for (const { perk, card, outside: isOutside } of view.entries) {
		card.hidden = !match(perk);
		if (!card.hidden) isOutside ? outside++ : inTrees++;
	}
	view.treeList.hidden = inTrees === 0;
	view.other.hidden = outside === 0;
	view.otherSummary.textContent = `Perks outside the perk trees (${outside}): mostly NPC-only, some granted by other perks or events`;
	if (inTrees === 0 && outside > 0) view.other.open = true;	// the only matches: show them
	view.empty.hidden = inTrees + outside > 0;
	return [inTrees + outside, view.entries.length];
}

// Trees view, like Dynamic Perks' perk group overview: one row per perk group, one column per tier,
// groups under their categories in the game's order, then the named groups in no category ("Special")
function treesView(ds, index) {
	const named = ds.perkGroups.filter(g => g.name);	// unnamed groups are no perk trees (e.g. enemy weapon groups)
	const tiers = Math.max(1, ...named.map(g => g.tree.length));
	const label = group => index.groupLabels.get(group.id) ?? group.name;

	const sections = [];
	const placed = new Set();
	for (const category of ds.perkGroupCategories) {
		const groups = category.groups.map(id => ds.groupById.get(id)).filter(g => g?.name);
		for (const group of groups) placed.add(group.id);
		if (groups.length) sections.push([category.name, groups]);
	}
	const rest = named.filter(g => !placed.has(g.id)).sort((a, b) => label(a).localeCompare(label(b)));
	if (rest.length) sections.push([sections.length ? "Special" : "Perk groups", rest]);

	const table = el("div", "tree-table parchment");
	table.style.setProperty("--tiers", tiers);
	const tierHead = el("div", "tree-tier-head", el("span"));
	for (let i = 1; i <= tiers; i++) tierHead.append(el("span", null, String(i)));
	table.append(tierHead);

	const blocks = [];
	for (const [name, groups] of sections) {
		const heading = el("h2", "tree-category", name);
		const rows = groups.map(group => groupRow(ds, group, label(group), tiers));
		table.append(heading, ...rows.map(r => r.row));
		blocks.push({ heading, rows });
	}
	const empty = el("p", "status");
	return { root: el("div", null, [empty, table]), table, blocks, empty };
}

function groupRow(ds, group, label, tiers) {
	const name = el("div", "tree-group-name");
	name.dataset.group = group.id;	// hover: the game's perk group tooltip
	const src = ds.gfx(group.icon);
	if (src) {
		const icon = el("img", "tree-icon");
		icon.alt = "";
		icon.src = src;
		name.append(icon);
	}
	name.append(el("span", "tt-link", label));

	const row = el("div", "tree-row", name);
	const tiles = [];
	for (let i = 0; i < tiers; i++) {
		const cell = el("div", "tree-cell");
		for (const id of group.tree[i] ?? []) {
			const perk = ds.perkById.get(id);
			if (!perk) continue;
			const tile = perkTile(ds, perk);
			cell.append(tile);
			tiles.push({ perk, tile });
		}
		row.append(cell);
	}
	return { group, row, tiles };
}

// Non-matching perks are dimmed, so each row keeps its shape. Rows without a match are hidden while filtering,
// and so are category headings without a visible row
function updateTrees(view, state, match) {
	const filtering = Boolean(state.query.trim() || state.section || state.requirement);
	const all = new Set();
	const shown = new Set();
	for (const block of view.blocks) {
		for (const { group, row, tiles } of block.rows) {
			const matching = [];
			for (const { perk, tile } of tiles) {
				all.add(perk);
				const ok = match(perk);
				tile.classList.toggle("is-dimmed", !ok);
				if (ok) matching.push(perk);
			}
			row.hidden = state.group ? group.id !== state.group : filtering && !matching.length;
			if (!row.hidden) for (const perk of matching) shown.add(perk);
		}
		block.heading.hidden = block.rows.every(r => r.row.hidden);
	}
	const anyRow = view.blocks.some(b => !b.heading.hidden);
	view.table.hidden = !anyRow;
	view.empty.hidden = anyRow;
	view.empty.textContent = state.group === OUTSIDE
		? "Perks outside the perk trees have no tree. The List view shows them."
		: "No perk matches.";
	return [shown.size, all.size];
}

// ?perk=<id>: pin that perk in the panel and scroll to it
function openLinkedPerk(ds, list) {
	const perk = ds.perkById.get(new URLSearchParams(location.search).get("perk"));
	if (!perk) return;
	if (list.entries.some(e => e.perk === perk && e.outside)) list.other.open = true;
	showPerk(ds, perk);
	const key = CSS.escape(perk.id);
	const target = [...document.querySelectorAll(`[data-perk-id="${key}"], .perk-tile[data-perk="${key}"]`)]
		.find(node => node.offsetParent);	// the first one that is visible
	target?.scrollIntoView({ block: "center" });
}
