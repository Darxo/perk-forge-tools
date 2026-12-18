// Compare: decides what differs between the chosen datasets (FRONTEND_PLAN.md, "Compare", "Equality rules").
// Data only: highlight.js reads the rendered page and marks what this module reports.
// - A text is a list of lines, a line a sequence of words; order matters at both levels
// - Words: capital letters, commas and full stops (as separators, at a word's end) do not count. Images are not compared
// - A hyperlink that is not a skill counts like plain words. A skill hyperlink counts by its words and its nested tooltip,
//   compared by the same rules, so only further skills carry a difference deeper. Loops count as equal unless something else differs
// - A perk differs if its name, description or perk groups (name, tree row) differ, or if a chosen dataset lacks it
// - A nested tooltip missing from a dataset, or one the game failed to build, gives no information: no difference by itself
import { plainText } from "../core/bbcode.js";

const WORD = /[^\s,]+/g;
const SENTENCE_END = /\.+$/;
const WORD_END = /[^\s,.]$/;	// a piece of text ending like this may continue its word in the next piece
const TAG = /\[(\/?)([a-z]+)(?:=([^\]]*))?\]/g;	// game markup, as in bbcode.js
const KNOWN_TAGS = new Set(["color", "b", "i", "u", "img", "tooltip", "imgtooltip"]);	// bbcode.js shows other tags as text
const LINK_MARK = "\u0001";	// separates a skill hyperlink's word from its skill in a word key

// Two changed lines at the same place sharing at least this part of their words (2 × common ÷ both lengths) are an edited line:
// only the differing words are marked. Below it they count as rewritten and are marked whole.
// Higher: more lines marked whole (clearer, less precise); lower: patchy marks around common words like "the"
const SIMILAR = .4;

// Reads the words of a text that comes in pieces (text nodes of the page, or the parts of game markup between tags),
// so the page and the data give the same words. A word may run on into the next piece, e.g. "+" and "10%".
// lines(): [{ tokens: [{ word (lower case, no full stop at its end), link (key of the hyperlink it is in, or null),
// parts: [{ source, start, end }] }], sources (the pieces read on that line) }]
export class WordReader {
	#lines = [{ tokens: [], sources: [] }];
	#open = null;	// the word the previous piece ended in, with no separator after it

	newLine() {
		this.#lines.push({ tokens: [], sources: [] });
		this.#open = null;
	}

	// source: what the caller needs to find the piece again (the page's text node); link: key of the hyperlink the piece is in
	read(text, source = null, link = null) {
		let offset = 0;
		text.split("\n").forEach((piece, n) => {
			if (n > 0) this.newLine();
			this.#readLine(piece, offset, source, link);
			offset += piece.length + 1;
		});
	}

	lines() {
		return this.#lines.filter(line => line.tokens.length);
	}

	#readLine(piece, offset, source, link) {
		const line = this.#lines[this.#lines.length - 1];
		line.sources.push(source);
		for (const match of piece.matchAll(WORD)) {
			const word = match[0].replace(SENTENCE_END, "");
			if (!word) continue;	// only full stops, e.g. "..."
			const part = { source, start: offset + match.index, end: offset + match.index + word.length };
			if (this.#open && match.index === 0) {
				this.#open.word += word.toLowerCase();
				this.#open.link ??= link;
				this.#open.parts.push(part);
			} else {
				this.#open = { word: word.toLowerCase(), link, parts: [part] };
				line.tokens.push(this.#open);
			}
		}
		if (!WORD_END.test(piece)) this.#open = null;
	}
}

export class Comparison {
	constructor(datasets) {
		this.datasets = datasets;
		this.skillClasses = this.#classifySkills();	// "<column>\n<key>" -> class; equal classes of one key: equal nested tooltips
	}

