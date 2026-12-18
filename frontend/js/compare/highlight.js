// Compare, step 7b: marks on the page what differ.js reports (FRONTEND_PLAN.md, "Compare", "Equality rules").
// Reads the rendered texts into words (differ.js WordReader), lets differ.js compare them and wraps what differs in
// <span class="diff">; compare.css tints the class only while "Highlight differences" is on.
// A line marked whole is marked from its first to its last word, separators included; else only its words without partner
import { WordReader, diffTexts, groupDiffs } from "./differ.js";
import { el } from "../core/dom.js";

const LINE_BREAKS = new Set(["BR", "DIV", "LI", "P", "HR"]);	// <br> in texts; tooltips put every entry in a block of its own

// cards: [{ ds, perk, card, column }], the present perks of one row
export function highlightCards(comparison, cards) {
	for (const selector of [".perk-name", ".perk-desc"]) {
		markTexts(comparison, cards.map(({ card, column }) => ({ root: card.querySelector(selector), column })));
	}

	const groups = groupDiffs(cards);
	cards.forEach(({ card }, i) => {
		for (const item of card.querySelectorAll(".perk-groups [data-group]")) {
			if (groups[i].has(item.dataset.group)) item.classList.add("diff");
		}
	});
}

// shown: { content, column } of an opened tooltip; others: the same tooltip rendered for the trail's other columns
// (never shown, thrown away after). Marks the words of shown that have no partner in at least one of the others
export function highlightTooltip(comparison, shown, others) {
	markTexts(comparison, [shown, ...others].map(({ content, column }) => ({ root: content, column })));
}

// texts: [{ root (rendered text, may be null), column }], the same text in different columns
function markTexts(comparison, texts) {
	const read = texts.map(({ root, column }) => {
		const lines = readLines(root);
		return { lines, keys: lines.map(line => line.tokens.map(token => comparison.tokenKey(column, token))) };
	});
	const results = diffTexts(read.map(text => text.keys));
	read.forEach((text, i) => markLines(text.lines, results[i]));
}

// The lines of a rendered text (<br> or a block ends a line), read by a WordReader with each text node as source
// and the key of the hyperlink it is in
function readLines(root) {
	if (!root) return [];
	const reader = new WordReader();
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		if (node.nodeType === Node.ELEMENT_NODE) {
			if (LINE_BREAKS.has(node.tagName)) reader.newLine();
		} else {
			reader.read(node.data, node, node.parentElement?.closest("[data-tt]")?.dataset.tt ?? null);
		}
	}
	return reader.lines();
}

// Wraps what is marked in <span class="diff">: a line marked whole from its first to its last word, separators included
// (one span per text node it runs through), else each word without partner on its own
function markLines(lines, results) {
	const ranges = new Map();	// text node -> [[start, end], ...]
	const add = (node, start, end) => {
		if (!ranges.has(node)) ranges.set(node, []);
		ranges.get(node).push([start, end]);
	};
	lines.forEach((line, n) => {
		const { whole, changed } = results[n];
		if (whole) {
			const first = line.tokens[0].parts[0];
			const last = line.tokens[line.tokens.length - 1].parts.at(-1);
			const from = line.sources.indexOf(first.source);
			const to = line.sources.indexOf(last.source);
			for (const node of line.sources.slice(from, to + 1)) {
				add(node, node === first.source ? first.start : 0, node === last.source ? last.end : node.data.length);
			}
		} else {
			for (const i of changed) {
				for (const { source, start, end } of line.tokens[i].parts) add(source, start, end);
			}
		}
	});
	for (const [node, list] of ranges) {
		// The "+" before a number sits alone in a padded span (bbcode.js): mark that span, so its padding is tinted too
		const sign = node.parentElement;
		if (sign?.classList.contains("sign-plus")) {
			sign.classList.add("diff");
			continue;
		}
		const parts = [];
		let at = 0;
		for (const [start, end] of list.sort((x, y) => x[0] - y[0])) {
			if (start > at) parts.push(node.data.slice(at, start));
			parts.push(el("span", "diff", node.data.slice(start, end)));
			at = end;
		}
		if (at < node.data.length) parts.push(node.data.slice(at));
		node.replaceWith(...parts);
	}
}
