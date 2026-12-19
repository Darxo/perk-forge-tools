// Compare: 2 or 3 datasets side by side, one row per perk, filtered by status: missing, different or equal (FRONTEND_PLAN.md, "Compare").
// ?ds=<id>,<id>[,<id>] in column order. A single ID (navigation links carry the current dataset) builds the default columns:
// the dataset, then the newest dataset of its family (itself if it is the newest; never a single column). &perk=<id>
// scrolls to that perk.
import { startMultiPage } from "./core/page.js";
import { loadDataset, findDataset, newestDataset } from "./core/data.js";
import { initTooltips } from "./core/tooltip.js";
import { perkCard, tooltipResolver } from "./core/perkview.js";
import { datasetSwitcher, modList, formatNote } from "./core/header.js";
import { PerkIndex } from "./core/filters.js";
import { button, searchInput } from "./core/controls.js";
import { el } from "./core/dom.js";
import { Comparison } from "./compare/differ.js";
import { highlightCards, highlightTooltip } from "./compare/highlight.js";
import { summaryStrip } from "./compare/summary.js";

const MAX_COLUMNS = 3;
const HIGHLIGHT_KEY = "perkforge.compare.highlight";
const SUMMARY_KEY = "perkforge.compare.summary";
const STATUS_KEY = "perkforge.compare.status.";	// + status ID, in sessionStorage

// Row status, the first that applies: a dataset lacks the perk; the present perks differ; all equal.
// checked: the default of its checkbox; changes are remembered for the session only (statusFilter)
const STATUSES = [
	{ id: "missing", label: "Missing", checked: true },
	{ id: "different", label: "Different", checked: true },
	{ id: "equal", label: "Equal", checked: false },
];

startMultiPage({
	tool: "compare",
	title: "Compare",
	async render({ index, main, fallbackId }) {
		const { ids, unknown } = readColumns(index, fallbackId);
		const datasets = await Promise.all(ids.map(id => loadDataset(index, id)));
		const comparison = datasets.length > 1 ? new Comparison(datasets) : null;

		// Cards carry their dataset (data-ds) and tooltips take it over from their link, so every link resolves in its own dataset.
		// A trail of tooltips starts at a link in a row: that row's columns are compared all along the trail.
		// A tooltip some of them cannot show (missing, or failed in the game) gives no information: it says so and marks nothing.
		// Else its words are compared with the same tooltip of the other columns, rendered but never shown
		const resolvers = datasets.map(ds => tooltipResolver(ds));
		let trail = null;
		initTooltips(anchor => {
			const row = anchor.closest(".compare-row");
			if (row) trail = row.dataset.columns?.split(",").map(Number) ?? null;
			const shownId = anchor.closest("[data-ds]")?.dataset.ds;
			const shown = datasets.findIndex(ds => ds.entry.id === shownId);
			const content = resolvers[shown]?.(anchor) ?? null;
			if (!content || !trail?.includes(shown)) return content;
			const others = trail.filter(i => i !== shown).map(column => ({ column, content: resolvers[column](anchor) }));
			const missing = others.filter(other => !other.content);
			if (missing.length) {
				content.prepend(el("div", "tt-missing", `Not in ${missing.map(m => datasets[m.column].entry.label).join(", ")}`));
			} else {
				highlightTooltip(comparison, { column: shown, content }, others);
			}
			return content;
		});

		const view = el("div", "compare");
		view.style.setProperty("--columns", datasets.length);
		view.append(columnHeads(index, ids, datasets));

		main.replaceChildren(
			el("h1", "page-title", "Compare"),
			el("p", "page-intro", "Perks of different versions and mods side by side, chosen by status: missing from a dataset, "
				+ "different (including the nested tooltips of skills), or equal. "
				+ "A highlighted skill leads to a tooltip that differs, or to one that differs further down. "
				+ "The summary lists the changes as text, step by step from column to column."),
			...unknown.map(id => el("p", "notice", `Dataset "${id}" is not available.`)),
		);

		if (datasets.length < 2) {
			view.append(el("p", "status", "Choose a second dataset to compare with."));
			main.append(el("div", "compare-toolbar", addColumn(index, ids)), view);
			return datasets[0];
		}

		// One list, sorted by the name in the leftmost column that has the perk (names may differ between datasets).
		// Rows are built when first shown: equal perks, hidden by default, cost nothing until asked for
		const entries = comparison.perkRows().map(entry => ({
			...entry,
			status: entry.perks.includes(null) ? "missing" : entry.differs ? "different" : "equal",
			outside: isOutside(datasets, entry.perks),
			name: entry.perks.find(Boolean).name,
			row: null,
		}));
		entries.sort((a, b) => a.name.localeCompare(b.name));

		const list = el("div", "compare-list");
		const outsideList = el("div", "compare-list");
		const outsideSummary = el("summary");
		const outsideSection = el("details", "compare-outside", [outsideSummary, outsideList]);
		const empty = el("p", "status compare-empty");
		view.append(empty, list, outsideSection);

		const filters = new Map(STATUSES.map(status => [status.id, statusFilter(status)]));
		const linked = entries.find(e => e.id === new URLSearchParams(location.search).get("perk"));
		if (linked) filters.get(linked.status).box.checked = true;	// a linked perk always shows

		// A row matches the search if the perk matches in any of its datasets; the counts are of the matching rows
		const perkIndexes = datasets.map(ds => new PerkIndex(ds));
		let query = "";
		const update = () => {
			const matchers = perkIndexes.map(perkIndex => perkIndex.matcher({ query }));
			const counts = { missing: 0, different: 0, equal: 0 };
			const shown = [];
			for (const entry of entries) {
				if (!entry.perks.some((perk, i) => perk && matchers[i](perk))) continue;
				counts[entry.status]++;
				if (filters.get(entry.status).box.checked) shown.push(entry);
			}
			for (const [id, filter] of filters) filter.text.data = `${filter.label} (${counts[id]})`;

			const rows = part => part.map(entry => entry.row ??= perkRow(datasets, entry, comparison));
			list.replaceChildren(...rows(shown.filter(entry => !entry.outside)));
			outsideList.replaceChildren(...rows(shown.filter(entry => entry.outside)));

			const inside = list.childElementCount;
			const outside = outsideList.childElementCount;
			outsideSection.hidden = outside === 0;
			outsideSummary.textContent = `Perks outside the perk trees (${outside}): mostly NPC-only, some granted by other perks or events`;
			if (inside === 0 && outside > 0) outsideSection.open = true;	// the only matches: show them
			empty.hidden = inside + outside > 0;
			if (query.trim()) empty.textContent = "No perk matches.";
			else if (counts.missing + counts.different === 0) empty.textContent = "These datasets have no differences.";
			else empty.textContent = "No perk has a checked status.";
		};
		for (const filter of filters.values()) filter.box.addEventListener("change", update);

		const search = searchInput("Search names and descriptions", "", value => {
			query = value;
			update();
		});
		const toolbar = el("div", "compare-toolbar", [search, ...Array.from(filters.values(), f => f.element)]);
		if (ids.length < MAX_COLUMNS) toolbar.append(addColumn(index, ids));
		const switches = el("div", "compare-toolbar", [
			bodyToggle("Highlight differences", "highlight-diff", HIGHLIGHT_KEY, true),
			bodyToggle("Show summary", "show-summary", SUMMARY_KEY, false),
		]);
		main.append(toolbar, switches, view);
		update();
		if (linked) showLinked(linked, outsideSection);
		return datasets[datasets.length === MAX_COLUMNS ? 1 : 0];
	},
});