	// One entry per perk ID of any of the datasets, in column order:
	// { id, perks (one per column, null where missing), differs }. A perk missing from a dataset differs
	perkRows() {
		const ids = new Set(this.datasets.flatMap(ds => ds.perks.map(p => p.id)));
		return Array.from(ids, id => {
			const perks = this.datasets.map(ds => ds.perkById.get(id) ?? null);
			const columns = perks.flatMap((perk, i) => perk ? [i] : []);
			const differs = columns.length < perks.length || !allEqual(columns.map(i => this.#perkSignature(i, perks[i])));
			return { id, perks, differs };
		});
	}

	// The key a word read in a column (WordReader) is compared by: the word itself, and for a skill hyperlink also the skill
	// and its class, so such words are equal only with equal nested tooltips
	tokenKey(column, token) {
		return this.#key(this.skillClasses, column, token);
	}

	#key(classes, column, token) {
		if (!token.link || !isSkill(this.datasets[column].tooltips[token.link])) return token.word;
		return `${token.word}${LINK_MARK}${token.link}#${classes.get(`${column}\n${token.link}`)}`;
	}

	#perkSignature(column, perk) {
		const ds = this.datasets[column];
		const name = new WordReader();
		name.read(perk.name);
		const description = new WordReader();
		readMarkup(description, ds, perk.description);
		const keys = reader => reader.lines().map(line => line.tokens.map(token => this.tokenKey(column, token)));
		return JSON.stringify([keys(name), keys(description), [...groupKeys(ds, perk)].sort()]);
	}

	// All versions of a skill start in one class; versions whose lines differ split apart, a skill hyperlink in them counting
	// with the class of its own tooltip, until nothing splits any more. So differences travel up through skills at any depth,
	// and loops of skills stay equal unless something else differs
	#classifySkills() {
		const skills = [];
		this.datasets.forEach((ds, column) => {
			for (const [key, tooltip] of Object.entries(ds.tooltips)) {
				if (isSkill(tooltip)) skills.push({ id: `${column}\n${key}`, key, column, lines: tooltipLines(ds, tooltip) });
			}
		});
		let classes = new Map(skills.map(skill => [skill.id, "0"]));
		let count = -1;
		for (;;) {
			const next = new Map();
			const known = new Map();	// key -> signature -> class
			for (const skill of skills) {
				const lines = skill.lines.map(line => line.tokens.map(token => this.#key(classes, skill.column, token)));
				const signature = JSON.stringify([classes.get(skill.id), lines]);	// the old class too: classes only ever split
				if (!known.has(skill.key)) known.set(skill.key, new Map());
				const ofKey = known.get(skill.key);
				if (!ofKey.has(signature)) ofKey.set(signature, String(ofKey.size));
				next.set(skill.id, ofKey.get(signature));
			}
			const nextCount = [...known.values()].reduce((sum, ofKey) => sum + ofKey.size, 0);
			classes = next;
			if (nextCount === count) return classes;
			count = nextCount;
		}
	}
}

// Text comparison of 2 or 3 texts, each a list of lines of word keys (Comparison.tokenKey), every pair with every other.
// Per text and line: { whole (rewritten or without partner: marked whole), changed (indexes of its words without partner) }
export function diffTexts(texts) {
	const results = texts.map(lines => lines.map(() => ({ whole: false, changed: new Set() })));
	for (let a = 0; a < texts.length; a++) {
		for (let b = a + 1; b < texts.length; b++) diffLines(texts[a], texts[b], results[a], results[b]);
	}
	return results;
}

// For the highlights: per card ({ ds, perk }), the IDs of its perk groups missing in another card or differing there
export function groupDiffs(cards) {
	const keys = cards.map(({ ds, perk }) => groupKeys(ds, perk));
	return keys.map(own => new Set([...own].filter(([id, key]) => keys.some(other => other.get(id) !== key)).map(([id]) => id)));
}

// Equal lines stay; the lines between two equal ones are paired in order, a line without partner is all new
function diffLines(a, b, resultA, resultB) {
	const lineKey = line => line.join(" ");
	let i = 0;
	let j = 0;
	for (const [nextI, nextJ] of [...lcs(a.map(lineKey), b.map(lineKey)), [a.length, b.length]]) {
		for (let k = 0; k < Math.max(nextI - i, nextJ - j); k++) {
			const hasA = i + k < nextI;
			const hasB = j + k < nextJ;
			diffWords(hasA ? a[i + k] : [], hasB ? b[j + k] : [], hasA ? resultA[i + k] : null, hasB ? resultB[j + k] : null);
		}
		i = nextI + 1;
		j = nextJ + 1;
	}
}

// Two paired lines (result null: no such line). Rewritten or without partner: marked whole; else their words without partner
function diffWords(a, b, resultA, resultB) {
	const pairs = lcs(a, b);
	if (2 * pairs.length < SIMILAR * (a.length + b.length)) {
		if (resultA) resultA.whole = true;
		if (resultB) resultB.whole = true;
		return;
	}
	const keepA = new Set(pairs.map(([i]) => i));
	const keepB = new Set(pairs.map(([, j]) => j));
	a.forEach((_, i) => { if (!keepA.has(i)) resultA.changed.add(i); });
	b.forEach((_, j) => { if (!keepB.has(j)) resultB.changed.add(j); });
}

// Longest common subsequence of two string arrays: the index pairs [i, j] of equal items, in order
function lcs(a, b) {
	const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
		}
	}
	const pairs = [];
	for (let i = 0, j = 0; i < a.length && j < b.length;) {
		if (a[i] === b[j]) pairs.push([i++, j++]);
		else if (table[i + 1][j] >= table[i][j + 1]) i++;
		else j++;
	}
	return pairs;
}

