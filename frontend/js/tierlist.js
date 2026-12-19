// Tier List Maker (FRONTEND_PLAN.md, "Tier List Maker"): board, drag & drop, docked pool, "My tier lists", notes, sharing.
// URL: ?ds=<dataset>&list=<id> shows a saved list; &new starts a new one; #v1.… opens a shared link (unsaved until
// the first change); without any of these, the newest list of the dataset.
// A list with ranked perks belongs to its dataset: the header's switcher is locked then, and a list opened with another
// dataset reloads with its own (FRONTEND_PLAN.md, "Dataset lock"). An empty list moves to the dataset chosen in the
// switcher (it keeps ?list). Perks a dataset lacks stay in the list, hidden.
import { startPage } from "./core/page.js";
import { lockDatasetSwitcher } from "./core/header.js";
import { perkTile } from "./core/perkview.js";
import { closeTooltips, setTooltipCompanion } from "./core/tooltip.js";
import { setPanelExtension } from "./core/panel.js";
import { PerkIndex, OUTSIDE } from "./core/filters.js";
import { button, searchInput, filterSelects, switchButtons } from "./core/controls.js";
import { datasetUrl } from "./core/tools.js";
import { findDataset } from "./core/data.js";
import { el } from "./core/dom.js";
import * as model from "./tierlist/model.js";
import * as storage from "./tierlist/storage.js";
import { noteField, renderNote, noteIcon } from "./core/notes.js";
import { DISCORD_LIMIT, ShareError, isShareHash, shareUrl, listFromHash, listToJson, listFromJson } from "./tierlist/share.js";
import { tierListPng, readableText, labelSize, LABEL_MAX } from "./tierlist/png.js";

const SAVE_DELAY = 400;	// ms after the last change
const STATUS_TIME = 5000;	// ms a message next to "Copy link" stays
const DOCK_MIN = 120;	// px
const PREF_DEFAULTS = { poolMode: "grouped", includeOutside: false, dockHeight: 300, dockOpen: true };

startPage({
	tool: "tierlist",
	title: "Tier List",
	async render({ ds, index: datasetIndex, main }) {
		const page = new TierListPage(ds, datasetIndex, main);
		await page.load();
		if (!page.redirect) page.start();	// else the list's own dataset is loading
	},
});

class TierListPage {
	constructor(ds, datasetIndex, main) {
		this.ds = ds;
		this.datasetIndex = datasetIndex;
		this.main = main;
		this.perkIndex = new PerkIndex(ds);
		this.poolSections = poolSections(ds, this.perkIndex);
		this.prefs = storage.loadPrefs(PREF_DEFAULTS);
		this.filter = { query: "", group: "", section: "", requirement: "" };
		this.drag = null;	// ID of the perk being dragged
		this.marker = el("div", "drop-marker");
		this.markerBefore = null;	// perk ID the dragged perk would be placed before; null: at the end
		this.saveTimer = 0;
		this.statusTimer = 0;
		this.storageFailed = false;
		this.poolCount = 0;
		this.fromLink = false;	// opened from a shared link and not saved yet
		this.loadError = null;	// a link or file that could not be opened
	}

	// Chooses the list: a shared link in the hash first, else pickList
	async load() {
		if (isShareHash(location.hash)) {
			try {
				this.list = await listFromHash(location.hash, this.ds);
				this.saved = false;
				this.foreign = null;
				this.fromLink = true;
				return;
			} catch (error) {
				if (!(error instanceof ShareError)) console.error(error);
				this.loadError = error instanceof ShareError ? error.message : "This tier list link could not be opened.";
				history.replaceState(null, "", location.pathname + location.search);	// drop the broken link
			}
		}
		Object.assign(this, pickList(this.ds, this.datasetIndex));	// list, saved, foreign; or redirect
	}

