// Site header: brand, tool navigation, dataset switcher (family + version, + build if a version has several), mod list
import { TOOLS, toolUrl } from "./tools.js";
import { newestDataset } from "./data.js";
import { el } from "./dom.js";

// Shown first and in bold among the mods
const MAIN_MODS = ["mod_hardened", "mod_reforged", "mod_legends"];

// The base game and its DLCs, which Modern Hooks registers like mods: "vanilla" and one "dlc_*" entry per owned DLC
const isOfficial = mod => mod.id === "vanilla" || mod.id.startsWith("dlc_");

let pageSwitcher = null;	// the header's dataset switcher (lockDatasetSwitcher)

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
	if (datasetControls) {
		pageSwitcher = datasetSwitcher(index, ds.entry, switchDataset);
		header.append(pageSwitcher, modList(ds));
	}
}

// A tier list or perk tree with perks in it belongs to its dataset: its page locks the switcher (reason: shown on hover),
// and frees it again with null once the list or tree is empty (FRONTEND_PLAN.md, "Dataset lock"). The mod list stays open
export function lockDatasetSwitcher(reason) {
	if (!pageSwitcher) return;
	pageSwitcher.classList.toggle("is-locked", Boolean(reason));
	for (const select of pageSwitcher.querySelectorAll("select")) {
		select.disabled = Boolean(reason);
		select.title = reason ?? select.dataset.title ?? "";
	}
	pageSwitcher.title = reason ?? "";
}

// Family, version and (if the version has several builds) build dropdowns for one dataset entry; onChoose(id) runs
// with the chosen dataset. What the site cannot read is greyed out: a build of another format, a version without
// a readable build, a family without a readable version
export function datasetSwitcher(index, entry, onChoose) {
	const family = el("select");
	family.setAttribute("aria-label", "Mod");
	for (const f of index.families) {
		const option = new Option(f.label, f.id, false, f.id === entry.family);
		option.disabled = !newestDataset(index, d => d.family === f.id);
		family.append(option);
	}

	// One option per version; it opens the newest readable build of that version
	const version = el("select");
	version.setAttribute("aria-label", "Version");
	const builds = index.datasets.filter(d => d.family === entry.family);
	for (const v of new Set(builds.map(d => d.version))) {
		const newest = newestDataset(index, d => d.family === entry.family && d.version === v);
		const format = Math.max(...builds.filter(d => d.version === v).map(d => d.formatVersion));
		const option = new Option(newest ? v : `${v} (${formatNote(format)})`, newest?.id ?? "", false, v === entry.version);
		option.disabled = !newest;
		version.append(option);
	}

	// datasets.json lists the newest version of each family first
	family.addEventListener("change", () => {
		const newest = newestDataset(index, d => d.family === family.value);
		if (newest) onChoose(newest.id);
	});
	version.addEventListener("change", () => onChoose(version.value));

	const switcher = el("div", "dataset-switcher", [family, version]);
	const variants = builds.filter(d => d.version === entry.version);
	if (variants.length > 1) switcher.append(buildSelect(variants, entry, onChoose));
	return switcher;
}

// The builds of one version (other mod setups, or rebuilds), by build date, newest first; each named by its mod hash
// and build date (buildName in data.js)
function buildSelect(variants, entry, onChoose) {
	const select = el("select");
	select.setAttribute("aria-label", "Build");
	select.title = select.dataset.title = "Builds of this version: other mod setups, named by their Mod Hash (see the mod list) and build date";	// dataset.title: restored after a lock
	for (const d of variants) {
		const option = new Option(d.readable ? d.buildName : `${d.buildName} (${formatNote(d.formatVersion)})`, d.id, false, d.id === entry.id);
		option.disabled = !d.readable;
		select.append(option);
	}
	select.addEventListener("change", () => onChoose(select.value));
	return select;
}

// Why a dataset option is greyed out. In the label: not every browser shows a tooltip on a disabled option
export function formatNote(formatVersion) {
	return `format ${formatVersion}, not supported`;
}

// Same page, other dataset; other URL parameters stay
function switchDataset(id) {
	const url = new URL(location.href);
	url.searchParams.set("ds", id);
	url.hash = "";	// a shared link (tier list, perk tree) only fits the dataset it was made with
	location.assign(url);
}

// "Game 1.5.2.3 · 13 mods" (DLCs add no perks: only the popup lists them, apart from the mods).
// The mods table: main mods, the other mods, then (format 2) the mod hash, the dataset's variant, computed from the game
// and every mod above it; below it, dimmed, the neutral mods, which never change perks and are not part of the hash.
// Also in the column heads of Compare. A dropdown: page.js closes it on a click outside
export function modList(ds) {
	const vanilla = ds.mods.find(m => m.id === "vanilla");
	const dlcs = ds.mods.filter(m => m.id.startsWith("dlc_"));
	const others = ds.mods.filter(m => !isOfficial(m) && !MAIN_MODS.includes(m.id));
	const mods = [
		...ds.mods.filter(m => MAIN_MODS.includes(m.id)).sort((a, b) => MAIN_MODS.indexOf(a.id) - MAIN_MODS.indexOf(b.id)),
		...others.filter(m => !m.neutral),
	];
	const neutral = others.filter(m => m.neutral);
	const hash = ds.entry.variant;

	// Modern Hooks reshapes the game version for "vanilla" (1.5.2-3) and gives every DLC the placeholder 1.0.0:
	// show the real game version, and no version for DLCs
	const gameVersion = ds.gameVersion ?? vanilla?.version;
	const base = el("table");
	if (vanilla) base.append(modRow("Vanilla", gameVersion, "main-mod"));
	for (const dlc of dlcs) base.append(modRow(dlc.name.replace(/^DLC:\s*/, ""), "", null));

	const modTable = el("table");
	for (const mod of mods) modTable.append(modRow(mod.name, mod.version, MAIN_MODS.includes(mod.id) ? "main-mod" : null));
	if (hash) {
		const row = modRow("Mod Hash", hash, mods.length ? "mod-hash first" : "mod-hash");
		row.title = "Computed from the game and the mods above with their versions; names this mod setup in the dataset ID";
		modTable.append(row);
	}
	neutral.forEach((mod, i) => {
		const row = modRow(mod.name, mod.version, i === 0 && modTable.rows.length ? "neutral-mod first" : "neutral-mod");
		row.title = "Does not change perks";
		modTable.append(row);
	});
	const count = mods.length + neutral.length;

	const popup = el("div", "mods-popup parchment");
	if (vanilla || dlcs.length) popup.append(el("div", "mods-title", "Base game"), base);
	popup.append(el("div", "mods-title", `Mods (${count})`), modTable.rows.length ? modTable : el("p", "mods-none", "None"));

	const label = [
		gameVersion ? `Game ${gameVersion}` : null,
		`${count} ${count === 1 ? "mod" : "mods"}`,
	].filter(Boolean).join(" · ");
	return el("details", "mods-menu dropdown", [el("summary", null, label), popup]);
}

function modRow(name, version, className) {
	return el("tr", className, [el("td", null, name), el("td", "mod-version", version)]);
}
