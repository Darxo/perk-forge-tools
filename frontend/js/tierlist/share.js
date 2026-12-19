// Sharing tier lists (FRONTEND_PLAN.md, "Share links"): as a link and as a JSON file.
// Link: tierlist.html?ds=<dataset>#v1.<base64url of the deflated payload>, compact enough for Discord.
// Perks are numbers: positions in the dataset's perk list, which published datasets keep (EXPORT_FORMAT.md, "Datasets");
// a checksum of that list guards against a changed or wrong dataset. Every published link version must stay readable:
// add a new version, never change v1. The general tools (payload, compression, checksum) are in core/share.js.
import { PRESETS, normalizeList } from "./model.js";
import { datasetUrl } from "../core/tools.js";
import {
	ShareError, Writer, Reader, packPayload, unpackPayload, checksum, bitsFor, numberMap, refsToNumbers, numbersToRefs,
} from "../core/share.js";

export { DISCORD_LIMIT, ShareError, isShareHash } from "../core/share.js";

const PREFIX = "v1.";
const JSON_FORMAT = "perk-forge-tier-list";
const DAMAGED = "This tier list link is damaged. Was it cut off when copied?";

// Link

export async function shareUrl(list, ds) {
	const url = new URL(datasetUrl("tierlist.html", ds.entry.id), location.href);
	url.hash = PREFIX + await packPayload(encodeV1(list, ds));
	return url.href;
}

// The list in a link's hash, as a new unsaved list for this dataset. Throws ShareError with a message for the user
export async function listFromHash(hash, ds) {
	const text = hash.replace(/^#/, "");
	if (!text.startsWith(PREFIX)) throw new ShareError("This tier list link was made by a newer version of Perk Forge.");
	let bytes;
	try {
		bytes = await unpackPayload(text.slice(PREFIX.length));
	} catch {
		throw new ShareError(DAMAGED);
	}
	return decodeV1(bytes, ds);
}

// Payload v1:
//   u32 checksum of the perk ID list, varint perk count
//   str title, str author, str list note
//   varint tier count; per tier: varint preset row (0: custom, then str label and 3 bytes color), str note, varint perk count
//   all perk numbers of all tiers in order, bit-packed (bits per number from the perk count), padded to a byte
//   varint perk note count; per note: varint perk number, str note
// str: varint byte length + UTF-8. Notes carry perk references as [#<number>]
function encodeV1(list, ds) {
	const number = numberMap(ds.perks);
	const out = new Writer();
	out.u32(perkChecksum(ds));
	out.varint(ds.perks.length);
	out.str(list.title);
	out.str(list.author);
	out.str(refsToNumbers(list.note, number));

	out.varint(list.tiers.length);
	const ranked = [];
	for (const tier of list.tiers) {
		const preset = PRESETS.standard.findIndex(([label, color]) =>
			label === tier.label && color.toLowerCase() === tier.color.toLowerCase());
		out.varint(preset + 1);
		if (preset < 0) {
			out.str(tier.label);
			out.rgb(tier.color);
		}
		out.str(refsToNumbers(tier.note, number));
		const perks = tier.perks.filter(id => number.has(id));	// perks this dataset lacks cannot be numbered
		out.varint(perks.length);
		ranked.push(...perks.map(id => number.get(id)));
	}
	out.bits(ranked, bitsFor(ds.perks.length));

	const notes = Object.entries(list.perkNotes).filter(([id]) => number.has(id));
	out.varint(notes.length);
	for (const [id, note] of notes) {
		out.varint(number.get(id));
		out.str(refsToNumbers(note, number));
	}
	return out.bytes();
}

function decodeV1(bytes, ds) {
	const input = new Reader(bytes);
	const perkId = n => {
		const perk = ds.perks[n];
		if (!perk) throw new ShareError(DAMAGED);
		return perk.id;
	};
	try {
		if (input.u32() !== perkChecksum(ds) || input.varint() !== ds.perks.length) {
			throw new ShareError(`This tier list was made with a different perk list than ${ds.entry.label}, `
				+ "so it cannot be opened with it. Open the link exactly as it was shared.");
		}
		const title = input.str();
		const author = input.str();
		const note = numbersToRefs(input.str(), ds);

		const tiers = [];
		const counts = [];
		for (let n = input.varint(); n > 0; n--) {
			const preset = input.varint();
			let label;
			let color;
			if (preset) {
				if (!PRESETS.standard[preset - 1]) throw new ShareError(DAMAGED);
				[label, color] = PRESETS.standard[preset - 1];
			} else {
				label = input.str();
				color = input.rgb();
			}
			tiers.push({ label, color, note: numbersToRefs(input.str(), ds), perks: [] });
			counts.push(input.varint());
		}
		const numbers = input.bits(counts.reduce((a, b) => a + b, 0), bitsFor(ds.perks.length));
		let at = 0;
		tiers.forEach((tier, i) => {
			tier.perks = numbers.slice(at, at + counts[i]).map(perkId);
			at += counts[i];
		});

		const perkNotes = {};
		for (let n = input.varint(); n > 0; n--) {
			const id = perkId(input.varint());
			perkNotes[id] = numbersToRefs(input.str(), ds);
		}
		return normalizeList({ dataset: ds.entry.id, title, author, note, tiers, perkNotes });
	} catch (error) {
		if (error instanceof ShareError) throw error;
		throw new ShareError(DAMAGED);
	}
}

// JSON file: readable, with full perk IDs; loads into any dataset

export function listToJson(list) {
	return JSON.stringify({
		format: JSON_FORMAT,
		version: 1,
		dataset: list.dataset,
		title: list.title,
		author: list.author,
		note: list.note,
		tiers: list.tiers.map(({ label, color, note, perks }) => ({ label, color, note, perks })),
		perkNotes: list.perkNotes,
		exported: new Date().toISOString(),
	}, null, "\t") + "\n";
}

// A new unsaved list from a file's text. Throws ShareError with a message for the user
export function listFromJson(text) {
	let raw;
	try {
		raw = JSON.parse(text);
	} catch {
		throw new ShareError("This file is not a Perk Forge tier list (no valid JSON).");
	}
	if (raw?.format !== JSON_FORMAT) throw new ShareError("This file is not a Perk Forge tier list.");
	if (raw.version > 1) throw new ShareError("This tier list was saved by a newer version of Perk Forge.");
	const list = normalizeList({ ...raw, id: undefined, updated: null });
	if (!list) throw new ShareError("This tier list file is damaged.");
	return list;
}

// Helpers

function perkChecksum(ds) {
	return checksum(ds.perks.map(p => p.id));
}
