// parseString encodes links as [<tag as 3-digit bytes>=<"modID.tooltipID" as 3-digit bytes>]text[/<tag as 3-digit bytes>]
local OpenTagRegex = regexp("\\[(\\d+)=(\\d+)\\]");
local CloseTagRegex = regexp("\\[/(\\d+)\\]");
// Applied after decoding: plain images ([img], [imgsmall], ...) and image links
local ImgRegex = regexp("\\[img\\w*\\]([^\\[]+)\\[/img\\w*\\]");
local ImgTooltipRegex = regexp("\\[imgtooltip=[^\\]]+\\]([^\\[]+)\\[/imgtooltip\\]");
// Every link in its final form, after decoding: [tooltip=KEY] and [imgtooltip=KEY]
local LinkRegex = regexp("\\[(img)?tooltip=([^\\]]+)\\]");

local function decode( _digits )
{
	local ret = "";
	for (local i = 0; i + 3 <= _digits.len(); i += 3)
	{
		ret += format("%c", _digits.slice(i, i + 3).tointeger());
	}
	return ret;
}

// "coui://gfx/ui/icons/x.png", "gfx/ui/icons/x.png" and "ui/icons/x.png" all become "ui/icons/x.png"
local function normalizeImagePath( _path )
{
	if (_path.find("coui://") == 0) _path = _path.slice(7);
	if (_path.find("gfx/") == 0) _path = _path.slice(4);
	return _path;
}

