/* The site shell: the three pages (#gallery, #design, #poster), the sliding tab indicator, and moving between pages.
   Every move is the same, however you get there (a tab, a button, back or forward): the new page is drawn first, then
   glides in from the side it sits on in the tabs (see site.css); the page's other work waits until it has arrived.
   Each page has enter() (shown; may return a promise, resolved once drawn), settled() (arrived) and leave().
   Exposes window.App. */
(() => {
"use strict";

const ROUTES = ["gallery", "design", "poster", "about"];
const PAGES = { gallery: () => window.Shop, design: () => window.Design, poster: () => window.Poster, about: () => window.About };
const TITLES = { gallery: "Riordan Residues", design: "Design studio · Riordan Residues", poster: "Poster · Riordan Residues", about: "About · Riordan Residues" };
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const tabs = document.getElementById("tabs"), ink = document.getElementById("tabInk");
const routeFromHash = () => { const r = location.hash.slice(1); return ROUTES.includes(r) ? r : "gallery"; };   // old #shop links land here too
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let current = null;

// a page that fails must not take the others, or the tabs, down with it
function page(route, method, arg) { try { return PAGES[route]()[method](arg); } catch (e) {} }

function show(route) {
  if (route === current) return;
  const from = current, view = document.getElementById(`view-${route}`);
  current = route;
  const swap = async () => {
    for (const v of document.querySelectorAll(".view")) v.hidden = v !== view;
    for (const a of document.querySelectorAll("a[data-route]")) if (a.dataset.route === route) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    for (const r of ROUTES) if (r !== route) page(r, "leave");
    if (from) window.scrollTo(0, 0);
    document.title = TITLES[route];
    await Promise.race([page(route, "enter", { opening: !from }), wait(800)]);
    const tab = tabs.querySelector(`[data-route="${route}"]`);             // About is a quiet link, not a tab
    ink.classList.toggle("away", !tab);
    if (tab) slideInk(ink, tab, !!from);                                  // the tab pill moves with the page
  };
  const settled = () => { if (current === route) page(route, "settled"); };
  if (!from || reduced) { swap().then(settled); return; }
  document.documentElement.dataset.dir = ROUTES.indexOf(route) < ROUTES.indexOf(from) ? "back" : "forward";
  if (document.startViewTransition) { document.startViewTransition(swap).finished.finally(settled); return; }
  // without view transitions, the new page alone glides in, the same way, once it's drawn
  view.classList.remove("enter");
  view.style.visibility = "hidden";
  swap().then(() => { view.style.visibility = ""; void view.offsetWidth; view.classList.add("enter"); setTimeout(settled, 450); });
}

window.App = {
  openPoster(design, opts) { window.Poster.load(design, opts); location.hash = "#poster"; },
  openDesign(design) { window.Design.load(design); location.hash = "#design"; },
};

// The artwork can't be saved from the page: no image menu (Save image, Open in new tab, Copy image), no dragging it
// out, no long-press save on phones. Text boxes keep their normal menu.
const isArt = (t) => t instanceof Element && !!t.closest("canvas, .poster-frame, .card, .pcard, .var, .frame");
document.addEventListener("contextmenu", (e) => { if (isArt(e.target)) e.preventDefault(); });
document.addEventListener("dragstart", (e) => { if (isArt(e.target)) e.preventDefault(); });
document.addEventListener("animationend", (e) => { if (e.target.matches(".view") && e.animationName !== "pageFade") e.target.classList.remove("enter"); });

const header = document.querySelector(".site-header");
const inkToTab = () => { const tab = tabs.querySelector('[aria-current="page"]'); if (tab) slideInk(ink, tab, false); };
window.addEventListener("hashchange", () => show(routeFromHash()));
window.addEventListener("resize", inkToTab);
window.addEventListener("scroll", () => header.classList.toggle("scrolled", window.scrollY > 4), { passive: true });
if (document.fonts) document.fonts.ready.then(inkToTab);

show(routeFromHash());
window.rrStarted = true;                               // see the safety net at the top of index.html
if (location.search) history.replaceState(null, "", location.pathname + location.hash);
})();
