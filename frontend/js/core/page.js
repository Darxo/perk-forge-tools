// Shared setup of every page: dataset from the URL, header, footer, tooltips, detail panel, errors
import { loadIndex, pickDatasetId, loadDataset } from "./data.js";
import { initTooltips } from "./tooltip.js";
import { tooltipResolver } from "./perkview.js";
import { fillHeader } from "./header.js";
import { initPanel } from "./panel.js";
import { el } from "./dom.js";

// The dataset this browser used last: a visit without ?ds= continues with it (first visit: datasets.json's default)
const LAST_DATASET_KEY = "perkforge.dataset";

// Source repository, and the license of the deployed site (it covers the site's data/ folder too), linked in the footer
const SOURCE_URL = "https://github.com/Darxo/perk-forge-tools";
const LICENSE_URL = "https://github.com/Darxo/perk-forge/blob/main/LICENSE.md";

// tool: ID from TOOLS (null for the start page). render({ ds, index, main }) builds the page content
export async function startPage({ tool = null, title = null, render }) {
	const main = document.getElementById("main");
	try {
		const index = await loadIndex();
		const requested = new URLSearchParams(location.search).get("ds");
		const ds = await loadDataset(index, pickDatasetId(index, requested ?? readLastDataset()));
		rememberDataset(ds.entry.id);

		document.title = [title, ds.entry.label, "Perk Forge"].filter(Boolean).join(" – ");
		fillHeader(document.getElementById("site-header"), index, ds, tool);
		fillFooter(document.getElementById("site-footer"), ds);
		initTooltips(tooltipResolver(ds));
		initPanel(ds);

		await render({ ds, index, main });
		if (requested && requested !== ds.entry.id) {
			main.prepend(el("p", "notice", `Dataset "${requested}" is not available. Showing ${ds.entry.label} instead.`));
		}
	} catch (error) {
		console.error(error);
		main.replaceChildren(el("pre", "error", error.message ?? String(error)));
	}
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

function fillFooter(footer, ds) {
	const source = [`Data: ${ds.entry.label}`];
	if (ds.generated) source.push(`exported ${ds.generated.slice(0, 10)}`);
	if (ds.gameVersion) source.push(`Battle Brothers ${ds.gameVersion}`);

	footer.replaceChildren(
		el("p", null, source.join(", ")),
		el("p", null, "Battle Brothers © Overhype Studios. Perk texts and icons belong to Overhype Studios "
			+ "and to the authors of the mods in this dataset. Perk Forge is a fan project, not affiliated with Overhype Studios."),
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

function link(href, text) {
	const a = el("a", null, text);
	a.href = href;
	return a;
}
