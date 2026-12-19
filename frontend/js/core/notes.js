// Notes with perk links (the tier list's notes, the planner's description and perk notes): shown as text with perk links,
// edited in a text field. Perk references are stored as [@<perk ID>], so they survive renames and other datasets
// (Hardened shows the same ID as "Shockwave", Reforged as "Concussive Strikes"). While editing they read [Name];
// typing "[" suggests perks.
import { button } from "./controls.js";
import { image } from "./perkview.js";
import { el } from "./dom.js";

export const NOTE_MAX = 2000;	// characters per note
const SUGGESTIONS = 8;
export const REF = /\[@([^\]\s]+)\]/g;	// stored form; also used by tierlist/png.js and tierlist/share.js
const NAMED = /\[([^\[\]\n]+)\]/g;	// editing form
const OPEN_REF = /\[([^\[\]\n]{0,40})$/;	// an unfinished [Name before the caret

// options: value (stored form), className, addLabel, placeholder,
// onInput(text) on every change (stored form, trimmed), onDone() when editing ends
export function noteField(ds, { value, className, addLabel, placeholder, onInput, onDone = () => {} }) {
	const root = el("div", `note ${className}`);
	let current = value ?? "";

	const show = () => {
		root.classList.remove("is-editing");
		root.classList.toggle("is-empty", !current);
		root.replaceChildren(...current
			? [el("div", "note-text", renderNote(ds, current)), button("edit", edit, "note-edit")]
			: [button(addLabel, edit, "note-add")]);
	};

	const edit = () => {
		root.classList.add("is-editing");
		root.classList.remove("is-empty");
		const area = el("textarea", "note-input");
		area.value = toEditable(ds, current);
		area.placeholder = placeholder;
		area.maxLength = NOTE_MAX;
		area.rows = 2;
		const grow = () => {
			area.style.height = "auto";
			area.style.height = `${area.scrollHeight + 2}px`;
		};
		const suggestions = attachSuggestions(ds, area);	// its keys first: Enter and Esc belong to the open list
		const finish = () => {
			current = toStored(ds, area.value.trim());
			onInput(current);
			show();
			onDone();
		};
		area.addEventListener("input", () => {
			onInput(toStored(ds, area.value.trim()));
			grow();
		});
		area.addEventListener("blur", finish);
		area.addEventListener("keydown", event => {
			if (event.key === "Escape" || (event.key === "Enter" && event.ctrlKey)) {
				event.preventDefault();
				event.stopPropagation();	// Esc would also close the detail panel
				area.blur();
			}
		});
		root.replaceChildren(el("div", "note-editor", [
			area,
			suggestions,
			el("div", "note-hint", "Type [ to mention a perk. Esc or click outside to finish."),
		]));
		area.focus();
		area.setSelectionRange(area.value.length, area.value.length);
		grow();
	};

	show();
	return root;
}

// The mark of a perk with a note: a small page with a folded corner and text lines, drawn as SVG (look: site.css)
const SVG = "http://www.w3.org/2000/svg";

export function noteIcon(className) {
	const svg = document.createElementNS(SVG, "svg");
	svg.setAttribute("viewBox", "0 0 10 12");
	svg.setAttribute("class", className ? `note-icon ${className}` : "note-icon");
	svg.setAttribute("aria-hidden", "true");
	const shapes = [
		["note-page", "M1 .5H6.5L9.5 3.5V11.5H1Z"],	// the sheet
		["note-fold", "M6.5 .5V3.5H9.5Z"],	// its folded corner
		["note-lines", "M2.8 6H7.7M2.8 7.9H7.7M2.8 9.8H6"],	// the text
	];
	for (const [part, d] of shapes) {
		const path = document.createElementNS(SVG, "path");
		path.setAttribute("class", part);
		path.setAttribute("d", d);
		svg.append(path);
	}
	return svg;
}

// Stored note -> DOM: text with perk links (hover: perk tooltip, click: detail panel). Line breaks via CSS pre-wrap
export function renderNote(ds, text) {
	const content = document.createDocumentFragment();
	let last = 0;
	for (const match of text.matchAll(REF)) {
		content.append(text.slice(last, match.index));
		const perk = ds.perkById.get(match[1]);
		if (perk) {
			const link = el("span", "tt-link note-perk", perk.name);
			link.dataset.perk = perk.id;
			content.append(link);
		} else {
			content.append(match[0]);	// a perk this dataset lacks: kept as written
		}
		last = match.index + match[0].length;
	}
	content.append(text.slice(last));
	return content;
}

// [Name] -> [@id] for every perk name of the dataset (case-insensitive); other brackets stay text
export function toStored(ds, text) {
	const byName = perksByName(ds);
	return text.replace(NAMED, (whole, name) => {
		const perk = byName.get(name.trim().toLowerCase());
		return perk ? `[@${perk.id}]` : whole;
	});
}

// [@id] -> [Name]; references to perks this dataset lacks stay in the stored form, so they survive
export function toEditable(ds, text) {
	return text.replace(REF, (whole, id) => {
		const perk = ds.perkById.get(id);
		return perk ? `[${perk.name}]` : whole;
	});
}

const nameMaps = new WeakMap();

function perksByName(ds) {
	let map = nameMaps.get(ds);
	if (!map) {
		map = new Map();
		for (const perk of ds.perks) {
			const key = perk.name.toLowerCase();
			if (!map.has(key)) map.set(key, perk);
		}
		nameMaps.set(ds, map);
	}
	return map;
}

// Perk suggestions while typing "[Na": names containing the text, those starting with it first
function attachSuggestions(ds, area) {
	const box = el("ul", "note-suggest parchment");
	box.hidden = true;
	let items = [];
	let active = 0;
	let start = -1;	// position of the "["

	const close = () => {
		box.hidden = true;
		items = [];
	};
	const render = () => {
		box.replaceChildren(...items.map((perk, i) => {
			const item = el("li", i === active ? "active" : null);
			if (ds.gfx(perk.icon)) item.append(image(ds, perk.icon, "", null));
			item.append(perk.name);
			item.addEventListener("mousedown", event => event.preventDefault());	// keep the focus in the text field
			item.addEventListener("click", () => pick(i));
			return item;
		}));
		box.hidden = false;
	};
	const update = () => {
		const before = area.value.slice(0, area.selectionStart);
		const match = before.match(OPEN_REF);
		if (!match) return close();
		start = before.length - match[0].length;
		const query = match[1].trim().toLowerCase();
		items = ds.perks
			.filter(perk => perk.name.toLowerCase().includes(query))
			.sort((a, b) => Number(b.name.toLowerCase().startsWith(query)) - Number(a.name.toLowerCase().startsWith(query)))
			.slice(0, SUGGESTIONS);
		if (!items.length) return close();
		active = 0;
		render();
	};
	const pick = i => {
		const perk = items[i];
		if (!perk) return;
		area.setRangeText(`[${perk.name}]`, start, area.selectionStart, "end");
		close();
		area.dispatchEvent(new Event("input"));
	};

	area.addEventListener("input", update);
	area.addEventListener("click", update);
	area.addEventListener("blur", close);
	area.addEventListener("keydown", event => {
		if (box.hidden) return;
		const keys = {
			ArrowDown: () => { active = (active + 1) % items.length; render(); },
			ArrowUp: () => { active = (active - 1 + items.length) % items.length; render(); },
			Enter: () => pick(active),
			Tab: () => pick(active),
			Escape: close,
		};
		const action = keys[event.key];
		if (!action || (event.key === "Enter" && event.ctrlKey)) return;
		event.preventDefault();
		event.stopImmediatePropagation();	// the note's own Esc and Ctrl+Enter must not fire
		action();
	});
	return box;
}
