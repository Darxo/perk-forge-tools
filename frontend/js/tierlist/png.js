// PNG export of a tier list (FRONTEND_PLAN.md, "Tier List Maker"). Title, author and dataset, list note, tier rows with
// icons and tier notes. Left out: per-perk notes (they belong to hover), the pool, rows without perks and note. No footer
// for now. The canvas tools (layout, text, icons, background) are in core/png.js.
import { Picture, PAD, loadIcons, noteRuns } from "../core/png.js";

const WIDTH = 1000;	// px of the picture's layout
const LABEL_WIDTH = 96;
export const LABEL_MAX = 26;	// px, tier label font size, shrinking down to LABEL_MIN; the page's labels use it too
const LABEL_MIN = 11;
const ICON = 48;
const ICON_GAP = 4;
const ROW_PAD = 6;
const ROW_MIN = 60;
const ROW_GAP = 4;
const TIER_NOTE = [14, 19, ""];	// [font size, line height, weight]

// The tier list as a PNG blob
export async function tierListPng(list, ds) {
	const picture = await Picture.create(WIDTH);
	const { color, family, inner } = picture;
	const tiers = list.tiers
		.map(tier => ({ ...tier, perks: tier.perks.map(id => ds.perkById.get(id)).filter(Boolean) }))
		.filter(tier => tier.perks.length || tier.note);
	const icons = await loadIcons(ds, tiers.flatMap(tier => tier.perks));

	picture.header(ds, list.title.trim() || "Untitled tier list", list.author, list.note);

	const perksX = PAD + LABEL_WIDTH + ROW_PAD;
	const perksWidth = inner - LABEL_WIDTH - 2 * ROW_PAD;
	const perLine = Math.max(1, Math.floor((perksWidth + ICON_GAP) / (ICON + ICON_GAP)));
	for (const tier of tiers) {
		const lines = Math.max(1, Math.ceil(tier.perks.length / perLine));
		const height = Math.max(ROW_MIN, lines * (ICON + ICON_GAP) - ICON_GAP + 2 * ROW_PAD);
		picture.block(height, (ctx, top) => {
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
		if (tier.note) {
			picture.space(4);
			picture.text(noteRuns(ds, tier.note, color.dim, color.gold), TIER_NOTE, perksX, perksWidth);
			picture.space(6);
		}
		picture.space(ROW_GAP);
	}
	picture.space(PAD - ROW_GAP);
	return picture.png();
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