	start() {
		this.notices = el("div", "tierlist-notices");
		this.board = el("div", "tier-board");
		this.main.replaceChildren(
			this.toolbar(),
			this.notices,
			this.heading(),
			this.listNote(),
			this.board,
			button("+ Add tier row", () => {
				this.list.tiers.push(model.newTier());
				this.changed();
			}, "control add-tier"),
		);
		this.dockEl = this.dock();
		document.body.append(this.dockEl);
		this.applyDock();

		// Perk notes: a second tooltip beside the perk tooltip, and an editor in the detail panel
		setTooltipCompanion(anchor => this.noteTooltip(anchor.dataset.perk));
		setPanelExtension(perk => this.panelNote(perk));

		window.addEventListener("resize", () => this.applyDock());
		window.addEventListener("pagehide", () => this.flush());

		this.renderBoard();
		this.renderPool();
		this.updateLinkLength();
	}

	// Toolbar: "My tier lists", new, duplicate, delete; sharing on the right. The menus are dropdowns (page.js closes them)
	toolbar() {
		const popup = el("div", "list-popup parchment");
		const menu = el("details", "list-menu dropdown", [el("summary", "control", "My tier lists ▾"), popup]);
		menu.addEventListener("toggle", () => {
			if (menu.open) this.fillListMenu(popup);
		});

		this.linkLength = el("span", "link-length");
		this.linkStatus = el("span", "link-status");
		const jsonMenu = el("details", "list-menu json-menu dropdown", [
			el("summary", "control", "JSON ▾"),
			el("div", "list-popup menu-actions parchment", [
				button("Export as file", () => this.exportJson()),
				button("Import a file…", () => this.importJson()),
			]),
		]);

		return el("div", "tierlist-toolbar", [
			menu,
			button("+ New", () => location.assign(`${datasetUrl("tierlist.html", this.ds.entry.id)}&new`)),
			button("Duplicate", () => this.duplicate()),
			button("Delete", () => this.remove()),
			el("span", "toolbar-spacer"),
			this.linkStatus,
			button("Copy link", () => this.copyLink()),
			this.linkLength,
			jsonMenu,
			button("Save as PNG", () => this.savePng()),
		]);
	}

	fillListMenu(popup) {
		this.flush();	// so the menu shows the current title
		const lists = storage.allLists();
		if (!lists.length) {
			popup.replaceChildren(el("p", "list-empty", "No saved tier lists yet. A list is saved as soon as it has content."));
			return;
		}
		const table = el("table");
		for (const list of lists) {
			const link = el("a", list.id === this.list.id ? "current" : null, list.title.trim() || "Untitled");
			link.href = listUrl(list);
			const ranked = list.tiers.reduce((n, tier) => n + tier.perks.length, 0);
			table.append(el("tr", null, [
				el("td", null, link),
				el("td", "list-meta", this.datasetLabel(list.dataset)),
				el("td", "list-meta", `${ranked} perks`),
				el("td", "list-meta", (list.updated ?? "").slice(0, 10)),
			]));
		}
		popup.replaceChildren(el("div", "list-popup-title", `My tier lists (${lists.length})`), table);
	}

	duplicate() {
		this.flush();
		const copy = model.copyList(this.list);
		copy.title = `${this.list.title.trim() || "Untitled"} (copy)`;
		if (!storage.saveList(copy)) {
			this.storageFailed = true;
			this.renderNotices();
			return;
		}
		location.assign(listUrl(copy));
	}

	remove() {
		const name = this.list.title.trim() || "Untitled";
		if (this.saved && !confirm(`Delete the tier list "${name}"? This cannot be undone.`)) return;
		clearTimeout(this.saveTimer);
		this.saveTimer = 0;
		if (this.saved) storage.deleteList(this.list.id);
		this.saved = false;
		this.list = model.newList(this.ds.entry.id);	// nothing left to save on pagehide
		location.assign(`${datasetUrl("tierlist.html", this.ds.entry.id)}&new`);
	}

	// Sharing

	async copyLink() {
		this.flush();
		let url;
		try {
			url = await shareUrl(this.list, this.ds);
		} catch (error) {
			console.error(error);
			this.setStatus("This browser cannot build share links. Share the JSON file instead.");
			return;
		}
		this.lengthRun = (this.lengthRun ?? 0) + 1;	// cancels updates still running: this URL is the newest
		this.showLinkLength(url.length);
		const tooLong = url.length > DISCORD_LIMIT;
		try {
			await navigator.clipboard.writeText(url);
			this.setStatus(tooLong ? "Copied, but too long for one Discord message. Shorten notes or share the JSON file." : "Link copied.");
		} catch {
			window.prompt("Copy this link:", url);	// clipboard blocked
		}
	}

