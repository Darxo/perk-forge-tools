// A modal choice on parchment (<dialog>): a title, a text, one button per choice and "Cancel".
// Resolves with the value of the chosen button, or null for "Cancel" and Esc
import { button } from "../core/controls.js";
import { el } from "../core/dom.js";

// choices: [{ value, label }, ...]
export function choose({ title, text, choices, cancelLabel = "Cancel" }) {
	return new Promise(resolve => {
		const dialog = el("dialog", "dialog parchment");
		const buttons = el("div", "dialog-buttons");
		for (const { value, label } of choices) buttons.append(button(label, () => dialog.close(value)));
		buttons.append(button(cancelLabel, () => dialog.close("")));
		dialog.append(el("h2", "dialog-title", title), el("p", "dialog-text", text), buttons);
		// Esc cancels the dialog only: the detail panel (core/panel.js) closes on Esc anywhere on the page
		dialog.addEventListener("keydown", event => {
			if (event.key === "Escape") event.stopPropagation();
		});
		dialog.addEventListener("close", () => {
			dialog.remove();
			resolve(dialog.returnValue || null);
		});
		document.body.append(dialog);
		dialog.showModal();
	});
}
