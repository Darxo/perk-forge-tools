// Shared tools for PNG exports (tier list, perk tree): drawn on a canvas by the page itself, no libraries.
// A Picture lays out from top to bottom (measuring text with a separate context) and collects draw steps; png() then
// draws them on a canvas of the final size, over the page's background. Colours and font come from base.css.
import { REF } from "./notes.js";

export const PAD = 24;	// px around the picture's content
const SCALE = 2;	// drawn at twice the layout size, for sharpness
const MAX_SIZE = 30000;	// device px per side; browsers refuse larger canvases, so tall pictures get a lower scale
// [font size, line height, weight]
const TITLE = [32, 40, "bold"];
const SUBLINE = [16, 22, ""];
const NOTE = [16, 22, ""];

export class Picture {
	// Waits for the page's fonts first: text is measured while laying out
	static async create(width) {
		await document.fonts?.ready;
		return new Picture(width);
	}

	constructor(width) {
		const css = getComputedStyle(document.documentElement);
		const v = name => css.getPropertyValue(name).trim();
		this.color = {
			bg: v("--bg"), bgLight: v("--bg-light"), line: v("--line"),
			text: v("--text"), dim: v("--text-dim"), gold: v("--gold"),
		};
		this.family = v("--font");
		this.width = width;
		this.inner = width - 2 * PAD;
		this.y = PAD;	// where the next block goes
		this.steps = [];
		this.measure = document.createElement("canvas").getContext("2d");
	}

	font([size, , weight], sizeOverride) {
		return `${weight} ${sizeOverride ?? size}px ${this.family}`.trim();
	}

	space(px) {
		this.y += px;
	}

	// A block `height` px tall at the current position: draw(ctx, top, scale). The canvas's transform scales all drawing
	// except shadows, so scale is there for shadow blurs
	block(height, draw) {
		const top = this.y;
		this.steps.push((ctx, scale) => draw(ctx, top, scale));
		this.y += height;
	}

	// Coloured runs ({ text, color }) word-wrapped into `width` px
	text(runs, style, x = PAD, width = this.inner) {
		this.measure.font = this.font(style);
		const lines = wrap(this.measure, runs, width);
		const [size, lineHeight] = style;
		this.block(lines.length * lineHeight, (ctx, top) => {
			ctx.font = this.font(style);
			lines.forEach((line, i) => {
				for (const part of line) {
					ctx.fillStyle = part.color;
					ctx.fillText(part.text, x + part.x, top + i * lineHeight + (lineHeight - size) / 2);
				}
			});
		});
	}

	// Title, "by author · dataset · Mod Hash", then the note (perk references in the accent colour), if any. The mod hash
	// always: a reader cannot see which builds the site has, and can compare it with their own setup (format 1 has none:
	// the label then)
	header(ds, title, author, note) {
		this.text([{ text: title, color: this.color.gold }], TITLE);
		this.space(4);
		const by = author.trim();
		const dataset = ds.entry.variant ? `${ds.entry.release} · Mod Hash ${ds.entry.variant}` : ds.entry.label;
		this.text([{ text: by ? `by ${by} · ${dataset}` : dataset, color: this.color.dim }], SUBLINE);
		if (note) {
			this.space(12);
			this.text(noteRuns(ds, note, this.color.text, this.color.gold), NOTE);
		}
		this.space(20);
	}

	// The picture as a PNG blob; the height is where the layout ended
	png() {
		const width = this.width;
		const height = Math.ceil(this.y);
		const scale = Math.min(SCALE, MAX_SIZE / height, MAX_SIZE / width);
		const canvas = document.createElement("canvas");
		canvas.width = Math.round(width * scale);
		canvas.height = Math.round(height * scale);
		const ctx = canvas.getContext("2d");
		ctx.scale(scale, scale);

		ctx.fillStyle = this.color.bg;	// the page's background: lighter at the top
		ctx.fillRect(0, 0, width, height);
		const glow = ctx.createRadialGradient(width / 2, 0, 0, width / 2, 0, width * .7);
		glow.addColorStop(0, this.color.bgLight);
		glow.addColorStop(1, this.color.bg);
		ctx.fillStyle = glow;
		ctx.fillRect(0, 0, width, Math.min(height, width * .7));

		ctx.textBaseline = "top";
		ctx.textAlign = "left";
		for (const step of this.steps) step(ctx, scale);

		return new Promise((resolve, reject) => {
			canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("The canvas gave no picture")), "image/png");
		});
	}
}

// Perk icons by perk ID; icons that fail to load are left out (callers draw an empty frame instead)
export async function loadIcons(ds, perks) {
	const icons = new Map();
	await Promise.all([...new Set(perks)].map(async perk => {
		const src = ds.gfx(perk.icon);
		if (!src) return;
		const image = new Image();
		image.src = src;
		try {
			await image.decode();
			icons.set(perk.id, image);
		} catch {
			// missing image: frame only
		}
	}));
	return icons;
}

// A stored note as coloured runs: perk references become the perk's name in the accent colour
export function noteRuns(ds, text, plain, accent) {
	const runs = [];
	let last = 0;
	for (const match of text.matchAll(REF)) {
		runs.push({ text: text.slice(last, match.index), color: plain });
		const perk = ds.perkById.get(match[1]);
		runs.push(perk ? { text: perk.name, color: accent } : { text: match[0], color: plain });
		last = match.index + match[0].length;
	}
	runs.push({ text: text.slice(last), color: plain });
	return runs;
}

// Word wrap of coloured runs into lines of { text, color, x }; keeps line breaks of the text
function wrap(ctx, runs, width) {
	const space = ctx.measureText(" ").width;
	const lines = [[]];
	let x = 0;
	let gap = 0;	// a space waiting before the next word
	for (const { text, color } of runs) {
		for (const [token] of text.matchAll(/\n|[^\S\n]+|\S+/g)) {
			if (token === "\n") {
				lines.push([]);
				x = 0;
				gap = 0;
				continue;
			}
			if (!token.trim()) {
				if (x > 0) gap = space;
				continue;
			}
			const tokenWidth = ctx.measureText(token).width;
			if (x > 0 && x + gap + tokenWidth > width) {
				lines.push([]);
				x = 0;
				gap = 0;
			}
			lines.at(-1).push({ text: token, color, x: x + gap });
			x += gap + tokenWidth;
			gap = 0;
		}
	}
	return lines;
}
