// Tier list data: perk IDs per tier row (FRONTEND_PLAN.md, "Tier List Maker").
// Lists work with perk IDs, not the dataset's perk order: perks the current dataset lacks stay in the list,
// so switching to another dataset and back loses nothing. Share links convert them to perk numbers (share.js).
export const LIST_VERSION = 1;

// Muted colors that suit the dark page; the label text is dark or light depending on the color
export const PRESETS = {
	standard: [["S", "#b84a3a"], ["A", "#c4793a"], ["B", "#c9a24a"], ["C", "#8f9a48"], ["D", "#4f8a6a"], ["F", "#4a6a8a"]],
};
export const NEW_TIER_COLOR = "#7a6a58";

export function newList(datasetId, preset = "standard") {
	return {
		version: LIST_VERSION,
		id: newId(),
		dataset: datasetId,
		title: "",
		author: "",
		note: "",
		tiers: PRESETS[preset].map(([label, color]) => newTier(label, color)),
		perkNotes: {},	// perk ID -> note
		updated: null,
	};
}

export function newTier(label = "?", color = NEW_TIER_COLOR) {
	return { label, color, note: "", perks: [] };
}

export function copyList(list) {
	return { ...structuredClone(list), id: newId(), updated: null };
}

// Nothing placed and nothing written: a new list is not saved yet
export function isEmpty(list) {
	return !list.title.trim() && !list.author.trim() && !list.note.trim()
		&& list.tiers.every(tier => !tier.perks.length && !tier.note.trim())
		&& !Object.keys(list.perkNotes).length;
}

export function rankedIds(list) {
	return new Set(list.tiers.flatMap(tier => tier.perks));
}

// Moves a perk into a tier row, before the perk beforeId (null: at the end). Removes it from where it was
export function placePerk(list, perkId, tierIndex, beforeId = null) {
	unrankPerk(list, perkId);
	const perks = list.tiers[tierIndex].perks;
	const at = beforeId ? perks.indexOf(beforeId) : -1;
	perks.splice(at >= 0 ? at : perks.length, 0, perkId);
}

export function unrankPerk(list, perkId) {
	for (const tier of list.tiers) {
		const at = tier.perks.indexOf(perkId);
		if (at >= 0) tier.perks.splice(at, 1);
	}
}

export function moveTier(list, from, to) {
	if (to < 0 || to >= list.tiers.length) return;
	const [tier] = list.tiers.splice(from, 1);
	list.tiers.splice(to, 0, tier);
}

export function removeTier(list, index) {
	list.tiers.splice(index, 1);
}

// A list read from storage, a JSON file or a share link, with every field present and valid; null if it is no tier list
export function normalizeList(raw) {
	if (!raw || typeof raw !== "object" || !Array.isArray(raw.tiers)) return null;
	const text = value => typeof value === "string" ? value : "";
	const perkNotes = raw.perkNotes && typeof raw.perkNotes === "object" ? raw.perkNotes : {};
	return {
		version: LIST_VERSION,
		id: text(raw.id) || newId(),
		dataset: text(raw.dataset),
		title: text(raw.title),
		author: text(raw.author),
		note: text(raw.note),
		tiers: raw.tiers.filter(tier => tier && typeof tier === "object").map(tier => ({
			label: text(tier.label),
			color: /^#[0-9a-f]{6}$/i.test(tier.color) ? tier.color : NEW_TIER_COLOR,
			note: text(tier.note),
			perks: Array.isArray(tier.perks) ? [...new Set(tier.perks.filter(id => typeof id === "string"))] : [],
		})),
		perkNotes: Object.fromEntries(Object.entries(perkNotes).filter(([, note]) => typeof note === "string" && note.trim())),
		updated: text(raw.updated) || null,
	};
}

function newId() {
	return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
