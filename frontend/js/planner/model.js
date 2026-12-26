// Perk Tree Planner data (FRONTEND_PLAN.md, "Perk Tree Planner", "Stored build record"): the build record and the tree
// derived from it. Data only, no DOM.
// A build: active perk groups, free lancer perks (each with its own tier) and taken perks. The tree: the perks of every
// active group, each on its lowest tier among them, and the free lancers on their own tier, which takes priority.

export const ROWS = 7;	// always 7 rows: perks on row 8 or later of a group go into row 7
export const BUILD_VERSION = 1;
const ORIGINS = ["new", "link", "file"];	// made here, opened from a share link, imported from a file
// The page's checkboxes, stored with each build: a build opens as it was left. A new tree may start locked (newBuild)
export const VIEW_DEFAULTS = { locked: false, showWarnings: true, showAnalysis: true };
// The default perk group's ID, the same in every dataset that has one (EXPORT_FORMAT.md, "defaultPerkGroup"): known
// without loading the build's dataset
const DEFAULT_GROUP = "pg.perk_export.default";

// A new tree: the default perk group turned on where the dataset has one (Vanilla, format 2), else empty. Locked if that
// is the dataset's only perk group: the tree is complete already, so the chooser has little use
export function newBuild(ds) {
	const hasDefault = Boolean(ds.defaultPerkGroup) && ds.groupById.has(ds.defaultPerkGroup);
	return {
		version: BUILD_VERSION,
		id: newId(),
		created: new Date().toISOString(),
		updated: null,
		dataset: ds.entry.id,
		datasetInfo: { family: ds.entry.family, version: ds.entry.version, label: ds.entry.label },	// snapshot, for grouping without loading the dataset
		origin: "new",
		title: "",
		author: "",
		description: "",
		groups: hasDefault ? [ds.defaultPerkGroup] : [],
		freeLancers: [],	// { perk, tier }
		taken: [],
		perkNotes: {},	// perk ID -> note
		view: { ...VIEW_DEFAULTS, locked: hasDefault && ds.groupById.size === 1 },
	};
}

// A copy as a new build of its own (Duplicate): new ID and dates, everything else the same
export function copyBuild(build) {
	return {
		...structuredClone(build),
		id: newId(),
		created: new Date().toISOString(),
		updated: null,
	};
}

// Perks lock a build to its dataset (FRONTEND_PLAN.md, "Dataset lock"): a free lancer, an unlocked perk, or an active
// group other than the default perk group (which fills every new Vanilla tree). Title, author and notes do not
export function hasPerks(build) {
	return build.freeLancers.length > 0 || build.taken.length > 0 || build.groups.some(id => id !== DEFAULT_GROUP);
}

// Moves a build without perks to another dataset (the switcher is free for it): its groups and "Lock tree" become
// those of a new tree there (an empty tree must not hide the chooser); title, author and notes stay
export function moveEmptyBuild(build, ds) {
	build.dataset = ds.entry.id;
	build.datasetInfo = { ...build.datasetInfo, family: ds.entry.family, version: ds.entry.version, label: ds.entry.label };
	const fresh = newBuild(ds);
	build.groups = fresh.groups;
	build.view.locked = fresh.view.locked;
}

// A stored record as a build: missing fields get their defaults, unknown fields stay (a newer page may have written them).
// null if it is no build at all
export function normalizeBuild(raw) {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
	const text = value => typeof value === "string" ? value : "";
	const ids = value => Array.isArray(value) ? [...new Set(value.filter(id => typeof id === "string"))] : [];
	const info = raw.datasetInfo && typeof raw.datasetInfo === "object" ? raw.datasetInfo : {};
	const freeLancers = new Map();	// one per perk; the last one wins
	for (const lancer of Array.isArray(raw.freeLancers) ? raw.freeLancers : []) {
		if (lancer && typeof lancer.perk === "string") freeLancers.set(lancer.perk, { ...lancer, tier: clampTier(lancer.tier) });
	}
	const perkNotes = {};
	if (raw.perkNotes && typeof raw.perkNotes === "object") {
		for (const [id, note] of Object.entries(raw.perkNotes)) if (typeof note === "string" && note) perkNotes[id] = note;
	}
	const rawView = raw.view && typeof raw.view === "object" ? raw.view : {};
	const view = { ...rawView };
	for (const [key, value] of Object.entries(VIEW_DEFAULTS)) view[key] = typeof rawView[key] === "boolean" ? rawView[key] : value;
	return {
		...raw,
		version: Number.isInteger(raw.version) && raw.version > BUILD_VERSION ? raw.version : BUILD_VERSION,
		id: text(raw.id) || newId(),
		created: text(raw.created) || null,
		updated: text(raw.updated) || null,
		dataset: text(raw.dataset),
		datasetInfo: { ...info, family: text(info.family), version: text(info.version), label: text(info.label) },
		origin: ORIGINS.includes(raw.origin) ? raw.origin : "new",
		title: text(raw.title),
		author: text(raw.author),
		description: text(raw.description),
		groups: ids(raw.groups),
		freeLancers: [...freeLancers.values()],
		taken: ids(raw.taken),
		perkNotes,
		view,
	};
}

