// Detail panel: a click on a perk pins it at the side of the page, until closed or another perk is clicked.
// Its links open nested tooltips by hover, like everywhere else. Only perks open in the panel.
import { perkDetails } from "./perkview.js";
import { el } from "./dom.js";

const PERK = "[data-perk], [data-perk-id]";
let panel = null;

export function initPanel(ds) {
	panel = el("aside", "detail-panel parchment");
	panel.hidden = true;
	panel.setAttribute("aria-label", "Perk details");
	document.body.append(panel);

	document.addEventListener("click", event => {
		if (!(event.target instanceof Element) || panel.contains(event.target)) return;
		const target = event.target.closest(PERK);
		if (!target || window.getSelection()?.toString()) return;	// selecting text is not a click on the perk
		const perk = ds.perkById.get(target.dataset.perk ?? target.dataset.perkId);
		if (perk) showPerk(ds, perk);
	});
	document.addEventListener("keydown", event => {
		if (event.key === "Escape") closePanel();
	});
}

export function showPerk(ds, perk) {
	const close = el("button", "panel-close", "×");
	close.type = "button";
	close.title = "Close (Esc)";
	close.addEventListener("click", closePanel);

	panel.replaceChildren(close, perkDetails(ds, perk));
	panel.hidden = false;
	panel.scrollTop = 0;
	document.body.classList.add("panel-open");
	markSelected(perk.id);
}

export function closePanel() {
	if (!panel || panel.hidden) return;
	panel.hidden = true;
	document.body.classList.remove("panel-open");
	markSelected(null);
}

// Highlights the cards and tiles of the pinned perk
function markSelected(id) {
	for (const node of document.querySelectorAll(".is-selected")) node.classList.remove("is-selected");
	if (!id) return;
	const key = CSS.escape(id);
	for (const node of document.querySelectorAll(`[data-perk-id="${key}"], .perk-tile[data-perk="${key}"]`)) {
		node.classList.add("is-selected");
	}
}
