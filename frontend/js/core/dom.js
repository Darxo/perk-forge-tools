// Small DOM helper for the page modules: element with class and content (node, string or array of them)
export function el(tag, className, content) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (content != null) node.append(...(Array.isArray(content) ? content : [content]));
	return node;
}
