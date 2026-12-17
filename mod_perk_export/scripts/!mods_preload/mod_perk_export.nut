::PerkExport <- {
	ID = "mod_perk_export",
	Name = "Perk Export",
	Version = "0.2.0",
	FormatVersion = 1,		// Export format, see EXPORT_FORMAT.md. Bump on every format change, together with build_data.py
	ChunkSize = 8000,		// Characters per log line; the logger is known to handle ~15000
	MaxTooltips = 5000,		// Safety net against link cycles that create new keys (e.g. Obj+)
};

::PerkExport.HooksMod <- ::Hooks.register(::PerkExport.ID, ::PerkExport.Version, ::PerkExport.Name);
// Needs only Modern Hooks. MSU, Nested Tooltips and Dynamic Perks are optional (EXPORT_FORMAT.md, "Mod Setups"):
// if installed, they load first. MSU adds the keybind and the popup; current MSU refuses game versions before 1.5.0.13

// Runs the export; a failure is reported instead of breaking the game
::PerkExport.runExport <- function()
{
	try
	{
		::PerkExport.Exporter.run();
	}
	catch (_error)
	{
		::logError("PerkExport failed: " + _error);
		::PerkExport.Exporter.notify("Export failed: " + _error + "<br>The export in log.html is incomplete and cannot be used. Details in log.html.");
	}
};

::PerkExport.HooksMod.queue([">mod_msu", ">mod_nested_tooltips", ">mod_dynamic_perks"], function() {
	::include("mod_perk_export/json");
	::include("mod_perk_export/exporter");
	::include("mod_perk_export/legends_exporter");	// Legends' perk trees as perk groups; used only when Legends is installed

	if (!("MSU" in ::getroottable())) return;	// Without MSU: see the FirstWorldInit queue below

	::PerkExport.Mod <- ::MSU.Class.Mod(::PerkExport.ID, ::PerkExport.Version, ::PerkExport.Name);
	::PerkExport.Mod.Keybinds.addSQKeybind("exportPerks", "ctrl+shift+p", ::MSU.Key.State.World, function() {
		::PerkExport.runExport();
		return true;
	}, "Export perks to log.html");
});

// Without MSU there is no keybind: export once per game session, when the first campaign starts or loads (after all mods
// have applied their changes). Queued here at top level: Modern Hooks collects every bucket before the first queued function runs
::PerkExport.HooksMod.queue([">mod_msu"], function() {
	if ("MSU" in ::getroottable()) return;	// With MSU the keybind exports
	::PerkExport.runExport();
}, ::Hooks.QueueBucket.FirstWorldInit);
