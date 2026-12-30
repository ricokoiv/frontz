// Tooltips. Anything with data-tip="Text" gets one, on hover and on keyboard
// focus; data-keys="T Space" adds the keys that do the same, and data-about="More"
// a description under it, and data-facts a table: a line each, "Label<tab>Value".
// Fingers get none.
// ponytail: interestfor and CSS anchors do this natively once Safari and Firefox have both.

const GAP = 6;
const WAIT = 350;
/** Long enough to move the pointer onto the tooltip, or on to the next button. */
const LINGER = 120;

const el = document.createElement("div");
el.id = "tooltip";
el.className = "tooltip";
el.role = "tooltip";
el.popover = "manual";
document.body.append(el);

let on: HTMLElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

/** An open list's options are inside what has the tip, but don't need it. */
const tipped = (e: Event) =>
  e.target instanceof Element && !(e.target instanceof HTMLOptionElement)
    ? e.target.closest<HTMLElement>("[data-tip]")
    : null;

function show(at: HTMLElement) {
  hide();
  if (!at.isConnected) return;
  on = at;
  const title = document.createElement("div");
  title.textContent = at.dataset.tip!;
  for (const key of at.dataset.keys?.split(" ") ?? []) {
    const cap = document.createElement("kbd");
    cap.textContent = key;
    title.append(" ", cap);
  }
  el.replaceChildren(title);
  if (at.dataset.about) {
    const about = document.createElement("p");
    about.textContent = at.dataset.about;
    el.append(about);
  }
  if (at.dataset.facts) {
    const facts = document.createElement("dl");
    for (const line of at.dataset.facts.split("\n")) {
      const [label, value] = line.split("\t");
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = label;
      dd.textContent = value;
      facts.append(dt, dd);
    }
    el.append(facts);
  }
  at.setAttribute("aria-describedby", el.id);
  el.showPopover();
  // Under what it is about, or over it in the lower half; never off the screen.
  const r = at.getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: h } = el;
  const x = r.left + r.width / 2 - w / 2;
  const below = r.top + r.height / 2 < innerHeight / 2;
  el.style.left = `${Math.max(GAP, Math.min(x, innerWidth - w - GAP))}px`;
  el.style.top = `${below ? r.bottom + GAP : r.top - h - GAP}px`;
}

function hide() {
  clearTimeout(timer);
  if (on === null) return;
  on.removeAttribute("aria-describedby");
  on = null;
  el.hidePopover();
}

addEventListener("pointerover", (e) => {
  if (e.pointerType === "touch") return;
  const at = tipped(e);
  clearTimeout(timer);
  if (e.target instanceof Node && el.contains(e.target)) return;
  if (at === null) timer = setTimeout(hide, LINGER);
  // With one open, the next comes at once.
  else if (at !== on) timer = setTimeout(show, on === null ? WAIT : 0, at);
});
document.documentElement.addEventListener("pointerleave", hide);
addEventListener("focusin", (e) => {
  const at = tipped(e);
  if (at?.matches(":focus-visible")) show(at);
});
addEventListener("focusout", hide);
// Used, or dismissed with Escape: what it says may no longer be true.
addEventListener("pointerdown", hide, true);
addEventListener("keydown", hide, true);
