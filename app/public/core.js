// Kleine hulpmiddelen: elementen, iconen, API, meldingen, vensters en menu's.
// Tekst gaat altijd als tekst de pagina in: namen van bestanden en remotes worden nooit als HTML gelezen.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "class") el.className = value;
    else if (["value", "checked", "disabled", "hidden", "required"].includes(key)) el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== ""));
  return el;
}

const PATHS = {
  home: "M3 11l9-8 9 8M5 9v12h14V9", tasks: "M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2",
  cloud: "M7 18a5 5 0 01-.5-10A6 6 0 0118 9a4.500 4.500 0 01-.5 9z", disk: "M5 4h14l2 10v6H3v-6zM3 14h18M17 17.500h.01",
  server: "M4 4h16v7H4zM4 13h16v7H4zM7.500 7.500h.01M7.500 16.500h.01", folder: "M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z",
  file: "M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8zM14 3v5h5", photo: "M3 4h18v16H3zM9 11a2 2 0 100-4 2 2 0 000 4zM21 16l-5-5-9 9",
  video: "M3 5h14v14H3zM17 10l4-2v8l-4-2",
  log: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01", trash: "M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6",
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2 1-2 4-2-1-2 1v3H9v-3l-2-1-2 1-2-4 2-1v-2L3 9l2-4 2 1 2-1V2h6v3l2 1 2-1 2 4-2 1z",
  play: "M7 4l13 8-13 8z", eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z", compare: "M4 8h14l-4-4M20 16H6l4 4",
  edit: "M12 20h9M16.500 3.500a2.100 2.100 0 013 3L7 19l-4 1 1-4z", copy: "M9 9h11v11H9zM5 15V4h11", dots: "M5 12h.01M12 12h.01M19 12h.01",
  key: "M15 14a5 5 0 10-4.500-3L3 18.500V21h4v-2h2v-2l2-2M16 8h.01", plug: "M9 3v5M15 3v5M6 8h12v3a6 6 0 01-12 0zM12 17v4",
  info: "M12 22a10 10 0 100-20 10 10 0 000 20zM12 11v6M12 7.500h.01", lock: "M5 11h14v10H5zM8 11V7a4 4 0 018 0v4",
  back: "M19 12H5M12 19l-7-7 7-7", up: "M12 19V5M5 12l7-7 7 7", right: "M5 12h14M13 6l6 6-6 6", x: "M6 6l12 12M18 6L6 18", menu: "M4 7h16M4 12h16M4 17h16",
  sun: "M12 17a5 5 0 100-10 5 5 0 000 10zM12 1v2M12 21v2M4 4l2 2M18 18l2 2M1 12h2M21 12h2M4 20l2-2M18 6l2-2",
  moon: "M21 13A9 9 0 1111 3a7 7 0 0010 10z", logout: "M9 21H5V3h4M16 17l5-5-5-5M21 12H9",
};
export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const look = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": name === "dots" ? 3 : 1.7,
    "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" };
  for (const [key, value] of Object.entries(look)) svg.setAttribute(key, value);
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", PATHS[name]);
  svg.append(path);
  return svg;
}
export const iconButton = (name, label, onclick, extra = {}) =>
  h("button", { type: "button", class: "icon", title: label, "aria-label": label, onclick, ...extra }, icon(name));
export const iconLink = (name, label, href, extra = {}) =>
  h("a", { class: "icon", title: label, "aria-label": label, href, ...extra }, icon(name));

// Tijdens een trage actie staat de knop uit, zodat twee keer klikken niets dubbel doet.
export function button(label, onclick, kind = "", extra = {}) {
  const el = h("button", { type: "button", class: `btn ${kind}`.trim(), ...extra, onclick: async (event) => {
    if (el.disabled) return;
    el.disabled = true;
    try { await onclick(event); } catch (error) { toast(error.message, "error"); } finally { el.disabled = false; }
  } }, label);
  return el;
}

export class ApiError extends Error {
  constructor(message, data = {}, status = 0) { super(message); this.data = data; this.status = status; }
}
let onLoggedOut = () => {};
export const whenLoggedOut = (work) => { onLoggedOut = work; };
export async function api(path, body) {
  let response;
  try {
    response = await fetch(path, body === undefined ? {} :
      { method: "POST", headers: { "Content-Type": "application/json", "X-SH": "1" }, body: JSON.stringify(body) });
  } catch (e) { throw new ApiError("Geen verbinding met Shield."); }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== "api/inloggen") onLoggedOut();
  if (!response.ok) throw new ApiError(data.fout || "Er ging iets mis.", data, response.status);
  return data;
}

export function toast(message, kind = "") {
  const el = h("div", { class: `toast ${kind}` }, message), box = document.getElementById("toasts");
  box.append(el);
  if (box.showPopover) { try { box.hidePopover(); } catch (e) { /* stond nog dicht */ } box.showPopover(); }  // boven een open venster
  setTimeout(() => el.remove(), kind ? 8000 : 3500);
}

