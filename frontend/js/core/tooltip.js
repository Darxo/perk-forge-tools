// Nested tooltips that behave like the game's (FRONTEND_PLAN.md, "Nested tooltips"):
// - hover a link: its tooltip opens after OPEN_DELAY
// - after LOCK_DELAY the tooltip locks: the mouse can enter it and hover its links, which opens the next one on top
// - leaving a tooltip closes it and every tooltip above it
// Unlocked tooltips ignore the mouse (pointer-events: none), so the pointer falls through them, as in the game.
// A page may add a companion: a second, never locking tooltip beside a tooltip (the tier list's perk notes).
// A page showing several datasets marks each one's area with data-ds: a tooltip takes over the data-ds of its link's area,
// so the resolver can read it from any link, also from links in nested tooltips.
const OPEN_DELAY = 300;
const LOCK_DELAY = 500;
const CLOSE_GRACE = 200;	// time to cross the gap between a link and its tooltip
const MARGIN = 8;
const GAP = 6;	// between a tooltip and its companion
const ANCHOR = "[data-tt], [data-perk], [data-group]";

const stack = [];	// { el, extra, anchor, lockTimer }; index 0 was opened from the page
let resolve = () => null;
let companion = () => null;
let pending = null;	// { anchor, timer }: a link waiting for OPEN_DELAY
let closeTimer = null;
let lastTarget = null;
let initialized = false;

// resolver(anchor) returns the tooltip content as a DOM node, or null for no tooltip
export function initTooltips(resolver) {
	resolve = resolver;
	closeAbove(-1);
	if (initialized) return;
	initialized = true;

	document.addEventListener("pointermove", event => update(event.target));
	document.documentElement.addEventListener("mouseleave", closeTooltips);
	window.addEventListener("blur", closeTooltips);
	window.addEventListener("scroll", closeTooltips, { capture: true, passive: true });
}

// fn(anchor) returns content for a second tooltip beside the anchor's tooltip, or null. It opens and closes with it
export function setTooltipCompanion(fn) {
	companion = fn ?? (() => null);
}

// Closes every tooltip and cancels one about to open (e.g. when a drag starts: no pointer events arrive during it)
export function closeTooltips() {
	cancelPending();
	closeAbove(-1);
}

function update(target) {
	lastTarget = target;

	if (keepLevel(target) < stack.length - 1) {
		closeTimer ??= setTimeout(() => {
			closeTimer = null;
			closeAbove(keepLevel(lastTarget));
		}, CLOSE_GRACE);
	} else if (closeTimer) {
		clearTimeout(closeTimer);
		closeTimer = null;
	}

	const anchor = target instanceof Element ? target.closest(ANCHOR) : null;
	if (anchor === pending?.anchor) return;
	cancelPending();
	if (anchor && !stack.some(t => t.anchor === anchor)) {
		pending = {
			anchor,
			timer: setTimeout(() => {
				pending = null;
				open(anchor);
			}, OPEN_DELAY),
		};
	}
}

// Highest stack index the pointer is in: over the tooltip itself or over the link that opened it
function keepLevel(target) {
	for (let i = stack.length - 1; i >= 0; i--) {
		if (stack[i].el.contains(target) || stack[i].anchor.contains(target)) return i;
	}
	return -1;
}

function open(anchor) {
	if (!anchor.isConnected) return;
	closeAbove(stack.findIndex(t => t.el.contains(anchor)));	// -1: link on the page

	const content = resolve(anchor);
	if (!content) return;

	const el = tooltipElement("tooltip parchment", content);
	el.style.setProperty("--lock-delay", `${LOCK_DELAY}ms`);
	const area = anchor.closest("[data-ds]");
	if (area) el.dataset.ds = area.dataset.ds;
	place(el, anchor);

	const extraContent = companion(anchor);
	let extra = extraContent ? tooltipElement("tooltip tooltip-side parchment", extraContent) : null;
	if (extra && !placeBeside(extra, el, anchor)) {
		extra.remove();
		extra = null;
	}

	stack.push({ el, extra, anchor, lockTimer: setTimeout(() => el.classList.add("locked"), LOCK_DELAY) });
}

function tooltipElement(className, content) {
	const el = document.createElement("div");
	el.className = className;
	el.append(content);
	document.body.append(el);
	return el;
}

// Below the link if it fits, else above it, else right or left of it, else pinned to the window (may cover the link)
function place(el, anchor) {
	const rect = anchor.getBoundingClientRect();
	const width = el.offsetWidth;
	const height = el.offsetHeight;
	const viewWidth = document.documentElement.clientWidth;
	const viewHeight = document.documentElement.clientHeight;

	let left = Math.max(MARGIN, Math.min(rect.left, viewWidth - width - MARGIN));
	let top = rect.bottom + 2;
	if (top + height > viewHeight - MARGIN) top = rect.top - height - 2;
	if (top < MARGIN) {
		const right = rect.right + 2;
		const leftOf = rect.left - width - 2;
		if (right + width <= viewWidth - MARGIN) {
			left = right;
			top = Math.max(MARGIN, Math.min(rect.top, viewHeight - height - MARGIN));
		} else if (leftOf >= MARGIN) {
			left = leftOf;
			top = Math.max(MARGIN, Math.min(rect.top, viewHeight - height - MARGIN));
		} else {
			top = Math.max(MARGIN, viewHeight - height - MARGIN);
		}
	}

	el.style.left = `${left}px`;
	el.style.top = `${top}px`;
}

// Right of the main tooltip, else left of it; top edges aligned, kept inside the window.
// Returns false if neither side has room or both would cover the link
function placeBeside(el, main, anchor) {
	const rect = main.getBoundingClientRect();
	const link = anchor.getBoundingClientRect();
	const width = el.offsetWidth;
	const height = el.offsetHeight;
	const viewWidth = document.documentElement.clientWidth;
	const viewHeight = document.documentElement.clientHeight;

	const top = Math.max(MARGIN, Math.min(rect.top, viewHeight - height - MARGIN));
	const left = [rect.right + GAP, rect.left - width - GAP].find(x => {
		const inWindow = x >= MARGIN && x + width <= viewWidth - MARGIN;
		const coversLink = x < link.right && x + width > link.left && top < link.bottom && top + height > link.top;
		return inWindow && !coversLink;
	});
	if (left === undefined) return false;

	el.style.left = `${left}px`;
	el.style.top = `${top}px`;
	return true;
}

function closeAbove(level) {
	while (stack.length > level + 1) {
		const tooltip = stack.pop();
		clearTimeout(tooltip.lockTimer);
		tooltip.el.remove();
		tooltip.extra?.remove();
	}
}

function cancelPending() {
	if (!pending) return;
	clearTimeout(pending.timer);
	pending = null;
}
