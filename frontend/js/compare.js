// Compare: 2 or 3 datasets side by side, one row per perk that is not the same in all of them (FRONTEND_PLAN.md, "Compare").
// ?ds=<id>,<id>[,<id>] in column order. A single ID (navigation links carry the current dataset) builds the default columns:
// the next older version of its family, the dataset, the newest version of its family. &perk=<id> scrolls to that perk.
import { startMultiPage } from "./core/page.js";
import { loadDataset } from "./core/data.js";
import { initTooltips } from "./core/tooltip.js";
import { perkCard, tooltipResolver } from "./core/perkview.js";
import { datasetSwitcher, modList } from "./core/header.js";
import { PerkIndex } from "./core/filters.js";
import { searchInput } from "./core/controls.js";
import { el } from "./core/dom.js";
import { Comparison } from "./compare/differ.js";

const MAX_COLUMNS = 3;

startMultiPage({
	tool: "compare",
	title: "Compare",
	async render({ index, main, fallbackId }) {
		const { ids, unknown } = readColumns(index, fallbackId);
		const datasets = await Promise.all(ids.map(id => loadDataset(index, id)));

		// Cards carry their dataset (data-ds) and tooltips take it over from their link, so every link resolves in its own dataset
		const resolvers = new Map(datasets.map(ds => [ds.entry.id, tooltipResolver(ds)]));
		initTooltips(anchor => resolvers.get(anchor.closest("[data-ds]")?.dataset.ds)?.(anchor) ?? null);

		const view = el("div", "compare");
		view.style.setProperty("--columns", datasets.length);
		view.append(columnHeads(index, ids, datasets));

		main.replaceChildren(
			el("h1", "page-title", "Compare"),
			el("p", "page-intro", "Perks of different versions and mods side by side. "
				+ "Perks that are the same in every chosen dataset, including their nested tooltips, are left out."),
			...unknown.map(id => el("p", "notice", `Dataset "${id}" is not available.`)),
		);

		if (datasets.length < 2) {
			view.append(el("p", "status", "Choose a second dataset to compare with."));
			main.append(el("div", "compare-toolbar", addColumn(index, ids)), view);
			return datasets[0];
		}

		const compared = [];	// in 2 or more of the datasets, and not the same in all of them
		const single = [];	// in only one of the datasets
		let same = 0;
		for (const entry of new Comparison(datasets).perkRows()) {
			const present = entry.perks.filter(Boolean).length;
			if (present > 1 && !entry.differs) {
				same++;
				continue;
			}
			(present > 1 ? compared : single).push({ ...entry, row: perkRow(datasets, entry) });
		}

		const singleSummary = el("summary");
		const singleSection = el("details", "compare-only", [singleSummary, ...single.map(e => e.row)]);
		const empty = el("p", "status");
		const count = el("p", "compare-count");
		view.append(empty, ...compared.map(e => e.row), singleSection);

		// A row matches if the perk matches in any of its datasets
		const perkIndexes = datasets.map(ds => new PerkIndex(ds));
		const update = query => {
			const matchers = perkIndexes.map(perkIndex => perkIndex.matcher({ query }));
			const show = entries => entries.filter(entry => {
				entry.row.hidden = !entry.perks.some((perk, i) => perk && matchers[i](perk));
				return !entry.row.hidden;
			}).length;
			const shown = show(compared);
			const shownSingle = show(single);
			const searching = Boolean(query.trim());
			count.textContent = searching
				? `${shown} of ${compared.length} differing perks match`
				: `${compared.length} perks differ; ${same} are the same in every dataset and left out`;
			singleSection.hidden = shownSingle === 0;
			singleSummary.textContent = `Only in one of these datasets (${shownSingle})`;
			empty.hidden = shown + shownSingle > 0;
			empty.textContent = searching ? "No perk matches." : "These datasets have no differences.";
		};

		const toolbar = el("div", "compare-toolbar", searchInput("Search names and descriptions", "", update));
		if (ids.length < MAX_COLUMNS) toolbar.append(addColumn(index, ids));
		main.append(toolbar, count, view);
		update("");
		openLinkedPerk([...compared, ...single], singleSection);
		return datasets[datasets.length === MAX_COLUMNS ? 1 : 0];
	},
});

// Dataset IDs of the columns. Fewer than 2 known IDs: the default columns around the first one (or the fallback),
// written into the link so it shows what is on the page
function readColumns(index, fallbackId) {
	const params = new URLSearchParams(location.search);
	const requested = (params.get("ds") ?? "").split(",").filter(Boolean);
	const exists = id => index.datasets.some(d => d.id === id);
	const unknown = requested.filter(id => !exists(id));
	const known = requested.filter(exists).slice(0, MAX_COLUMNS);
	if (known.length > 1) return { ids: known, unknown };

	const ids = defaultColumns(index, known[0] ?? fallbackId);
	history.replaceState(null, "", columnsUrl(ids, params.get("perk")));
	return { ids, unknown };
}

// Old to new: the next older version of its family, the dataset, the newest version of its family (skipping any between).
// The only version of its family stays alone
function defaultColumns(index, id) {
	const entry = index.datasets.find(d => d.id === id);
	const versions = index.datasets.filter(d => d.family === entry.family);	// newest first
	const at = versions.indexOf(entry);
	return [versions[at + 1], entry, at > 0 ? versions[0] : null].filter(Boolean).map(d => d.id);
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
			const remove = el("button", "control compare-remove", "×");
			remove.type = "button";
			remove.title = "Remove this column";
			remove.addEventListener("click", () => showColumns(ids.filter((_, j) => j !== i)));
			head.append(remove);
		}
		head.append(modList(ds));
		heads.append(head);
	});
	return heads;
}

// Dropdown of every dataset, grouped by family; choosing one adds it as the rightmost column
function addColumn(index, ids) {
	const select = el("select", "control");
	select.setAttribute("aria-label", "Add a dataset");
	select.append(new Option("+ Add dataset", ""));
	for (const family of index.families) {
		const group = el("optgroup");
		group.label = family.label;
		for (const d of index.datasets.filter(d => d.family === family.id)) group.append(new Option(d.label, d.id));
		select.append(group);
	}
	select.addEventListener("change", () => {
		if (select.value) showColumns([...ids, select.value]);
	});
	return select;
}

// One cell per column: the perk's card, or a placeholder where the dataset lacks the perk
function perkRow(datasets, entry) {
	const row = el("div", "compare-row");
	datasets.forEach((ds, i) => {
		const perk = entry.perks[i];
		const cell = perk
			? el("div", "compare-cell", perkCard(ds, perk))
			: el("div", "compare-cell compare-missing", `Not in ${ds.entry.label}`);
		cell.dataset.ds = ds.entry.id;
		row.append(cell);
	});
	return row;
}

// &perk=<id>: mark that perk's cards and scroll to them
function openLinkedPerk(entries, singleSection) {
	const entry = entries.find(e => e.id === new URLSearchParams(location.search).get("perk"));
	if (!entry) return;
	if (singleSection.contains(entry.row)) singleSection.open = true;
	for (const card of entry.row.querySelectorAll(".perk-card")) card.classList.add("is-selected");
	entry.row.scrollIntoView({ block: "center" });
}
