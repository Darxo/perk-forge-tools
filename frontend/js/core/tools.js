// The tools of Perk Forge, in navigation order. ready: false shows them as "coming soon"
export const TOOLS = [
	{ id: "browser", label: "Perk Browser", href: "browser.html", ready: true,
		blurb: "Every perk with its full description, nested tooltips and perk groups" },
	{ id: "tierlist", label: "Tier List", href: "tierlist.html", ready: false,
		blurb: "Rank perks into tiers and share your list" },
	{ id: "glossary", label: "Glossary", href: "glossary.html", ready: false,
		blurb: "Every concept, skill and effect the perks refer to" },
	{ id: "planner", label: "Build Planner", href: "planner.html", ready: false,
		blurb: "Plan a brother's perk groups and perks" },
	{ id: "diff", label: "Version Diff", href: "diff.html", ready: false,
		blurb: "What changed between two versions" },
];

// Links keep the chosen dataset, so switching tools does not switch data
export function datasetUrl(href, datasetId) {
	return `${href}?ds=${encodeURIComponent(datasetId)}`;
}

export function toolUrl(href, ds) {
	return datasetUrl(href, ds.entry.id);
}
