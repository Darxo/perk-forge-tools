// Loads datasets.json and single datasets. Format: perk-forge-tools/EXPORT_FORMAT.md
const DATA_ROOT = "data/";

// Every format version ever published must stay readable (EXPORT_FORMAT.md, "Format Version")
export const SUPPORTED_FORMATS = [1];

export async function loadIndex() {
	if (location.protocol === "file:") {
		throw new Error("Perk Forge must be opened through a web server, not as a file.\n"
			+ "Locally: python -m http.server 8000, then http://localhost:8000/");
	}
	return fetchJson(DATA_ROOT + "datasets.json");
}

// The requested dataset if it exists, else the newest dataset of the default family
export function pickDatasetId(index, requested) {
	if (requested && index.datasets.some(d => d.id === requested)) return requested;
	const fallback = index.datasets.find(d => d.family === index.defaultFamily) ?? index.datasets[0];
	if (!fallback) throw new Error("datasets.json lists no datasets");
	return fallback.id;
}

export async function loadDataset(index, id) {
	const entry = index.datasets.find(d => d.id === id);
	if (!entry) throw new Error(`Unknown dataset: ${id}`);
	if (!SUPPORTED_FORMATS.includes(entry.formatVersion)) {
		throw new Error(`Dataset ${id} has format version ${entry.formatVersion}, which this site cannot read`);
	}
	return new Dataset(entry, await fetchJson(`${DATA_ROOT}${encodeURIComponent(id)}/perks.json`));
}

export class Dataset {
	constructor(entry, raw) {
		this.entry = entry;
		this.gameVersion = raw.gameVersion;
		this.generated = raw.generated;
		this.mods = raw.mods ?? [];
		this.perks = raw.perks ?? [];
		this.perkGroups = raw.perkGroups ?? [];
		this.perkGroupCategories = raw.perkGroupCategories ?? [];	// in the game's order; empty without Dynamic Perks
		this.tooltips = raw.tooltips ?? {};
		this.perkById = new Map(this.perks.map(p => [p.id, p]));
		this.groupById = new Map(this.perkGroups.map(g => [g.id, g]));
		this.hasPerkGroups = this.perkGroups.length > 0;	// false for Vanilla and Legends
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
