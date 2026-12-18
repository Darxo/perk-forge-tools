// Compare: decides what differs between the chosen datasets (FRONTEND_PLAN.md, "Compare", "Equality rules").
// Data only: highlight.js marks on the page and summary.js writes out what this module reports.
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
const REWRITTEN_LINES = 4;	// summary: a text whose every line changed whole is "rewritten" if both versions have more lines than this together

// Reads the words of a text that comes in pieces (text nodes of the page, or the parts of game markup between tags),
// so the page and the data give the same words. A word may run on into the next piece, e.g. "+" and "10%".
// lines(): [{ tokens: [{ word (lower case, no full stop at its end), text (as written), after (the separators after it),
// link (key of the hyperlink it is in, or null), parts: [{ source, start, end }] }], sources (the pieces read on that line) }]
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
		const matches = [...piece.matchAll(WORD)];
		const between = k => piece.slice(matches[k].index + matches[k][0].length, matches[k + 1]?.index ?? piece.length);
		addAfter(line, piece.slice(0, matches[0]?.index ?? piece.length));
		matches.forEach((match, k) => {
			const word = match[0].replace(SENTENCE_END, "");
			if (!word) {	// only full stops, e.g. "..."
				addAfter(line, match[0] + between(k));
				return;
			}
			const part = { source, start: offset + match.index, end: offset + match.index + word.length };
			if (this.#open && match.index === 0) {
				this.#open.word += word.toLowerCase();
				this.#open.text += match[0];
				this.#open.after = between(k);
				this.#open.link ??= link;
				this.#open.parts.push(part);
			} else {
				this.#open = { word: word.toLowerCase(), text: match[0], after: between(k), link, parts: [part] };
				line.tokens.push(this.#open);
			}
		});
		if (!WORD_END.test(piece)) this.#open = null;
	}
}

// Separators belong to the word before them; those before a line's first word are dropped
function addAfter(line, text) {
	const last = line.tokens[line.tokens.length - 1];
	if (last && text) last.after += text;
}

export class Comparison {
	#skillLines = new Map();	// "<column>\n<key>" -> lines of that skill's tooltip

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

	// The summary of a row (perks: one per column, null where missing): null unless 2 or more present perks differ.
	// { missing (columns lacking the perk), steps }. A step goes from one present perk to the next, skipping missing columns;
	// steps without changes are left out. Each: { from, to (columns), name ({ from, to } or null), groups, description, tooltips }
	summary(perks) {
		const present = perks.flatMap((perk, i) => perk ? [i] : []);
		const steps = [];
		for (let k = 1; k < present.length; k++) {
			const step = this.#step(present[k - 1], present[k], perks[present[k - 1]], perks[present[k]]);
			if (step) steps.push(step);
		}
		if (!steps.length) return null;
		return { missing: perks.flatMap((perk, i) => perk ? [] : [i]), steps };
	}

