import { KIU_CONFIG, fetchKiuActivities } from "./integrations/kiu.js";

const state = {
  activeTab: "inicio",
  campus: "Todos",
  iniciativa: "Todas",
  search: "",
  informesAnio: "Todos",
  equipoSubtab: "equipo",
  savedIds: JSON.parse(localStorage.getItem("trasciende_saved_ids") || "[]"),
  anuncios: [],
  ecosistema: [],
  episodios: [],
  informes: [],
  equipoData: { equipo: [], aliados: [] },
  faq: [],
  player: {
    index: 0,
    playing: false,
    currentTime: 0,
    timer: null
  },
  urgentBanner: {
    items: [],
    index: 0,
    timer: null,
    dismissed: false
  }
};

function applyTheme(theme) {
  const normalized = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = normalized;
  try {
    localStorage.setItem("trasciende_theme", normalized);
  } catch (e) {}

  const toggle = document.getElementById("theme-toggle");
  if (toggle) {
    const isDark = normalized === "dark";
    toggle.setAttribute("aria-pressed", String(isDark));
    toggle.setAttribute("aria-label", isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro");
    const label = toggle.querySelector(".theme-toggle__label");
    if (label) {
      label.textContent = isDark ? "Claro" : "Oscuro";
    }
  }
}

function initTheme() {
  let initial = document.documentElement.dataset.theme;
  if (initial !== "dark" && initial !== "light") {
    try {
      initial = localStorage.getItem("trasciende_theme");
    } catch (e) {}
  }
  applyTheme(initial === "dark" ? "dark" : "light");
}

function updateUrgentBannerContent() {
  const items = state.urgentBanner.items;
  const item = items[state.urgentBanner.index];
  if (!item) return;

  const textEl = document.getElementById("urgent-banner-text");
  const actionEl = document.getElementById("urgent-banner-action");

  if (textEl) {
    const prefix = items.length > 1 ? `(${state.urgentBanner.index + 1}/${items.length}) ` : "";
    textEl.textContent = `${prefix}${item.titulo} · ${item.fecha}`;
  }
  if (actionEl) {
    actionEl.dataset.detailId = item.id;
    actionEl.textContent = "Ver aviso";
  }
}

function renderUrgentBanner() {
  const banner = document.getElementById("urgent-banner");
  if (!banner) return;

  clearInterval(state.urgentBanner.timer);
  state.urgentBanner.timer = null;
  state.urgentBanner.items = state.anuncios.filter((a) => Boolean(a.urgente));

  if (state.urgentBanner.dismissed || !state.urgentBanner.items.length) {
    banner.hidden = true;
    return;
  }

  state.urgentBanner.index = 0;
  updateUrgentBannerContent();
  banner.hidden = false;

  if (state.urgentBanner.items.length > 1) {
    state.urgentBanner.timer = setInterval(() => {
      if (banner.matches(":hover") || banner.contains(document.activeElement)) {
        return;
      }
      state.urgentBanner.index =
        (state.urgentBanner.index + 1) % state.urgentBanner.items.length;
      updateUrgentBannerContent();
    }, 6000);
  }
}

async function loadJSON(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`No se pudo cargar ${path}`);
  return res.json();
}

async function init() {
  initTheme();
  try {
    const [anuncios, ecosistema, episodios, informes, equipoData, faq, kiuExtras] =
      await Promise.all([
        loadJSON("./data/anuncios.json"),
        loadJSON("./data/ecosistema.json"),
        loadJSON("./data/episodios.json"),
        loadJSON("./data/informes.json"),
        loadJSON("./data/equipo.json"),
        loadJSON("./data/faq.json"),
        fetchKiuActivities()
      ]);

    state.anuncios = [...kiuExtras, ...anuncios];
    state.ecosistema = ecosistema;
    state.episodios = episodios;
    state.informes = informes;
    state.equipoData = equipoData;
    state.faq = faq;

    renderUrgentBanner();
    updateBadges();
    renderFeatured();
    renderAnuncios();
    renderEcosistema();
    renderInformes();
    renderEquipo();
    renderFaq();
    bindGlobalEvents();
  } catch (err) {
    console.error(err);
    document.querySelector(".main-shell").innerHTML = `
      <div class="card">
        <h2>Abre el proyecto desde un servidor local o Vercel</h2>
        <p class="card__desc">
          Los navegadores bloquean la lectura de archivos <code>data/*.json</code> si abres <code>index.html</code> con doble clic directo.
          Súbelo a GitHub/Vercel o usa la extensión <strong>Live Server</strong> en tu editor.
        </p>
      </div>
    `;
  }
}

