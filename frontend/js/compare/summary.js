// Compare, step 7c: writes out the summary differ.js produces for a row (FRONTEND_PLAN.md, "Compare", "Summary (7c)").
// Plain site text, not game text: removed words struck through, new words tinted (compare.css); shown while "Show summary" is on.
// The strip is a grid of one track per gap between columns: a step sits under the two cards it compares
// (with 3 datasets: 1 → 2 left, 2 → 3 right, ending at the middle card's centre; 1 → 3 across both)
import { el } from "../core/dom.js";

const LONG_LINE = 25;	// words; an edited line longer than this keeps only CONTEXT words beside each change, the rest "…"
const CONTEXT = 3;

// summary: Comparison.summary() of the row; datasets: all columns, for their labels.
// Steps between neighbouring columns fill every gap, an empty one too, so the line between the halves always shows
export function summaryStrip(summary, datasets) {
	const label = column => datasets[column].entry.label;
	const strip = el("div", "compare-summary parchment");
	strip.style.setProperty("--steps", datasets.length - 1);
	if (summary.missing.length) strip.append(el("p", "summary-missing", `Not in ${summary.missing.map(label).join(", ")}`));
	if (summary.steps.every(step => step.to === step.from + 1)) {
		for (let gap = 0; gap < datasets.length - 1; gap++) {
			const step = summary.steps.find(s => s.from === gap);
			strip.append(step ? stepSection(step, label) : placed(el("section", "summary-step"), gap, gap + 1));
		}
	} else {
		for (const step of summary.steps) strip.append(stepSection(step, label));
	}
	return strip;
}

function stepSection(step, label) {
	const section = el("section", "summary-step", el("h3", "summary-step-title", `${label(step.from)} → ${label(step.to)}`));
	const own = el("ul", "summary-lines");
	if (step.name) own.append(el("li", null, ["Name: ", removed(step.name.from), " → ", added(step.name.to)]));
	for (const change of step.groups) own.append(el("li", null, groupLine(change)));
	textLines(own, step.description, "Description rewritten: the cards show it");
	if (own.childElementCount) section.append(own);
	if (step.tooltips.length) section.append(tooltipPart(step.tooltips));
	return placed(section, step.from, step.to);
}

// A step from column `from` to column `to` spans the tracks between them
function placed(section, from, to) {
	section.style.gridColumn = `${from + 1} / ${to + 1}`;
	return section;
}

// Nested tooltips: always collapsed at first (to judge in practice whether they are worth their text)
function tooltipPart(tooltips) {
	const part = el("details", "summary-tooltips", el("summary", null, `Nested tooltips: ${tooltips.length} changed`));
	for (const { path, changes } of tooltips) {
		const list = el("ul", "summary-lines");
		textLines(list, changes, "Rewritten: hover its link in the cards to read it");
		part.append(el("div", "summary-path", path.join(" › ")), list);
	}
	return part;
}

function groupLine(change) {
	const row = group => group.row < 0 ? "no row" : `row ${group.row + 1}`;
	if (change.type === "added") return ["Added to perk group ", added(change.to.name), ` (${row(change.to)})`];
	if (change.type === "removed") return ["Removed from perk group ", removed(change.from.name)];
	const line = ["Perk group "];
	if (change.renamed) line.push(removed(change.from.name), " → ", added(change.to.name));
	else line.push(change.to.name);
	if (change.moved) line.push(": ", removed(row(change.from)), " → ", added(row(change.to)));
	return line;
}

// Text changes as list items: an edited line as one inline diff, new, removed and rewritten lines in full
function textLines(list, changes, rewrittenNote) {
	for (const change of changes) {
		if (change.type === "all") {
			list.append(el("li", "summary-note", rewrittenNote));
		} else if (change.type === "added") {
			list.append(el("li", null, ["+ ", added(lineText(change.tokens))]));
		} else if (change.type === "removed") {
			list.append(el("li", null, ["− ", removed(lineText(change.tokens))]));
		} else if (change.type === "rewritten") {
			list.append(el("li", null, ["− ", removed(lineText(change.from))]), el("li", null, ["+ ", added(lineText(change.to))]));
		} else {
			list.append(el("li", null, inlineDiff(change.words)));
		}
	}
}

// An edited line: words in both plain, the others marked. A long line keeps CONTEXT words beside each change, the rest "…"
function inlineDiff(words) {
	const keep = words.map(word => words.length <= LONG_LINE || word.change !== null);
	if (words.length > LONG_LINE) {
		words.forEach((word, i) => {
			if (word.change === null) return;
			for (let k = Math.max(0, i - CONTEXT); k <= Math.min(words.length - 1, i + CONTEXT); k++) keep[k] = true;
		});
	}
	const nodes = [];
	words.forEach(({ token, change }, i) => {
		if (!keep[i]) {
			if (keep[i - 1] !== false) nodes.push("… ");	// once per left-out run
			return;
		}
		nodes.push(change === "removed" ? removed(token.text) : change === "added" ? added(token.text) : token.text, token.after);
	});
	return nodes;
}

// A line as written: its words with the separators between them
function lineText(tokens) {
	return tokens.map(token => token.text + token.after).join("").trim();
}

function removed(text) {
	return el("del", "summary-removed", text);
}

function added(text) {
	return el("ins", "summary-added", text);
}
