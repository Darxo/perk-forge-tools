// Shared perk display: cards, tiles, and the content of every tooltip kind
import { renderText } from "./bbcode.js";
import { el } from "./dom.js";

export function perkCard(ds, perk) {
	const card = el("article", "perk-card parchment");
	card.dataset.perkId = perk.id;
	card.append(perkBody(ds, perk));
	return card;
}

// Content of the detail panel: like a card, plus a note for perks outside the perk trees
export function perkDetails(ds, perk) {
	const details = el("div", "perk-details");
	details.append(perkBody(ds, perk));
	if (ds.hasPerkGroups && !ds.isTreePerk(perk)) {
		details.append(el("p", "perk-note", "Not in any perk tree: mostly used by NPCs, or granted by other perks or events."));
	}
	return details;
}

// Icon and name, description, perk groups
function perkBody(ds, perk) {
	const head = el("header", "perk-card-head", [image(ds, perk.icon, "", "perk-icon"), el("h2", "perk-name", perk.name)]);
	return perkContent(ds, perk, head, "perk-desc");
}

// Icon-only tile: hover shows the perk tooltip, a click opens the detail panel (tier list, perk trees).
// A div acting as a button: Firefox cannot drag <button> elements, and the tier list drags tiles
export function perkTile(ds, perk) {
	const tile = el("div", "perk-tile");
	tile.tabIndex = 0;
	tile.setAttribute("role", "button");
	tile.setAttribute("aria-label", perk.name);
	tile.dataset.perk = perk.id;
	tile.append(image(ds, perk.icon, "", "perk-icon"));
	return tile;
}

// For initTooltips: [data-tt] = nested tooltip key, [data-group] = perk group ID, [data-perk] = perk ID
export function tooltipResolver(ds) {
	return anchor => {
		if (anchor.dataset.tt) return tooltipContent(ds, anchor.dataset.tt);
		if (anchor.dataset.group) {
			const group = ds.groupById.get(anchor.dataset.group);
			return group ? groupTooltip(ds, group) : null;
		}
		const perk = ds.perkById.get(anchor.dataset.perk);
		return perk ? perkTooltip(ds, perk) : null;
	};
}

export function perkTooltip(ds, perk) {
	return perkContent(ds, perk, el("div", "tt-title", perk.name), "tt-desc");
}

// What cards and perk tooltips share: a heading (their own), the description, the perk groups
function perkContent(ds, perk, heading, descClass) {
	const content = document.createDocumentFragment();
	content.append(heading, el("div", descClass, renderText(perk.description, ds)));
	const groups = groupList(ds, perk);
	if (groups) content.append(groups);
	return content;
}

export function tooltipContent(ds, key) {
	const tooltip = ds.tooltips[key];
	if (!tooltip || tooltip.error != null) return null;
	if (tooltip.perkId) {
		const perk = ds.perkById.get(tooltip.perkId);
		return perk ? perkTooltip(ds, perk) : null;
	}
	if (tooltip.perkGroupId) {
		const group = ds.groupById.get(tooltip.perkGroupId);
		return group ? groupTooltip(ds, group) : null;
	}
	if (tooltip.entries) return renderEntries(ds, tooltip.entries);

	const content = document.createDocumentFragment();
	content.append(el("div", "tt-title", tooltip.name ?? ""), el("div", "tt-desc", renderText(tooltip.description ?? "", ds)));
	return content;
}

// The game's perk group tooltip (Dynamic Perks): title, description, then the perks of each tree row.
// Unlike the game, those perks are hoverable: their lines are matched by name to the perks of this group's tree.
export function groupTooltip(ds, group) {
	if (group.id === ds.defaultPerkGroup) return null;	// the vanilla perk tree: one line per perk, taller than the screen
	const perkByName = new Map();
	for (const id of group.tree.flat()) {
		const perk = ds.perkById.get(id);
		if (perk) perkByName.set(perk.name, perk.id);
	}
	return renderEntries(ds, group.entries?.length ? group.entries : [{ type: "title", text: group.name }], perkByName);
}