function updateBadges() {
  const count = state.anuncios.length;
  document.getElementById("badge-desktop").textContent = count;
  document.getElementById("badge-mobile").textContent = count;
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("is-active", panel.id === `tab-${tabName}`);
  });
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.tab === tabName);
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function createAnuncioCard(item) {
  const isSaved = state.savedIds.includes(item.id);
  const campusText = item.campus.join(" · ");
  const kiuClass = item.kiuPoints ? "tag--kiu" : "tag--neutral";

  return `
    <article class="card">
      <div class="card__meta">
        <span class="tag">${item.iniciativa}</span>
        <span class="tag ${kiuClass}">${item.kiuLabel}</span>
      </div>
      <h3 class="card__title">${item.titulo}</h3>
      <p class="card__desc">${item.resumen}</p>
      <div class="card__meta">
        <span class="tag tag--neutral">${campusText}</span>
      </div>
      <div class="card__footer">
        <span class="card__date">${item.fecha}</span>
        <div class="card__actions">
          <button type="button" class="btn-sm ${isSaved ? "is-saved" : ""}" data-save-id="${item.id}">
            ${isSaved ? "Guardado" : "Guardar"}
          </button>
          <button type="button" class="btn-sm btn-sm--dark" data-detail-id="${item.id}">
            Ver más
          </button>
        </div>
      </div>
    </article>
  `;
}

function renderFeatured() {
  const container = document.getElementById("featured-list");
  const featured = state.anuncios.filter((a) => a.destacado).slice(0, 3);
  container.innerHTML = featured.map(createAnuncioCard).join("");
}

