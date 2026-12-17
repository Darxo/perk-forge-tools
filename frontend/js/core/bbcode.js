// Renders the game's BBCode dialect into DOM nodes (EXPORT_FORMAT.md, "Text Markup").
// Unknown or unmatched tags are kept as plain text, so odd data never breaks a page.
const TAG = /\[(\/?)([a-z]+)(?:=([^\]]*))?\]/g;
const KNOWN = new Set(["color", "b", "i", "u", "img", "tooltip", "imgtooltip"]);
const IMAGE_TAGS = /\[(img|imgtooltip)(?:=[^\]]*)?\][^\[]*\[\/\1\]/g;

// The game shows texts as HTML, so character references work there: Hardened writes "&nbsp–&nbsp" for a minus as wide as "+".
// A textarea decodes them exactly like the game's HTML parser, also legacy forms without ";", and never creates elements.
const decoder = document.createElement("textarea");

function decodeEntities(str) {
	if (!str.includes("&")) return str;
	decoder.innerHTML = str;
	return decoder.value;
}

// In the game's font "+" has wide side bearings; web fonts draw it tight.
// A padded span gives it the width the game shows, matching the minus Hardened pads with &nbsp.
const PLUS_SIGN = /\+(?=\d)/;

function appendLine(parent, line) {
	line.split(PLUS_SIGN).forEach((part, i) => {
		if (i > 0) {
			const sign = document.createElement("span");
			sign.className = "sign-plus";
			sign.textContent = "+";
			parent.append(sign);
		}
		if (part) parent.append(part);
	});
}

export function renderText(text, ds) {
	const root = document.createDocumentFragment();
	const stack = [{ tag: null, node: root }];
	const top = () => stack[stack.length - 1].node;
	let image = null;	// { tag, key, path } while inside [img] or [imgtooltip]
	let last = 0;

	const addText = str => {
		if (!str) return;
		if (image) {
			image.path += str;
			return;
		}
		decodeEntities(str).split("\n").forEach((line, i) => {
			if (i > 0) top().append(document.createElement("br"));
			if (line) appendLine(top(), line);
		});
	};

	for (const match of text.matchAll(TAG)) {
		addText(text.slice(last, match.index));
		last = match.index + match[0].length;
		const [raw, slash, tag, arg] = match;

		if (image) {
			if (slash && tag === image.tag) {
				top().append(imageNode(image, ds));
				image = null;
			} else {
				image.path += raw;
			}
			continue;
		}
		if (!KNOWN.has(tag)) {
			addText(raw);
			continue;
		}
		if (slash) {
			const at = stack.findLastIndex(entry => entry.tag === tag);
			if (at > 0) stack.length = at;	// also closes tags left open inside it
			else addText(raw);
			continue;
		}
		if (tag === "img" || tag === "imgtooltip") {
			image = { tag, key: arg ?? null, path: "" };
			continue;
		}
		const node = openTag(tag, arg, ds);
		top().append(node);
		stack.push({ tag, node });
	}
	addText(text.slice(last));
	if (image) {	// unclosed image tag: show what was there
		const { tag, path } = image;
		image = null;
		addText(`[${tag}]${path}`);
	}
	return root;
}

// Text without markup and without image paths, for searching
export function plainText(text) {
	return decodeEntities(text.replace(IMAGE_TAGS, "").replace(TAG, ""));
}

function openTag(tag, arg, ds) {
	if (tag === "b" || tag === "i" || tag === "u") return document.createElement(tag);

	const span = document.createElement("span");
	if (tag === "color" && arg) span.style.color = arg;
	if (tag === "tooltip" && arg && ds.hasTooltip(arg)) {
		span.className = "tt-link";
		span.dataset.tt = arg;
	}
	return span;
}

function imageNode({ tag, key, path }, ds) {
	const img = document.createElement("img");
	img.className = "inline-img";
	img.alt = "";
	const src = ds.gfx(path.trim().replace(/^gfx\//, ""));	// [img] paths carry the gfx/ prefix
	if (src) img.src = src;
	if (tag === "imgtooltip" && key && ds.hasTooltip(key)) {
		img.classList.add("tt-link");
		img.dataset.tt = key;
	}
	return img;
}
