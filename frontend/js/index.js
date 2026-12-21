// Start page: what Perk Forge is, its tools, privacy and trust, where feedback goes, how to run it yourself, and the datasets it holds
import { startPage, SOURCE_URL, SITE_REPO_URL } from "./core/page.js";
import { TOOLS, toolUrl, datasetUrl } from "./core/tools.js";
import { el, link } from "./core/dom.js";

startPage({
	render({ ds, index, main }) {
		const tools = el("div", "tool-grid");
		for (const tool of TOOLS) tools.append(toolTile(tool, ds));

		main.replaceChildren(
			el("h1", "page-title", "Perk Forge"),
			el("p", "page-intro", [
				"Tools around the perks of Battle Brothers. Every perk is shown exactly as the game shows it, "
					+ "with full descriptions, nested tooltips and perk groups, for each supported mod setup.",
				el("br"),
				"Tier lists and perk trees are saved automatically, but ",
				el("strong", null, "only in this browser"),
				". Clearing its site data deletes them, so export the ones you want to keep as a JSON file.",
			]),
			el("p", "release-notes", [link(`${SOURCE_URL}/releases`, "Latest release notes")]),
			tools,
			selfHosting(),
			privacy(),
			feedback(),
			el("h2", "section-title", "Available Datasets"),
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

// Every dataset, grouped by family, with its format, mod hash and build date (as the build dropdown names it); each opens
// the Perk Browser. Datasets in a format this site cannot read are greyed out, without a link
function datasetList(index, ds) {
	const box = el("div", "dataset-families");
	for (const family of index.families) {
		const list = el("ul");
		for (const entry of index.datasets.filter(d => d.family === family.id)) {
			const details = ` · f${entry.formatVersion} · ${entry.buildName}`;
			if (entry.readable) {
				const entryLink = el("a", entry.id === ds.entry.id ? "current" : null, entry.release);
				entryLink.href = datasetUrl("browser.html", entry.id);
				list.append(el("li", null, [entryLink, details]));
			} else {
				list.append(el("li", "unreadable", [entry.release, details, " (not supported by this site)"]));
			}
		}
		const section = el("section", "dataset-family");
		section.append(el("h3", null, family.label), list);
		box.append(section);
	}
	return box;
}

// What the site does with visitors' data, and who wrote it. The link needs the README heading "Trust and safety"
function privacy() {
	const section = el("section", "privacy");
	section.append(
		el("h2", "section-title", "Privacy & Trust"),
		el("ul", "point-list", [
			el("li", null, [
				el("strong", null, "Privacy"),
				": no accounts, no cookies, no analytics and no requests to third parties. Your tier lists, perk trees and settings "
					+ "stay in your browser. The web host keeps standard server logs.",
			]),
			el("li", null, [
				el("strong", null, "Written by AI"),
				": all code of this website was written by Claude, an AI model by Anthropic. I planned, tested and polished it, "
					+ "but I have not read every line. ",
				link(`${SOURCE_URL}#trust-and-safety`, "Trust and safety"),
				" explains what the code can and can't do, and how to check it yourself.",
			]),
		]),
	);
	return section;
}

// Where feedback goes: the website's code lives in the tools repository, the datasets in the site repository
function feedback() {
	const section = el("section", "feedback");
	section.append(
		el("h2", "section-title", "Feedback"),
		el("ul", "point-list", [
			el("li", null, [
				el("strong", null, "The website"),
				": bugs, ideas and questions about the tools go to the ",
				link(`${SOURCE_URL}/issues`, "perk-forge-tools issues"),
				".",
			]),
			el("li", null, [
				el("strong", null, "Datasets"),
				": requests for a new or updated dataset, support for another mod and questions about the data go to the ",
				link(`${SITE_REPO_URL}/issues`, "perk-forge issues"),
				". Datasets of mods are published only with their authors' permission.",
			]),
		]),
	);
	return section;
}

// Running the site on one's own computer: the site repository's README explains both ways
function selfHosting() {
	const section = el("section", "self-hosting");
	section.append(
		el("h2", "section-title", "Run it yourself"),
		el("p", null, [
			"Perk Forge runs on your own computer too: with all datasets of this site, or with datasets from your own game and mods. See ",
			link(`${SITE_REPO_URL}#running-it-yourself`, "Running it yourself"),
			" in the README.",
		]),
	);
	return section;
}
