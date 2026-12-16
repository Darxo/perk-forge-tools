// Renders the game's BBCode dialect into DOM nodes (EXPORT_FORMAT.md, "Text Markup").
// Unknown or unmatched tags are kept as plain text, so odd data never breaks a page.
const TAG = /\[(\/?)([a-z]+)(?:=([^\]]*))?\]/g;
const KNOWN = new Set(["color", "b", "i", "u", "img", "tooltip", "imgtooltip"]);
const IMAGE_TAGS = /\[(img|imgtooltip)(?:=[^\]]*)?\][^\[]*\[\/\1\]/g;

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
		str.split("\n").forEach((line, i) => {
			if (i > 0) top().append(document.createElement("br"));
			if (line) top().append(line);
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
	return text.replace(IMAGE_TAGS, "").replace(TAG, "");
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
	img.src = ds.gfx(path.trim().replace(/^gfx\//, ""));	// [img] paths carry the gfx/ prefix
	if (tag === "imgtooltip" && key && ds.hasTooltip(key)) {
		img.classList.add("tt-link");
		img.dataset.tt = key;
	}
	return img;
}
