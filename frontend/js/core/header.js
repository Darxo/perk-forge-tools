// Site header: brand, tool navigation, dataset switcher (family + version), mod list
import { TOOLS, toolUrl } from "./tools.js";
import { el } from "./dom.js";

// Shown first and in bold among the mods
const MAIN_MODS = ["mod_hardened", "mod_reforged", "mod_legends"];

// The base game and its DLCs, which Modern Hooks registers like mods: "vanilla" and one "dlc_*" entry per owned DLC
const isOfficial = mod => mod.id === "vanilla" || mod.id.startsWith("dlc_");

// datasetControls: false leaves out the dataset switcher and the mod list, for pages that choose their datasets themselves (Compare)
export function fillHeader(header, index, ds, currentTool, { datasetControls = true } = {}) {
	const brand = el("a", "brand", "⚒ Perk Forge");
	brand.href = toolUrl("index.html", ds);

	const nav = el("nav", "site-nav");
	for (const tool of TOOLS) {
		if (tool.ready) {
			const link = el("a", tool.id === currentTool ? "current" : null, tool.label);
			link.href = toolUrl(tool.href, ds);
			nav.append(link);
		} else {
			const soon = el("span", "soon", tool.label);
			soon.title = "Coming soon";
			nav.append(soon);
		}
	}

	header.replaceChildren(brand, nav);
	if (datasetControls) header.append(datasetSwitcher(index, ds.entry, switchDataset), modList(ds));
}

// Family and version dropdowns for one dataset entry; onChoose(id) runs with the chosen dataset
export function datasetSwitcher(index, entry, onChoose) {
	const family = el("select");
	family.setAttribute("aria-label", "Mod");
	for (const f of index.families) family.append(new Option(f.label, f.id, false, f.id === entry.family));

	const version = el("select");
	version.setAttribute("aria-label", "Version");
	for (const d of index.datasets.filter(d => d.family === entry.family)) {
		version.append(new Option(d.version, d.id, false, d.id === entry.id));
	}

	// datasets.json lists the newest version of each family first
	family.addEventListener("change", () => {
		const newest = index.datasets.find(d => d.family === family.value);
		if (newest) onChoose(newest.id);
	});
	version.addEventListener("change", () => onChoose(version.value));

	return el("div", "dataset-switcher", [family, version]);
}

// Same page, other dataset; other URL parameters stay
function switchDataset(id) {
	const url = new URL(location.href);
	url.searchParams.set("ds", id);
	url.hash = "";	// a shared tier list link only fits the dataset it was made with
	location.assign(url);
}

// "Game 1.5.2.3 · 5 DLCs · 13 mods"; the popup lists the base game and its DLCs apart from the mods.
// Also in the column heads of Compare
export function modList(ds) {
	const vanilla = ds.mods.find(m => m.id === "vanilla");
	const dlcs = ds.mods.filter(m => m.id.startsWith("dlc_"));
	const mods = [
		...ds.mods.filter(m => MAIN_MODS.includes(m.id)).sort((a, b) => MAIN_MODS.indexOf(a.id) - MAIN_MODS.indexOf(b.id)),
		...ds.mods.filter(m => !isOfficial(m) && !MAIN_MODS.includes(m.id)),
	];

	// Modern Hooks reshapes the game version for "vanilla" (1.5.2-3) and gives every DLC the placeholder 1.0.0:
	// show the real game version, and no version for DLCs
	const gameVersion = ds.gameVersion ?? vanilla?.version;
	const base = el("table");
	if (vanilla) base.append(modRow("Vanilla", gameVersion, true));
	for (const dlc of dlcs) base.append(modRow(dlc.name.replace(/^DLC:\s*/, ""), "", false));

	const modTable = el("table");
	for (const mod of mods) modTable.append(modRow(mod.name, mod.version, MAIN_MODS.includes(mod.id)));

	const popup = el("div", "mods-popup parchment");
	if (vanilla || dlcs.length) popup.append(el("div", "mods-title", "Base game"), base);
	popup.append(el("div", "mods-title", `Mods (${mods.length})`), mods.length ? modTable : el("p", "mods-none", "None"));

	const label = [
		gameVersion ? `Game ${gameVersion}` : null,
		dlcs.length ? `${dlcs.length} ${dlcs.length === 1 ? "DLC" : "DLCs"}` : null,
		`${mods.length} ${mods.length === 1 ? "mod" : "mods"}`,
	].filter(Boolean).join(" · ");
	const menu = el("details", "mods-menu", [el("summary", null, label), popup]);

	document.addEventListener("click", event => {
		if (!menu.contains(event.target)) menu.open = false;
	});
	return menu;
}

function modRow(name, version, main) {
	return el("tr", main ? "main-mod" : null, [el("td", null, name), el("td", "mod-version", version)]);
}