::PerkExport.Exporter <- {
	DefaultPerkGroupID = "pg.perk_export.default",	// The default perk tree as a perk group; the namespace avoids clashes with mods' groups
	RunID = 0,
	Seq = 0,
	Queue = [],			// Tooltip keys ("modID.tooltipID") waiting to be resolved
	Queued = {},		// Every key ever queued
	ImagesUsed = {},	// Normalized image paths
	HasNestedTooltips = false,
	TooltipErrors = 0,		// Tooltips the game failed to produce
	GroupTooltipErrors = 0,	// Perk group tooltips the game failed to produce
	LegendsPerkGroups = {},	// Legends only: perk ID -> IDs of the perk groups it is in
	DefaultGroupPerks = {},	// Setups without perk groups: perk ID -> true for the perks of the default perk group

	function run()
	{
		this.HasNestedTooltips = "NestedTooltips" in ::getroottable();
		if (this.HasNestedTooltips && ::MSU.getDummyPlayer() == null)
		{
			::logError("PerkExport: no dummy player. Start or load a campaign and export from the world map.");
			this.notify("Export not started: no campaign loaded.<br>Start or load a campaign and press the key on the world map.");
			return;
		}

		this.RunID = ::Math.rand(100000, 999999);
		this.Seq = 0;
		this.Queue = [];
		this.Queued = {};
		this.ImagesUsed = {};
		this.TooltipErrors = 0;
		this.GroupTooltipErrors = 0;

		// Perk groups come from Dynamic Perks, or else from Legends' own perk trees (legends_exporter.nut).
		// Legends' are collected first: the perk records need the IDs of their groups.
		// Without either, the default perk tree becomes one perk group
		local hasDynamicPerks = "DynamicPerks" in ::getroottable();
		local legends = hasDynamicPerks ? null : ::PerkExport.LegendsExporter.collect();
		this.LegendsPerkGroups = legends == null ? {} : legends.PerkGroups;
		local defaultGroup = hasDynamicPerks || legends != null ? null : this.collectDefaultGroup();
		this.DefaultGroupPerks = {};
		if (defaultGroup != null)
		{
			foreach (row in defaultGroup.tree)
			{
				foreach (perkID in row) this.DefaultGroupPerks[perkID] <- true;
			}
		}

		this.emit({
			type = "meta",
			formatVersion = ::PerkExport.FormatVersion,
			gameVersion = ::GameInfo.getVersionNumber(),	// e.g. "1.5.1.7"; the "vanilla" mod entry has it reshaped to "1.5.1-7"
			mods = this.getModVersions(),
			defaultPerkGroup = defaultGroup == null ? null : defaultGroup.id,
			maxPerkPoints = ::Const.XP.MaxLevelWithPerkpoints - 1,	// one point per level-up up to that level; level 1 gives none
		});

		local perkCount = 0;
		foreach (perkDef in ::Const.Perks.LookupMap)
		{
			this.emit(this.exportPerk(perkDef));
			++perkCount;
		}

		local groupCount = 0;
		local categoryCount = 0;
		if (hasDynamicPerks)
		{
			foreach (group in ::DynamicPerks.PerkGroups.getAll())
			{
				this.emit(this.exportPerkGroup(group));
				++groupCount;
			}

			foreach (category in ::DynamicPerks.PerkGroupCategories.getOrdered())
			{
				this.emit(this.exportPerkGroupCategory(category));
				++categoryCount;
			}
		}
		else if (legends != null)
		{
			foreach (record in legends.Groups)
			{
				this.emit(record);
				++groupCount;
			}
			foreach (record in legends.Categories)
			{
				this.emit(record);
				++categoryCount;
			}
		}
		else if (defaultGroup != null)
		{
			this.emit(defaultGroup);
			++groupCount;
		}

		local tooltipCount = 0;
		while (this.Queue.len() != 0 && tooltipCount < ::PerkExport.MaxTooltips)
		{
			local record = this.exportTooltip(this.Queue.remove(0));
			if ("error" in record) ++this.TooltipErrors;
			this.emit(record);
			++tooltipCount;
		}

		local images = [];
		foreach (path, _ in this.ImagesUsed) images.push(path);

		local truncated = this.Queue.len() != 0;
		this.emit({
			type = "end",
			records = this.Seq + 1,
			perks = perkCount,
			perkGroups = groupCount,
			perkGroupCategories = categoryCount,
			tooltips = tooltipCount,
			truncated = truncated,
			images = images,
		});
		::logWarning(format("PerkExport %i done: %i perks, %i perk groups, %i perk group categories, %i tooltips", this.RunID, perkCount, groupCount, categoryCount, tooltipCount));

		// In-game feedback: counts, the file, the next step, and anything that went wrong
		local text = format("Export %i done: %i perks", this.RunID, perkCount);
		if (groupCount != 0) text += format(", %i perk groups", groupCount);
		if (categoryCount != 0) text += format(" in %i categories", categoryCount);
		if (this.HasNestedTooltips) text += format(", %i tooltips", tooltipCount);
		text += ".<br>Written to Documents/Battle Brothers/log.html. Next: run build_data.py.";
		if (truncated) text += format("<br><br>Warning: tooltip limit (%i) reached, some links were not followed.", ::PerkExport.MaxTooltips);
		if (this.TooltipErrors != 0) text += format("<br><br>Warning: the game failed to produce %i tooltips. build_data.py lists them.", this.TooltipErrors);
		if (this.GroupTooltipErrors != 0) text += format("<br><br>Warning: the game failed to produce %i perk group tooltips. Details in log.html.", this.GroupTooltipErrors);
		this.notify(text);
	}

	// A message in MSU's popup, so the result shows in the game without opening log.html. _text may contain <br>.
	// Without MSU there is no popup: the message goes to log.html
	function notify( _text )
	{
		if ("Mod" in ::PerkExport) ::PerkExport.Mod.Debug.addPopupMessage(_text, ::MSU.Popup.State.Full);
		else ::logWarning("PerkExport: " + _text);
	}

	// Records an image for build_data.py and returns its path as the export writes it (relative to gfx/)
	function imagePath( _path )
	{
		this.useImage(_path);
		return normalizeImagePath(_path);
	}

	function exportPerk( _perkDef )
	{
		local icon = "Icon" in _perkDef ? _perkDef.Icon : null;
		local perkGroups = [];
		if ("PerkGroupIDs" in _perkDef) perkGroups = _perkDef.PerkGroupIDs;	// Dynamic Perks
		else if (_perkDef.ID in this.LegendsPerkGroups) perkGroups = this.LegendsPerkGroups[_perkDef.ID];
		else if (_perkDef.ID in this.DefaultGroupPerks) perkGroups = [this.DefaultPerkGroupID];
		return {
			type = "perk",
			id = _perkDef.ID,
			script = "Script" in _perkDef ? _perkDef.Script : null,
			name = _perkDef.Name,
			icon = icon == null ? null : this.imagePath(icon),
			description = this.processText(_perkDef.Tooltip),
			perkGroups = perkGroups,
		};
	}

	// The perk tree every brother has in vanilla-like setups, as one perk group record: perk IDs per row of ::Const.Perks.Perks
	// (a row is the perk's tier). Only called without perk groups (Dynamic Perks, Legends): with them each brother's tree is
	// built from groups. Dynamic Perks still keeps these rows as its default template, but Reforged's backgrounds all replace it.
	// null if the game has no such tree or it is empty
	function collectDefaultGroup()
	{
		if (!("Perks" in ::Const.Perks) || typeof ::Const.Perks.Perks != "array") return null;

		local tree = [];
		foreach (row in ::Const.Perks.Perks)
		{
			local ids = [];
			foreach (perkDef in row)
			{
				if (typeof perkDef == "table" && "ID" in perkDef) ids.push(perkDef.ID);
			}
			tree.push(ids);
		}
		while (tree.len() != 0 && tree.top().len() == 0) tree.pop();	// vanilla defines 11 rows, the last 4 empty
		if (tree.len() == 0) return null;

		local name = "Perk Tree";
		return {
			type = "perkGroup",
			id = this.DefaultPerkGroupID,
			name = name,
			icon = null,
			description = "",
			tree = tree,
			entries = ::PerkExport.LegendsExporter.groupEntries(name, tree),	// the game shows no tooltip for it: built like Legends' groups
		};
	}

	function exportPerkGroup( _group )
	{
		local icon = _group.getIcon();

		// The group's own tooltip, as the game shows it on hover (title, description, perks per tree row)
		local entries = [];
		try
		{
			entries = this.processEntries(_group.getTooltip());
		}
		catch (_error)
		{
			::logWarning("PerkExport: tooltip of perk group " + _group.getID() + " failed: " + _error);
			++this.GroupTooltipErrors;
		}

		return {
			type = "perkGroup",
			id = _group.getID(),
			name = _group.getName(),
			icon = icon == null || icon == "" ? null : this.imagePath(icon),
			description = this.processText(_group.getDescription()),
			tree = _group.getTree(),
			entries = entries,
		};
	}

	// Dynamic Perks' perk group categories (perk group collections): the game fills a brother's perk tree category by category
	function exportPerkGroupCategory( _category )
	{
		return {
			type = "perkGroupCategory",
			id = _category.getID(),
			name = _category.getName(),
			order = _category.getOrderOfAssignment(),
			min = _category.getMin(),
			groups = _category.getGroups(),
		};
	}

	function exportTooltip( _key )
	{
		local dot = _key.find(".");
		local modID = _key.slice(0, dot);
		local elementID = _key.slice(dot + 1);
		local ret = { type = "tooltip", key = _key };

		// Perk group links point to perk groups that are exported anyway, with their tooltip.
		// Mods write them with their own prefix (e.g. mod_reforged.PerkGroup+...), where the game query can fail
		if (elementID.find("PerkGroup+") == 0 && "DynamicPerks" in ::getroottable())
		{
			local groupID = elementID.slice(10);	// after "PerkGroup+"
			if (::DynamicPerks.PerkGroups.findById(groupID) != null)
			{
				ret.perkGroupId <- groupID;
				return ret;
			}
		}

		// Perk links point to perks that are exported anyway; their live tooltip only adds dummy player hints
		if (elementID.find("Perk+") == 0)
		{
			local filename = ::MSU.System.Tooltips.parseExtraDataForNestedTooltip(elementID.slice(5)).filename;
			if (filename in ::MSU.NestedTooltips.PerkIDByFilename)
			{
				ret.perkId <- ::MSU.NestedTooltips.PerkIDByFilename[filename];
				return ret;
			}
		}

		try
		{
			local entries = ::TooltipEvents.onQueryMSUTooltipData({ modId = modID, elementId = elementID });
			if (entries == null)
			{
				ret.error <- "tooltip returned null";
				return ret;
			}

			local clean = [];
			foreach (entry in entries)
			{
				if (typeof entry == "table" && "contentType" in entry)
				{
					if (!("contentType" in ret) && entry.contentType != "msu-nested-notify-show-hide") ret.contentType <- entry.contentType;
					continue;
				}
				clean.push(entry);
			}
			ret.entries <- this.processEntries(clean);
		}
		catch (_error)
		{
			ret.error <- _error + "";
		}
		return ret;
	}

	// Decodes links, queues their tooltips and records used images
	function processText( _text )
	{
		if (typeof _text != "string") return _text;

		if (this.HasNestedTooltips)
		{
			_text = ::MSU.String.regexReplace(_text, OpenTagRegex, function( _full, _tag, _id ) {
				local key = decode(_id);
				::PerkExport.Exporter.queueTooltip(key);
				return "[" + decode(_tag) + "=" + key + "]";
			});
			_text = ::MSU.String.regexReplace(_text, CloseTagRegex, @(_full, _tag) "[/" + decode(_tag) + "]");
		}

		local match;
		local pos = 0;
		while (match = ImgRegex.capture(_text, pos))
		{
			this.useImage(_text.slice(match[1].begin, match[1].end));
			pos = match[0].end;
		}

		pos = 0;
		while (match = ImgTooltipRegex.capture(_text, pos))
		{
			this.useImage(_text.slice(match[1].begin, match[1].end));
			pos = match[0].end;
		}

		// Queue every link, also those a mod wrote as plain markup instead of through parseString
		// (e.g. Reforged's perk names in perk group tooltips)
		if (this.HasNestedTooltips)
		{
			pos = 0;
			while (match = LinkRegex.capture(_text, pos))
			{
				this.queueTooltip(_text.slice(match[2].begin, match[2].end));
				pos = match[0].end;
			}
		}

		return _text;
	}

	function processIcon( _icon )
	{
		if (typeof _icon != "string") return _icon;

		local ret = this.processText(_icon);
		if (ret == _icon) this.useImage(_icon);	// A plain path, not an image link
		return ret;
	}

	function processEntries( _entries )
	{
		local ret = [];
		foreach (entry in _entries)
		{
			ret.push(typeof entry == "table" ? this.processEntry(entry) : entry);
		}
		return ret;
	}

	function processEntry( _entry )
	{
		local ret = {};
		foreach (key, value in _entry)
		{
			if (key == "icon") value = this.processIcon(value);
			else if (key == "icons" && typeof value == "array") value = value.map(@(_icon) ::PerkExport.Exporter.processIcon(_icon));
			else if (typeof value == "string") value = this.processText(value);
			else if (typeof value == "array") value = this.processEntries(value);
			else if (typeof value == "table") value = this.processEntry(value);
			ret[key] <- value;
		}
		return ret;
	}

	function queueTooltip( _key )
	{
		if (_key in this.Queued) return;
		this.Queued[_key] <- true;
		this.Queue.push(_key);
	}

	function useImage( _path )
	{
		this.ImagesUsed[normalizeImagePath(_path)] <- true;
	}

	function getModVersions()
	{
		local ret = [];
		foreach (mod in ::Hooks.getMods())
		{
			ret.push({
				id = mod.getID(),
				name = mod.getName(),
				version = mod.getVersionString(),
			});
		}
		ret.sort(@(_a, _b) _a.name <=> _b.name);
		return ret;
	}

	// One record per log line, split into numbered parts if longer than ChunkSize
	function emit( _record )
	{
		local json = ::PerkExport.JSON.encode(_record);
		local size = ::PerkExport.ChunkSize;
		local parts = ::Math.max(1, (json.len() + size - 1) / size);
		for (local i = 0; i < parts; ++i)
		{
			local chunk = json.slice(i * size, ::Math.min((i + 1) * size, json.len()));
			::logInfo("PERKEXPORT " + this.RunID + " " + this.Seq + " " + i + " " + parts + " " + chunk);
		}
		++this.Seq;
	}
};