	async updateLinkLength() {
		try {
			const run = this.lengthRun = (this.lengthRun ?? 0) + 1;
			const length = (await shareUrl(this.list, this.ds)).length;
			if (run === this.lengthRun) this.showLinkLength(length);	// an older, slower run must not overwrite a newer one
		} catch {
			this.linkLength.textContent = "";
		}
	}

	showLinkLength(length) {
		const tooLong = length > DISCORD_LIMIT;
		this.linkLength.textContent = `${length} / ${DISCORD_LIMIT}`;
		this.linkLength.classList.toggle("too-long", tooLong);
		this.linkLength.title = tooLong
			? "Longer than one Discord message allows. Shorten notes or share the JSON file."
			: "Length of the share link. Discord allows 2,000 characters per message.";
	}

	setStatus(text) {
		clearTimeout(this.statusTimer);
		this.linkStatus.textContent = text;
		this.statusTimer = setTimeout(() => this.linkStatus.textContent = "", STATUS_TIME);
	}

	exportJson() {
		this.flush();
		download(new Blob([listToJson(this.list)], { type: "application/json" }), `${fileName(this.list.title)}.json`);
	}

	async savePng() {
		this.flush();
		try {
			download(await tierListPng(this.list, this.ds), `${fileName(this.list.title)}.png`);
		} catch (error) {
			console.error(error);
			this.setStatus("The picture could not be made.");
		}
	}

	// Saves the file's list as a new entry and opens it with its own dataset (the current one if that is not hosted)
	importJson() {
		const input = el("input");
		input.type = "file";
		input.accept = ".json,application/json";
		input.addEventListener("change", async () => {
			const file = input.files?.[0];
			if (!file) return;
			try {
				const list = listFromJson(await file.text());
				if (!findDataset(this.datasetIndex, list.dataset)) list.dataset = this.ds.entry.id;
				if (!storage.saveList(list)) {
					this.storageFailed = true;
					this.renderNotices();
					return;
				}
				location.assign(listUrl(list));
			} catch (error) {
				if (!(error instanceof ShareError)) console.error(error);
				this.loadError = error instanceof ShareError ? error.message : "This file could not be read.";
				this.renderNotices();
			}
		});
		input.click();
	}

	heading() {
		return el("div", "tierlist-heading", [
			this.textField("title-input", "Untitled tier list", this.list.title, 120, value => this.list.title = value),
			el("span", "by", "by"),
			this.textField("author-input", "Author", this.list.author, 60, value => this.list.author = value),
		]);
	}

	textField(className, placeholder, value, maxLength, set) {
		const input = el("input", className);
		input.type = "text";
		input.placeholder = placeholder;
		input.value = value;
		input.maxLength = maxLength;
		input.setAttribute("aria-label", placeholder);
		input.addEventListener("input", () => {
			set(input.value);
			this.scheduleSave();
		});
		return input;
	}

	renderNotices() {
		const notes = [];
		if (this.loadError) notes.push([this.loadError]);
		if (this.fromLink) {
			notes.push([
				"Opened from a shared link. Your first change saves it to My tier lists.",
				button("Save to My tier lists", () => this.save()),
			]);
		}
		if (this.foreign) {
			notes.push([`This list was made with ${this.datasetLabel(this.foreign)}, which this site does not have (any more). `
				+ `It is shown with ${this.ds.entry.label}.`]);
		}
		const missing = this.list.tiers.flatMap(t => t.perks).filter(id => !this.ds.perkById.has(id)).length;
		if (missing) {
			notes.push([`${missing} ranked ${missing === 1 ? "perk is" : "perks are"} not in ${this.ds.entry.label}. `
				+ "They stay in the list, hidden, and return with a dataset that has them. Share links leave them out."]);
		}
		if (this.storageFailed) notes.push(["Could not save: the browser's storage is full or disabled. Changes on this page will be lost."]);
		this.notices.replaceChildren(...notes.map(content => el("p", "notice", content)));
	}

