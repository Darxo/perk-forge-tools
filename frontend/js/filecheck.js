// Plain script, not a module: modules do not load from file://, so this explains it instead
if (location.protocol === "file:") {
	const box = document.createElement("pre");
	box.className = "error";
	box.textContent = "Perk Forge must be opened through a web server, not as a file.\n"
		+ "Locally: python -m http.server 8000 in the frontend folder, then http://localhost:8000/";
	document.getElementById("main").replaceChildren(box);
}
