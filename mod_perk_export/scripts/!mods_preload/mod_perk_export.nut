::PerkExport <- {
	ID = "mod_perk_export",
	Name = "Perk Export",
	Version = "0.2.0",
	FormatVersion = 1,		// Export format, see EXPORT_FORMAT.md. Bump on every format change, together with build_data.py
	ChunkSize = 8000,		// Characters per log line; the logger is known to handle ~15000
	MaxTooltips = 5000,		// Safety net against link cycles that create new keys (e.g. Obj+)
};

::PerkExport.HooksMod <- ::Hooks.register(::PerkExport.ID, ::PerkExport.Version, ::PerkExport.Name);
::PerkExport.HooksMod.require(["mod_msu"]);	// Nested Tooltips and Dynamic Perks are optional, see EXPORT_FORMAT.md

::PerkExport.HooksMod.queue([">mod_msu", ">mod_nested_tooltips", ">mod_dynamic_perks"], function() {
	::PerkExport.Mod <- ::MSU.Class.Mod(::PerkExport.ID, ::PerkExport.Version, ::PerkExport.Name);

	::include("mod_perk_export/json");
	::include("mod_perk_export/exporter");
	::include("mod_perk_export/legends_exporter");	// Legends' perk trees as perk groups; used only when Legends is installed

	::PerkExport.Mod.Keybinds.addSQKeybind("exportPerks", "ctrl+shift+p", ::MSU.Key.State.World, function() {
		try
		{
			::PerkExport.Exporter.run();
		}
		catch (_error)
		{
			::logError("PerkExport failed: " + _error);
			::PerkExport.Exporter.notify("Export failed: " + _error + "<br>The export in log.html is incomplete and cannot be used. Details in log.html.");
		}
		return true;
	}, "Export perks to log.html");
});