	// Notes

	listNote() {
		return noteField(this.ds, {
			value: this.list.note,
			className: "list-note",
			addLabel: "+ Add a note for the whole list",
			placeholder: "What this list is about: assumptions, builds, difficulty. Mention perks as [Name].",
			onInput: text => {
				this.list.note = text;
				this.scheduleSave();
			},
		});
	}

	// The perk note beside the perk tooltip; null without a note
	noteTooltip(perkId) {
		const note = perkId ? this.list.perkNotes[perkId] : null;
		if (!note) return null;
		return el("div", null, [el("div", "tt-title", "Note"), el("div", "note-text", renderNote(this.ds, note))]);
	}

	// "Your note" in the detail panel, below the perk
	panelNote(perk) {
		return el("section", "panel-note", [
			el("h3", "panel-note-title", "Your note"),
			noteField(this.ds, {
				value: this.list.perkNotes[perk.id] ?? "",
				className: "perk-note-field",
				addLabel: "+ Add a note to this perk",
				placeholder: "Why this perk is in its tier. Mention perks as [Name].",
				onInput: text => this.setPerkNote(perk.id, text),
				onDone: () => this.refreshMarkers(perk.id),
			}),
		]);
	}

	setPerkNote(perkId, text) {
		if (text) this.list.perkNotes[perkId] = text;
		else delete this.list.perkNotes[perkId];
		this.scheduleSave();
	}

	// Note markers on every tile of this perk, without rebuilding the board (a click in progress would be lost)
	refreshMarkers(perkId) {
		const hasNote = Boolean(this.list.perkNotes[perkId]);
		for (const tile of document.querySelectorAll(`.perk-tile[data-perk="${CSS.escape(perkId)}"]`)) {
			tile.classList.toggle("has-note", hasNote);
		}
	}

	// Board

	renderBoard() {
		this.board.replaceChildren(...this.list.tiers.map((tier, i) => this.tierRow(tier, i)));
		for (const label of this.board.querySelectorAll(".tier-label")) fitLabel(label);	// needs the layout: after insertion
		this.renderNotices();
		lockDatasetSwitcher(hasRankedPerks(this.list)
			? `This tier list uses ${this.ds.entry.label}. Start a new tier list (+ New) to use another dataset.`
			: null);
	}

	tierRow(tier, i) {
		const label = this.textField("tier-label", "Tier", tier.label, 30, value => tier.label = value);
		label.addEventListener("input", () => fitLabel(label));
		const head = el("div", "tier-head", label);
		paint(head, tier.color);

		const perks = el("div", "tier-perks");
		for (const id of tier.perks) {
			const perk = this.ds.perkById.get(id);
			if (perk) perks.append(this.tile(perk));
		}
		this.dropZone(perks, i);

		const note = noteField(this.ds, {
			value: tier.note,
			className: "tier-note",
			addLabel: "+ note",
			placeholder: "Why these perks share this tier. Mention perks as [Name].",
			onInput: text => {
				tier.note = text;
				this.scheduleSave();
			},
		});
		return el("div", "tier-block", [el("div", "tier-row", [head, perks, this.tierMenu(tier, i, head)]), note]);
	}

	tierMenu(tier, i, head) {
		const color = el("input");
		color.type = "color";
		color.value = tier.color;
		color.addEventListener("input", () => {
			tier.color = color.value;
			paint(head, tier.color);
			this.scheduleSave();
		});

		const up = button("Move up", () => this.moveTier(i, i - 1));
		up.disabled = i === 0;
		const down = button("Move down", () => this.moveTier(i, i + 1));
		down.disabled = i === this.list.tiers.length - 1;
		const remove = button("Delete row", () => {
			const n = tier.perks.length;
			if (n && !confirm(`Delete the row "${tier.label}"? Its ${n} perks go back to the pool.`)) return;
			model.removeTier(this.list, i);
			this.changed();
		});

		const summary = el("summary", null, "⋮");
		summary.title = "Row options";
		return el("details", "tier-menu dropdown", [
			summary,
			el("div", "tier-menu-popup parchment", [el("label", "tier-color", ["Color", color]), up, down, remove]),
		]);
	}

