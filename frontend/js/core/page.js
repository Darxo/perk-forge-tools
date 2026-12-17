// Shared setup of every page: dataset from the URL, header, footer, tooltips, detail panel, errors
import { loadIndex, pickDatasetId, loadDataset } from "./data.js";
import { initTooltips } from "./tooltip.js";
import { tooltipResolver } from "./perkview.js";
import { fillHeader } from "./header.js";
import { initPanel } from "./panel.js";
import { el } from "./dom.js";

// tool: ID from TOOLS (null for the start page). render({ ds, index, main }) builds the page content
export async function startPage({ tool = null, title = null, render }) {
	const main = document.getElementById("main");
	try {
		const index = await loadIndex();
		const requested = new URLSearchParams(location.search).get("ds");
		const ds = await loadDataset(index, pickDatasetId(index, requested));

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

function fillFooter(footer, ds) {
	const source = [`Data: ${ds.entry.label}`];
	if (ds.generated) source.push(`exported ${ds.generated.slice(0, 10)}`);
	if (ds.gameVersion) source.push(`Battle Brothers ${ds.gameVersion}`);

	footer.replaceChildren(
		el("p", null, source.join(", ")),
		el("p", null, "Battle Brothers © Overhype Studios. Perk texts and icons belong to Overhype Studios "
			+ "and to the authors of the mods in this dataset. Perk Forge is a fan project, not affiliated with Overhype Studios."),
	);
}
