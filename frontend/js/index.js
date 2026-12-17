// Start page: what Perk Forge is, its tools, and the datasets it holds
import { startPage } from "./core/page.js";
import { TOOLS, toolUrl, datasetUrl } from "./core/tools.js";
import { el } from "./core/dom.js";

startPage({
	render({ ds, index, main }) {
		const tools = el("div", "tool-grid");
		for (const tool of TOOLS) tools.append(toolTile(tool, ds));

		main.replaceChildren(
			el("h1", "page-title", "Perk Forge"),
			el("p", "page-intro", "Tools around the perks of Battle Brothers. Every perk is shown exactly as the game shows it, "
				+ "with full descriptions, nested tooltips and perk groups, for each supported mod setup."),
			tools,
			el("h2", "section-title", "Datasets"),
			datasetList(index, ds),
		);
	},
});

function toolTile(tool, ds) {
	const tile = el(tool.ready ? "a" : "div", tool.ready ? "tool-tile parchment" : "tool-tile parchment soon");
	if (tool.ready) tile.href = toolUrl(tool.href, ds);
	const title = el("h2", null, tool.label);
	if (!tool.ready) title.append(el("span", "soon-badge", "coming soon"));
	tile.append(title, el("p", null, tool.blurb));
	return tile;
}

// Every dataset, grouped by family; each opens the Perk Browser
function datasetList(index, ds) {
	const box = el("div", "dataset-families");
	for (const family of index.families) {
		const list = el("ul");
		for (const entry of index.datasets.filter(d => d.family === family.id)) {
			const link = el("a", entry.id === ds.entry.id ? "current" : null, entry.label);
			link.href = datasetUrl("browser.html", entry.id);
			list.append(el("li", null, [link, ` · ${entry.generated.slice(0, 10)}`]));
		}
		const section = el("section", "dataset-family");
		section.append(el("h3", null, family.label), list);
		box.append(section);
	}
	return box;
}
