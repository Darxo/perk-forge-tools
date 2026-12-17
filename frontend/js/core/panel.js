// Detail panel: a click on a perk pins it at the side of the page, until closed or another perk is clicked.
// Its links open nested tooltips by hover, like everywhere else. Only perks open in the panel.
// A page may add an extension below the perk (the tier list's note editor).
import { perkDetails } from "./perkview.js";
import { toolUrl } from "./tools.js";
import { el } from "./dom.js";

const PERK = "[data-perk], [data-perk-id]";
let panel = null;
let extension = () => null;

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

// fn(perk) returns extra content shown below the perk in the panel, or null
export function setPanelExtension(fn) {
	extension = fn ?? (() => null);
}

export function showPerk(ds, perk) {
	const close = el("button", "panel-close", "×");
	close.type = "button";
	close.title = "Close (Esc)";
	close.addEventListener("click", closePanel);

	const extra = extension(perk);
	panel.replaceChildren(close, perkDetails(ds, perk), ...(extra ? [extra] : []), linkButton(ds, perk));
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

// Copies a link that opens this perk in the Perk Browser, e.g. for Discord
function linkButton(ds, perk) {
	const button = el("button", "control panel-link", "Copy link to this perk");
	button.type = "button";
	button.addEventListener("click", async () => {
		const url = new URL(toolUrl("browser.html", ds), location.href);
		url.searchParams.set("perk", perk.id);
		try {
			await navigator.clipboard.writeText(url.href);
			button.textContent = "Link copied";
		} catch {
			window.prompt("Copy this link:", url.href);	// clipboard blocked
		}
	});
	return button;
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
