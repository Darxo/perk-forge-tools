// Loads datasets.json and single datasets. Format: perk-forge-tools/EXPORT_FORMAT.md
// Pages opened from file:// never get here (modules do not load from files): filecheck.js explains that case
const DATA_ROOT = "data/";

// Every format version ever published must stay readable (EXPORT_FORMAT.md, "Format Version")
export const SUPPORTED_FORMATS = [1, 2];

// Defaults of fields newer formats added, for datasets of older formats (EXPORT_FORMAT.md, "perks.json")
const DEFAULT_MAX_PERK_POINTS = 10;

// The variant at the end of a dataset ID since format 2: <family>-<version>-<variant>, 8 hex characters
const VARIANT_SUFFIX = /-[0-9a-f]{8}$/;

export async function loadIndex() {
	const index = await fetchJson(DATA_ROOT + "datasets.json");
	prepareIndex(index);
	return index;
}

// Adds to every entry:
// - readable: the site can read its format. Datasets it cannot read are listed, greyed out, and never picked automatically
// - release: the label without the build, e.g. "Hardened 1.27.1"
// - build: the build date, with the time if another build of the same family and version has the same date
// - buildName: how the build dropdown names it: the variant (the mod hash) with the build date, "36ae226d (2026-12-19)";
//   the date alone for format 1, which has no variant
// - label: the release, plus the variant in brackets if the family and version have several builds, "Hardened 1.27.1
//   (36ae226d)": the hash says what the dataset holds, a date only when this site built it (format 1: the date)
// - mainMods: the versionFrom mod of every family, in the families' order (the mod list shows them first, highlighted);
//   shared by all entries. datasets.json before format 2 has no versionFrom: none are highlighted then
// datasets.json lists families in their order, each newest version first, and newest build first within a version
function prepareIndex(index) {
	index.families ??= [];
	for (const family of index.families) family.versionFrom ??= null;
	const mainMods = index.families.map(f => f.versionFrom).filter(Boolean);
	for (const entry of index.datasets) {
		entry.mainMods = mainMods;
		entry.variant ??= null;
		entry.readable = SUPPORTED_FORMATS.includes(entry.formatVersion);
		entry.release = entry.label;
	}
	for (const entry of index.datasets) {
		const builds = index.datasets.filter(d => sameRelease(d, entry));
		const date = entry.generated.slice(0, 10);
		const sharedDate = builds.some(d => d !== entry && d.generated.slice(0, 10) === date);
		entry.build = sharedDate ? entry.generated.slice(0, 16).replace("T", " ") : date;
		entry.buildName = entry.variant ? `${entry.variant} (${entry.build})` : entry.build;
		if (builds.length > 1) entry.label = `${entry.release} (${entry.variant ?? entry.build})`;
	}
}

function sameRelease(a, b) {
	return a.family === b.family && a.version === b.version;
}

// The newest dataset the site can read among those that pass test; null if none
export function newestDataset(index, test = () => true) {
	return index.datasets.find(d => d.readable && test(d)) ?? null;
}

// The dataset an ID names, if the site can read it. Else the newest readable build of the same family and version:
// IDs before format 2 have no variant, and a rebuild of a release can get another one (EXPORT_FORMAT.md, "Datasets").
// A share link's checksums then decide whether a tier list still fits. A family ID alone ("hardened") names the newest
// readable dataset of that family, for links that always open the latest version. null if nothing fits
export function findDataset(index, id) {
	if (!id) return null;
	const exact = index.datasets.find(d => d.id === id);
	if (exact?.readable) return exact;
	const release = id.replace(VARIANT_SUFFIX, "");
	return newestDataset(index, d => `${d.family}-${d.version}` === release)
		?? newestDataset(index, d => d.family === id);
}

// The requested dataset (or its fallback, see findDataset), else the newest readable dataset of the default family,
// else the newest readable one of any family
export function pickDatasetId(index, requested) {
	const found = findDataset(index, requested)
		?? newestDataset(index, d => d.family === index.defaultFamily)
		?? newestDataset(index);
	if (found) return found.id;
	if (!index.datasets.length) throw new Error("datasets.json lists no datasets");
	throw new Error(`This site cannot read any dataset of datasets.json (it reads format versions ${SUPPORTED_FORMATS.join(", ")})`);
}

export async function loadDataset(index, id) {
	const entry = index.datasets.find(d => d.id === id);
	if (!entry) throw new Error(`Unknown dataset: ${id}`);
	if (!entry.readable) {
		throw new Error(`Dataset ${id} has format version ${entry.formatVersion}, which this site cannot read`);
	}
	return new Dataset(entry, await fetchJson(`${DATA_ROOT}${encodeURIComponent(id)}/perks.json`));
}

export class Dataset {
	constructor(entry, raw) {
		this.entry = entry;
		this.gameVersion = raw.gameVersion;
		this.generated = raw.generated;
		this.mods = (raw.mods ?? []).map(mod => ({ neutral: false, ...mod }));	// neutral: format 2
		this.perks = raw.perks ?? [];
		this.perkGroups = raw.perkGroups ?? [];
		this.perkGroupCategories = raw.perkGroupCategories ?? [];	// in the game's order; empty without Dynamic Perks
		this.defaultPerkGroup = raw.defaultPerkGroup ?? null;	// format 2: the vanilla perk tree as a perk group
		this.maxPerkPoints = raw.maxPerkPoints ?? DEFAULT_MAX_PERK_POINTS;	// format 2
		this.tooltips = raw.tooltips ?? {};
		this.perkById = new Map(this.perks.map(p => [p.id, p]));
		this.groupById = new Map(this.perkGroups.map(g => [g.id, g]));
		this.hasPerkGroups = this.perkGroups.length > 0;	// false for Vanilla datasets before format 2
		this.images = raw.images ?? {};	// in-game path -> file in the shared image pool
	}

	// In-game image path (relative to gfx/) -> URL in the shared image pool; null if the image was not exported
	gfx(path) {
		const file = path ? this.images[path] : null;
		return file ? `${DATA_ROOT}gfx/${file}` : null;
	}

	groupsOf(perk) {
		return perk.perkGroups.map(id => this.groupById.get(id)).filter(Boolean);
	}

	// In at least one named perk group, i.e. learnable from a brother's perk tree.
	// Perks outside are mostly NPC-only, but some are granted otherwise (e.g. Realized Potential),
	// so the site calls them "outside the perk trees", never "NPC-only".
	isTreePerk(perk) {
		return perk.perkGroups.some(id => this.groupById.get(id)?.name);
	}

	// A link is only shown as a link if its tooltip exists and did not fail in the game
	hasTooltip(key) {
		const tooltip = this.tooltips[key];
		return tooltip != null && tooltip.error == null;
	}
}

async function fetchJson(url) {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
	return response.json();
}
