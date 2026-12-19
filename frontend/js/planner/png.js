// PNG export of a perk tree (FRONTEND_PLAN.md, "Perk Tree Planner", "Share link"): title, author and dataset, the
// description, the tree, then as text the unlocked perks and the mandatory perk groups.
// The tree as on the page, without what only helps while editing: icons only, unlocked in colour with the gold glow, the
// others grey; no badges. Rows centred; the picture only as wide as the widest row needs (at least MIN_WIDTH).
// Free lancers get no list of their own: the unlocked ones are among the unlocked perks, the others do not matter here.
// The canvas tools (layout, text, icons, background) are in core/png.js.
import { Picture, PAD, loadIcons } from "../core/png.js";

const MIN_WIDTH = 600;	// px, so title and description are not squeezed
const MAX_WIDTH = 1400;	// px; a longer row wraps
const ICON = 44;	// as on the page (planner.css)
const ICON_GAP = 8;
const ROW_PAD = 6;
const TREE_PAD = 12;	// inside the tree's frame, left and right
const LABEL_WIDTH = 48;	// "Tier 7"
const LABEL_GAP = 12;	// between the tier label and the perks
const LABEL = [14, 18, "bold"];	// [font size, line height, weight]
const LIST = [16, 22, ""];
const GLOW = [2, 6];	// px, the two gold drop shadows of an unlocked perk (planner.css)
const CONTRAST = 1.15;	// of the grey icons (planner.css: grayscale(1) contrast(1.15))

// The perk tree as a PNG blob. tree: deriveTree()'s result; analysis: analyze()'s result; groupLabel(group): the group's
// name as the page shows it
export async function perkTreePng(build, ds, tree, analysis, groupLabel) {
	const step = ICON + ICON_GAP;
	const fixed = 2 * PAD + 2 * TREE_PAD + LABEL_WIDTH + LABEL_GAP;
	const longest = Math.max(1, ...tree.rows.map(row => row.length));
	const perLine = Math.max(1, Math.min(longest, Math.floor((MAX_WIDTH - fixed + ICON_GAP) / step)));
	const picture = await Picture.create(Math.max(MIN_WIDTH, fixed + perLine * step - ICON_GAP));
	const { color, inner } = picture;

	const taken = new Set(build.taken);
	const icons = await loadIcons(ds, tree.rows.flat().map(id => ds.perkById.get(id)));
	for (const [id, image] of icons) if (!taken.has(id)) icons.set(id, greyIcon(image));

	picture.header(ds, build.title.trim() || "Untitled perk tree", build.author, build.description);

	// The tree: a dark frame, one row per tier with a line between rows, the tier label on the left
	const perksX = PAD + TREE_PAD + LABEL_WIDTH + LABEL_GAP;
	const perksWidth = inner - 2 * TREE_PAD - LABEL_WIDTH - LABEL_GAP;
	const rows = tree.rows.map(ids => ({ ids, height: Math.max(1, Math.ceil(ids.length / perLine)) * step - ICON_GAP + 2 * ROW_PAD }));
	const treeHeight = rows.reduce((sum, row) => sum + row.height, 0);
	picture.block(treeHeight, (ctx, top, scale) => {
		ctx.fillStyle = "rgba(0, 0, 0, .33)";	// the tree's background on the page (#0005)
		ctx.fillRect(PAD, top, inner, treeHeight);
		ctx.strokeStyle = color.line;
		ctx.lineWidth = 1;
		ctx.strokeRect(PAD + .5, top + .5, inner - 1, treeHeight - 1);
		let y = top;
		rows.forEach((row, i) => {
			if (i) {
				ctx.strokeStyle = color.line;
				ctx.beginPath();
				ctx.moveTo(PAD + TREE_PAD, y + .5);
				ctx.lineTo(PAD + inner - TREE_PAD, y + .5);
				ctx.stroke();
			}
			ctx.font = picture.font(LABEL);
			ctx.fillStyle = color.dim;
			ctx.textBaseline = "middle";
			ctx.fillText(`Tier ${i + 1}`, PAD + TREE_PAD, y + row.height / 2);
			ctx.textBaseline = "top";
			row.ids.forEach((id, n) => {
				const line = Math.floor(n / perLine);
				const inLine = Math.min(perLine, row.ids.length - line * perLine);
				const x = perksX + (perksWidth - (inLine * step - ICON_GAP)) / 2 + (n % perLine) * step;
				drawIcon(ctx, icons.get(id), taken.has(id), x, y + ROW_PAD + line * step, scale, color);
			});
			y += row.height;
		});
	});

	// The lists, each only when not empty: unlocked perks by tier, then name; the mandatory groups by name (analysis.js;
	// interchangeable ones count as mandatory: they give unlocked perks). Optional groups give no unlocked perk and are
	// left out, and so is the default perk group: it says nothing ("Perk Tree")
	const name = id => ds.perkById.get(id).name;
	const tier = id => tree.entries.get(id).tier;
	const unlocked = build.taken
		.filter(id => tree.entries.has(id))
		.sort((a, b) => tier(a) - tier(b) || name(a).localeCompare(name(b)))
		.map(name);
	const mandatory = analysis.groups
		.filter(({ group, category }) => group.id !== ds.defaultPerkGroup && category !== "optional")
		.map(({ group }) => groupLabel(group))
		.sort((a, b) => a.localeCompare(b));
	const lists = [[`Unlocked perks (${unlocked.length})`, unlocked], ["Mandatory perk groups", mandatory]].filter(([, items]) => items.length);
	lists.forEach(([label, items], i) => {
		picture.space(i ? 10 : 20);
		picture.text([{ text: `${label}: `, color: color.gold }, { text: items.join(", "), color: color.text }], LIST);
	});
	picture.space(PAD);
	return picture.png();
}

// An icon: unlocked in colour with the gold glow (shadow blur is in device px, hence scale), others already grey;
// an empty frame if the icon could not be loaded
function drawIcon(ctx, icon, unlocked, x, y, scale, color) {
	if (!icon) {
		ctx.strokeStyle = color.line;
		ctx.strokeRect(x + .5, y + .5, ICON - 1, ICON - 1);
		return;
	}
	if (!unlocked) {
		ctx.drawImage(icon, x, y, ICON, ICON);
		return;
	}
	ctx.save();
	ctx.shadowColor = color.gold;
	for (const blur of GLOW) {
		ctx.shadowBlur = 2 * blur * scale;	// a CSS blur radius is twice the canvas's
		ctx.drawImage(icon, x, y, ICON, ICON);
	}
	ctx.restore();
}

// A grey copy of an icon, as the page shows perks that are not unlocked. Pixel by pixel instead of ctx.filter, which
// Safari lacks; the icons come from this site, so their pixels can be read
function greyIcon(image) {
	const canvas = document.createElement("canvas");
	canvas.width = image.naturalWidth;
	canvas.height = image.naturalHeight;
	const ctx = canvas.getContext("2d");
	ctx.drawImage(image, 0, 0);
	const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
	const px = data.data;	// clamps to 0–255 on its own
	for (let i = 0; i < px.length; i += 4) {
		const grey = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
		px[i] = px[i + 1] = px[i + 2] = (grey - 128) * CONTRAST + 128;
	}
	ctx.putImageData(data, 0, 0);
	return canvas;
}
