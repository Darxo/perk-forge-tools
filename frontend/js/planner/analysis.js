// Perk Tree Planner: what a build implies (FRONTEND_PLAN.md, "Derived at runtime"). Data only, no DOM.
// "Another source" of a perk keeps it where it is: a free lancer (it decides the tier anyway), or an active group that gives
// the perk on its current tier or a lower one. Categories, "for free" and redundant groups all rest on that
import { groupPerks, tierInGroup } from "./model.js";

// { points, tierOrder, groups, lancers, alsoComplete } for a build and its tree (model.deriveTree)
export function analyze(ds, build, tree) {
	const taken = build.taken.filter(id => tree.entries.has(id));
	const takenSet = new Set(taken);
	const hasOther = (id, without) => hasAlternative(ds, id, tree.entries.get(id), without);

	// Mandatory: the only source of an unlocked perk. Interchangeable: every unlocked perk it gives has another source.
	// Optional: gives no unlocked perk
	const category = (perks, without) => {
		const given = perks.filter(id => takenSet.has(id));
		if (!given.length) return "optional";
		return given.every(id => hasOther(id, without)) ? "interchangeable" : "mandatory";
	};

	// Active groups; redundant: turning it off alone would not change the tree (every perk has another source)
	const groups = build.groups.map(id => ds.groupById.get(id)).filter(Boolean).map(group => {
		const perks = groupPerks(ds, group);
		const without = { group: group.id };
		return { group, category: category(perks, without), redundant: perks.length > 0 && perks.every(id => hasOther(id, without)) };
	});

	// Free lancers; free: removing it would not change the tree
	const lancers = build.freeLancers.filter(lancer => tree.entries.has(lancer.perk)).map(({ perk, tier }) => ({
		perk,
		tier,
		category: category([perk], { lancer: true }),
		free: hasOther(perk, { lancer: true }),
	}));

	// Named groups whose perks are all in the tree although they are not active (Dynamic Perks counts them too)
	const alsoComplete = ds.perkGroups.filter(group => {
		if (!group.name || build.groups.includes(group.id)) return false;
		const perks = groupPerks(ds, group);
		return perks.length > 0 && perks.every(id => tree.entries.has(id));
	});

	return {
		points: { spent: taken.length, max: ds.maxPerkPoints, extra: Math.max(0, taken.length - ds.maxPerkPoints) },
		tierOrder: tierOrder(taken, tree),
		groups,
		lancers,
		alsoComplete,
	};
}

// without: the source left out, { group: ID } or { lancer: true }
function hasAlternative(ds, id, entry, without) {
	if (!without.lancer && entry.freeLancer != null) return true;
	return entry.sources.some(groupId => groupId !== without.group && tierInGroup(ds.groupById.get(groupId), id) <= entry.tier);
}

// The tier rule of the game: a perk on tier N needs N−1 perks unlocked before it. The unlocked perks can be unlocked in
// some order unless one on tier N has fewer than N−1 unlocked perks on lower tiers. Returns those: [{ id, tier, below }]
export function tierOrder(taken, tree) {
	const tiers = taken.map(id => tree.entries.get(id).tier);
	return taken
		.map((id, i) => ({ id, tier: tiers[i], below: tiers.filter(tier => tier < tiers[i]).length }))
		.filter(perk => perk.below < perk.tier - 1);
}