function renderAnuncios() {
  const container = document.getElementById("anuncios-list");
  const meta = document.getElementById("anuncios-count");
  const q = state.search.trim().toLowerCase();

  const filtered = state.anuncios.filter((item) => {
    const matchCampus = state.campus === "Todos" || item.campus.includes(state.campus);
    const matchIni =
      state.iniciativa === "Todas"
        ? true
        : state.iniciativa === "Guardados"
        ? state.savedIds.includes(item.id)
        : item.iniciativa === state.iniciativa;
    const matchSearch =
      !q ||
      item.titulo.toLowerCase().includes(q) ||
      item.resumen.toLowerCase().includes(q) ||
      item.iniciativa.toLowerCase().includes(q);
    return matchCampus && matchIni && matchSearch;
  });

  meta.textContent = `Mostrando ${filtered.length} de ${state.anuncios.length} avisos`;
  container.innerHTML = filtered.length
    ? filtered.map(createAnuncioCard).join("")
    : `<div class="card"><p class="card__desc">No hay anuncios que coincidan con esos filtros.</p></div>`;
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function renderEcosistema() {
  const container = document.getElementById("ecosistema-grid");
  container.innerHTML = state.ecosistema
    .map((item) => {
      const themeClass =
        item.tema === "dark"
          ? "eco-card--dark"
          : item.tema === "accent"
          ? "eco-card--accent"
          : item.tema === "player"
          ? "eco-card--player"
          : "";

      const extraBlock =
        item.id === "adn-trasciende"
          ? `<div id="adn-player" class="adn-player"></div>`
          : item.id === "kiu"
          ? `<div class="eco-card__foot">
               <span>Solo Programa Trasciende</span>
               <button type="button" class="btn-sm btn-sm--dark" data-open-kiu="true">Cómo funciona Kiu</button>
             </div>`
          : `<div class="eco-card__foot">
               <span>Acceso: ${item.acceso}</span>
             </div>`;

      return `
        <article class="eco-card ${themeClass} ${item.gridSpan}">
          <span class="eco-card__tag">${item.etiqueta}</span>
          <h2 class="eco-card__title">${item.nombre}</h2>
          <p class="eco-card__desc">${item.descripcion}</p>
          ${extraBlock}
        </article>
      `;
    })
    .join("");

  renderAdnPlayer();
}

function renderAdnPlayer() {
  const host = document.getElementById("adn-player");
  if (!host || !state.episodios.length) return;
  const ep = state.episodios[state.player.index];

  host.innerHTML = `
    <div class="adn-now">
      <div class="adn-now__meta">${ep.numero} · ${ep.invitado}</div>
      <div class="adn-now__title">${ep.titulo}</div>
      <p class="adn-now__desc">${ep.descripcion}</p>
    </div>
    <div class="adn-progress-wrap">
      <span id="adn-current">${formatTime(state.player.currentTime)}</span>
      <input type="range" id="adn-range" class="adn-range" min="0" max="${ep.duracionSegundos}" value="${state.player.currentTime}" aria-label="Progreso del episodio" />
      <span>${ep.duracion}</span>
    </div>
    <div class="adn-controls">
      <button type="button" class="adn-btn" data-adn="back">-15s</button>
      <button type="button" class="adn-btn adn-btn--play" data-adn="toggle">${state.player.playing ? "Pausar" : "Reproducir"}</button>
      <button type="button" class="adn-btn" data-adn="forward">+15s</button>
    </div>
    <div class="adn-episodes">
      ${state.episodios
        .map(
          (item, i) => `
          <button type="button" class="adn-ep-item ${i === state.player.index ? "is-active" : ""}" data-ep-index="${i}">
            <small>${item.numero} · ${item.duracion}</small>
            <strong>${item.titulo}</strong>
          </button>
        `
        )
        .join("")}
    </div>
  `;
}

function togglePlayback(forceState) {
  const ep = state.episodios[state.player.index];
  if (!ep) return;
  state.player.playing = typeof forceState === "boolean" ? forceState : !state.player.playing;

  clearInterval(state.player.timer);
  if (state.player.playing) {
    state.player.timer = setInterval(() => {
      state.player.currentTime += 1;
      if (state.player.currentTime >= ep.duracionSegundos) {
        state.player.currentTime = 0;
        togglePlayback(false);
      }
      const curEl = document.getElementById("adn-current");
      const rangeEl = document.getElementById("adn-range");
      if (curEl) curEl.textContent = formatTime(state.player.currentTime);
      if (rangeEl) rangeEl.value = state.player.currentTime;
    }, 1000);
  }
  renderAdnPlayer();
}

function renderInformes() {
  const container = document.getElementById("informes-list");
  const filtered = state.informes.filter(
    (inf) => state.informesAnio === "Todos" || inf.anio === state.informesAnio
  );

  container.innerHTML = filtered
    .map(
      (inf) => `
      <article class="card">
        <div class="card__meta">
          <span class="tag">${inf.periodo}</span>
          <span class="tag tag--neutral">${inf.campus}</span>
        </div>
        <h3 class="card__title">${inf.titulo}</h3>
        <p class="card__desc">${inf.resumen}</p>
        <div class="card__meta">
          ${inf.metricas.map((m) => `<span class="tag tag--kiu">${m}</span>`).join("")}
        </div>
        <div class="card__footer">
          <span class="card__date">Documento oficial</span>
          <div class="card__actions">
            <button type="button" class="btn-sm btn-sm--dark" data-informe-id="${inf.id}">Vista previa</button>
          </div>
        </div>
      </article>
    `
    )
    .join("");
}

function renderEquipo() {
  const container = document.getElementById("equipo-list");
  if (state.equipoSubtab === "equipo") {
    container.innerHTML = state.equipoData.equipo
      .map(
        (m) => `
        <article class="card">
          <div class="avatar">${m.iniciales}</div>
          <h3 class="card__title">${m.nombre}</h3>
          <span class="tag tag--neutral">${m.rol} · ${m.campus}</span>
          <p class="card__desc">${m.descripcion}</p>
        </article>
      `
      )
      .join("");
  } else {
    container.innerHTML = state.equipoData.aliados
      .map(
        (a) => `
        <article class="card">
          <span class="tag tag--kiu">${a.tipo}</span>
          <h3 class="card__title">${a.nombre}</h3>
          <p class="card__desc">${a.descripcion}</p>
        </article>
      `
      )
      .join("");
  }
}

function renderFaq() {
  const container = document.getElementById("faq-list");
  container.innerHTML = state.faq
    .map(
      (item, idx) => `
      <div class="faq-item ${idx === 0 ? "is-open" : ""}">
        <button type="button" class="faq-trigger" aria-expanded="${idx === 0}">
          <span>${item.pregunta}</span>
          <span aria-hidden="true">+</span>
        </button>
        <div class="faq-answer">${item.respuesta}</div>
      </div>
    `
    )
    .join("");
}

function openModal({ eyebrow, title, bodyHtml, footerHtml }) {
  document.getElementById("modal-eyebrow").textContent = eyebrow;
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = bodyHtml;
  document.getElementById("modal-footer").innerHTML = footerHtml;
  document.getElementById("modal-backdrop").hidden = false;
}

function closeModal() {
  document.getElementById("modal-backdrop").hidden = true;
}

function openKiuModal() {
  openModal({
    eyebrow: "Aplicación Oficial · Programa Trasciende",
    title: "¿Cómo funciona la App Kiu?",
    bodyHtml: `
      <p>${KIU_CONFIG.scopeNote}</p>
      <p><strong>Sistema de puntos:</strong> Al registrar tu asistencia a sesiones, talleres y vivencias del Programa Trasciende en Kiu, acumulas puntos que reconocen a los estudiantes más activos.</p>
      <p><strong>Importante:</strong> Las actividades de Catalyst, Grupo Estudiantil, Voces Trasciende, Equipos de Futbol y ADN Trasciende se difunden aquí mismo en la pestaña de Anuncios.</p>
    `,
    footerHtml: `<button type="button" class="btn btn--primary" id="modal-ok-btn">Entendido</button>`
  });
}

function showToast(msg) {
  const toast = document.getElementById("toast");
  toast.textContent = msg;
  toast.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    toast.hidden = true;
  }, 2600);
}