// Dataset IDs of the columns. An old ID finds the build of its family and version (findDataset); IDs with no readable
// dataset are reported. Fewer than 2 found: the default columns around the first one (or the fallback).
// The link is rewritten whenever it differs, so it shows what is on the page
function readColumns(index, fallbackId) {
	const params = new URLSearchParams(location.search);
	const requested = (params.get("ds") ?? "").split(",").filter(Boolean);
	const found = requested.map(id => findDataset(index, id)?.id ?? null);
	const unknown = requested.filter((_, i) => !found[i]);
	const known = found.filter(Boolean).slice(0, MAX_COLUMNS);

	const ids = known.length > 1 ? known : defaultColumns(index, known[0] ?? fallbackId);
	if (ids.join(",") !== requested.join(",")) history.replaceState(null, "", columnsUrl(ids, params.get("perk")));
	return { ids, unknown };
}

// Two columns: the dataset left, the newest readable dataset of its family right (newest version, newest build). Already
// the newest: itself on the right too. Nothing differs then, but two columns invite choosing another dataset in one of them
function defaultColumns(index, id) {
	const entry = index.datasets.find(d => d.id === id);
	const newest = newestDataset(index, d => d.family === entry.family) ?? entry;
	return [entry.id, newest.id];
}

// Relative link: only the query changes. Commas stay readable
function columnsUrl(ids, perk = null) {
	return `?ds=${ids.map(encodeURIComponent).join(",")}${perk ? `&perk=${encodeURIComponent(perk)}` : ""}`;
}

// Other columns: a new page load, so the link always matches the page
function showColumns(ids) {
	location.assign(columnsUrl(ids));
}