// Een venster is er alleen voor bevestigen en voor codes. Met lock kan het niet per ongeluk dicht.
export function dialog(title, content, { lock = () => false } = {}) {
  const close = () => { el.close(); };
  const el = h("dialog", { "aria-label": title, oncancel: (e) => { if (lock()) e.preventDefault(); },
    onclose: () => { if (lock() && el.isConnected) el.showModal(); else el.remove(); } },  // de browser sluit bij twee keer Esc toch
    h("div", { class: "head" }, h("h1", { class: "grow" }, title)), content);
  el.locked = lock;
  document.body.append(el);
  el.showModal();
  return { el, close };
}

// Een venster met een formulier; de fout staat in het venster zelf.
export function codeDialog(title, content, label, submit) {
  const error = h("p", { class: "small error", role: "alert" }), ok = h("button", { type: "submit", class: "btn primary" }, label);
  const box = dialog(title, h("form", { class: "stack", autocomplete: "off", onsubmit: async (event) => {
    event.preventDefault();
    if (ok.disabled) return;
    ok.disabled = true; error.textContent = "";
    try { await submit(box); } catch (e) { error.textContent = e.message; }
    ok.disabled = false;
  } }, content, error, h("div", { class: "actions" }, button("Annuleren", () => box.close()), ok)));
}

export function menu(anchor, items) {
  document.querySelector(".menu")?.remove();
  const el = h("div", { class: "menu", role: "menu" }, items.filter(Boolean).map(([name, label, run, kind]) =>
    h("button", { type: "button", role: "menuitem", class: kind, onclick: () => { close(); run(); } }, icon(name), label)));
  const away = (e) => { if (e.type === "keydown" ? e.key === "Escape" : !el.contains(e.target)) close(); };
  const close = () => { el.remove(); for (const type of ["click", "keydown", "scroll"]) removeEventListener(type, away, true); };
  document.body.append(el);
  const rect = anchor.getBoundingClientRect();
  el.style.top = `${Math.max(8, Math.min(rect.bottom + 4, innerHeight - el.offsetHeight - 8))}px`;
  el.style.left = `${Math.max(8, Math.min(rect.right - el.offsetWidth, innerWidth - el.offsetWidth - 8))}px`;
  setTimeout(() => { if (el.isConnected) for (const type of ["click", "keydown", "scroll"]) addEventListener(type, away, true); });
  el.querySelector("button")?.focus();
}

export function themeSwitch() {
  const box = h("div", { class: "segment", role: "group", "aria-label": "Weergave" });
  const draw = () => box.replaceChildren(...[["auto", "Automatisch"], ["light", "Licht"], ["dark", "Donker"]].map(([value, label]) => {
    const on = document.documentElement.dataset.choice === value;
    return h("button", { type: "button", title: label, "aria-label": label, "aria-pressed": String(on), class: on ? "active" : "",
      onclick: () => { window.setTheme(value); draw(); } }, value === "auto" ? "Auto" : icon(value === "light" ? "sun" : "moon"));
  }));
  draw();
  return box;
}

export const brand = () => h("div", { class: "brand" }, h("img", { src: "logo.svg", alt: "" }), h("span", {}, "Shield"));
export const options = (select, list, current = "") => {
  select.replaceChildren(...list.map(([value, text]) => h("option", { value }, text)));
  select.value = list.some(([value]) => value === current) ? current : list[0]?.[0] ?? "";
};
export const field = (label, input, extra = "") => h("label", { class: `field ${extra}`.trim() }, label, input);
export const check = (label, input, extra = "") => h("label", { class: `check ${extra}`.trim() }, input, h("span", {}, label));
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const empty = (text) => h("div", { class: "row soft" }, text);
export const dot = (level, label) => h("span", { class: `dot ${level || ""}`, title: label, role: label ? "img" : null, "aria-label": label });

// Vraagt om bevestiging; geeft true of false.
export const ask = (title, text, label, danger = false) => new Promise((resolve) => {
  let answer = false;
  const box = dialog(title, h("div", { class: "stack" }, h("p", { class: "soft lines" }, text),
    h("div", { class: "actions" }, button("Annuleren", () => box.close()), button(label, () => { answer = true; box.close(); }, danger ? "danger" : "primary"))));
  box.el.addEventListener("close", () => resolve(answer));
});
// Uitleg achter een infoknop: de tekst staat pas op de pagina als je erop klikt.
export function explain(label, ...content) {
  const text = h("div", { class: "small soft note", hidden: true }, content);
  const knob = iconButton("info", `Uitleg: ${label}`, (e) => { e.preventDefault(); text.hidden = !text.hidden; knob.setAttribute("aria-expanded", String(!text.hidden)); }, { class: "icon info", "aria-expanded": "false" });
  return [knob, text];
}
export const head = (title, ...extra) => h("div", { class: "head" }, h("h1", { class: "grow" }, title), ...extra);
export const say = (node, text, kind = "") => { node.className = `small ${kind}`; node.textContent = text; };
