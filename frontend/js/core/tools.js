// The tools of Perk Forge, in navigation order. ready: false shows them as "coming soon"
export const TOOLS = [
	{ id: "browser", label: "Perk Browser", href: "browser.html", ready: true,
		blurb: "Every perk with its full description, nested tooltips and perk groups" },
	{ id: "tierlist", label: "Tier List", href: "tierlist.html", ready: true,
		blurb: "Rank perks into tiers and share your list" },
	{ id: "planner", label: "Perk Tree Planner", href: "planner.html", ready: true,
		blurb: "Plan a brother's perk groups and perks" },
	{ id: "compare", label: "Compare", href: "compare.html", ready: true,
		blurb: "Perks of different versions and mods, side by side" },
];

// Links keep the chosen dataset, so switching tools does not switch data
export function datasetUrl(href, datasetId) {
	return `${href}?ds=${encodeURIComponent(datasetId)}`;
}

export function toolUrl(href, ds) {
	return datasetUrl(href, ds.entry.id);
}
