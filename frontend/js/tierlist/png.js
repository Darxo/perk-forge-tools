// PNG export of a tier list (FRONTEND_PLAN.md, "Tier List Maker"): drawn on a canvas by the page itself, no libraries.
// Title, author and dataset, list note, tier rows with icons and tier notes. Left out: per-perk notes (they belong
// to hover), the pool, rows without perks and note. No footer for now. Colours and font come from base.css.
import { REF } from "../core/notes.js";

const WIDTH = 1000;	// px of the picture's layout; drawn at SCALE for sharpness
const SCALE = 2;
const MAX_SIZE = 30000;	// device px per side; browsers refuse larger canvases, so tall lists get a lower scale
const PAD = 24;
const LABEL_WIDTH = 96;
export const LABEL_MAX = 26;	// px, tier label font size, shrinking down to LABEL_MIN; the page's labels use it too
const LABEL_MIN = 11;
const ICON = 48;
const ICON_GAP = 4;
const ROW_PAD = 6;
const ROW_MIN = 60;
const ROW_GAP = 4;
// [font size, line height, weight]
const TITLE = [32, 40, "bold"];
const SUBLINE = [16, 22, ""];
const NOTE = [16, 22, ""];
const TIER_NOTE = [14, 19, ""];

// The tier list as a PNG blob
export async function tierListPng(list, ds) {
	await document.fonts?.ready;
	const css = getComputedStyle(document.documentElement);
	const v = name => css.getPropertyValue(name).trim();
	const color = {
		bg: v("--bg"), bgLight: v("--bg-light"), line: v("--line"),
		text: v("--text"), dim: v("--text-dim"), gold: v("--gold"),
	};
	const family = v("--font");
	const font = ([size, , weight], sizeOverride) => `${weight} ${sizeOverride ?? size}px ${family}`.trim();

	const tiers = list.tiers
		.map(tier => ({ ...tier, perks: tier.perks.map(id => ds.perkById.get(id)).filter(Boolean) }))
		.filter(tier => tier.perks.length || tier.note);
	const icons = await loadIcons(ds, tiers.flatMap(tier => tier.perks));

	// Layout first (with a measuring context), collecting draw steps; then the canvas in its final size
	const measure = document.createElement("canvas").getContext("2d");
	const steps = [];
	const inner = WIDTH - 2 * PAD;
	let y = PAD;

	const textBlock = (runs, style, x, width) => {
		measure.font = font(style);
		const lines = wrap(measure, runs, width);
		const [size, lineHeight] = style;
		const top = y;
		steps.push(ctx => {
			ctx.font = font(style);
			lines.forEach((line, i) => {
				for (const part of line) {
					ctx.fillStyle = part.color;
					ctx.fillText(part.text, x + part.x, top + i * lineHeight + (lineHeight - size) / 2);
				}
			});
		});
		y += lines.length * lineHeight;
	};

	textBlock([{ text: list.title.trim() || "Untitled tier list", color: color.gold }], TITLE, PAD, inner);
	y += 4;
	const author = list.author.trim();
	textBlock([{ text: author ? `by ${author} · ${ds.entry.label}` : ds.entry.label, color: color.dim }], SUBLINE, PAD, inner);
	if (list.note) {
		y += 12;
		textBlock(noteRuns(ds, list.note, color.text, color.gold), NOTE, PAD, inner);
	}
	y += 20;

	const perksX = PAD + LABEL_WIDTH + ROW_PAD;
	const perksWidth = inner - LABEL_WIDTH - 2 * ROW_PAD;
	const perLine = Math.max(1, Math.floor((perksWidth + ICON_GAP) / (ICON + ICON_GAP)));
	for (const tier of tiers) {
		const lines = Math.max(1, Math.ceil(tier.perks.length / perLine));
		const height = Math.max(ROW_MIN, lines * (ICON + ICON_GAP) - ICON_GAP + 2 * ROW_PAD);
		const top = y;
		steps.push(ctx => {
			ctx.fillStyle = "rgba(0, 0, 0, .2)";	// the row background of the page (#0003)
			ctx.fillRect(PAD, top, inner, height);
			ctx.strokeStyle = color.line;
			ctx.lineWidth = 1;
			ctx.strokeRect(PAD + .5, top + .5, inner - 1, height - 1);
			ctx.fillStyle = tier.color;
			ctx.fillRect(PAD, top, LABEL_WIDTH, height);
			drawLabel(ctx, tier, top, height, family);
			tier.perks.forEach((perk, i) => {
				const x = perksX + (i % perLine) * (ICON + ICON_GAP);
				const iconY = top + ROW_PAD + Math.floor(i / perLine) * (ICON + ICON_GAP);
				const icon = icons.get(perk.id);
				if (icon) {
					ctx.drawImage(icon, x, iconY, ICON, ICON);
				} else {
					ctx.strokeStyle = color.line;
					ctx.strokeRect(x + .5, iconY + .5, ICON - 1, ICON - 1);
				}
			});
		});
		y += height;
		if (tier.note) {
			y += 4;
			textBlock(noteRuns(ds, tier.note, color.dim, color.gold), TIER_NOTE, perksX, perksWidth);
			y += 6;
		}
		y += ROW_GAP;
	}
	y += PAD - ROW_GAP;

	const height = Math.ceil(y);
	const scale = Math.min(SCALE, MAX_SIZE / height);
	const canvas = document.createElement("canvas");
	canvas.width = Math.round(WIDTH * scale);
	canvas.height = Math.round(height * scale);
	const ctx = canvas.getContext("2d");
	ctx.scale(scale, scale);

	ctx.fillStyle = color.bg;	// the page's background: lighter at the top
	ctx.fillRect(0, 0, WIDTH, height);
	const glow = ctx.createRadialGradient(WIDTH / 2, 0, 0, WIDTH / 2, 0, WIDTH * .7);
	glow.addColorStop(0, color.bgLight);
	glow.addColorStop(1, color.bg);
	ctx.fillStyle = glow;
	ctx.fillRect(0, 0, WIDTH, Math.min(height, WIDTH * .7));

	ctx.textBaseline = "top";
	ctx.textAlign = "left";
	for (const step of steps) step(ctx);

	return new Promise((resolve, reject) => {
		canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("The canvas gave no picture")), "image/png");
	});
}

