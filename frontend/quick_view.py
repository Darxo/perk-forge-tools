"""Perk Forge on your own computer, with every dataset of this folder. Start it with a double-click or: python quick_view.py
Starts a small web server for this folder, reachable only from this PC, and opens the site (http://localhost:8000/) in your
default browser. The site runs as long as this window stays open: close it, or press Ctrl+C, to stop it."""
import functools, http.server, os, threading, webbrowser

URL = "http://localhost:8000/"

class Handler(http.server.SimpleHTTPRequestHandler):
	# Windows can map .js to text/plain, and browsers refuse to run the site's scripts then
	extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

handler = functools.partial(Handler, directory=os.path.dirname(os.path.abspath(__file__)))
threading.Timer(1, webbrowser.open, [URL]).start()
print(f"Perk Forge is running at {URL} (close this window to stop it)")
http.server.ThreadingHTTPServer(("127.0.0.1", 8000), handler).serve_forever()
