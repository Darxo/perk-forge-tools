// Sharing perk trees (FRONTEND_PLAN.md, "Perk Tree Planner", "Share link"): as a link and as a JSON file.
// Link: planner.html?ds=<dataset>#v1.<base64url of the deflated payload>, like a tier list link (tierlist/share.js).
// Perks and perk groups are numbers: positions in the dataset's lists, which published datasets keep (EXPORT_FORMAT.md,
// "Datasets"); a checksum of each list guards against a changed or wrong dataset. Every published link version must stay
// readable: add a new version, never change v1. The general tools (payload, compression, checksum) are in core/share.js.
import * as model from "./model.js";
import { datasetUrl } from "../core/tools.js";
import {
	ShareError, Writer, Reader, packPayload, unpackPayload, checksum, bitsFor, numberMap, refsToNumbers, numbersToRefs,
} from "../core/share.js";

export { DISCORD_LIMIT, ShareError, isShareHash } from "../core/share.js";

const PREFIX = "v1.";
const JSON_FORMAT = "perk-forge-perk-tree";
const DAMAGED = "This perk tree link is damaged. Was it cut off when copied?";
const TIER_BITS = 3;	// a free lancer's tier − 1 (0 to 6)
const VIEW_FLAGS = ["locked", "showWarnings", "showAnalysis"];	// bit 0, 1, 2 of the view byte

// Link

export async function shareUrl(build, ds) {
	const url = new URL(datasetUrl("planner.html", ds.entry.id), location.href);
	url.hash = PREFIX + await packPayload(encodeV1(build, ds));
	return url.href;
}

