// Site header: brand, tool navigation, dataset switcher (family + version), mod list
import { TOOLS, toolUrl } from "./tools.js";
import { el } from "./dom.js";

// Shown first and in bold in the mod list
const MAIN_MODS = ["mod_hardened", "mod_reforged", "mod_legends", "vanilla"];

export function fillHeader(header, index, ds, currentTool) {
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

	header.replaceChildren(brand, nav, datasetSwitcher(index, ds), modList(ds));
}

function datasetSwitcher(index, ds) {
	const family = el("select");
	family.setAttribute("aria-label", "Mod");
	for (const f of index.families) family.append(new Option(f.label, f.id, false, f.id === ds.entry.family));

	const version = el("select");
	version.setAttribute("aria-label", "Version");
	for (const d of index.datasets.filter(d => d.family === ds.entry.family)) {
		version.append(new Option(d.version, d.id, false, d.id === ds.entry.id));
	}

	// datasets.json lists the newest version of each family first
	family.addEventListener("change", () => {
		const newest = index.datasets.find(d => d.family === family.value);
		if (newest) switchDataset(newest.id);
	});
	version.addEventListener("change", () => switchDataset(version.value));

	return el("div", "dataset-switcher", [family, version]);
}

// Same page, other dataset; other URL parameters stay
function switchDataset(id) {
	const url = new URL(location.href);
	url.searchParams.set("ds", id);
	url.hash = ""; // a shared tier list link only fits the dataset it was made with
	location.assign(url);
}

function modList(ds) {
	const sorted = [
		...ds.mods.filter(m => MAIN_MODS.includes(m.id)).sort((a, b) => MAIN_MODS.indexOf(a.id) - MAIN_MODS.indexOf(b.id)),
		...ds.mods.filter(m => !MAIN_MODS.includes(m.id)),
	];
	const table = el("table");
	for (const mod of sorted) {
		// Modern Hooks reshapes the game version for its "vanilla" entry (1.5.2-3); show the real one
		const version = mod.id === "vanilla" && ds.gameVersion ? ds.gameVersion : mod.version;
		table.append(el("tr", MAIN_MODS.includes(mod.id) ? "main-mod" : null,
			[el("td", null, mod.name), el("td", "mod-version", version)]));
	}

	const label = [ds.gameVersion ? `Game ${ds.gameVersion}` : null, `${ds.mods.length} mods`].filter(Boolean).join(" · ");
	const popup = el("div", "mods-popup parchment", [el("div", "mods-title", `Mods in this dataset (${ds.mods.length})`), table]);
	const menu = el("details", "mods-menu", [el("summary", null, label), popup]);

	document.addEventListener("click", event => {
		if (!menu.contains(event.target)) menu.open = false;
	});
	return menu;
}