	moveTier(from, to) {
		model.moveTier(this.list, from, to);
		this.changed();
	}

	// Pool

	dock() {
		const handle = el("div", "pool-handle");
		handle.title = "Drag to resize";
		this.resizable(handle);

		this.poolToggle = button("", () => {
			this.prefs.dockOpen = !this.prefs.dockOpen;
			storage.savePrefs(this.prefs);
			this.applyDock();
		}, "pool-toggle");

		const controls = el("div", "pool-controls", [
			searchInput("Search the pool", this.filter.query, value => {
				this.filter.query = value;
				this.renderPool();
			}),
			...filterSelects(this.perkIndex, this.filter, () => this.renderPool()),
		]);
		if (this.ds.hasPerkGroups) {
			controls.append(
				switchButtons([["grouped", "Grouped"], ["flat", "A–Z"]], this.prefs.poolMode, value => {
					this.prefs.poolMode = value;
					storage.savePrefs(this.prefs);
					this.renderPool();
				}),
				checkbox("Include perks outside the perk trees", this.prefs.includeOutside, value => {
					this.prefs.includeOutside = value;
					storage.savePrefs(this.prefs);
					this.renderPool();
				}),
			);
		}

		this.poolBody = el("div", "pool-body");
		const dock = el("section", "pool-dock", [handle, el("div", "pool-bar", [this.poolToggle, controls]), this.poolBody]);
		dock.setAttribute("aria-label", "Perk pool");
		this.dropZone(dock, null);
		return dock;
	}

	renderPool() {
		const ranked = model.rankedIds(this.list);
		const match = this.perkIndex.matcher(this.filter);
		const withOutside = !this.ds.hasPerkGroups || this.prefs.includeOutside || this.filter.group === OUTSIDE;
		const inPool = perk => !ranked.has(perk.id) && (withOutside || this.ds.isTreePerk(perk)) && match(perk);

		const grouped = this.ds.hasPerkGroups && this.prefs.poolMode === "grouped";
		const sections = grouped ? this.poolSections : [["", [this.ds.perks]]];	// ds.perks is sorted by name
		const shown = new Set();
		const nodes = [];
		for (const [heading, groups] of sections) {
			const body = el("div", "pool-section-perks");
			for (const perks of groups) {
				const tiles = perks.filter(inPool).map(perk => {
					shown.add(perk.id);
					return this.tile(perk);
				});
				if (tiles.length) body.append(el("div", "pool-group", tiles));
			}
			if (!body.children.length) continue;
			nodes.push(heading ? el("section", "pool-section", [el("h3", "pool-heading", heading), body]) : body);
		}
		if (!nodes.length) {
			const filtering = this.filter.query.trim() || this.filter.group || this.filter.section || this.filter.requirement;
			nodes.push(el("p", "pool-empty", filtering ? "No unranked perk matches the filters." : "Every perk is ranked."));
		}
		this.poolBody.replaceChildren(...nodes);
		this.poolCount = shown.size;
		this.updateToggle();
	}

	applyDock() {
		const max = Math.round(window.innerHeight * 0.8);
		this.prefs.dockHeight = Math.max(DOCK_MIN, Math.min(this.prefs.dockHeight, max));
		this.dockEl.classList.toggle("is-collapsed", !this.prefs.dockOpen);
		this.dockEl.style.height = this.prefs.dockOpen ? `${this.prefs.dockHeight}px` : "";
		document.body.style.paddingBottom = `${this.dockEl.offsetHeight}px`;	// the page can scroll above the dock
		this.updateToggle();
	}

	updateToggle() {
		this.poolToggle.textContent = `${this.prefs.dockOpen ? "▾" : "▸"} Pool (${this.poolCount})`;
		this.poolToggle.setAttribute("aria-expanded", String(this.prefs.dockOpen));
	}

