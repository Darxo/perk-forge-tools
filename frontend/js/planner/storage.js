// "My builds" and the page settings, in the browser's localStorage (like tierlist/storage.js).
// Every write reads the stored builds first, so two open tabs do not erase each other's other builds.
import { normalizeBuild } from "./model.js";

const BUILDS_KEY = "perkforge.planner.builds";
const OPEN_KEY = "perkforge.planner.open";	// 9a kept one open tree here: moved into My builds on the first read
const PREFS_KEY = "perkforge.planner.prefs";

// Every saved build, newest first
export function allBuilds() {
	adoptOpenTree();
	return storedBuilds().sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? ""));
}

// false if the browser refused (storage full or disabled)
export function saveBuild(build) {
	build.updated = new Date().toISOString();
	const builds = allBuilds().filter(b => b.id !== build.id);
	builds.push(build);
	return write(BUILDS_KEY, { version: 1, builds });
}

export function deleteBuild(id) {
	return write(BUILDS_KEY, { version: 1, builds: allBuilds().filter(b => b.id !== id) });
}

function storedBuilds() {
	const data = read(BUILDS_KEY);
	return (Array.isArray(data?.builds) ? data.builds : []).map(normalizeBuild).filter(Boolean);
}

// The open tree of 9a becomes a saved build; the old key goes only once that is stored
function adoptOpenTree() {
	const open = normalizeBuild(read(OPEN_KEY));
	if (!open) return;
	const builds = storedBuilds().filter(b => b.id !== open.id);
	builds.push(open);
	if (write(BUILDS_KEY, { version: 1, builds })) {
		try {
			localStorage.removeItem(OPEN_KEY);
		} catch {
			// storage disabled: nothing was stored either
		}
	}
}

export function loadPrefs(defaults) {
	const stored = read(PREFS_KEY);
	return { ...defaults, ...(stored && typeof stored === "object" ? stored : {}) };
}

export function savePrefs(prefs) {
	write(PREFS_KEY, prefs);
}

function read(key) {
	try {
		return JSON.parse(localStorage.getItem(key));
	} catch {
		return null;
	}
}

function write(key, value) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
		return true;
	} catch {
		return false;
	}
}