	// classes null: without the skill's class, i.e. what a text says itself, not what differs further down its skill links
	#key(classes, column, token) {
		if (!token.link || !isSkill(this.datasets[column].tooltips[token.link])) return token.word;
		const skill = `${token.word}${LINK_MARK}${token.link}`;
		return classes ? `${skill}#${classes.get(`${column}\n${token.link}`)}` : skill;
	}

	#perkSignature(column, perk) {
		const ds = this.datasets[column];
		const keys = lines => lines.map(line => line.tokens.map(token => this.tokenKey(column, token)));
		return JSON.stringify([words(perk.name), keys(markupLines(ds, perk.description)), [...groupKeys(ds, perk)].sort()]);
	}

	#step(a, b, perkA, perkB) {
		const descriptionA = markupLines(this.datasets[a], perkA.description);
		const descriptionB = markupLines(this.datasets[b], perkB.description);
		const step = {
			from: a,
			to: b,
			name: words(perkA.name) === words(perkB.name) ? null : { from: perkA.name, to: perkB.name },
			groups: groupChanges(this.datasets[a], perkA, this.datasets[b], perkB),
			description: this.#textChanges(a, b, descriptionA, descriptionB),
			tooltips: this.#tooltipChanges(a, b, descriptionA, descriptionB),
		};
		const changed = step.name || step.groups.length || step.description.length || step.tooltips.length;
		return changed ? step : null;
	}

	// Changes from one text to another (lines of WordReader tokens), by what the texts say themselves:
	// [{ type: "added" | "removed", tokens } | { type: "rewritten", from, to } | { type: "edited", words: [{ token, change }] }],
	// change null (in both), "removed" or "added". [{ type: "all" }] if every line changed whole and the texts are long
	#textChanges(a, b, linesA, linesB) {
		const keysA = linesA.map(line => line.tokens.map(token => this.#key(null, a, token)));
		const keysB = linesB.map(line => line.tokens.map(token => this.#key(null, b, token)));
		const changes = [];
		let kept = 0;	// lines equal or edited
		for (const { i, j, equal } of pairLines(keysA, keysB)) {
			if (equal) {
				kept++;
			} else if (i === null) {
				changes.push({ type: "added", tokens: linesB[j].tokens });
			} else if (j === null) {
				changes.push({ type: "removed", tokens: linesA[i].tokens });
			} else {
				const pairs = pairWords(keysA[i], keysB[j]);
				if (pairs) {
					kept++;
					changes.push({ type: "edited", words: mergeWords(linesA[i].tokens, linesB[j].tokens, pairs) });
				} else {
					changes.push({ type: "rewritten", from: linesA[i].tokens, to: linesB[j].tokens });
				}
			}
		}
		if (changes.length && !kept && linesA.length + linesB.length > REWRITTEN_LINES) return [{ type: "all" }];
		return changes;
	}

	// Skills whose own text differs between two columns, found along skill links from the perk's description, each once under
	// its shortest link path: [{ path (tooltip titles), changes (as #textChanges) }]. A skill equal in both columns (same class)
	// ends the search there; one missing or failed in a column gives no information
	#tooltipChanges(a, b, linesA, linesB) {
		const changes = [];
		const seen = new Set();
		const queue = [];
		const visit = (key, path) => {
			if (seen.has(key)) return;
			seen.add(key);
			queue.push({ key, path });
		};
		for (const key of [...this.#skillLinks(a, linesA), ...this.#skillLinks(b, linesB)]) visit(key, []);
		for (let n = 0; n < queue.length; n++) {
			const { key, path } = queue[n];
			const tooltipA = this.datasets[a].tooltips[key];
			const tooltipB = this.datasets[b].tooltips[key];
			if (!isSkill(tooltipA) || !isSkill(tooltipB)) continue;
			if (this.skillClasses.get(`${a}\n${key}`) === this.skillClasses.get(`${b}\n${key}`)) continue;
			const skillA = this.#skillLines.get(`${a}\n${key}`);
			const skillB = this.#skillLines.get(`${b}\n${key}`);
			const here = [...path, tooltipTitle(tooltipB) ?? tooltipTitle(tooltipA) ?? key];
			const own = this.#textChanges(a, b, skillA, skillB);
			if (own.length) changes.push({ path: here, changes: own });
			for (const next of [...this.#skillLinks(a, skillA), ...this.#skillLinks(b, skillB)]) visit(next, here);
		}
		return changes;
	}

	// Keys of the skill hyperlinks in lines read in a column, in order
	#skillLinks(column, lines) {
		const tooltips = this.datasets[column].tooltips;
		return lines.flatMap(line => line.tokens.filter(token => token.link && isSkill(tooltips[token.link])).map(token => token.link));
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
		for (const skill of skills) this.#skillLines.set(skill.id, skill.lines);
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

// Marks the lines of two texts: rewritten or without partner whole, edited lines by their words without partner
function diffLines(a, b, resultA, resultB) {
	for (const { i, j, equal } of pairLines(a, b)) {
		if (equal) continue;
		const pairs = pairWords(i === null ? [] : a[i], j === null ? [] : b[j]);
		if (!pairs) {
			if (i !== null) resultA[i].whole = true;
			if (j !== null) resultB[j].whole = true;
			continue;
		}
		const keepA = new Set(pairs.map(([x]) => x));
		const keepB = new Set(pairs.map(([, y]) => y));
		a[i].forEach((_, x) => { if (!keepA.has(x)) resultA[i].changed.add(x); });
		b[j].forEach((_, y) => { if (!keepB.has(y)) resultB[j].changed.add(y); });
	}
}

// The lines of two texts (lists of word key lists) in order: equal lines ({ i, j, equal: true }), and between two equal ones
// the others paired in order ({ i, j }, null where one text has no more lines there)
function pairLines(a, b) {
	const lineKey = line => line.join(" ");
	const result = [];
	let i = 0;
	let j = 0;
	for (const [nextI, nextJ] of [...lcs(a.map(lineKey), b.map(lineKey)), [a.length, b.length]]) {
		for (let k = 0; k < Math.max(nextI - i, nextJ - j); k++) {
			result.push({ i: i + k < nextI ? i + k : null, j: j + k < nextJ ? j + k : null, equal: false });
		}
		if (nextI < a.length) result.push({ i: nextI, j: nextJ, equal: true });
		i = nextI + 1;
		j = nextJ + 1;
	}
	return result;
}

// The equal words of two paired lines ([i, j] pairs), or null if they share less than SIMILAR of their words: rewritten
function pairWords(a, b) {
	const pairs = lcs(a, b);
	return 2 * pairs.length < SIMILAR * (a.length + b.length) ? null : pairs;
}

// One line from two paired lines (tokens): the words in order, those without partner marked removed (a) or added (b)
function mergeWords(a, b, pairs) {
	const result = [];
	let i = 0;
	let j = 0;
	for (const [nextI, nextJ] of [...pairs, [a.length, b.length]]) {
		while (i < nextI) result.push({ token: a[i++], change: "removed" });
		while (j < nextJ) result.push({ token: b[j++], change: "added" });
		if (nextI < a.length) result.push({ token: b[nextJ], change: null });
		i = nextI + 1;
		j = nextJ + 1;
	}
	return result;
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

// The lines of game markup as bbcode.js renders it
function markupLines(ds, text) {
	const reader = new WordReader();
	readMarkup(reader, ds, text);
	return reader.lines();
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

// A tooltip's title as plain text: its name, or its first title entry
function tooltipTitle(tooltip) {
	const title = tooltip.name ?? tooltip.entries?.find(entry => entry.type === "title")?.text;
	return title ? plainText(title).trim() || null : null;
}

function isSkill(tooltip) {
	return tooltip?.contentType === "skill" && tooltip.error == null;
}

// Named perk groups of a perk: ID -> { name, row (the perk's tree row in it, -1 if none) }
function groupInfo(ds, perk) {
	return new Map(ds.groupsOf(perk).filter(g => g.name)
		.map(g => [g.id, { name: g.name, row: g.tree.findIndex(row => row.includes(perk.id)) }]));
}

// Named perk groups of a perk: ID -> its name (as words) and the perk's tree row in it
function groupKeys(ds, perk) {
	return new Map(Array.from(groupInfo(ds, perk), ([id, group]) => [id, `${words(group.name)}:${group.row}`]));
}

// Perk group changes from one perk to the other: [{ type: "added", to } | { type: "removed", from } |
// { type: "changed", from, to, renamed, moved }], each group as groupInfo gives it
function groupChanges(dsA, perkA, dsB, perkB) {
	const groupsA = groupInfo(dsA, perkA);
	const groupsB = groupInfo(dsB, perkB);
	const changes = [];
	for (const [id, from] of groupsA) {
		const to = groupsB.get(id);
		if (!to) {
			changes.push({ type: "removed", from });
			continue;
		}
		const renamed = words(from.name) !== words(to.name);
		const moved = from.row !== to.row;
		if (renamed || moved) changes.push({ type: "changed", from, to, renamed, moved });
	}
	for (const [id, to] of groupsB) {
		if (!groupsA.has(id)) changes.push({ type: "added", to });
	}
	return changes;
}

function words(text) {
	const reader = new WordReader();
	reader.read(text);
	return reader.lines().flatMap(line => line.tokens.map(token => token.word)).join(" ");
}

function allEqual(values) {
	return values.every(value => value === values[0]);
}