	// Dragging the dock's top edge sets its height
	resizable(handle) {
		handle.addEventListener("pointerdown", event => {
			if (!this.prefs.dockOpen) return;
			event.preventDefault();
			handle.setPointerCapture(event.pointerId);
			const move = e => {
				this.prefs.dockHeight = window.innerHeight - e.clientY;
				this.applyDock();
			};
			handle.addEventListener("pointermove", move);
			handle.addEventListener("lostpointercapture", () => {
				handle.removeEventListener("pointermove", move);
				storage.savePrefs(this.prefs);
			}, { once: true });
		});
	}

	// Drag & drop (native HTML drag and drop)

	tile(perk) {
		const tile = perkTile(this.ds, perk);
		tile.draggable = true;
		tile.classList.toggle("has-note", Boolean(this.list.perkNotes[perk.id]));
		tile.append(noteIcon("tile-note"));	// shown while the tile has a note (has-note, refreshMarkers)
		tile.querySelector("img")?.setAttribute("draggable", "false");	// drag the tile, not its image
		tile.addEventListener("dragstart", event => {
			this.drag = perk.id;
			event.dataTransfer.effectAllowed = "move";
			event.dataTransfer.setData("text/plain", perk.name);	// some browsers start a drag only with data
			closeTooltips();	// no pointer events arrive during a drag; a tooltip about to open would hang
			requestAnimationFrame(() => tile.classList.add("is-dragging"));	// after the browser took the drag image
		});
		tile.addEventListener("dragend", () => this.endDrag());
		return tile;
	}

	// tierIndex: the row this zone belongs to; null for the pool
	dropZone(zone, tierIndex) {
		zone.addEventListener("dragover", event => {
			if (!this.drag) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = "move";
			if (tierIndex == null) this.dockEl.classList.add("is-drop-target");
			else this.showMarker(zone, event.clientX, event.clientY);
		});
		zone.addEventListener("dragleave", event => {
			if (zone.contains(event.relatedTarget)) return;
			if (tierIndex == null) this.dockEl.classList.remove("is-drop-target");
			else if (this.marker.parentNode === zone) this.marker.remove();
		});
		zone.addEventListener("drop", event => {
			if (!this.drag) return;
			event.preventDefault();
			event.stopPropagation();
			if (tierIndex == null) model.unrankPerk(this.list, this.drag);
			else model.placePerk(this.list, this.drag, tierIndex, this.markerBefore);
			this.endDrag();
			this.changed();
		});
	}

	// The gold bar where the perk would land: before the first tile past the pointer (rows wrap, so lines count first)
	showMarker(zone, x, y) {
		const tiles = [...zone.querySelectorAll(".perk-tile")].filter(t => t.dataset.perk !== this.drag);
		const before = tiles.find(tile => {
			const r = tile.getBoundingClientRect();
			return y < r.top || (y <= r.bottom && x < r.left + r.width / 2);
		}) ?? null;
		this.markerBefore = before?.dataset.perk ?? null;
		if (this.marker.parentNode === zone && this.marker.nextSibling === before) return;
		zone.insertBefore(this.marker, before);
	}

	endDrag() {
		this.drag = null;
		this.marker.remove();
		this.markerBefore = null;
		this.dockEl.classList.remove("is-drop-target");
		for (const node of document.querySelectorAll(".is-dragging")) node.classList.remove("is-dragging");
	}

	// Saving

	changed() {
		this.renderBoard();
		this.renderPool();
		this.scheduleSave();
	}

	scheduleSave() {
		clearTimeout(this.saveTimer);
		this.saveTimer = setTimeout(() => {
			this.saveTimer = 0;
			this.save();
			this.updateLinkLength();
		}, SAVE_DELAY);
	}

	flush() {
		if (!this.saveTimer) return;
		clearTimeout(this.saveTimer);
		this.saveTimer = 0;
		this.save();
	}

	save() {
		if (!this.saved && model.isEmpty(this.list)) return;	// a new list is kept once it has content
		const failed = !storage.saveList(this.list);
		if (failed !== this.storageFailed) {
			this.storageFailed = failed;
			this.renderNotices();
		}
		if (!failed && !this.saved) {
			this.saved = true;
			this.fromLink = false;
			setUrlList(this.list.id);
			this.renderNotices();
		}
	}