// perkByName (optional): lines whose text is one of these perk names become links to that perk
function renderEntries(ds, entries, perkByName = null) {
	const content = document.createDocumentFragment();
	for (const entry of entries) {
		const node = renderEntry(ds, entry, perkByName);
		if (node) content.append(node);
	}
	return content;
}

function renderEntry(ds, entry, perkByName) {
	switch (entry.type) {
		case "title":
			return el("div", "tt-title", renderText(entry.text ?? "", ds));
		case "description":
			return el("div", "tt-desc", renderText(entry.text ?? "", ds));
		case "image":
			return null;	// pictures of image entries are not exported (EXPORT_FORMAT.md, "Known Issues")
		case "progressbar":
			return progressBar(ds, entry);
		default: {	// text, hint, and unknown types that carry text
			if (entry.text == null && !entry.children?.length) return null;
			if (entry.text === "rf_divider") return el("hr", "tt-divider");	// Reforged's separator line
			const line = el("div", entry.type === "hint" ? "tt-line tt-hint" : "tt-line");
			if (entry.icon) line.append(entryIcon(ds, entry.icon));
			line.append(el("span", "tt-text", renderText((entry.text ?? "").replace(/\n+$/, ""), ds)));

			const perkId = perkByName?.get(entry.text);
			if (perkId) {
				line.classList.add("tt-perk-line");
				line.dataset.perk = perkId;
			}
			if (!entry.children?.length) return line;

			const block = document.createDocumentFragment();
			block.append(line, el("div", "tt-children", renderEntries(ds, entry.children, perkByName)));
			return block;
		}
	}
}

function progressBar(ds, entry) {
	const bar = el("div", "tt-bar");
	if (entry.icon) bar.append(entryIcon(ds, entry.icon));
	const track = el("div", "tt-bar-track");
	const fill = el("div", "tt-bar-fill");
	fill.style.width = `${entry.valueMax ? Math.min(100, (100 * entry.value) / entry.valueMax) : 0}%`;
	track.append(fill, el("span", "tt-bar-text", entry.text ?? ""));
	bar.append(track);
	return bar;
}

// An entry icon is a plain path, or an image link in markup
function entryIcon(ds, icon) {
	return icon.startsWith("[") ? el("span", "tt-icon", renderText(icon, ds)) : image(ds, icon, "", "tt-icon");
}

// The perk's named perk groups, each with the perk's tier in it: "Unstoppable (Tier 1)".
// The default perk group (Vanilla, format 2) holds every tree perk, so its name says nothing: a plain "Tier 3" instead.
// That line keeps data-group for Compare's highlight (a tier change marks it); groupTooltip() gives it no tooltip
function groupList(ds, perk) {
	const list = el("ul", "perk-groups");
	for (const group of ds.groupsOf(perk).filter(g => g.name)) {
		const row = group.tree.findIndex(tier => tier.includes(perk.id));
		const tier = row >= 0 ? `Tier ${row + 1}` : null;
		const isDefault = group.id === ds.defaultPerkGroup;
		if (isDefault && !tier) continue;
		const item = el("li", isDefault ? null : "tt-link");
		item.dataset.group = group.id;
		if (isDefault) {
			item.append(tier);
		} else {
			if (group.icon) item.append(image(ds, group.icon, "", "group-icon"));
			item.append(tier ? `${group.name} (${tier})` : group.name);
		}
		list.append(item);
	}
	return list.childElementCount ? list : null;
}

// An image of the dataset's pool, by its in-game path; without src if the image was not exported
export function image(ds, path, alt, className) {
	const img = el("img", className);
	img.alt = alt;
	img.decoding = "async";
	const src = ds.gfx(path);
	if (src) img.src = src;
	return img;
}