// The build in a link's hash, as a new unsaved build for this dataset. Throws ShareError with a message for the user
export async function buildFromHash(hash, ds) {
	const text = hash.replace(/^#/, "");
	if (!text.startsWith(PREFIX)) throw new ShareError("This perk tree link was made by a newer version of Perk Forge.");
	let bytes;
	try {
		bytes = await unpackPayload(text.slice(PREFIX.length));
	} catch {
		throw new ShareError(DAMAGED);
	}
	return decodeV1(bytes, ds);
}

// Payload v1:
//   u32 checksum of the perk ID list, varint perk count, u32 checksum of the perk group ID list, varint perk group count
//   u8 view flags (bit 0 "Lock tree", bit 1 "Show warnings", bit 2 "Show analysis")
//   str title, str author, str description
//   varint active group count; their group numbers, bit-packed (bits per number from the group count), padded to a byte
//   varint free lancer count; their perk numbers, bit-packed, padded; then their tiers − 1, 3 bits each, padded
//   varint unlocked perk count; their perk numbers, bit-packed, padded
//   varint perk note count; per note: varint perk number, str note
// str: varint byte length + UTF-8. Notes carry perk references as [#<number>]. Perks and groups the dataset lacks are left out
function encodeV1(build, ds) {
	const perkNumber = numberMap(ds.perks);
	const groupNumber = numberMap(ds.perkGroups);
	const perkBits = bitsFor(ds.perks.length);
	const out = new Writer();
	out.u32(perkChecksum(ds));
	out.varint(ds.perks.length);
	out.u32(groupChecksum(ds));
	out.varint(ds.perkGroups.length);
	out.u8(VIEW_FLAGS.reduce((flags, key, bit) => build.view[key] ? flags | (1 << bit) : flags, 0));
	out.str(build.title);
	out.str(build.author);
	out.str(refsToNumbers(build.description, perkNumber));

	const groups = build.groups.filter(id => groupNumber.has(id));
	out.varint(groups.length);
	out.bits(groups.map(id => groupNumber.get(id)), bitsFor(ds.perkGroups.length));

	const lancers = build.freeLancers.filter(lancer => perkNumber.has(lancer.perk));
	out.varint(lancers.length);
	out.bits(lancers.map(lancer => perkNumber.get(lancer.perk)), perkBits);
	out.bits(lancers.map(lancer => lancer.tier - 1), TIER_BITS);

	const taken = build.taken.filter(id => perkNumber.has(id));
	out.varint(taken.length);
	out.bits(taken.map(id => perkNumber.get(id)), perkBits);

	const notes = Object.entries(build.perkNotes).filter(([id]) => perkNumber.has(id));
	out.varint(notes.length);
	for (const [id, note] of notes) {
		out.varint(perkNumber.get(id));
		out.str(refsToNumbers(note, perkNumber));
	}
	return out.bytes();
}

function decodeV1(bytes, ds) {
	const input = new Reader(bytes);
	const perkBits = bitsFor(ds.perks.length);
	const perkId = n => {
		const perk = ds.perks[n];
		if (!perk) throw new ShareError(DAMAGED);
		return perk.id;
	};
	const groupId = n => {
		const group = ds.perkGroups[n];
		if (!group) throw new ShareError(DAMAGED);
		return group.id;
	};
	try {
		const perksMatch = input.u32() === perkChecksum(ds) && input.varint() === ds.perks.length;
		const groupsMatch = input.u32() === groupChecksum(ds) && input.varint() === ds.perkGroups.length;
		if (!perksMatch || !groupsMatch) {
			throw new ShareError(`This perk tree was made with a different version of ${ds.entry.label} `
				+ "(another format or mod setup), so it cannot be opened with it. Open it on the site it was shared from.");
		}
		const flags = input.u8();
		const view = Object.fromEntries(VIEW_FLAGS.map((key, bit) => [key, Boolean(flags & (1 << bit))]));
		const title = input.str();
		const author = input.str();
		const description = numbersToRefs(input.str(), ds);

		const groups = input.bits(input.varint(), bitsFor(ds.perkGroups.length)).map(groupId);

		const lancerCount = input.varint();
		const lancerPerks = input.bits(lancerCount, perkBits).map(perkId);
		const lancerTiers = input.bits(lancerCount, TIER_BITS);
		const freeLancers = lancerPerks.map((perk, i) => ({ perk, tier: lancerTiers[i] + 1 }));

		const taken = input.bits(input.varint(), perkBits).map(perkId);

		const perkNotes = {};
		for (let n = input.varint(); n > 0; n--) {
			const id = perkId(input.varint());
			perkNotes[id] = numbersToRefs(input.str(), ds);
		}
		return model.normalizeBuild({
			...model.newBuild(ds),
			origin: "link",
			title, author, description, groups, freeLancers, taken, perkNotes, view,
		});
	} catch (error) {
		if (error instanceof ShareError) throw error;
		throw new ShareError(DAMAGED);
	}
}

// JSON file: readable, with full IDs; loads into any dataset

export function buildToJson(build) {
	return JSON.stringify({
		format: JSON_FORMAT,
		version: 1,
		dataset: build.dataset,
		datasetInfo: build.datasetInfo,
		title: build.title,
		author: build.author,
		description: build.description,
		groups: build.groups,
		freeLancers: build.freeLancers.map(({ perk, tier }) => ({ perk, tier })),
		taken: build.taken,
		perkNotes: build.perkNotes,
		view: build.view,
		exported: new Date().toISOString(),
	}, null, "\t") + "\n";
}

// A new unsaved build from a file's text. Throws ShareError with a message for the user
export function buildFromJson(text) {
	let raw;
	try {
		raw = JSON.parse(text);
	} catch {
		throw new ShareError("This file is not a Perk Forge perk tree (no valid JSON).");
	}
	if (raw?.format !== JSON_FORMAT) throw new ShareError("This file is not a Perk Forge perk tree.");
	if (raw.version > 1) throw new ShareError("This perk tree was saved by a newer version of Perk Forge.");
	// The file's own fields go; the build gets a new ID and record version (normalizeBuild), and counts as imported now
	const { format, version, exported, id, created, updated, origin, ...fields } = raw;
	const build = model.normalizeBuild({ ...fields, origin: "file", created: new Date().toISOString(), updated: null });
	if (!build) throw new ShareError("This perk tree file is damaged.");
	return build;
}

// Helpers

function perkChecksum(ds) {
	return checksum(ds.perks.map(p => p.id));
}

function groupChecksum(ds) {
	return checksum(ds.perkGroups.map(g => g.id));
}
