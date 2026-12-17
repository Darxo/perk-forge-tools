// Legends' perk trees as perk group and category records in Dynamic Perks' shape (EXPORT_FORMAT.md, "Perk Group"),
// so build_data.py and the website handle them like Reforged's. Used by ::PerkExport.Exporter when Dynamic Perks is absent.
// Follows Legends' own rules (mod_legends/afterHooks/perk_to_perk_groups_mapping.nut):
// - every table in ::Const.Perks with a Name is a perk group; its Tree rows hold perk references (keys of ::Const.Perks.PerkDefObjects)
// - tables with a GroupsCategory hold the groups of one category; ::Legends.Perks.PerkGroupCategoriesOrder gives their order
// - named groups in none of them belong to Legends' category "Other"
// Groups for enemies (IsForEnemies) are exported without a name, like Reforged's enemy groups, so their perks count as
// outside the perk trees. Professions (::Legends.Professions) are a separate system and not perk groups, also for Legends.
::PerkExport.LegendsExporter <- {
	// null without Legends, else { Groups = records, Categories = records, PerkGroups = perk ID -> IDs of its groups }
	function collect()
	{
		if (!("Legends" in ::getroottable()) || !("Perks" in ::Legends) || !("PerkGroupCategoriesOrder" in ::Legends.Perks)) return null;

		local order = ::Legends.Perks.PerkGroupCategoriesOrder;
		local groups = [];
		local perkGroups = {};
		local containers = [];
		local isNamed = {};	// group ID -> true for groups that get a name (players can have them)

		foreach (key, value in ::Const.Perks)
		{
			if (typeof value != "table" || !("Tree" in value)) continue;
			if ("GroupsCategory" in value)
			{
				containers.push(value);
				continue;
			}
			if (!("Name" in value)) continue;

			local record = this.groupRecord(value);
			groups.push(record);
			if (record.name != "") isNamed[record.id] <- true;
			foreach (row in record.tree)
			{
				foreach (perkID in row)
				{
					if (!(perkID in perkGroups)) perkGroups[perkID] <- [];
					if (perkGroups[perkID].find(record.id) == null) perkGroups[perkID].push(record.id);
				}
			}
		}

		local categories = [];
		local inCategory = {};
		foreach (container in containers)
		{
			local ids = [];
			foreach (group in container.Tree)
			{
				if (typeof group == "table" && "ID" in group && group.ID in isNamed)
				{
					ids.push(group.ID);
					inCategory[group.ID] <- true;
				}
			}
			categories.push(this.categoryRecord(container.GroupsCategory, order, ids));
		}

		local others = [];
		foreach (record in groups)
		{
			if (record.id in isNamed && !(record.id in inCategory)) others.push(record.id);
		}
		if (others.len() != 0) categories.push(this.categoryRecord("Other", order, others));

		return { Groups = groups, Categories = categories, PerkGroups = perkGroups };
	}

	function groupRecord( _group )
	{
		local icon = "Icon" in _group && typeof _group.Icon == "string" && _group.Icon != "" ? _group.Icon : null;

		// Unknown perk references are left out
		local tree = [];
		foreach (row in _group.Tree)
		{
			local ids = [];
			foreach (perkDef in row)
			{
				if (perkDef in ::Const.Perks.PerkDefObjects) ids.push(::Const.Perks.PerkDefObjects[perkDef].ID);
			}
			tree.push(ids);
		}

		local forEnemies = "IsForEnemies" in _group && _group.IsForEnemies;
		local name = forEnemies ? "" : _group.Name;
		return {
			type = "perkGroup",
			id = _group.ID,
			name = name,
			icon = icon == null ? null : ::PerkExport.Exporter.imagePath(icon),
			description = "",	// Legends' Descriptions are nouns for background texts ("maces"), not a description
			tree = tree,
			entries = name == "" ? [] : this.groupEntries(name, tree),
		};
	}

	// Legends shows no tooltip for a perk group. Built in Dynamic Perks' layout, so the website shows it like theirs:
	// title, then one "Tier N:" line per tree row with that row's perks (icon and name)
	function groupEntries( _name, _tree )
	{
		local id = 0;
		local entries = [{ id = ++id, type = "title", text = _name }];
		foreach (i, row in _tree)
		{
			local children = [];
			foreach (perkID in row)
			{
				if (!(perkID in ::Const.Perks.LookupMap)) continue;
				local perkDef = ::Const.Perks.LookupMap[perkID];
				local child = { id = ++id, type = "text", text = perkDef.Name };
				if ("Icon" in perkDef && perkDef.Icon != null) child.icon <- ::PerkExport.Exporter.imagePath(perkDef.Icon);
				children.push(child);
			}
			entries.push({ id = ++id, type = "text", text = "Tier " + (i + 1) + ":", children = children });
		}
		return entries;
	}

	// _order: Legends' category names in display order; a category's order is its position there
	function categoryRecord( _name, _order, _groupIDs )
	{
		local position = _order.find(_name);
		return {
			type = "perkGroupCategory",
			id = _name,
			name = _name,
			order = position == null ? _order.len() : position,
			min = 0,	// Legends has no minimum per category
			groups = _groupIDs,
		};
	}
};
