// "My tier lists" and the page settings, in the browser's localStorage.
// Every write reads the stored lists first, so two open tabs do not erase each other's other lists.
import { normalizeList } from "./model.js";

const LISTS_KEY = "perkforge.tierlists";
const PREFS_KEY = "perkforge.tierlist.prefs";

// Every saved list, newest first
export function allLists() {
	const data = read(LISTS_KEY);
	return (Array.isArray(data?.lists) ? data.lists : [])
		.map(normalizeList)
		.filter(Boolean)
		.sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? ""));
}

// false if the browser refused (storage full or disabled)
export function saveList(list) {
	list.updated = new Date().toISOString();
	const lists = allLists().filter(l => l.id !== list.id);
	lists.push(list);
	return write(LISTS_KEY, { version: 1, lists });
}

export function deleteList(id) {
	return write(LISTS_KEY, { version: 1, lists: allLists().filter(l => l.id !== id) });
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
