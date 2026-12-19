// Shared tools for share links and file exports (FRONTEND_PLAN.md, "Share links"); used by tierlist/share.js and planner/share.js.
// A link payload is binary (Writer / Reader), deflated and base64url-encoded. Items are numbers: positions in a dataset list,
// guarded by a checksum of that list. Published link versions must stay readable byte for byte: change nothing here that
// alters the bytes an existing version writes or reads.
import { el } from "./dom.js";
import { REF } from "./notes.js";

export const DISCORD_LIMIT = 2000;	// characters per Discord message
const NUMBER_REF = /\[#(\d+)\]/g;	// a perk reference (REF) in a link: the perk's number

export class ShareError extends Error {}

export function isShareHash(hash) {
	return /^#v\d+\./.test(hash);
}

// Payload bytes -> link text (without the version prefix) and back
export async function packPayload(bytes) {
	return toBase64Url(await deflate(bytes));
}

export async function unpackPayload(text) {
	return inflate(fromBase64Url(text));
}

// FNV-1a (32 bit) over the IDs in order, joined by line breaks
export function checksum(ids) {
	let hash = 0x811c9dc5;
	for (const char of ids.join("\n")) {
		hash ^= char.charCodeAt(0);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash >>> 0;
}

// Bits per number for a list of count items
export function bitsFor(count) {
	return Math.max(1, Math.ceil(Math.log2(Math.max(2, count))));
}

const numberMaps = new WeakMap();

// ID -> position, for a dataset list (perks, perk groups); cached per list
export function numberMap(list) {
	let map = numberMaps.get(list);
	if (!map) {
		map = new Map(list.map((item, i) => [item.id, i]));
		numberMaps.set(list, map);
	}
	return map;
}

// Perk references in a note: [@id] <-> [#number]. A perk the dataset lacks keeps its [@id]
export function refsToNumbers(text, number) {
	return text.replace(REF, (whole, id) => number.has(id) ? `[#${number.get(id)}]` : whole);
}

export function numbersToRefs(text, ds) {
	return text.replace(NUMBER_REF, (whole, n) => {
		const perk = ds.perks[Number(n)];
		return perk ? `[@${perk.id}]` : whole;
	});
}

// File name from a title: lower case, dashes, at most 60 characters
export function fileName(title, fallback) {
	return title.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || fallback;
}

// Hands a blob to the browser as a download
export function download(blob, name) {
	const link = el("a");
	link.href = URL.createObjectURL(blob);
	link.download = name;
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class Writer {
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

export class Reader {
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
