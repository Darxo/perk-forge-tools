// Small DOM helpers for the page modules
// Element with class and content (node, string or array of them)
export function el(tag, className, content) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (content != null) node.append(...(Array.isArray(content) ? content : [content]));
	return node;
}

// Link with a text (or other content)
export function link(href, content) {
	const a = el("a", null, content);
	a.href = href;
	return a;
}