// The tree of a build: { entries, rows }. entries: perk ID -> { tier, freeLancer (its own tier, or null), groupTier (lowest
// tier among the active groups that give it, or null), sources (IDs of those groups) }. rows: perk IDs per row, index 0 is
// tier 1, sorted by name. Perks and groups the dataset lacks are left out
export function deriveTree(ds, build) {
	const entries = new Map();
	const entry = id => {
		if (!entries.has(id)) entries.set(id, { tier: 0, freeLancer: null, groupTier: null, sources: [] });
		return entries.get(id);
	};
	for (const groupId of build.groups) {
		const group = ds.groupById.get(groupId);
		if (!group) continue;
		group.tree.forEach((row, i) => {
			for (const id of row) {
				if (!ds.perkById.has(id)) continue;
				const e = entry(id);
				if (!e.sources.includes(groupId)) e.sources.push(groupId);
				e.groupTier = Math.min(e.groupTier ?? ROWS, toTier(i));
			}
		});
	}
	for (const { perk, tier } of build.freeLancers) {
		if (ds.perkById.has(perk)) entry(perk).freeLancer = tier;
	}

	const rows = Array.from({ length: ROWS }, () => []);
	for (const [id, e] of entries) {
		e.tier = e.freeLancer ?? e.groupTier;
		rows[e.tier - 1].push(id);
	}
	const name = id => ds.perkById.get(id).name;
	for (const row of rows) row.sort((a, b) => name(a).localeCompare(name(b)));
	return { entries, rows };
}

// Taken perks are always part of the tree: drops any that left it. Perks the dataset lacks stay (a build moved to another
// dataset keeps them for a dataset that has them); they count nowhere (analysis.js uses the taken perks in the tree)
export function pruneTaken(ds, build, tree) {
	build.taken = build.taken.filter(id => tree.entries.has(id) || !ds.perkById.has(id));
}

export function toggleTaken(build, id) {
	build.taken = build.taken.includes(id) ? build.taken.filter(t => t !== id) : [...build.taken, id];
}

export function turnOnGroup(build, groupId) {
	if (!build.groups.includes(groupId)) build.groups = [...build.groups, groupId];
}

// Taken perks that turning the group off would remove from the tree: no free lancer and no other active group gives them
export function takenLeaving(ds, build, groupId) {
	const after = deriveTree(ds, { ...build, groups: build.groups.filter(g => g !== groupId) });
	return build.taken.filter(id => ds.perkById.has(id) && !after.entries.has(id));	// perks the dataset lacks are in no tree
}

// Turns the group off; taken perks that leave the tree with it are refunded. Free lancers and perks of other active
// groups stay, and so stays taken what they give (takenLeaving leaves them out)
export function turnOffGroup(ds, build, groupId) {
	const refunded = new Set(takenLeaving(ds, build, groupId));
	build.taken = build.taken.filter(id => !refunded.has(id));
	build.groups = build.groups.filter(g => g !== groupId);
}

// A new free lancer starts on the lowest tier the perk has in any named perk group of the dataset (active or not), else tier 1
export function addFreeLancer(ds, build, id) {
	if (build.freeLancers.some(lancer => lancer.perk === id)) return;
	build.freeLancers = [...build.freeLancers, { perk: id, tier: defaultTier(ds, id) }];
}

// The perk's own tier: a free lancer moves; a perk from groups becomes a free lancer on that tier (free lancers take priority)
export function setTier(build, id, tier) {
	const own = clampTier(tier);
	build.freeLancers = build.freeLancers.some(lancer => lancer.perk === id)
		? build.freeLancers.map(lancer => lancer.perk === id ? { ...lancer, tier: own } : lancer)
		: [...build.freeLancers, { perk: id, tier: own }];
}

export function removeFreeLancer(build, id) {
	build.freeLancers = build.freeLancers.filter(lancer => lancer.perk !== id);
}

// Removing the perk's free lancer would take it out of the tree: no active group gives it
export function leavesWithoutLancer(ds, build, id) {
	const after = deriveTree(ds, { ...build, freeLancers: build.freeLancers.filter(lancer => lancer.perk !== id) });
	return !after.entries.has(id);
}

// The perk's tier in a group (rows past 7 count as 7), or null if the group lacks it
export function tierInGroup(group, id) {
	const row = group.tree.findIndex(tier => tier.includes(id));
	return row < 0 ? null : toTier(row);
}

function defaultTier(ds, id) {
	const perk = ds.perkById.get(id);
	const tiers = (perk ? ds.groupsOf(perk) : [])
		.filter(g => g.name)
		.map(g => tierInGroup(g, id))
		.filter(tier => tier != null);
	return tiers.length ? Math.min(...tiers) : 1;
}

// The perks of a group, by tier, then name (the chooser's group rows)
export function groupPerks(ds, group) {
	const name = id => ds.perkById.get(id).name;
	return group.tree
		.flatMap((row, i) => row.filter(id => ds.perkById.has(id)).map(id => ({ id, i })))
		.sort((a, b) => a.i - b.i || name(a.id).localeCompare(name(b.id)))
		.map(p => p.id);
}

// Nothing done yet: the tree is still what a new tree of this dataset starts with
export function isUntouched(ds, build) {
	const fresh = newBuild(ds);
	return build.groups.length === fresh.groups.length && build.groups.every(g => fresh.groups.includes(g))
		&& !build.freeLancers.length && !build.taken.length
		&& !build.title.trim() && !build.author.trim() && !build.description.trim() && !Object.keys(build.perkNotes).length;
}

function toTier(row) {
	return Math.min(row + 1, ROWS);
}

function clampTier(tier) {
	return Number.isInteger(tier) ? Math.min(Math.max(tier, 1), ROWS) : 1;
}

function newId() {
	return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
