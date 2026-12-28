// Vóór het tekenen, zodat er geen flits is. Zonder keuze: de instelling van het apparaat.
(function () {
  let choice = "auto";
  try { const saved = (localStorage.getItem("shield_thema") || "").replace(/"/g, ""); if (saved === "light" || saved === "dark") choice = saved; } catch (e) { /* geen opslag */ }
  const media = matchMedia("(prefers-color-scheme: dark)");
  const apply = () => {
    document.documentElement.dataset.theme = choice === "auto" ? (media.matches ? "dark" : "light") : choice;
    document.documentElement.dataset.choice = choice;
  };
  media.addEventListener("change", apply);
  window.setTheme = (value) => {
    choice = value;
    try { localStorage.setItem("shield_thema", value); } catch (e) { /* alleen voor deze keer */ }
    apply();
  };
  apply();
})();
