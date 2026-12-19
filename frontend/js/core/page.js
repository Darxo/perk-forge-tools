// Shared setup of every page: dataset from the URL, header, footer, tooltips, detail panel, dropdown menus, errors
import { loadIndex, findDataset, pickDatasetId, loadDataset } from "./data.js";
import { initTooltips } from "./tooltip.js";
import { tooltipResolver } from "./perkview.js";
import { fillHeader } from "./header.js";
import { initPanel } from "./panel.js";
import { el, link } from "./dom.js";

// The dataset this browser used last: a visit without ?ds= continues with it (first visit: datasets.json's default)
const LAST_DATASET_KEY = "perkforge.dataset";

// Repositories: the source (website code, mod, scripts) and the deployed site (datasets, its license, which covers data/ too)
export const SOURCE_URL = "https://github.com/Darxo/perk-forge-tools";
export const SITE_REPO_URL = "https://github.com/Darxo/perk-forge";
const LICENSE_URL = `${SITE_REPO_URL}/blob/main/LICENSE.md`;

// tool: ID from TOOLS (null for the start page). render({ ds, index, main }) builds the page content
export async function startPage({ tool = null, title = null, render }) {
	const main = document.getElementById("main");
	initDropdowns();
	try {
		const index = await loadIndex();
		const requested = new URLSearchParams(location.search).get("ds");
		const ds = await loadDataset(index, pickDatasetId(index, requested ?? readLastDataset()));
		rememberDataset(ds.entry.id);
		if (requested && requested !== ds.entry.id) showDatasetInUrl(ds.entry.id);

		document.title = [title, ds.entry.label, "Perk Forge"].filter(Boolean).join(" – ");
		fillHeader(document.getElementById("site-header"), index, ds, tool);
		fillFooter(document.getElementById("site-footer"));
		initTooltips(tooltipResolver(ds));
		initPanel(ds);

		await render({ ds, index, main });
		if (requested && !findDataset(index, requested)) main.prepend(unavailableNotice(index, requested, ds));
	} catch (error) {
		showError(main, error);
	}
}

// Pages that show several datasets (Compare). render({ index, main, fallbackId }) loads its datasets, sets up the tooltips
// and returns the dataset the navigation links carry; fallbackId is the dataset the other pages would show.
// No dataset switcher, no detail panel, and the "last used" dataset stays untouched
export async function startMultiPage({ tool, title, render }) {
	const main = document.getElementById("main");
	initDropdowns();
	try {
		const index = await loadIndex();
		const navDs = await render({ index, main, fallbackId: pickDatasetId(index, readLastDataset()) });
		document.title = `${title} – Perk Forge`;
		fillHeader(document.getElementById("site-header"), index, navDs, tool, { datasetControls: false });
		fillFooter(document.getElementById("site-footer"));
	} catch (error) {
		showError(main, error);
	}
}

// The address names the dataset the page shows (an old ID's build, or the default); the rest of the URL stays
function showDatasetInUrl(id) {
	const url = new URL(location.href);
	url.searchParams.set("ds", id);
	history.replaceState(null, "", url);
}

// A requested dataset that is missing or that this site cannot read, and no build of its family and version fits.
// (An old ID whose family and version has a readable build gets no notice: it shows that build, see findDataset)
function unavailableNotice(index, requested, ds) {
	const entry = index.datasets.find(d => d.id === requested);
	const reason = entry
		? `${entry.label} has format version ${entry.formatVersion}, which this site cannot read`
		: `Dataset "${requested}" is not available`;
	return el("p", "notice", `${reason}. Showing ${ds.entry.label} instead.`);
}

// Dropdown menus are <details class="dropdown"> (mod list, tier list menus): a click outside an open one closes it.
// Collapsible sections are <details> too, without the class: they stay open
function initDropdowns() {
	document.addEventListener("click", event => {
		for (const menu of document.querySelectorAll("details.dropdown[open]")) {
			if (!menu.contains(event.target)) menu.open = false;
		}
	});
}

function showError(main, error) {
	console.error(error);
	main.replaceChildren(el("pre", "error", error.message ?? String(error)));
}

// Storage may be disabled (private modes, settings): then every visit starts with the default
function readLastDataset() {
	try {
		return localStorage.getItem(LAST_DATASET_KEY);
	} catch {
		return null;
	}
}

function rememberDataset(id) {
	try {
		localStorage.setItem(LAST_DATASET_KEY, id);
	} catch {
		// not remembered; nothing else depends on it
	}
}

// The same on every page: the header shows the dataset
function fillFooter(footer) {
	footer.replaceChildren(
		el("p", null, "Battle Brothers © Overhype Studios. Perk texts and icons belong to Overhype Studios "
			+ "and to the authors of the mods that add or change them. Perk Forge is a fan project, not affiliated with Overhype Studios."),
		el("p", null, [
			"Perk Forge is free and stays free: its ",
			link(SOURCE_URL, "source code"),
			" is under the ",
			link(LICENSE_URL, "Zero-Money License"),
			" (CC BY-NC-SA 4.0 with additional terms). Copies and changes are welcome with credit, "
				+ "but no ads, no paid access and no donations, also for copies.",
		]),
	);
}
