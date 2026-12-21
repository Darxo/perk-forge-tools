// Plain script, not a module: modules do not load from file://, so this explains it instead
if (location.protocol === "file:") {
	const box = document.createElement("pre");
	box.className = "error";
	box.textContent = "Perk Forge must be opened through a web server, not as a file.\n"
		+ "Locally: start quick_view.py in this folder (double-click); it opens the site in your browser.";
	document.getElementById("main").replaceChildren(box);
}
