// Searching and filtering perks and perk groups. Shared by every page with a perk search.
// Sections and requirements come from the description structure of Reforged and Hardened, found by label text, not by colour.
// A perk's search text also holds the perk group lines its description shows (core/perkview.js, groupList): "Unstoppable
// (Tier 1)", or "Tier 3" for the default perk group. A search for "tier 7" finds the perks on tier 7 (searchTerms)
import { plainText } from "./bbcode.js";

export const OUTSIDE = "outside";	// group filter: perks outside the perk trees
export const NONE = "none";	// requirement filter: no "Requires:" line
export const ANY = "any";	// requirement filter: any "Requires:" line

const SECTIONS = ["Active", "Passive", "One-Time Effect"];
const SECTION_LINE = /^\s*(Active|Passive|One-Time Effect):\s*$/gm;
const REQUIRES_LINE = /^\s*Requires:\s*(.+?)\s*$/m;
const SEARCH_TERM = /tier\s+\d+|\S+/g;	// "tier 7" stays one term: as two words, "7" would match any 7 in a description

export class PerkIndex {
	constructor(ds) {
		this.ds = ds;
		this.facts = new Map();	// perk ID -> { search, sections, requirement }
		const requirementCount = new Map();
		for (const perk of ds.perks) {
			const text = plainText(perk.description);
			const requirement = text.match(REQUIRES_LINE)?.[1] ?? null;
			this.facts.set(perk.id, {
				search: searchText(perk.name, text, ...groupLines(ds, perk)),
				sections: new Set(Array.from(text.matchAll(SECTION_LINE), m => m[1])),
				requirement,
			});
			if (requirement) requirementCount.set(requirement, (requirementCount.get(requirement) ?? 0) + 1);
		}

		// Filter options. Empty when the dataset has no such data; the page then hides that filter
		const facts = [...this.facts.values()];
		this.sections = SECTIONS.filter(s => facts.some(f => f.sections.has(s)));
		this.requirementOptions = requirementCount.size ? [
			{ value: NONE, label: "Without requirement" },
			{ value: ANY, label: "With any requirement" },
			...[...requirementCount]
				.sort(([a], [b]) => a.localeCompare(b))
				.map(([value, n]) => ({ value, label: `Requires: ${value} (${n})` })),
		] : [];
		this.groupLabels = groupLabels(ds);
		this.groupOptions = ds.hasPerkGroups ? [
			...Array.from(this.groupLabels, ([value, label]) => ({ value, label })),
			{ value: OUTSIDE, label: "Outside the perk trees" },
		] : [];
		this.groupSearch = new Map(ds.perkGroups.filter(g => g.name).map(group =>
			[group.id, searchText(this.groupLabels.get(group.id) ?? group.name, plainText(group.description ?? ""))]));
	}

	// filter: { query, group, section, requirement }; empty values match every perk
	matcher({ query = "", group = "", section = "", requirement = "" }) {
		const terms = searchTerms(query);
		return perk => {
			const facts = this.facts.get(perk.id);
			if (!facts) return false;
			if (group === OUTSIDE ? this.ds.isTreePerk(perk) : group && !perk.perkGroups.includes(group)) return false;
			if (section && !facts.sections.has(section)) return false;
			if (!requirementMatches(facts.requirement, requirement)) return false;
			return terms.every(term => facts.search.includes(term));
		};
	}

	// Named perk groups by name and description
	groupMatcher(query) {
		const terms = searchTerms(query);
		return group => {
			const search = this.groupSearch.get(group.id);
			return search != null && terms.every(term => search.includes(term));
		};
	}

	// Named perk groups as the game's perk group overview shows them: under their categories in the game's order,
	// then the named groups in no category under "Special" ("Perk groups" if the dataset has no categories).
	// Returns [[heading, groups], ...]
	groupSections() {
		const { ds } = this;
		const label = group => this.groupLabels.get(group.id) ?? group.name;
		const sections = [];
		const placed = new Set();
		for (const category of ds.perkGroupCategories) {
			const groups = category.groups.map(id => ds.groupById.get(id)).filter(g => g?.name);
			for (const group of groups) placed.add(group.id);
			if (groups.length) sections.push([category.name, groups]);
		}
		const rest = ds.perkGroups.filter(g => g.name && !placed.has(g.id)).sort((a, b) => label(a).localeCompare(label(b)));
		if (rest.length) sections.push([sections.length ? "Special" : "Perk groups", rest]);
		return sections;
	}
}

// Lower case, any run of white space as one space: the form searchTerms() looks for
function searchText(...parts) {
	return parts.join("\n").toLowerCase().replace(/\s+/g, " ");
}

function searchTerms(query) {
	return (query.toLowerCase().match(SEARCH_TERM) ?? []).map(term => term.replace(/\s+/g, " "));
}

// The perk group lines of a perk's description, as core/perkview.js writes them (groupList)
function groupLines(ds, perk) {
	return ds.groupsOf(perk).filter(g => g.name).flatMap(group => {
		const row = group.tree.findIndex(tier => tier.includes(perk.id));
		const tier = row >= 0 ? `Tier ${row + 1}` : null;
		if (group.id === ds.defaultPerkGroup) return tier ? [tier] : [];
		return [tier ? `${group.name} (${tier})` : group.name];
	});
}

function requirementMatches(value, wanted) {
	if (!wanted) return true;
	if (wanted === NONE) return value == null;
	if (wanted === ANY) return value != null;
	return value === wanted;
}

// Display names of the named perk groups, sorted. Groups sharing a name (Reforged's seven "Special Perks")
// get the names of their perks added, so they can be told apart
function groupLabels(ds) {
	const named = ds.perkGroups.filter(g => g.name);
	const nameCount = new Map();
	for (const group of named) nameCount.set(group.name, (nameCount.get(group.name) ?? 0) + 1);

	const labels = named.map(group => {
		let label = group.name;
		if (nameCount.get(group.name) > 1) {
			const perks = group.tree.flat().map(id => ds.perkById.get(id)?.name).filter(Boolean);
			if (perks.length) label += `: ${perks.join(", ")}`;
		}
		return [group.id, label];
	});
	return new Map(labels.sort(([, a], [, b]) => a.localeCompare(b)));
}
