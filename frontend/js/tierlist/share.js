// Sharing tier lists (FRONTEND_PLAN.md, "Share links"): as a link and as a JSON file.
// Link: tierlist.html?ds=<dataset>#v1.<base64url of the deflated payload>, compact enough for Discord.
// Perks are numbers: positions in the dataset's perk list, which published datasets keep (EXPORT_FORMAT.md, "Datasets");
// a checksum of that list guards against a changed or wrong dataset. Every published link version must stay readable:
// add a new version, never change v1.
import { PRESETS, normalizeList } from "./model.js";
import { datasetUrl } from "../core/tools.js";

export const DISCORD_LIMIT = 2000;	// characters per Discord message
const PREFIX = "v1.";
const JSON_FORMAT = "perk-forge-tier-list";
const DAMAGED = "This tier list link is damaged. Was it cut off when copied?";
const REF = /\[@([^\]\s]+)\]/g;	// perk reference in a note, as the list stores it
const NUMBER_REF = /\[#(\d+)\]/g;	// the same in a link: the perk's number

export class ShareError extends Error {}

// Link

export function isShareHash(hash) {
	return /^#v\d+\./.test(hash);
}

export async function shareUrl(list, ds) {
	const url = new URL(datasetUrl("tierlist.html", ds.entry.id), location.href);
	url.hash = PREFIX + toBase64Url(await deflate(encodeV1(list, ds)));
	return url.href;
}

// The list in a link's hash, as a new unsaved list for this dataset. Throws ShareError with a message for the user
export async function listFromHash(hash, ds) {
	const text = hash.replace(/^#/, "");
	if (!text.startsWith(PREFIX)) throw new ShareError("This tier list link was made by a newer version of Perk Forge.");
	let bytes;
	try {
		bytes = await inflate(fromBase64Url(text.slice(PREFIX.length)));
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
	const number = perkNumbers(ds);
	const out = new Writer();
	out.u32(checksum(ds));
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
		if (input.u32() !== checksum(ds) || input.varint() !== ds.perks.length) {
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

const numberMaps = new WeakMap();

function perkNumbers(ds) {
	let map = numberMaps.get(ds);
	if (!map) {
		map = new Map(ds.perks.map((perk, i) => [perk.id, i]));
		numberMaps.set(ds, map);
	}
	return map;
}

// FNV-1a (32 bit) over the dataset's perk IDs in order
function checksum(ds) {
	let hash = 0x811c9dc5;
	for (const char of ds.perks.map(p => p.id).join("\n")) {
		hash ^= char.charCodeAt(0);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash >>> 0;
}

function bitsFor(count) {
	return Math.max(1, Math.ceil(Math.log2(Math.max(2, count))));
}

function refsToNumbers(text, number) {
	return text.replace(REF, (whole, id) => number.has(id) ? `[#${number.get(id)}]` : whole);
}

function numbersToRefs(text, ds) {
	return text.replace(NUMBER_REF, (whole, n) => {
		const perk = ds.perks[Number(n)];
		return perk ? `[@${perk.id}]` : whole;
	});
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

class Writer {
	constructor() {
		this.out = [];
	}
	u8(value) {
		this.out.push(value & 255);
	}
	varint(value) {
		while (value >= 128) {
			this.out.push((value % 128) | 128);
			value = Math.floor(value / 128);
		}
		this.out.push(value);
	}
	u32(value) {
		for (let i = 0; i < 4; i++) this.out.push((value >>> (8 * i)) & 255);
	}
	str(text) {
		const bytes = encoder.encode(text ?? "");
		this.varint(bytes.length);
		for (const byte of bytes) this.out.push(byte);
	}
	rgb(hex) {
		const n = parseInt(hex.slice(1), 16);
		this.u8(n >> 16);
		this.u8(n >> 8);
		this.u8(n);
	}
	bits(values, width) {
		let acc = 0;
		let held = 0;
		for (const value of values) {
			acc |= value << held;
			held += width;
			while (held >= 8) {
				this.out.push(acc & 255);
				acc >>>= 8;
				held -= 8;
			}
		}
		if (held > 0) this.out.push(acc & 255);
	}
	bytes() {
		return Uint8Array.from(this.out);
	}
}

class Reader {
	constructor(bytes) {
		this.data = bytes;
		this.at = 0;
	}
	u8() {
		if (this.at >= this.data.length) throw new RangeError("end of data");
		return this.data[this.at++];
	}
	varint() {
		let value = 0;
		let scale = 1;
		let byte;
		do {
			byte = this.u8();
			value += (byte & 127) * scale;
			scale *= 128;
			if (scale > 2 ** 35) throw new RangeError("varint too long");
		} while (byte & 128);
		return value;
	}
	u32() {
		let value = 0;
		for (let i = 0; i < 4; i++) value += this.u8() * 2 ** (8 * i);
		return value;
	}
	str() {
		const length = this.varint();
		if (this.at + length > this.data.length) throw new RangeError("end of data");
		const text = decoder.decode(this.data.subarray(this.at, this.at + length));
		this.at += length;
		return text;
	}
	rgb() {
		return "#" + [this.u8(), this.u8(), this.u8()].map(b => b.toString(16).padStart(2, "0")).join("");
	}
	bits(count, width) {
		const values = [];
		let acc = 0;
		let held = 0;
		while (values.length < count) {
			while (held < width) {
				acc |= this.u8() << held;
				held += 8;
			}
			values.push(acc & ((1 << width) - 1));
			acc >>>= width;
			held -= width;
		}
		return values;
	}
}

async function deflate(bytes) {
	const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflate(bytes) {
	const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

function toBase64Url(bytes) {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text) {
	const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
	return Uint8Array.from(binary, char => char.charCodeAt(0));
}
