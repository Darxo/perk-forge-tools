// Form controls shared by the tools: buttons, search field, filter dropdowns, switch buttons, the hint about local saving
import { el } from "./dom.js";

// A plain button (type "button", so it never submits)
export function button(label, onClick, className = "control") {
	const node = el("button", className, label);
	node.type = "button";
	node.addEventListener("click", onClick);
	return node;
}

// Text search; onInput runs on every key press
export function searchInput(placeholder, value, onInput) {
	const input = el("input", "control search-input");
	input.type = "search";
	input.placeholder = placeholder;
	input.setAttribute("aria-label", placeholder);
	input.value = value;
	input.addEventListener("input", () => onInput(input.value));
	return input;
}

// The filters of a PerkIndex (perk group, effect type, requirement), each only if the dataset has data for it.
// Reads and writes state.group, state.section, state.requirement; onChange runs after every change
export function filterSelects(index, state, onChange) {
	const selects = [];
	const add = (label, allLabel, options, key) => {
		const select = el("select", "control");
		select.setAttribute("aria-label", label);
		select.append(new Option(allLabel, ""));
		for (const option of options) select.append(new Option(option.label, option.value));
		select.value = state[key];
		select.addEventListener("change", () => {
			state[key] = select.value;
			onChange();
		});
		selects.push(select);
	};
	if (index.groupOptions.length) add("Perk group", "All perk groups", index.groupOptions, "group");
	if (index.sections.length) add("Effect type", "All effect types", index.sections.map(s => ({ value: s, label: s })), "section");
	if (index.requirementOptions.length) add("Requirement", "All requirements", index.requirementOptions, "requirement");
	return selects;
}

// A row of buttons of which one is pressed, e.g. List | Trees. options: [[value, label], ...]
export function switchButtons(options, current, onChange) {
	const box = el("div", "switch");
	for (const [value, label] of options) {
		const node = button(label, () => {
			for (const b of box.children) b.setAttribute("aria-pressed", String(b.dataset.value === value));
			onChange(value);
		});
		node.dataset.value = value;
		node.setAttribute("aria-pressed", String(value === current));
		box.append(node);
	}
	return box;
}

// In the menus of saved items (My tier lists, My builds): where they are saved, and how to keep them
export function savingHint() {
	return el("p", "list-hint", "Saved in this browser until its site data is cleared. Export as JSON to keep a permanent copy.");
}