	datasetLabel(id) {
		return this.datasetIndex.datasets.find(d => d.id === id)?.label ?? findDataset(this.datasetIndex, id)?.label ?? id;
	}
}

// The list to show: ?list=<id> if saved, &new for a new one, else the newest saved list of this dataset, else a new one.
// A saved list of another dataset: an empty one moves here (the switcher was free for it); one with ranked perks reloads
// with its own dataset ({ redirect: true }), or, if this site lacks that dataset, shows here unmoved (foreign)
function pickList(ds, index) {
	const params = new URLSearchParams(location.search);
	const fresh = () => ({ list: model.newList(ds.entry.id), saved: false, foreign: null });
	if (params.has("new")) return fresh();

	const lists = storage.allLists();	// newest first
	const wanted = lists.find(l => l.id === params.get("list"));
	if (wanted) {
		const home = findDataset(index, wanted.dataset);	// an old ID of this build counts as this dataset
		if (home?.id === ds.entry.id) return { list: wanted, saved: true, foreign: null };
		if (!hasRankedPerks(wanted)) {
			wanted.dataset = ds.entry.id;
			storage.saveList(wanted);
			return { list: wanted, saved: true, foreign: null };
		}
		if (home) {
			location.replace(listUrl({ ...wanted, dataset: home.id }));
			return { redirect: true };
		}
		return { list: wanted, saved: true, foreign: wanted.dataset };
	}
	const recent = lists.find(l => findDataset(index, l.dataset)?.id === ds.entry.id);	// also lists saved with an old ID of this build
	if (recent) {
		setUrlList(recent.id);
		return { list: recent, saved: true, foreign: null };
	}
	return fresh();
}

// Ranked perks lock the list to its dataset; title, notes and an empty board do not
function hasRankedPerks(list) {
	return list.tiers.some(tier => tier.perks.length);
}

// Pool sections in grouped mode: the Trees view's sections with the perks of each group, then the perks outside the perk trees
function poolSections(ds, perkIndex) {
	const perksOf = group => group.tree.flat().map(id => ds.perkById.get(id)).filter(Boolean);
	const sections = perkIndex.groupSections().map(([heading, groups]) => [heading, groups.map(perksOf)]);
	const outside = ds.perks.filter(p => !ds.isTreePerk(p));
	if (ds.hasPerkGroups && outside.length) sections.push(["Outside the perk trees", [outside]]);
	return sections;
}

function listUrl(list) {
	return `${datasetUrl("tierlist.html", list.dataset)}&list=${encodeURIComponent(list.id)}`;
}

// The saved list in the URL; a shared link's hash goes, so a reload opens the saved list
function setUrlList(id) {
	const url = new URL(location.href);
	url.searchParams.set("list", id);
	url.searchParams.delete("new");
	url.hash = "";
	history.replaceState(null, "", url);
}

function fileName(title) {
	return title.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "tier-list";
}

// Hands a blob to the browser as a download
function download(blob, name) {
	const link = el("a");
	link.href = URL.createObjectURL(blob);
	link.download = name;
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// Tier label colors: background as chosen, text dark or light (same choice as in the PNG)
function paint(head, color) {
	head.style.background = color;
	head.style.color = readableText(color);
}

// A tier label shrinks to fit its box (png.js labelSize, like in the PNG); longer labels then scroll inside the box
const measure = document.createElement("canvas").getContext("2d");

function fitLabel(input) {
	const style = getComputedStyle(input);
	const room = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 2;
	measure.font = `${style.fontWeight} ${LABEL_MAX}px ${style.fontFamily}`;
	input.style.fontSize = `${labelSize(measure.measureText(input.value || input.placeholder).width, room)}px`;
}

function checkbox(label, checked, onChange) {
	const input = el("input");
	input.type = "checkbox";
	input.checked = checked;
	input.addEventListener("change", () => onChange(input.checked));
	return el("label", "pool-option", [input, label]);
}
