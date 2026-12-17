// Perk Browser. So far: every perk of the chosen dataset as a card (search, filters and the trees view follow in Phase 2)
import { startPage } from "./core/page.js";
import { perkCard } from "./core/perkview.js";
import { el } from "./core/dom.js";

startPage({
	tool: "browser",
	title: "Perk Browser",
	render({ ds, main }) {
		const treePerks = ds.hasPerkGroups ? ds.perks.filter(p => ds.isTreePerk(p)) : ds.perks;
		const otherPerks = ds.hasPerkGroups ? ds.perks.filter(p => !ds.isTreePerk(p)) : [];

		main.replaceChildren(
			el("h1", "page-title", "Perk Browser"),
			el("p", "page-intro", `${treePerks.length} perks${ds.hasPerkGroups ? " in the perk trees" : ""}. `
				+ "Hover a link for details, click a perk to pin it."),
			perkList(ds, treePerks),
		);
		if (otherPerks.length) {
			main.append(el("details", "other-perks", [
				el("summary", null, `Perks outside the perk trees (${otherPerks.length}): mostly NPC-only, some granted by other perks or events`),
				perkList(ds, otherPerks),
			]));
		}
	},
});

function perkList(ds, perks) {
	const list = el("div", "perk-list");
	for (const perk of perks) list.append(perkCard(ds, perk));
	return list;
}