// Text color for a tier label: dark or light, whichever reads better on the label's color
export function readableText(color) {
	const n = parseInt(color.slice(1), 16);
	const brightness = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
	return brightness > 150 ? "#1a140e" : "#fff8e8";
}

// Font size of a tier label whose text is `width` px wide at LABEL_MAX, in a box `room` px wide. Text width grows
// linearly with the font size, so one measurement gives the size; never below LABEL_MIN (unreadable). Page and PNG
export function labelSize(width, room) {
	return width > room ? Math.max(LABEL_MIN, Math.floor((LABEL_MAX * room) / width)) : LABEL_MAX;
}

// Tier label, centered, shrunk to fit its box; clipped below LABEL_MIN
function drawLabel(ctx, tier, top, height, family) {
	if (!tier.label) return;
	ctx.save();
	ctx.beginPath();
	ctx.rect(PAD, top, LABEL_WIDTH, height);
	ctx.clip();
	ctx.font = `bold ${LABEL_MAX}px ${family}`;
	const size = labelSize(ctx.measureText(tier.label).width, LABEL_WIDTH - 8);
	ctx.font = `bold ${size}px ${family}`;
	ctx.fillStyle = readableText(tier.color);
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.fillText(tier.label, PAD + LABEL_WIDTH / 2, top + height / 2);
	ctx.restore();
}

// Perk icons by perk ID; icons that fail to load are left out (an empty frame is drawn instead)
async function loadIcons(ds, perks) {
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

// A stored note as colored runs: perk references become the perk's name in the accent color
function noteRuns(ds, text, plain, accent) {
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

// Word wrap of colored runs into lines of { text, color, x }; keeps line breaks of the text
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
