// Perk Browser. Phase 1a: lists every perk of the chosen dataset as a card.
import { loadIndex, pickDatasetId, loadDataset } from "./core/data.js";
import { initTooltips } from "./core/tooltip.js";
import { perkCard, tooltipResolver } from "./core/perkview.js";

function perkList(ds, perks) {
	const list = document.createElement("div");
	list.className = "perk-list";
	for (const perk of perks) list.append(perkCard(ds, perk));
	return list;
}

async function start() {
	const main = document.getElementById("main");
	try {
		const index = await loadIndex();
		const id = pickDatasetId(index, new URLSearchParams(location.search).get("ds"));
		const ds = await loadDataset(index, id);

		const treePerks = ds.hasPerkGroups ? ds.perks.filter(p => ds.isTreePerk(p)) : ds.perks;
		const otherPerks = ds.hasPerkGroups ? ds.perks.filter(p => !ds.isTreePerk(p)) : [];

		document.title = `Perk Browser – ${ds.entry.label} – Perk Forge`;
		document.getElementById("dataset-label").textContent = `${ds.entry.label} · ${treePerks.length} perks`;
		initTooltips(tooltipResolver(ds));

		main.replaceChildren(perkList(ds, treePerks));
		if (otherPerks.length) {
			const section = document.createElement("details");
			section.className = "other-perks";
			const summary = document.createElement("summary");
			summary.textContent = `Perks outside the perk trees (${otherPerks.length}): mostly NPC-only, some granted by other perks or events`;
			section.append(summary, perkList(ds, otherPerks));
			main.append(section);
		}
	} catch (error) {
		console.error(error);
		const box = document.createElement("pre");
		box.className = "error";
		box.textContent = error.message ?? String(error);
		main.replaceChildren(box);
	}
}

start();