function bindGlobalEvents() {
  document.addEventListener("click", (e) => {
    const tabBtn = e.target.closest("[data-tab]");
    if (tabBtn) {
      switchTab(tabBtn.dataset.tab);
      return;
    }

    const goTab = e.target.closest("[data-go-tab]");
    if (goTab) {
      e.preventDefault();
      switchTab(goTab.dataset.goTab);
      return;
    }

    if (e.target.closest("#theme-toggle")) {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      applyTheme(next);
      return;
    }

    if (e.target.closest("#close-banner")) {
      state.urgentBanner.dismissed = true;
      clearInterval(state.urgentBanner.timer);
      state.urgentBanner.timer = null;
      document.getElementById("urgent-banner").hidden = true;
      return;
    }

    if (e.target.closest("#open-kiu-btn") || e.target.closest("[data-open-kiu]")) {
      openKiuModal();
      return;
    }

    if (e.target.closest("#modal-close") || e.target.closest("#modal-ok-btn") || e.target.id === "modal-backdrop") {
      closeModal();
      return;
    }

    const campusChip = e.target.closest("#campus-filters .chip");
    if (campusChip) {
      state.campus = campusChip.dataset.campus;
      document.querySelectorAll("#campus-filters .chip").forEach((c) => c.classList.toggle("is-active", c === campusChip));
      renderAnuncios();
      return;
    }

    const iniChip = e.target.closest("#iniciativa-filters .chip");
    if (iniChip) {
      state.iniciativa = iniChip.dataset.iniciativa;
      document.querySelectorAll("#iniciativa-filters .chip").forEach((c) => c.classList.toggle("is-active", c === iniChip));
      renderAnuncios();
      return;
    }

    const anioChip = e.target.closest("#informes-filters .chip");
    if (anioChip) {
      state.informesAnio = anioChip.dataset.anio;
      document.querySelectorAll("#informes-filters .chip").forEach((c) => c.classList.toggle("is-active", c === anioChip));
      renderInformes();
      return;
    }

    const segBtn = e.target.closest(".seg-btn");
    if (segBtn) {
      state.equipoSubtab = segBtn.dataset.subtab;
      document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("is-active", b === segBtn));
      renderEquipo();
      return;
    }

    const saveBtn = e.target.closest("[data-save-id]");
    if (saveBtn) {
      const id = saveBtn.dataset.saveId;
      if (state.savedIds.includes(id)) {
        state.savedIds = state.savedIds.filter((x) => x !== id);
        showToast("Aviso removido de Guardados");
      } else {
        state.savedIds.push(id);
        showToast("Aviso guardado");
      }
      localStorage.setItem("trasciende_saved_ids", JSON.stringify(state.savedIds));
      renderFeatured();
      renderAnuncios();
      return;
    }

    const detailBtn = e.target.closest("[data-detail-id]");
    if (detailBtn) {
      const item = state.anuncios.find((a) => a.id === detailBtn.dataset.detailId);
      if (!item) return;
      openModal({
        eyebrow: `${item.iniciativa} · ${item.campus.join(" / ")}`,
        title: item.titulo,
        bodyHtml: `
          <p><strong>Fecha:</strong> ${item.fecha}</p>
          <p><strong>Ubicación:</strong> ${item.ubicacion}</p>
          <p><strong>Kiu:</strong> ${item.kiuLabel}</p>
          <p>${item.detalle}</p>
        `,
        footerHtml: `
          <button type="button" class="btn btn--primary" id="modal-ok-btn">${item.ctaTexto}</button>
        `
      });
      return;
    }

    const infBtn = e.target.closest("[data-informe-id]");
    if (infBtn) {
      const inf = state.informes.find((i) => i.id === infBtn.dataset.informeId);
      if (!inf) return;
      openModal({
        eyebrow: `${inf.periodo} · ${inf.campus}`,
        title: inf.titulo,
        bodyHtml: `
          <p>${inf.resumen}</p>
          <ul>${inf.metricas.map((m) => `<li>${m}</li>`).join("")}</ul>
        `,
        footerHtml: `
          <button type="button" class="btn btn--primary" id="download-inf-btn">Descargar PDF</button>
          <button type="button" class="btn btn--secondary" id="modal-ok-btn">Cerrar</button>
        `
      });
      return;
    }

    if (e.target.closest("#download-inf-btn")) {
      closeModal();
      showToast("Descarga lista (agrega el enlace real en data/informes.json)");
      return;
    }

    const faqTrigger = e.target.closest(".faq-trigger");
    if (faqTrigger) {
      const item = faqTrigger.closest(".faq-item");
      const open = item.classList.toggle("is-open");
      faqTrigger.setAttribute("aria-expanded", open);
      return;
    }

    const adnAction = e.target.closest("[data-adn]");
    if (adnAction) {
      const ep = state.episodios[state.player.index];
      if (!ep) return;
      const act = adnAction.dataset.adn;
      if (act === "toggle") togglePlayback();
      if (act === "back") {
        state.player.currentTime = Math.max(0, state.player.currentTime - 15);
        renderAdnPlayer();
      }
      if (act === "forward") {
        state.player.currentTime = Math.min(ep.duracionSegundos, state.player.currentTime + 15);
        renderAdnPlayer();
      }
      return;
    }

    const epItem = e.target.closest("[data-ep-index]");
    if (epItem) {
      state.player.index = Number(epItem.dataset.epIndex);
      state.player.currentTime = 0;
      togglePlayback(true);
      return;
    }
  });

  document.getElementById("search-anuncios").addEventListener("input", (e) => {
    state.search = e.target.value;
    renderAnuncios();
  });

  document.addEventListener("input", (e) => {
    if (e.target.id === "adn-range") {
      state.player.currentTime = Number(e.target.value);
      const curEl = document.getElementById("adn-current");
      if (curEl) curEl.textContent = formatTime(state.player.currentTime);
    }
  });
}

init();
