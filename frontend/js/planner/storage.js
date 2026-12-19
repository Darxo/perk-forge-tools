// The Perk Tree Planner in the browser's localStorage: the open tree (9a; 9b adds "My builds") and the page settings
import { normalizeBuild } from "./model.js";

const OPEN_KEY = "perkforge.planner.open";
const PREFS_KEY = "perkforge.planner.prefs";

// The open tree, or null
export function loadOpen() {
	return normalizeBuild(read(OPEN_KEY));
}

// false if the browser refused (storage full or disabled)
export function saveOpen(build) {
	build.updated = new Date().toISOString();
	return write(OPEN_KEY, build);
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