// Feeds game markup to a reader the way bbcode.js renders it: tags left out, image paths skipped, unknown tags as text,
// and a hyperlink only where bbcode.js makes one (its tooltip exists and did not fail)
function readMarkup(reader, ds, text) {
	const links = [];	// open [tooltip] tags: their key, or null where bbcode.js shows no hyperlink
	let image = null;	// inside [img] or [imgtooltip]: its tag
	let last = 0;
	const add = (str, decode = true) => {
		if (str && !image) reader.read(decode ? plainText(str) : str, null, links[links.length - 1] ?? null);
	};
	for (const match of text.matchAll(TAG)) {
		add(text.slice(last, match.index));
		last = match.index + match[0].length;
		const [raw, slash, tag, arg] = match;
		if (image) {
			if (slash && tag === image) image = null;
		} else if (!KNOWN_TAGS.has(tag)) {
			add(raw, false);
		} else if (tag === "img" || tag === "imgtooltip") {
			if (!slash) image = tag;
		} else if (tag === "tooltip") {
			if (slash) links.pop();
			else links.push(arg && ds.hasTooltip(arg) ? arg : null);
		}
	}
	add(text.slice(last));
}

// The lines of a tooltip as perkview.js renders it: one line per entry (or title and description), entries' children after them
function tooltipLines(ds, tooltip) {
	const reader = new WordReader();
	if (tooltip.entries) {
		readEntries(reader, ds, tooltip.entries);
	} else {
		reader.read(tooltip.name ?? "");
		reader.newLine();
		readMarkup(reader, ds, tooltip.description ?? "");
	}
	return reader.lines();
}

function readEntries(reader, ds, entries) {
	for (const entry of entries) {
		if (entry.type === "image" || entry.text === "rf_divider") continue;	// no words
		reader.newLine();
		readMarkup(reader, ds, entry.text ?? "");
		if (entry.children?.length) readEntries(reader, ds, entry.children);
	}
}

function isSkill(tooltip) {
	return tooltip?.contentType === "skill" && tooltip.error == null;
}

// Named perk groups of a perk: ID -> its name (as words) and the perk's tree row in it
function groupKeys(ds, perk) {
	return new Map(ds.groupsOf(perk).filter(g => g.name)
		.map(g => [g.id, `${words(g.name)}:${g.tree.findIndex(row => row.includes(perk.id))}`]));
}

function words(text) {
	const reader = new WordReader();
	reader.read(text);
	return reader.lines().flatMap(line => line.tokens.map(token => token.word)).join(" ");
}

function allEqual(values) {
	return values.every(value => value === values[0]);
}