function columnHeads(index, ids, datasets) {
	const heads = el("div", "compare-heads");
	datasets.forEach((ds, i) => {
		const replace = id => showColumns(ids.map((old, j) => j === i ? id : old));
		const head = el("div", "compare-head", datasetSwitcher(index, ds.entry, replace));
		if (ids.length === MAX_COLUMNS) {
			const remove = button("×", () => showColumns(ids.filter((_, j) => j !== i)), "control compare-remove");
			remove.title = "Remove this column";
			head.append(remove);
		}
		head.append(modList(ds));
		heads.append(head);
	});
	return heads;
}

// Dropdown of every dataset, grouped by family; choosing one adds it as the rightmost column.
// Datasets in a format this site cannot read are greyed out
function addColumn(index, ids) {
	const select = el("select", "control");
	select.setAttribute("aria-label", "Add a dataset");
	select.append(new Option("+ Add dataset", ""));
	for (const family of index.families) {
		const group = el("optgroup");
		group.label = family.label;
		for (const d of index.datasets.filter(d => d.family === family.id)) {
			const option = new Option(d.readable ? d.label : `${d.label} (${formatNote(d.formatVersion)})`, d.id);
			option.disabled = !d.readable;
			group.append(option);
		}
		select.append(group);
	}
	select.addEventListener("change", () => {
		if (select.value) showColumns([...ids, select.value]);
	});
	return select;
}

// Checkbox of one row status; its label text gets the count of matching rows
// Remembered for the session (sessionStorage): switching a column loads the page anew and keeps them; a new tab starts
// with the defaults, so an unticked Different never hides differences for good
function statusFilter({ id, label, checked }) {
	const key = STATUS_KEY + id;
	const box = el("input");
	box.type = "checkbox";
	box.checked = readSwitch(key, checked, "sessionStorage");
	box.addEventListener("change", () => saveSwitch(key, box.checked, "sessionStorage"));
	const text = document.createTextNode(label);
	return { box, text, label, element: el("label", "compare-toggle", [box, text]) };
}

// A switch for the whole page, remembered: a class on <body> (which holds the tooltips too) that compare.css reacts to.
// "Highlight differences" only tints marks that are always there; "Show summary" shows strips that are always built
function bodyToggle(label, className, key, fallback) {
	const box = el("input");
	box.type = "checkbox";
	box.checked = readSwitch(key, fallback);
	const apply = () => document.body.classList.toggle(className, box.checked);
	box.addEventListener("change", () => {
		apply();
		saveSwitch(key, box.checked);
	});
	apply();
	return el("label", "compare-toggle", [box, label]);
}

// The fallback unless switched; storage may be disabled (private modes, settings), so even reaching it is tried.
// area: "localStorage" (remembered) or "sessionStorage" (for the session)
function readSwitch(key, fallback, area = "localStorage") {
	try {
		const value = window[area].getItem(key);
		return value === null ? fallback : value === "1";
	} catch {
		return fallback;
	}
}

function saveSwitch(key, on, area = "localStorage") {
	try {
		window[area].setItem(key, on ? "1" : "0");
	} catch {
		// not remembered; the next visit starts with the default
	}
}

// Outside the perk trees in every dataset that has the perk and has perk groups
// (Vanilla before format 2 has none: it does not count either way)
function isOutside(datasets, perks) {
	const inTrees = perks.flatMap((perk, i) => perk && datasets[i].hasPerkGroups ? [datasets[i].isTreePerk(perk)] : []);
	return inTrees.length > 0 && !inTrees.includes(true);
}

// One cell per column: the perk's card, or a placeholder where the dataset lacks the perk.
// Rows with 2 or more cards are marked (highlight.js), remember their columns for the tooltip trail,
// and get a summary strip below the cards if their perks differ (summary.js)
function perkRow(datasets, entry, comparison) {
	const row = el("div", "compare-row");
	const cards = [];
	datasets.forEach((ds, i) => {
		const perk = entry.perks[i];
		let cell;
		if (perk) {
			const card = perkCard(ds, perk);
			cards.push({ ds, perk, card, column: i });
			cell = el("div", "compare-cell", card);
		} else {
			cell = el("div", "compare-cell compare-missing", `Not in ${ds.entry.label}`);
		}
		cell.dataset.ds = ds.entry.id;
		row.append(cell);
	});
	if (cards.length > 1) {
		row.dataset.columns = cards.map(c => c.column).join(",");
		highlightCards(comparison, cards);
		const summary = comparison.summary(entry.perks);
		if (summary) row.append(summaryStrip(summary, datasets));
	}
	return row;
}

// &perk=<id>: mark that perk's cards and scroll to them. Its status was checked before the first update, so its row is built
function showLinked(entry, outsideSection) {
	if (entry.outside) outsideSection.open = true;
	for (const card of entry.row.querySelectorAll(".perk-card")) card.classList.add("is-selected");
	entry.row.scrollIntoView({ block: "center" });
}
