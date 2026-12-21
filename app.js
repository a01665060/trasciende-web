import { KIU_CONFIG, fetchKiuActivities } from "./integrations/kiu.js";
import {
  SHEETS_CONFIG,
  fetchSheetsAnuncios,
  fetchSheetsFaq,
  fetchSheetsMesaDirectiva
} from "./integrations/sheets.js";

const VALID_TABS = new Set(["inicio", "anuncios", "ecosistema", "informes", "equipo", "faq"]);
const THEMES = ["editorial", "trasciende", "contrast"];
const THEME_META = {
  editorial: {
    label: "Editorial",
    nextLabel: "Cambiar a modo Trasciende",
    color: "#faf7f2"
  },
  trasciende: {
    label: "Trasciende",
    nextLabel: "Cambiar a modo Alto Contraste",
    color: "#0c0919"
  },
  contrast: {
    label: "Alto Contraste",
    nextLabel: "Cambiar a modo Editorial",
    color: "#000000"
  }
};

function normalizeTheme(raw) {
  if (raw === "light") return "editorial";
  if (raw === "dark") return "trasciende";
  return THEMES.includes(raw) ? raw : "editorial";
}

let highlightTimer = null;
let lastModalTrigger = null;
let modalCloseTimer = null;
let backToTopHideTimer = null;
let deferredInstallPrompt = null;

const MONTH_NAMES_ES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre"
];

const WEEKDAYS_SHORT_ES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

const state = {
  activeTab: "inicio",
  anunciosView: "cards",
  calendarMonth: null,
  campus: "Todos",
  iniciativa: "Todas",
  generacion: "Todas",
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
  galeria: [],
  lightboxIndex: null,
  galleryVisibleCount: 1,
  discovery: {
    campus: "CCM",
    status: "nuevo",
    interest: "comunidad"
  },
  globalSearch: {
    results: [],
    selectedIndex: 0
  },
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
  const normalized = normalizeTheme(theme);
  document.documentElement.dataset.theme = normalized;
  try {
    localStorage.setItem("trasciende_theme", normalized);
  } catch (e) {}

  const meta = THEME_META[normalized];
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute("content", meta.color);
  }

  const toggle = document.getElementById("theme-toggle");
  if (toggle) {
    toggle.setAttribute("aria-label", meta.nextLabel);
    toggle.setAttribute("title", `Aspecto actual: ${meta.label} · Click para cambiar`);
    const label = toggle.querySelector(".theme-toggle__label");
    if (label) {
      label.textContent = meta.label;
    }
  }
}

function initTheme() {
  let initial = document.documentElement.dataset.theme;
  if (!initial || !THEMES.includes(normalizeTheme(initial))) {
    try {
      initial = localStorage.getItem("trasciende_theme");
    } catch (e) {}
  }
  applyTheme(normalizeTheme(initial));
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

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function getGeneracionesList(item) {
  if (Array.isArray(item.generacion) && item.generacion.length) {
    return item.generacion;
  }
  if (typeof item.generacion === "string" && item.generacion.trim()) {
    return [item.generacion.trim()];
  }
  return ["Todas"];
}

async function loadJSON(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`No se pudo cargar ${path}`);
  return res.json();
}

async function init() {
  initTheme();
  try {
    const [
      anuncios,
      ecosistema,
      episodios,
      informes,
      equipoData,
      faq,
      galeria,
      sheetsResult,
      sheetsFaqResult,
      sheetsMesaResult,
      kiuExtras
    ] = await Promise.all([
      loadJSON("./data/anuncios.json"),
      loadJSON("./data/ecosistema.json"),
      loadJSON("./data/episodios.json"),
      loadJSON("./data/informes.json"),
      loadJSON("./data/equipo.json"),
      loadJSON("./data/faq.json"),
      loadJSON("./data/galeria.json").catch(() => []),
      fetchSheetsAnuncios(),
      fetchSheetsFaq(),
      fetchSheetsMesaDirectiva(),
      fetchKiuActivities()
    ]);

    let baseAnuncios = anuncios;
    if (sheetsResult && sheetsResult.source === "sheets" && sheetsResult.items.length) {
      if (SHEETS_CONFIG.mode === "merge") {
        const merged = new Map(anuncios.map((item) => [item.id, item]));
        sheetsResult.items.forEach((item) => merged.set(item.id, item));
        baseAnuncios = Array.from(merged.values());
      } else {
        baseAnuncios = sheetsResult.items;
      }
    }

    const nextEquipoData = {
      ...equipoData,
      equipo: Array.isArray(equipoData.equipo)
        ? equipoData.equipo.map((card) => {
            if (
              sheetsMesaResult &&
              sheetsMesaResult.source === "sheets" &&
              sheetsMesaResult.items.length &&
              String(card.nombre || "").toLowerCase().includes("mesa directiva")
            ) {
              return { ...card, miembros: sheetsMesaResult.items };
            }
            return card;
          })
        : []
    };

    state.anuncios = [...kiuExtras, ...baseAnuncios];
    state.ecosistema = ecosistema;
    state.episodios = episodios;
    state.informes = informes;
    state.equipoData = nextEquipoData;
    state.faq =
      sheetsFaqResult && sheetsFaqResult.source === "sheets" && sheetsFaqResult.items.length
        ? sheetsFaqResult.items
        : faq;
    state.galeria = Array.isArray(galeria) ? galeria : [];

    syncSavedIds();
    initAnunciosView();
    renderUrgentBanner();
    renderNextEventCountdown();
    updateBadges();
    updateSavedChip();
    renderGeneracionFilters();
    renderInformesFilters();
    renderFeatured();
    renderDiscovery();
    renderGaleria();
    renderAnuncios();
    renderEcosistema();
    renderInformes();
    renderEquipo();
    renderFaq();
    bindGlobalEvents();
    initScrollHints();
    initModalSwipe();
    initBackToTop();
    initPwa();
    applyRouteFromLocation();
    window.addEventListener("popstate", applyRouteFromLocation);
    window.addEventListener("hashchange", applyRouteFromLocation);
    window.addEventListener("offline", () => {
      showToast("Sin conexión · mostrando contenido guardado");
    });
    window.addEventListener("online", () => {
      showToast("Conexión restablecida");
    });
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

function syncSavedIds() {
  const validIds = new Set(state.anuncios.map((a) => a.id));
  const cleaned = state.savedIds.filter((id) => validIds.has(id));
  if (cleaned.length !== state.savedIds.length) {
    state.savedIds = cleaned;
    try {
      localStorage.setItem("trasciende_saved_ids", JSON.stringify(cleaned));
    } catch (e) {}
  }
}

function updateSavedChip() {
  const chip = document.getElementById("saved-filter-chip");
  if (!chip) return;
  const count = state.savedIds.length;
  chip.textContent = count > 0 ? `Guardados (${count})` : "Guardados";
}

function updateBadges() {
  const count = state.anuncios.length;
  document.getElementById("badge-desktop").textContent = count;
  document.getElementById("badge-mobile").textContent = count;
}

function switchTab(tabName, { updateUrl = true, scroll = true } = {}) {
  const safeTab = VALID_TABS.has(tabName) ? tabName : "inicio";
  state.activeTab = safeTab;
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("is-active", panel.id === `tab-${safeTab}`);
  });
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    const isActive = btn.dataset.tab === safeTab;
    btn.classList.toggle("is-active", isActive);
    btn.setAttribute("aria-selected", String(isActive));
  });

  if (updateUrl) {
    const nextUrl = `${window.location.pathname}#${safeTab}`;
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextUrl) {
      history.pushState(null, "", nextUrl);
    }
  }

  if (scroll) {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  updateScrollHints();
}

function getEventMaterials(item) {
  const materials = [];
  const seen = new Set();
  const pushMaterial = (label, url, tipo) => {
    const cleanUrl = String(url || "").trim();
    if (!cleanUrl || seen.has(cleanUrl)) return;
    seen.add(cleanUrl);
    materials.push({
      label: label || (tipo === "imagen" ? "Ver flyer" : "Ver PDF"),
      url: cleanUrl,
      tipo: tipo || "pdf"
    });
  };

  if (item.pdfUrl) {
    pushMaterial(item.pdfLabel || "Ver PDF", item.pdfUrl, "pdf");
  }
  if (item.flyerUrl) {
    pushMaterial(item.flyerLabel || "Ver flyer", item.flyerUrl, "imagen");
  }
  if (Array.isArray(item.materiales)) {
    item.materiales.forEach((m) => {
      if (m && m.url) {
        pushMaterial(m.label, m.url, m.tipo);
      }
    });
  }
  return materials;
}

function parseCalendarStartDate(dateStr) {
  const match = String(dateStr || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const [, y, m, d] = match;
  return new Date(Number(y), Number(m) - 1, Number(d));
}

function renderNextEventCountdown() {
  const host = document.getElementById("next-event-countdown");
  if (!host) return;

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const upcoming = state.anuncios
    .map((item) => ({
      item,
      date: item.calendario && item.calendario.inicio ? parseCalendarStartDate(item.calendario.inicio) : null
    }))
    .filter((entry) => entry.date && entry.date >= today)
    .sort((a, b) => a.date - b.date);

  if (!upcoming.length) {
    host.hidden = true;
    host.innerHTML = "";
    return;
  }

  const next = upcoming[0];
  const daysLeft = Math.round((next.date - today) / 86400000);
  const countMain = daysLeft === 0 ? "Hoy" : String(daysLeft);
  const countUnit = daysLeft === 0 ? "¡Es hoy!" : daysLeft === 1 ? "día" : "días";
  const safeId = escapeHtml(next.item.id);

  host.innerHTML = `
    <div class="countdown-card__main">
      <div class="countdown-card__counter" aria-label="${escapeHtml(countMain)} ${escapeHtml(countUnit)} restantes">
        <strong>${escapeHtml(countMain)}</strong>
        <span>${escapeHtml(countUnit)}</span>
      </div>
      <div class="countdown-card__info">
        <span class="countdown-card__eyebrow">Próximo evento confirmado</span>
        <strong class="countdown-card__title">${escapeHtml(next.item.titulo)}</strong>
        <span class="countdown-card__meta">${escapeHtml(next.item.fecha)} · ${escapeHtml(next.item.ubicacion)}</span>
      </div>
    </div>
    <button type="button" class="btn btn--primary" data-detail-id="${safeId}">Ver detalles</button>
  `;
  host.hidden = false;
}

function getBookmarkIcon(isSaved) {
  return `<svg viewBox="0 0 24 24" width="14" height="14" fill="${isSaved ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>`;
}

function initAnunciosView() {
  let savedView = "cards";
  try {
    const stored = localStorage.getItem("trasciende_anuncios_view");
    if (stored === "timeline" || stored === "calendar" || stored === "cards") {
      savedView = stored;
    }
  } catch (e) {}

  state.anunciosView = savedView;
  document.querySelectorAll("[data-anuncios-view]").forEach((btn) => {
    const active = btn.dataset.anunciosView === savedView;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

function parseEventMonth(item) {
  if (item.calendario && item.calendario.inicio) {
    const exactStart = parseCalendarStartDate(item.calendario.inicio);
    if (exactStart) {
      let exactEnd = item.calendario.fin ? parseCalendarStartDate(item.calendario.fin) : null;
      if (exactEnd && item.calendario.todoElDia) {
        exactEnd = new Date(exactEnd.getFullYear(), exactEnd.getMonth(), exactEnd.getDate() - 1);
      }
      if (!exactEnd || exactEnd < exactStart) {
        exactEnd = exactStart;
      }
      return {
        year: exactStart.getFullYear(),
        month: exactStart.getMonth(),
        exactStart,
        exactEnd
      };
    }
  }

  const label = normalizeText(`${item.mesEtiqueta || ""} ${item.fecha || ""}`);
  const yearMatch = label.match(/\b(20\d{2})\b/);
  if (!yearMatch) return null;

  const monthIdx = MONTH_NAMES_ES.findIndex((name) => label.includes(name));
  if (monthIdx === -1) return null;

  return {
    year: Number(yearMatch[1]),
    month: monthIdx,
    exactStart: null,
    exactEnd: null
  };
}

function renderCalendarView(filtered) {
  const entries = filtered.map((item) => ({ item, info: parseEventMonth(item) }));
  const monthMap = new Map();

  entries.forEach(({ info }) => {
    if (!info) return;
    const key = `${info.year}-${info.month}`;
    if (!monthMap.has(key)) {
      monthMap.set(key, { year: info.year, month: info.month });
    }
  });

  const sortedMonths = Array.from(monthMap.values()).sort(
    (a, b) => a.year - b.year || a.month - b.month
  );

  if (!state.calendarMonth) {
    if (sortedMonths.length) {
      state.calendarMonth = { ...sortedMonths[0] };
    } else {
      const now = new Date();
      state.calendarMonth = { year: now.getFullYear(), month: now.getMonth() };
    }
  }

  const { year, month } = state.calendarMonth;
  const firstDayOfMonth = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startOffset = (firstDayOfMonth.getDay() + 6) % 7;
  const prevMonthDays = new Date(year, month, 0).getDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  const now = new Date();
  const todayYear = now.getFullYear();
  const todayMonth = now.getMonth();
  const todayDate = now.getDate();

  const confirmedThisMonth = [];
  const monthOnlyThisMonth = [];
  const undatedEvents = [];

  entries.forEach(({ item, info }) => {
    if (!info) {
      undatedEvents.push(item);
      return;
    }
    if (info.exactStart) {
      const monthStart = new Date(year, month, 1);
      const monthEnd = new Date(year, month, daysInMonth);
      if (info.exactStart <= monthEnd && info.exactEnd >= monthStart) {
        confirmedThisMonth.push({ item, info });
      }
    } else if (info.year === year && info.month === month) {
      monthOnlyThisMonth.push(item);
    }
  });

  const monthPillsHtml = sortedMonths.length
    ? `<div class="cal-month-pills" role="group" aria-label="Meses con eventos">
        ${sortedMonths
          .map((m) => {
            const active = m.year === year && m.month === month;
            const shortMonth = MONTH_NAMES_ES[m.month].slice(0, 3);
            return `<button type="button" class="cal-month-pill ${active ? "is-active" : ""}" data-cal-jump="${m.year}-${m.month}">${escapeHtml(shortMonth)} ${m.year}</button>`;
          })
          .join("")}
      </div>`
    : "";

  const cellsHtml = [];
  for (let i = 0; i < totalCells; i += 1) {
    const dayNum = i - startOffset + 1;
    if (dayNum < 1) {
      cellsHtml.push(
        `<div class="cal-day cal-day--outside"><span class="cal-day__num">${prevMonthDays + dayNum}</span></div>`
      );
      continue;
    }
    if (dayNum > daysInMonth) {
      cellsHtml.push(
        `<div class="cal-day cal-day--outside"><span class="cal-day__num">${dayNum - daysInMonth}</span></div>`
      );
      continue;
    }

    const cellDate = new Date(year, month, dayNum);
    const dayEvents = confirmedThisMonth.filter(
      ({ info }) => cellDate >= info.exactStart && cellDate <= info.exactEnd
    );
    const isToday = year === todayYear && month === todayMonth && dayNum === todayDate;
    const classes = [
      "cal-day",
      isToday ? "cal-day--today" : "",
      dayEvents.length ? "cal-day--has-event" : ""
    ]
      .filter(Boolean)
      .join(" ");

    const chipsHtml = dayEvents
      .map(
        ({ item }) =>
          `<button type="button" class="cal-event-chip" data-detail-id="${escapeHtml(item.id)}" title="${escapeHtml(item.titulo)}">${escapeHtml(item.titulo)}</button>`
      )
      .join("");

    cellsHtml.push(
      `<div class="${classes}">
        <span class="cal-day__num">${dayNum}</span>
        ${chipsHtml ? `<div class="cal-day__events">${chipsHtml}</div>` : ""}
      </div>`
    );
  }

  const renderSublist = (title, items) => {
    if (!items.length) return "";
    return `
      <div>
        <div class="cal-sublist__title">${escapeHtml(title)}</div>
        <div class="cal-sublist__items">
          ${items
            .map(
              (item) => `
            <button type="button" class="cal-sublist__item" data-detail-id="${escapeHtml(item.id)}">
              <div>
                <strong>${escapeHtml(item.titulo)}</strong>
                <div class="cal-sublist__meta">${escapeHtml(item.iniciativa)} · ${escapeHtml(item.ubicacion)}</div>
              </div>
              <span class="tag tag--kiu">${escapeHtml(item.fecha)}</span>
            </button>
          `
            )
            .join("")}
        </div>
      </div>
    `;
  };

  const sublistsContent = [
    renderSublist("Eventos confirmados este mes", confirmedThisMonth.map((e) => e.item)),
    renderSublist("Eventos de este mes (día por confirmar)", monthOnlyThisMonth),
    renderSublist("Próximamente (mes por confirmar)", undatedEvents)
  ]
    .filter(Boolean)
    .join("");

  return `
    <div class="cal-header">
      <div class="cal-title">${escapeHtml(MONTH_NAMES_ES[month])} ${year}</div>
      <div class="cal-nav">
        <button type="button" class="cal-nav-btn" data-cal-nav="prev" aria-label="Mes anterior">&larr; Anterior</button>
        <button type="button" class="cal-nav-btn" data-cal-nav="next" aria-label="Mes siguiente">Siguiente &rarr;</button>
      </div>
    </div>
    ${monthPillsHtml}
    <div class="cal-grid">
      ${WEEKDAYS_SHORT_ES.map((d) => `<div class="cal-weekday">${d}</div>`).join("")}
      ${cellsHtml.join("")}
    </div>
    ${
      sublistsContent
        ? `<div class="cal-sublists">${sublistsContent}</div>`
        : `<div class="cal-sublists"><p class="card__desc">No hay eventos registrados en este mes con los filtros actuales.</p></div>`
    }
  `;
}

function updateScrollHints() {
  document.querySelectorAll(".mobile-tabs, .chip-rail").forEach((el) => {
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 4) {
      el.classList.remove("can-scroll-left", "can-scroll-right");
      return;
    }
    el.classList.toggle("can-scroll-left", el.scrollLeft > 4);
    el.classList.toggle("can-scroll-right", el.scrollLeft < maxScroll - 4);
  });
}

function initScrollHints() {
  document.querySelectorAll(".mobile-tabs, .chip-rail").forEach((el) => {
    el.addEventListener("scroll", updateScrollHints, { passive: true });
  });
  window.addEventListener("resize", updateScrollHints, { passive: true });
  requestAnimationFrame(updateScrollHints);
}

function formatKiuTag(item) {
  const raw = String(item.kiuLabel || "").trim();
  const ini = String(item.iniciativa || "").trim();
  if (!raw || !ini) return raw;
  const escapedIni = ini.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const stripped = raw.replace(new RegExp(`^${escapedIni}\\s*[·\\-–:]\\s*`, "i"), "").trim();
  return stripped || raw;
}

function createAnuncioCard(item) {
  const isSaved = state.savedIds.includes(item.id);
  const campusText = item.campus.join(" · ");
  const kiuClass = item.kiuPoints ? "tag--kiu" : "tag--neutral";
  const kiuTagText = formatKiuTag(item);
  const specificGens = getGeneracionesList(item).filter((g) => g !== "Todas");
  const genTag = specificGens.length
    ? `<span class="tag tag--gen">Solo ${escapeHtml(specificGens.join(" / "))}</span>`
    : "";
  const materials = getEventMaterials(item);
  const docBadge = materials.length
    ? `<span class="tag tag--doc">${item.pdfUrl ? "PDF disponible" : "Flyer disponible"}</span>`
    : "";
  const pdfBtn = item.pdfUrl
    ? `<a class="btn-sm" href="${escapeHtml(item.pdfUrl)}" target="_blank" rel="noopener noreferrer">PDF</a>`
    : "";
  const coverUrl = String(item.imagen || item.flyerUrl || "").trim();
  const coverHtml = coverUrl
    ? `
      <div class="card__cover">
        <img
          src="${escapeHtml(coverUrl)}"
          alt="${escapeHtml(item.titulo)}"
          ${item.imagenPos ? `style="object-position: ${escapeHtml(item.imagenPos)};"` : ""}
          loading="lazy"
          decoding="async"
        />
      </div>
    `
    : "";
  const safeId = escapeHtml(item.id);

  return `
    <article class="card">
      ${coverHtml}
      <div class="card__meta">
        <span class="tag">${escapeHtml(item.iniciativa)}</span>
        <span class="tag ${kiuClass}">${escapeHtml(kiuTagText)}</span>
      </div>
      <h3 class="card__title">${escapeHtml(item.titulo)}</h3>
      <p class="card__desc">${escapeHtml(item.resumen)}</p>
      <div class="card__meta">
        <span class="tag tag--neutral">${escapeHtml(campusText)}</span>
        ${genTag}
        ${docBadge}
      </div>
      <div class="card__footer">
        <span class="card__date">${escapeHtml(item.fecha)}</span>
        <div class="card__actions">
          ${pdfBtn}
          <button type="button" class="btn-sm ${isSaved ? "is-saved" : ""}" data-save-id="${safeId}">
            ${getBookmarkIcon(isSaved)}
            <span>${isSaved ? "Guardado" : "Guardar"}</span>
          </button>
          <button type="button" class="btn-sm btn-sm--dark" data-detail-id="${safeId}">
            Ver más
          </button>
        </div>
      </div>
    </article>
  `;
}

function createTimelineItem(item) {
  const isSaved = state.savedIds.includes(item.id);
  const campusText = item.campus.join(" · ");
  const kiuClass = item.kiuPoints ? "tag--kiu" : "tag--neutral";
  const kiuTagText = formatKiuTag(item);
  const specificGens = getGeneracionesList(item).filter((g) => g !== "Todas");
  const genTag = specificGens.length
    ? `<span class="tag tag--gen">Solo ${escapeHtml(specificGens.join(" / "))}</span>`
    : "";
  const materials = getEventMaterials(item);
  const docBadge = materials.length
    ? `<span class="tag tag--doc">${item.pdfUrl ? "PDF disponible" : "Flyer disponible"}</span>`
    : "";
  const pdfBtn = item.pdfUrl
    ? `<a class="btn-sm" href="${escapeHtml(item.pdfUrl)}" target="_blank" rel="noopener noreferrer">PDF</a>`
    : "";
  const safeId = escapeHtml(item.id);
  const monthLabel = item.mesEtiqueta || item.fecha;

  return `
    <article class="timeline-item">
      <span class="timeline-item__marker" aria-hidden="true"></span>
      <div class="timeline-item__body">
        <div class="timeline-item__head">
          <span class="timeline-item__month">${escapeHtml(monthLabel)}</span>
          <div class="card__meta">
            <span class="tag">${escapeHtml(item.iniciativa)}</span>
            ${genTag}
            ${docBadge}
          </div>
        </div>
        <h3 class="card__title">${escapeHtml(item.titulo)}</h3>
        <p class="card__desc">${escapeHtml(item.resumen)}</p>
        <div class="card__meta">
          <span class="tag ${kiuClass}">${escapeHtml(kiuTagText)}</span>
          <span class="tag tag--neutral">${escapeHtml(campusText)}</span>
          <span class="tag tag--neutral">${escapeHtml(item.ubicacion)}</span>
        </div>
        <div class="card__footer">
          <span class="card__date">${escapeHtml(item.fecha)}</span>
          <div class="card__actions">
            ${pdfBtn}
            <button type="button" class="btn-sm ${isSaved ? "is-saved" : ""}" data-save-id="${safeId}">
              ${getBookmarkIcon(isSaved)}
              <span>${isSaved ? "Guardado" : "Guardar"}</span>
            </button>
            <button type="button" class="btn-sm btn-sm--dark" data-detail-id="${safeId}">
              Ver más
            </button>
          </div>
        </div>
      </div>
    </article>
  `;
}

function renderGeneracionFilters() {
  const group = document.getElementById("generacion-filter-group");
  const rail = document.getElementById("generacion-filters");
  if (!group || !rail) return;

  const gens = Array.from(
    new Set(
      state.anuncios
        .flatMap((item) => getGeneracionesList(item))
        .filter((g) => g && g !== "Todas")
    )
  ).sort((a, b) => a.localeCompare(b, "es"));

  if (!gens.length) {
    state.generacion = "Todas";
    group.hidden = true;
    rail.innerHTML = "";
    return;
  }

  group.hidden = false;
  if (state.generacion !== "Todas" && !gens.includes(state.generacion)) {
    state.generacion = "Todas";
  }

  const options = ["Todas", ...gens];
  rail.innerHTML = options
    .map(
      (gen) => `
      <button type="button" class="chip ${state.generacion === gen ? "is-active" : ""}" data-generacion="${escapeHtml(gen)}">
        ${escapeHtml(gen)}
      </button>
    `
    )
    .join("");
  updateScrollHints();
}

function renderInformesFilters() {
  const rail = document.getElementById("informes-filters");
  if (!rail) return;

  if (!state.informes.length) {
    state.informesAnio = "Todos";
    rail.hidden = true;
    rail.innerHTML = "";
    return;
  }

  const years = Array.from(
    new Set(state.informes.map((inf) => String(inf.anio || "").trim()).filter(Boolean))
  ).sort((a, b) => b.localeCompare(a));

  if (years.length < 2) {
    state.informesAnio = "Todos";
    rail.hidden = true;
    rail.innerHTML = "";
    return;
  }

  rail.hidden = false;

  if (state.informesAnio !== "Todos" && !years.includes(state.informesAnio)) {
    state.informesAnio = "Todos";
  }

  const options = ["Todos", ...years];
  rail.innerHTML = options
    .map(
      (anio) => `
      <button type="button" class="chip ${state.informesAnio === anio ? "is-active" : ""}" data-anio="${escapeHtml(anio)}">
        ${escapeHtml(anio)}
      </button>
    `
    )
    .join("");
  updateScrollHints();
}

function updateMobileFiltersButton() {
  const btn = document.getElementById("toggle-filters-btn");
  const label = document.getElementById("toggle-filters-label");
  if (!btn || !label) return;

  let activeCount = 0;
  if (state.campus !== "Todos") activeCount += 1;
  if (state.iniciativa !== "Todas") activeCount += 1;
  if (state.generacion !== "Todas") activeCount += 1;

  btn.classList.toggle("has-active", activeCount > 0);
  label.textContent = activeCount > 0 ? `Filtros (${activeCount})` : "Filtros";
}

function renderActiveFilters() {
  const bar = document.getElementById("active-filters-bar");
  if (!bar) return;

  const pills = [];
  if (state.campus !== "Todos") {
    pills.push({ kind: "campus", label: `Campus: ${state.campus}` });
  }
  if (state.iniciativa !== "Todas") {
    pills.push({ kind: "iniciativa", label: `Iniciativa: ${state.iniciativa}` });
  }
  if (state.generacion !== "Todas") {
    pills.push({ kind: "generacion", label: `Generación: ${state.generacion}` });
  }
  if (state.search.trim() !== "") {
    pills.push({ kind: "search", label: `Búsqueda: "${state.search.trim()}"` });
  }

  if (!pills.length) {
    bar.hidden = true;
    bar.innerHTML = "";
    return;
  }

  bar.hidden = false;
  bar.innerHTML =
    pills
      .map(
        (p) => `
      <button type="button" class="active-filter-pill" data-remove-filter="${escapeHtml(p.kind)}" aria-label="Quitar filtro ${escapeHtml(p.label)}">
        <span>${escapeHtml(p.label)}</span>
        <span aria-hidden="true">&times;</span>
      </button>
    `
      )
      .join("") +
    (pills.length > 1
      ? `<button type="button" class="clear-filters-btn" data-clear-filters="true">Limpiar todo</button>`
      : "");
}

function removeFilter(kind) {
  if (kind === "campus") {
    state.campus = "Todos";
    document.querySelectorAll("#campus-filters .chip").forEach((c) => {
      c.classList.toggle("is-active", c.dataset.campus === "Todos");
    });
  } else if (kind === "iniciativa") {
    state.iniciativa = "Todas";
    document.querySelectorAll("#iniciativa-filters .chip").forEach((c) => {
      c.classList.toggle("is-active", c.dataset.iniciativa === "Todas");
    });
  } else if (kind === "generacion") {
    state.generacion = "Todas";
    document.querySelectorAll("#generacion-filters .chip").forEach((c) => {
      c.classList.toggle("is-active", c.dataset.generacion === "Todas");
    });
  } else if (kind === "search") {
    state.search = "";
    const searchInput = document.getElementById("search-anuncios");
    if (searchInput) searchInput.value = "";
  }
  renderAnuncios();
}

function clearAnunciosFilters() {
  state.campus = "Todos";
  state.iniciativa = "Todas";
  state.generacion = "Todas";
  state.search = "";

  const searchInput = document.getElementById("search-anuncios");
  if (searchInput) {
    searchInput.value = "";
  }

  document.querySelectorAll("#campus-filters .chip").forEach((c) => {
    c.classList.toggle("is-active", c.dataset.campus === "Todos");
  });
  document.querySelectorAll("#iniciativa-filters .chip").forEach((c) => {
    c.classList.toggle("is-active", c.dataset.iniciativa === "Todas");
  });
  document.querySelectorAll("#generacion-filters .chip").forEach((c) => {
    c.classList.toggle("is-active", c.dataset.generacion === "Todas");
  });

  renderAnuncios();
}

function renderFeatured() {
  const container = document.getElementById("featured-list");
  const featured = state.anuncios.filter((a) => a.destacado).slice(0, 3);
  container.innerHTML = featured.map(createAnuncioCard).join("");
}

function getEcoById(id) {
  return state.ecosistema.find((item) => item.id === id) || null;
}

function buildDiscoveryRecommendations() {
  const { campus, status, interest } = state.discovery;
  const recs = [];
  const addRec = (id, why) => {
    if (recs.some((r) => r.eco && r.eco.id === id)) return;
    const eco = getEcoById(id);
    if (eco) recs.push({ eco, why });
  };

  if (interest === "comunidad") {
    if (campus === "CCM") {
      addRec("grupo-estudiantil", "Abierto a toda la comunidad en CCM, sin requisitos previos");
    }
    if (status === "miembro") {
      if (campus === "CCM") {
        addRec("kiu", "Consulta actividades del Programa en CCM y acumula puntos");
      }
      addRec("programa-trasciende", "Aprovecha encuentros regionales y experiencias de integración");
    } else {
      addRec("programa-trasciende", "Ingreso por invitación y postulación para actividades formativas");
      if (campus === "CCM") {
        addRec("adn-trasciende", "Programa de radio en CCM con historias reales de la comunidad");
      }
    }
  } else if (interest === "medios") {
    if (campus === "CCM") {
      addRec("adn-trasciende", "Programa de radio exclusivo en Campus CCM");
      addRec("voces-trasciende", "Embajadores oficiales que difunden y representan el ecosistema");
      addRec("grupo-estudiantil", "Organiza campañas, foros y eventos en Campus CCM");
    } else {
      addRec("voces-trasciende", "Embajadores oficiales que difunden y representan el ecosistema");
      addRec("programa-trasciende", "Base regional para postularte y participar en proyectos");
    }
  } else if (interest === "deporte") {
    addRec("equipos-futbol", "Abierto mediante registro por torneo interno");
    if (campus === "CCM") {
      addRec("grupo-estudiantil", "Ideal para sumarte a la porra y eventos comunitarios en CCM");
    }
    if (status === "miembro") {
      if (campus === "CCM") {
        addRec("kiu", "Sigue las fechas y actividades oficiales del Programa en CCM");
      } else {
        addRec("programa-trasciende", "Conecta con estudiantes de los 3 campus de la Región CDMX");
      }
    } else {
      addRec("programa-trasciende", "Conecta con estudiantes de los 3 campus de la Región CDMX");
    }
  } else if (interest === "academico") {
    if (status === "miembro") {
      if (campus === "CCM") {
        addRec("kiu", "Revisa conferencias, talleres y puntos del Programa en CCM");
      }
      addRec("programa-trasciende", "Intercambios, liderazgo y formación integral");
    } else {
      addRec("programa-trasciende", "Acceso por invitación y postulación para todas las carreras");
    }
    addRec("catalyst", "Solo por invitación · enfocado en carreras de Ingeniería");
  }

  return recs.slice(0, 3);
}

function renderDiscovery() {
  const container = document.getElementById("discovery-result");
  if (!container || !state.ecosistema.length) return;

  const { campus, status } = state.discovery;
  const recs = buildDiscoveryRecommendations();
  const statusNote =
    campus !== "CCM"
      ? `Nota: Grupo Estudiantil, ADN Trasciende y App Kiu operan exclusivamente en CCM; en ${campus} puedes seguir los eventos regionales del Programa.`
      : "Mostrando rutas recomendadas para Campus Ciudad de México (CCM).";

  container.innerHTML = `
    <div class="discovery-result__head">
      <div>
        <div class="discovery-result__title">Te recomendamos empezar por aquí</div>
        <small style="color: var(--text-muted);">${escapeHtml(statusNote)}</small>
      </div>
      <button type="button" class="btn-sm" data-discovery-campus="${escapeHtml(campus)}">
        Ver anuncios de ${escapeHtml(campus)} &rarr;
      </button>
    </div>
    <div class="discovery-grid">
      ${recs
        .map(
          ({ eco, why }) => `
        <article class="discovery-rec">
          <div class="discovery-rec__top">
            <span class="tag tag--neutral">${escapeHtml(eco.acceso)}</span>
          </div>
          <h3>${escapeHtml(eco.nombre)}</h3>
          <p>${escapeHtml(eco.etiqueta)}</p>
          <div class="discovery-rec__why">${escapeHtml(why)}</div>
          <div class="discovery-rec__actions">
            <button type="button" class="btn-sm btn-sm--dark" data-go-tab="ecosistema" data-eco-id="${escapeHtml(eco.id)}">
              Ver en Ecosistema &rarr;
            </button>
          </div>
        </article>
      `
        )
        .join("")}
    </div>
  `;
}

function getGalleryVisibleCount() {
  const track = document.getElementById("galeria-track");
  if (!track) return 1;
  const slide = track.querySelector(".gallery-slide");
  if (!slide) return 1;
  const slideWidth = slide.getBoundingClientRect().width;
  if (!slideWidth) return 1;
  const styles = window.getComputedStyle(track);
  const gap = parseFloat(styles.columnGap || styles.gap || "0") || 0;
  return Math.max(1, Math.min(state.galeria.length, Math.round((track.clientWidth + gap) / (slideWidth + gap))));
}

function renderGalleryDots() {
  const dotsEl = document.getElementById("galeria-dots");
  const total = state.galeria.length;
  if (!dotsEl || !total) return;

  const visibleCount = getGalleryVisibleCount();
  const maxStartIdx = Math.max(0, total - visibleCount);
  state.galleryVisibleCount = visibleCount;

  const dotCount = maxStartIdx + 1;
  dotsEl.innerHTML = Array.from({ length: dotCount }, (_, idx) => {
    const label =
      visibleCount > 1
        ? `Ver fotos ${idx + 1} a ${Math.min(total, idx + visibleCount)}`
        : `Ir a foto ${idx + 1}: ${state.galeria[idx]?.evento || ""}`;
    return `
      <button
        type="button"
        class="gallery-dot ${idx === 0 ? "is-active" : ""}"
        data-gallery-dot="${idx}"
        aria-label="${escapeHtml(label)}"
      ></button>
    `;
  }).join("");
}

function getActiveGalleryIndex() {
  const track = document.getElementById("galeria-track");
  if (!track) return 0;
  const slides = Array.from(track.querySelectorAll(".gallery-slide"));
  if (!slides.length) return 0;

  const visibleCount = getGalleryVisibleCount();
  const maxStartIdx = Math.max(0, slides.length - visibleCount);

  let closestIdx = 0;
  let minDiff = Infinity;
  const currentLeft = track.scrollLeft;
  for (let idx = 0; idx <= maxStartIdx; idx += 1) {
    const diff = Math.abs(slides[idx].offsetLeft - currentLeft);
    if (diff < minDiff) {
      minDiff = diff;
      closestIdx = idx;
    }
  }
  return closestIdx;
}

function updateGalleryIndicator() {
  const track = document.getElementById("galeria-track");
  const counter = document.getElementById("gallery-counter");
  const total = state.galeria.length;
  if (!track || !total) return;

  const visibleCount = getGalleryVisibleCount();
  if (visibleCount !== state.galleryVisibleCount) {
    renderGalleryDots();
  }

  const maxStartIdx = Math.max(0, total - visibleCount);
  const activeIdx = Math.min(maxStartIdx, getActiveGalleryIndex());
  const dots = document.querySelectorAll("#galeria-dots .gallery-dot");

  if (counter) {
    if (visibleCount > 1) {
      const endIdx = Math.min(total, activeIdx + visibleCount);
      counter.textContent = `${activeIdx + 1}–${endIdx} de ${total}`;
    } else {
      counter.textContent = `${activeIdx + 1} / ${total}`;
    }
  }

  dots.forEach((dot, idx) => {
    const isCurrent = idx === activeIdx;
    dot.classList.toggle("is-active", isCurrent);
    dot.setAttribute("aria-current", isCurrent ? "true" : "false");
  });
}

function scrollGalleryTo(index) {
  const track = document.getElementById("galeria-track");
  if (!track) return;
  const slides = Array.from(track.querySelectorAll(".gallery-slide"));
  if (!slides.length) return;
  const visibleCount = getGalleryVisibleCount();
  const maxStartIdx = Math.max(0, slides.length - visibleCount);
  const safeIdx = Math.max(0, Math.min(maxStartIdx, index));
  track.scrollTo({ left: slides[safeIdx].offsetLeft, behavior: "smooth" });
}

function scrollGalleryBy(delta) {
  const track = document.getElementById("galeria-track");
  if (!track || !state.galeria.length) return;
  const slides = Array.from(track.querySelectorAll(".gallery-slide"));
  if (!slides.length) return;
  const visibleCount = getGalleryVisibleCount();
  const maxStartIdx = Math.max(0, slides.length - visibleCount);
  const currentIdx = getActiveGalleryIndex();

  let nextIdx = currentIdx + delta;
  if (delta > 0 && currentIdx >= maxStartIdx) {
    nextIdx = 0;
  } else if (delta < 0 && currentIdx <= 0) {
    nextIdx = maxStartIdx;
  } else {
    nextIdx = Math.max(0, Math.min(maxStartIdx, nextIdx));
  }
  track.scrollTo({ left: slides[nextIdx].offsetLeft, behavior: "smooth" });
}

function renderGaleria() {
  const section = document.getElementById("galeria-section");
  const track = document.getElementById("galeria-track");
  const dotsEl = document.getElementById("galeria-dots");
  if (!section || !track || !dotsEl) return;

  if (!state.galeria.length) {
    section.hidden = true;
    track.innerHTML = "";
    dotsEl.innerHTML = "";
    return;
  }

  section.hidden = false;
  track.innerHTML = state.galeria
    .map(
      (item, idx) => `
      <button
        type="button"
        class="gallery-slide"
        data-gallery-index="${idx}"
        aria-label="Ampliar foto: ${escapeHtml(item.evento)}"
      >
        <div class="gallery-slide__media">
          <img
            src="${escapeHtml(item.imagen)}"
            alt="${escapeHtml(item.alt || item.evento)}"
            loading="lazy"
            decoding="async"
          />
        </div>
        <div class="gallery-slide__caption">
          <span class="gallery-slide__tag">Recuerdo</span>
          <strong>${escapeHtml(item.evento)}</strong>
        </div>
      </button>
    `
    )
    .join("");

  renderGalleryDots();

  if (!track.dataset.bound) {
    track.dataset.bound = "true";
    let ticking = false;
    track.addEventListener(
      "scroll",
      () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
          updateGalleryIndicator();
          ticking = false;
        });
      },
      { passive: true }
    );
    window.addEventListener("resize", updateGalleryIndicator, { passive: true });
  }

  updateGalleryIndicator();
}

function openGalleryModal(index) {
  const total = state.galeria.length;
  if (!total) return;
  const idx = ((index % total) + total) % total;
  const item = state.galeria[idx];

  openModal({
    eyebrow: `Galería de recuerdos · ${idx + 1} / ${total}`,
    title: item.evento,
    bodyHtml: `
      <figure class="lightbox-figure">
        <img
          src="${escapeHtml(item.imagen)}"
          alt="${escapeHtml(item.alt || item.evento)}"
        />
      </figure>
    `,
    footerHtml: `
      <button type="button" class="btn btn--secondary" data-lightbox-nav="prev">&larr; Anterior</button>
      <button type="button" class="btn btn--secondary" data-lightbox-nav="next">Siguiente &rarr;</button>
      <button type="button" class="btn btn--primary" id="modal-ok-btn">Cerrar</button>
    `
  });

  state.lightboxIndex = idx;
  const sheet = document.querySelector("#modal-backdrop .modal-sheet");
  if (sheet) {
    sheet.classList.add("modal-sheet--wide");
  }
}

function renderAnuncios() {
  const container = document.getElementById("anuncios-list");
  const meta = document.getElementById("anuncios-count");
  const q = normalizeText(state.search.trim());

  const filtered = state.anuncios.filter((item) => {
    const matchCampus = state.campus === "Todos" || item.campus.includes(state.campus);
    const matchIni =
      state.iniciativa === "Todas"
        ? true
        : state.iniciativa === "Guardados"
        ? state.savedIds.includes(item.id)
        : item.iniciativa === state.iniciativa;

    const itemGens = getGeneracionesList(item);
    const matchGen =
      state.generacion === "Todas" ||
      itemGens.includes("Todas") ||
      itemGens.includes(state.generacion);

    const searchableText = normalizeText(
      [
        item.titulo,
        item.resumen,
        item.detalle,
        item.iniciativa,
        item.categoria,
        item.ubicacion,
        item.fecha,
        item.kiuLabel,
        ...itemGens,
        ...item.campus
      ].join(" ")
    );
    const matchSearch = !q || searchableText.includes(q);
    return matchCampus && matchIni && matchGen && matchSearch;
  });

  const hasActiveFilters =
    state.campus !== "Todos" ||
    state.iniciativa !== "Todas" ||
    state.generacion !== "Todas" ||
    state.search.trim() !== "";

  updateMobileFiltersButton();
  renderActiveFilters();

  meta.innerHTML = `
    <span>Mostrando ${filtered.length} de ${state.anuncios.length} avisos</span>
    ${
      hasActiveFilters
        ? `<button type="button" class="clear-filters-btn" data-clear-filters="true">Limpiar filtros</button>`
        : ""
    }
  `;

  if (!filtered.length) {
    container.className = "cards-grid";
    container.innerHTML = `
      <div class="card">
        <p class="card__desc">No hay anuncios que coincidan con esos filtros.</p>
        ${
          hasActiveFilters
            ? `<div class="empty-state-actions">
                 <button type="button" class="btn-sm btn-sm--dark" data-clear-filters="true">Limpiar filtros</button>
               </div>`
            : ""
        }
      </div>
    `;
    return;
  }

  if (state.anunciosView === "calendar") {
    container.className = "calendar-shell";
    container.innerHTML = renderCalendarView(filtered);
    return;
  }

  container.className = state.anunciosView === "timeline" ? "timeline-list" : "cards-grid";
  const renderFn = state.anunciosView === "timeline" ? createTimelineItem : createAnuncioCard;
  container.innerHTML = filtered.map(renderFn).join("");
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

      const linksHtml = renderCardLinks(item.enlaces);

      const extraBlock =
        item.id === "adn-trasciende"
          ? `<div id="adn-player" class="adn-player"></div>${linksHtml ? `<div class="eco-card__foot">${linksHtml}</div>` : ""}`
          : item.id === "kiu"
          ? `<div class="eco-card__foot">
               <span>Solo Programa Trasciende CCM</span>
               <div class="eco-card__actions">
                 ${linksHtml}
                 <button type="button" class="btn-sm btn-sm--dark" data-open-kiu="true">Cómo funciona Kiu</button>
               </div>
             </div>`
          : `<div class="eco-card__foot">
               <span>Acceso: ${escapeHtml(item.acceso)}</span>
               ${linksHtml}
             </div>`;

      const mediaHtml = item.imagen
        ? `
          <div class="eco-card__media">
            <img
              src="${escapeHtml(item.imagen)}"
              alt="${escapeHtml(item.nombre)}"
              ${item.imagenPos ? `style="object-position: ${escapeHtml(item.imagenPos)};"` : ""}
              loading="lazy"
              decoding="async"
            />
          </div>
        `
        : "";

      const safeId = escapeHtml(item.id);

      return `
        <article id="eco-${safeId}" data-eco-card="${safeId}" class="eco-card ${themeClass} ${escapeHtml(item.gridSpan)}">
          ${mediaHtml}
          <span class="eco-card__tag">${escapeHtml(item.etiqueta)}</span>
          <h2 class="eco-card__title">${escapeHtml(item.nombre)}</h2>
          <p class="eco-card__desc">${escapeHtml(item.descripcion)}</p>
          ${extraBlock}
        </article>
      `;
    })
    .join("");

  renderAdnPlayer();
}

function focusEcosystemCard(ecoId) {
  switchTab("ecosistema", { updateUrl: true, scroll: false });
  const card = document.getElementById(`eco-${ecoId}`);
  if (!card) {
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }

  document.querySelectorAll(".eco-card.is-highlighted").forEach((el) => {
    el.classList.remove("is-highlighted");
  });
  clearTimeout(highlightTimer);

  card.scrollIntoView({ behavior: "smooth", block: "center" });
  card.classList.add("is-highlighted");
  highlightTimer = setTimeout(() => {
    card.classList.remove("is-highlighted");
  }, 2200);
}

function renderAdnPlayer() {
  const host = document.getElementById("adn-player");
  if (!host) return;

  if (!state.episodios.length) {
    host.innerHTML = `
      <div class="adn-coming-soon">
        <span class="adn-now__meta">Próximamente · Primera temporada</span>
        <div class="adn-now__title">Primera temporada en preparación</div>
        <p class="adn-now__desc">Muy pronto estrenaremos los primeros episodios con invitados ExaTec, líderes y estudiantes destacados del Programa Trasciende.</p>
      </div>
    `;
    return;
  }

  const ep = state.episodios[state.player.index];

  host.innerHTML = `
    <div class="adn-now">
      <div class="adn-now__meta">${escapeHtml(ep.numero)} · ${escapeHtml(ep.invitado)}</div>
      <div class="adn-now__title">${escapeHtml(ep.titulo)}</div>
      <p class="adn-now__desc">${escapeHtml(ep.descripcion)}</p>
    </div>
    <div class="adn-progress-wrap">
      <span id="adn-current">${formatTime(state.player.currentTime)}</span>
      <input type="range" id="adn-range" class="adn-range" min="0" max="${escapeHtml(ep.duracionSegundos)}" value="${escapeHtml(state.player.currentTime)}" aria-label="Progreso del episodio" />
      <span>${escapeHtml(ep.duracion)}</span>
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
            <small>${escapeHtml(item.numero)} · ${escapeHtml(item.duracion)}</small>
            <strong>${escapeHtml(item.titulo)}</strong>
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
  if (!state.informes.length) {
    container.classList.remove("cards-grid--single");
    container.innerHTML = `
      <article class="card">
        <div class="card__meta">
          <span class="tag tag--kiu">Próximamente</span>
        </div>
        <h3 class="card__title">Informes de actividades próximamente</h3>
        <p class="card__desc">
          Aún estamos preparando las memorias semestrales y resultados oficiales del ecosistema en la Región CDMX. Se publicarán aquí en cuanto estén disponibles.
        </p>
        <div class="card__footer">
          <span class="card__date">En preparación</span>
          <div class="card__actions">
            <button type="button" class="btn-sm btn-sm--dark" data-go-tab="anuncios">Ver anuncios próximos</button>
          </div>
        </div>
      </article>
    `;
    return;
  }

  const filtered = state.informes.filter(
    (inf) => state.informesAnio === "Todos" || inf.anio === state.informesAnio
  );
  const isSingle = filtered.length === 1;
  container.classList.toggle("cards-grid--single", isSingle);

  container.innerHTML = filtered
    .map(
      (inf) => {
        const coverHtml = inf.imagen
          ? `
            <div class="card__cover">
              <img
                src="${escapeHtml(inf.imagen)}"
                alt="${escapeHtml(inf.titulo)}"
                ${inf.imagenPos ? `style="object-position: ${escapeHtml(inf.imagenPos)};"` : ""}
                loading="lazy"
                decoding="async"
              />
            </div>
          `
          : "";
        return `
      <article class="card ${isSingle ? "card--featured-row" : ""}">
        ${coverHtml}
        <div class="card__content">
          <div class="card__meta">
            <span class="tag">${escapeHtml(inf.periodo)}</span>
            <span class="tag tag--neutral">${escapeHtml(inf.campus)}</span>
          </div>
          <h3 class="card__title">${escapeHtml(inf.titulo)}</h3>
          <p class="card__desc">${escapeHtml(inf.resumen)}</p>
          <div class="card__meta">
            ${inf.metricas.map((m) => `<span class="tag tag--kiu">${escapeHtml(m)}</span>`).join("")}
          </div>
          <div class="card__footer">
            <span class="card__date">${escapeHtml(inf.organizador || "Informe de actividades")}</span>
            <div class="card__actions">
              <button type="button" class="btn-sm btn-sm--dark" data-informe-id="${escapeHtml(inf.id)}">Ver informe</button>
            </div>
          </div>
        </div>
      </article>
    `;
      }
    )
    .join("");
}

function renderCardLinks(enlaces) {
  if (!Array.isArray(enlaces) || !enlaces.length) return "";
  return `
    <div class="card__links">
      ${enlaces
        .map((link) => {
          const url = String(link.url || "");
          const isExternal = /^https?:\/\//i.test(url);
          const attrs = isExternal ? ` target="_blank" rel="noopener noreferrer"` : "";
          return `<a class="card-link" href="${escapeHtml(url)}"${attrs}>${escapeHtml(link.label)}</a>`;
        })
        .join("")}
    </div>
  `;
}

function renderEquipo() {
  const container = document.getElementById("equipo-list");
  if (state.equipoSubtab === "equipo") {
    container.innerHTML = state.equipoData.equipo
      .map((m) => {
        const rosterHtml =
          Array.isArray(m.miembros) && m.miembros.length
            ? `<ul class="team-roster">
                ${m.miembros
                  .map(
                    (person) => `
                  <li>
                    <span class="team-roster__role">${escapeHtml(person.cargo)}</span>
                    <span class="team-roster__name">${escapeHtml(person.nombre)}</span>
                  </li>
                `
                  )
                  .join("")}
              </ul>`
            : "";

        return `
          <article class="card">
            <div class="avatar">${escapeHtml(m.iniciales)}</div>
            <h3 class="card__title">${escapeHtml(m.nombre)}</h3>
            <span class="tag tag--neutral">${escapeHtml(m.rol)} · ${escapeHtml(m.campus)}</span>
            <p class="card__desc">${escapeHtml(m.descripcion)}</p>
            ${rosterHtml}
            ${renderCardLinks(m.enlaces)}
          </article>
        `;
      })
      .join("");
  } else {
    container.innerHTML = state.equipoData.aliados
      .map(
        (a) => `
        <article class="card">
          <span class="tag tag--kiu">${escapeHtml(a.tipo)}</span>
          <h3 class="card__title">${escapeHtml(a.nombre)}</h3>
          <p class="card__desc">${escapeHtml(a.descripcion)}</p>
          ${renderCardLinks(a.enlaces)}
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
      <div class="faq-item ${idx === 0 ? "is-open" : ""}" data-faq-index="${idx}">
        <button type="button" class="faq-trigger" aria-expanded="${idx === 0}">
          <span>${escapeHtml(item.pregunta)}</span>
          <span class="faq-plus" aria-hidden="true">+</span>
        </button>
        <div class="faq-answer-wrap">
          <div class="faq-answer">
            <div class="faq-answer__inner">${escapeHtml(item.respuesta)}</div>
          </div>
        </div>
      </div>
    `
    )
    .join("");
}

function buildGlobalSearchResults(query) {
  const q = normalizeText(query.trim());
  const results = [];

  if (!q) {
    state.anuncios.slice(0, 3).forEach((a) => {
      results.push({
        group: "Eventos recientes",
        badge: "Evento",
        title: a.titulo,
        subtitle: `${a.fecha} · ${a.campus.join(" / ")}`,
        action: () => {
          switchTab("anuncios", { scroll: false });
          openAnuncioModal(a);
        }
      });
    });
    state.ecosistema.slice(0, 3).forEach((eco) => {
      results.push({
        group: "Iniciativas del ecosistema",
        badge: "Ecosistema",
        title: eco.nombre,
        subtitle: eco.etiqueta,
        action: () => focusEcosystemCard(eco.id)
      });
    });
    return results;
  }

  state.anuncios.forEach((a) => {
    const hay = normalizeText([a.titulo, a.iniciativa, a.resumen, a.detalle, a.fecha, a.ubicacion, a.campus.join(" ")].join(" "));
    if (hay.includes(q)) {
      results.push({
        group: "Anuncios y eventos",
        badge: "Evento",
        title: a.titulo,
        subtitle: `${a.fecha} · ${a.campus.join(" / ")}`,
        action: () => {
          switchTab("anuncios", { scroll: false });
          openAnuncioModal(a);
        }
      });
    }
  });

  state.ecosistema.forEach((eco) => {
    const hay = normalizeText([eco.nombre, eco.etiqueta, eco.acceso, eco.descripcion].join(" "));
    if (hay.includes(q)) {
      results.push({
        group: "Iniciativas del ecosistema",
        badge: "Ecosistema",
        title: eco.nombre,
        subtitle: eco.etiqueta,
        action: () => focusEcosystemCard(eco.id)
      });
    }
  });

  state.faq.forEach((item, idx) => {
    const hay = normalizeText([item.pregunta, item.respuesta].join(" "));
    if (hay.includes(q)) {
      results.push({
        group: "Preguntas frecuentes",
        badge: "FAQ",
        title: item.pregunta,
        subtitle: item.respuesta.slice(0, 90),
        action: () => {
          switchTab("faq", { scroll: false });
          requestAnimationFrame(() => {
            const el = document.querySelector(`[data-faq-index="${idx}"]`);
            if (el) {
              el.classList.add("is-open");
              const trig = el.querySelector(".faq-trigger");
              if (trig) trig.setAttribute("aria-expanded", "true");
              el.scrollIntoView({ behavior: "smooth", block: "center" });
            }
          });
        }
      });
    }
  });

  (state.equipoData.equipo || []).forEach((m) => {
    const roster = Array.isArray(m.miembros)
      ? m.miembros.map((p) => `${p.cargo} ${p.nombre}`).join(" ")
      : "";
    const hay = normalizeText([m.nombre, m.rol, m.campus, m.descripcion, roster].join(" "));
    if (hay.includes(q)) {
      results.push({
        group: "Equipo y aliados",
        badge: "Equipo",
        title: m.nombre,
        subtitle: `${m.rol} · ${m.campus}`,
        action: () => {
          state.equipoSubtab = "equipo";
          document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("is-active", b.dataset.subtab === "equipo"));
          renderEquipo();
          switchTab("equipo");
        }
      });
    }
  });

  (state.equipoData.aliados || []).forEach((al) => {
    const hay = normalizeText([al.nombre, al.tipo, al.descripcion].join(" "));
    if (hay.includes(q)) {
      results.push({
        group: "Equipo y aliados",
        badge: "Aliado",
        title: al.nombre,
        subtitle: al.tipo || "Aliado estratégico",
        action: () => {
          state.equipoSubtab = "aliados";
          document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("is-active", b.dataset.subtab === "aliados"));
          renderEquipo();
          switchTab("equipo");
        }
      });
    }
  });

  state.informes.forEach((inf) => {
    const ponentesText = Array.isArray(inf.ponentes)
      ? inf.ponentes.map((p) => `${p.nombre} ${p.area || ""} ${p.semblanza || ""}`).join(" ")
      : "";
    const hay = normalizeText(
      [inf.titulo, inf.periodo, inf.campus, inf.organizador, inf.resumen, ...(inf.metricas || []), ponentesText].join(" ")
    );
    if (hay.includes(q)) {
      results.push({
        group: "Informes de actividades",
        badge: "Informe",
        title: inf.titulo,
        subtitle: `${inf.periodo} · ${inf.campus}`,
        action: () => {
          switchTab("informes");
        }
      });
    }
  });

  state.galeria.forEach((g, idx) => {
    const hay = normalizeText([g.evento, g.alt].join(" "));
    if (hay.includes(q)) {
      results.push({
        group: "Galería de recuerdos",
        badge: "Foto",
        title: g.evento,
        subtitle: "Abrir en visor de recuerdos",
        action: () => {
          switchTab("inicio", { scroll: false });
          openGalleryModal(idx);
        }
      });
    }
  });

  return results.slice(0, 18);
}

function renderGlobalSearchResults(query = "") {
  const box = document.getElementById("global-search-results");
  if (!box) return;

  const results = buildGlobalSearchResults(query);
  state.globalSearch.results = results;
  state.globalSearch.selectedIndex = 0;

  if (!results.length) {
    box.innerHTML = `<div class="search-empty">Sin coincidencias para "${escapeHtml(query.trim())}". Prueba con otra palabra (ej. Praga, Futbol, Kiu, CCM).</div>`;
    return;
  }

  let lastGroup = "";
  box.innerHTML = results
    .map((res, idx) => {
      const groupHtml =
        res.group !== lastGroup
          ? `<div class="search-group-label">${escapeHtml(res.group)}</div>`
          : "";
      lastGroup = res.group;
      return `
        ${groupHtml}
        <button
          type="button"
          class="search-result-item ${idx === 0 ? "is-selected" : ""}"
          data-search-result-idx="${idx}"
          role="option"
          aria-selected="${idx === 0}"
        >
          <span class="search-result-item__text">
            <strong>${escapeHtml(res.title)}</strong>
            <small>${escapeHtml(res.subtitle)}</small>
          </span>
          <span class="search-result-item__badge">${escapeHtml(res.badge)}</span>
        </button>
      `;
    })
    .join("");
}

function updateGlobalSearchSelection(nextIdx) {
  const results = state.globalSearch.results;
  if (!results.length) return;
  const clamped = ((nextIdx % results.length) + results.length) % results.length;
  state.globalSearch.selectedIndex = clamped;
  document.querySelectorAll("[data-search-result-idx]").forEach((btn, idx) => {
    const active = idx === clamped;
    btn.classList.toggle("is-selected", active);
    btn.setAttribute("aria-selected", String(active));
    if (active) {
      btn.scrollIntoView({ block: "nearest" });
    }
  });
}

function openGlobalSearch() {
  const backdrop = document.getElementById("search-backdrop");
  const input = document.getElementById("global-search-input");
  if (!backdrop || !input) return;

  backdrop.hidden = false;
  document.body.classList.add("modal-open");
  input.value = "";
  renderGlobalSearchResults("");
  requestAnimationFrame(() => input.focus());
}

function closeGlobalSearch() {
  const backdrop = document.getElementById("search-backdrop");
  if (!backdrop || backdrop.hidden) return;
  backdrop.hidden = true;
  const modalBackdrop = document.getElementById("modal-backdrop");
  if (!modalBackdrop || modalBackdrop.hidden) {
    document.body.classList.remove("modal-open");
  }
}

function executeGlobalSearchResult(index) {
  const res = state.globalSearch.results[index];
  if (!res) return;
  closeGlobalSearch();
  res.action();
}

function formatCalendarDate(str, allDay) {
  const clean = String(str || "").trim();
  if (allDay) {
    return clean.slice(0, 10).replace(/-/g, "");
  }
  const [datePart, timePart = "09:00"] = clean.split("T");
  const dateDigits = datePart.replace(/-/g, "");
  const timeDigits = timePart.replace(/:/g, "").slice(0, 4).padEnd(4, "0");
  return `${dateDigits}T${timeDigits}00`;
}

function buildGoogleCalendarUrl(item) {
  const cal = item.calendario;
  const allDay = Boolean(cal.todoElDia);
  const start = formatCalendarDate(cal.inicio, allDay);
  const end = formatCalendarDate(cal.fin || cal.inicio, allDay);

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: item.titulo,
    dates: `${start}/${end}`,
    details: `${item.detalle}\n\nMás info: ${buildEventShareUrl(item.id)}`,
    location: item.ubicacion || ""
  });

  if (!allDay) {
    params.set("ctz", "America/Mexico_City");
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function buildEventShareUrl(itemId) {
  return `${window.location.origin}${window.location.pathname}?evento=${encodeURIComponent(itemId)}#anuncios`;
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  ta.remove();
}

async function shareEvent(item, triggerBtn) {
  const url = buildEventShareUrl(item.id);
  if (navigator.share) {
    try {
      await navigator.share({
        title: item.titulo,
        text: item.resumen,
        url
      });
      return;
    } catch (err) {
      if (err && err.name === "AbortError") {
        return;
      }
    }
  }

  try {
    await copyTextToClipboard(url);
    showToast("Enlace copiado para compartir");
    if (triggerBtn && triggerBtn.isConnected) {
      clearTimeout(triggerBtn._copyTimer);
      triggerBtn.classList.add("is-copied");
      triggerBtn.textContent = "✓ Enlace copiado";
      triggerBtn._copyTimer = setTimeout(() => {
        if (triggerBtn.isConnected) {
          triggerBtn.classList.remove("is-copied");
          triggerBtn.textContent = "Compartir enlace";
        }
      }, 2000);
    }
  } catch (err) {
    showToast("No se pudo copiar el enlace");
  }
}

function openAnuncioModal(item, { updateUrl = true } = {}) {
  const gens = getGeneracionesList(item).filter((g) => g !== "Todas");
  const genDisplay = gens.length ? `Solo ${gens.join(" / ")}` : "Todas las generaciones";
  const hasCalendar = Boolean(item.calendario && item.calendario.inicio);
  const safeId = escapeHtml(item.id);
  const materials = getEventMaterials(item);
  const flyerItem = materials.find((m) => m.tipo === "imagen");
  const flyerPreview = flyerItem
    ? `
      <a class="modal-flyer" href="${escapeHtml(flyerItem.url)}" target="_blank" rel="noopener noreferrer">
        <img src="${escapeHtml(flyerItem.url)}" alt="Flyer de ${escapeHtml(item.titulo)}" loading="lazy" />
      </a>
    `
    : "";

  const pdfItem = materials.find((m) => m.tipo === "pdf");
  const pdfPreviewBox = pdfItem
    ? `
      <div id="modal-pdf-box" class="modal-pdf-box" hidden>
        <div class="modal-pdf-bar">
          <span>${escapeHtml(pdfItem.label)}</span>
          <div class="modal-pdf-actions">
            <a href="${escapeHtml(pdfItem.url)}" target="_blank" rel="noopener noreferrer">Abrir aparte</a>
            <a href="${escapeHtml(pdfItem.url)}" download>Descargar</a>
          </div>
        </div>
        <iframe id="modal-pdf-frame" class="modal-pdf-frame" title="${escapeHtml(pdfItem.label)}"></iframe>
      </div>
    `
    : "";

  const primaryCta =
    item.ctaUrl === "#kiu" && KIU_CONFIG.webAppUrl
      ? `<a class="btn btn--primary" href="${escapeHtml(KIU_CONFIG.webAppUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.ctaTexto)}</a>`
      : `<button type="button" class="btn btn--primary" id="modal-ok-btn">${escapeHtml(item.ctaTexto)}</button>`;

  const pdfPreviewBtn = pdfItem
    ? `<button type="button" class="btn btn--secondary" data-preview-pdf="${escapeHtml(pdfItem.url)}" aria-expanded="false">Vista previa PDF</button>`
    : "";

  const materialButtons = materials
    .map(
      (mat) =>
        `<a class="btn btn--secondary" href="${escapeHtml(mat.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(mat.label)}</a>`
    )
    .join("");

  const calendarButtons = hasCalendar
    ? `<a class="btn btn--secondary" href="${escapeHtml(buildGoogleCalendarUrl(item))}" target="_blank" rel="noopener noreferrer">Google Calendar</a>`
    : "";

  openModal({
    eyebrow: `${item.iniciativa} · ${item.campus.join(" / ")}`,
    title: item.titulo,
    bodyHtml: `
      ${flyerPreview}
      <p><strong>Fecha:</strong> ${escapeHtml(item.fecha)}</p>
      <p><strong>Generación:</strong> ${escapeHtml(genDisplay)}</p>
      <p><strong>Ubicación:</strong> ${escapeHtml(item.ubicacion)}</p>
      <p><strong>Kiu:</strong> ${escapeHtml(item.kiuLabel)}</p>
      <p>${escapeHtml(item.detalle)}</p>
      ${pdfPreviewBox}
    `,
    footerHtml: `
      ${primaryCta}
      ${pdfPreviewBtn}
      ${materialButtons}
      <button type="button" class="btn btn--secondary" data-share-id="${safeId}">Compartir enlace</button>
      ${calendarButtons}
    `
  });

  if (updateUrl) {
    const nextUrl = `${window.location.pathname}?evento=${encodeURIComponent(item.id)}#anuncios`;
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextUrl) {
      history.pushState(null, "", nextUrl);
    }
  }
}

function openModal({ eyebrow, title, bodyHtml, footerHtml }) {
  const backdrop = document.getElementById("modal-backdrop");
  const sheet = backdrop.querySelector(".modal-sheet");
  clearTimeout(modalCloseTimer);
  state.lightboxIndex = null;

  if (backdrop.hidden && document.activeElement instanceof HTMLElement) {
    lastModalTrigger = document.activeElement;
  }
  if (sheet) {
    sheet.classList.remove("is-dragging", "modal-sheet--wide");
    sheet.style.transform = "";
  }
  backdrop.style.opacity = "";
  document.getElementById("modal-eyebrow").textContent = eyebrow;
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = bodyHtml;
  document.getElementById("modal-footer").innerHTML = footerHtml;
  backdrop.hidden = false;
  document.body.classList.add("modal-open");
  requestAnimationFrame(() => {
    backdrop.classList.add("is-open");
  });
  const closeBtn = document.getElementById("modal-close");
  if (closeBtn) {
    closeBtn.focus({ preventScroll: true });
  }
}

function closeModal({ updateUrl = true } = {}) {
  const backdrop = document.getElementById("modal-backdrop");
  const sheet = backdrop.querySelector(".modal-sheet");
  const wasOpen = !backdrop.hidden;

  clearTimeout(modalCloseTimer);
  state.lightboxIndex = null;
  backdrop.classList.remove("is-open");
  backdrop.style.opacity = "";
  if (sheet) {
    sheet.classList.remove("is-dragging", "modal-sheet--wide");
    sheet.style.transform = "";
  }
  const pdfFrame = document.getElementById("modal-pdf-frame");
  if (pdfFrame) {
    pdfFrame.removeAttribute("src");
  }
  document.body.classList.remove("modal-open");

  if (updateUrl && new URLSearchParams(window.location.search).has("evento")) {
    history.replaceState(null, "", `${window.location.pathname}#${state.activeTab}`);
  }

  const reduceMotion =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduceMotion || !wasOpen) {
    backdrop.hidden = true;
  } else {
    modalCloseTimer = setTimeout(() => {
      backdrop.hidden = true;
    }, 220);
  }

  if (wasOpen && lastModalTrigger && lastModalTrigger.isConnected) {
    lastModalTrigger.focus({ preventScroll: true });
  }
  lastModalTrigger = null;
}

function initModalSwipe() {
  const backdrop = document.getElementById("modal-backdrop");
  const sheet = backdrop ? backdrop.querySelector(".modal-sheet") : null;
  if (!backdrop || !sheet) return;

  let startY = 0;
  let currentY = 0;
  let startTime = 0;
  let dragging = false;

  sheet.addEventListener(
    "touchstart",
    (e) => {
      if (window.innerWidth >= 900 || sheet.scrollTop > 0 || e.touches.length !== 1) return;
      startY = e.touches[0].clientY;
      currentY = startY;
      startTime = Date.now();
      dragging = true;
    },
    { passive: true }
  );

  sheet.addEventListener(
    "touchmove",
    (e) => {
      if (!dragging) return;
      const dy = e.touches[0].clientY - startY;
      if (dy <= 0) {
        sheet.classList.remove("is-dragging");
        sheet.style.transform = "";
        backdrop.style.opacity = "";
        return;
      }
      currentY = e.touches[0].clientY;
      sheet.classList.add("is-dragging");
      sheet.style.transform = `translateY(${dy}px)`;
      backdrop.style.opacity = String(Math.max(0.25, 1 - dy / 360));
    },
    { passive: true }
  );

  const finishSwipe = () => {
    if (!dragging) return;
    dragging = false;
    const dy = currentY - startY;
    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = dy / elapsed;
    sheet.classList.remove("is-dragging");

    if (dy > 90 || (dy > 40 && velocity > 0.45)) {
      closeModal();
    } else {
      sheet.style.transform = "";
      backdrop.style.opacity = "";
    }
  };

  sheet.addEventListener("touchend", finishSwipe, { passive: true });
  sheet.addEventListener("touchcancel", finishSwipe, { passive: true });
}

function initBackToTop() {
  const btn = document.getElementById("back-to-top");
  if (!btn) return;

  const updateVisibility = () => {
    const show = window.scrollY > 360;
    clearTimeout(backToTopHideTimer);
    if (show) {
      btn.hidden = false;
      requestAnimationFrame(() => btn.classList.add("is-visible"));
    } else {
      btn.classList.remove("is-visible");
      backToTopHideTimer = setTimeout(() => {
        if (!btn.classList.contains("is-visible")) {
          btn.hidden = true;
        }
      }, 200);
    }
  };

  window.addEventListener("scroll", updateVisibility, { passive: true });
  btn.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  updateVisibility();
}

function initPwa() {
  const installBtn = document.getElementById("install-app-btn");
  const isStandalone =
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
    window.navigator.standalone === true;

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch((err) => {
        console.warn("[PWA] No se pudo registrar service worker:", err);
      });
    });
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (installBtn && !isStandalone) {
      installBtn.hidden = false;
    }
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    if (installBtn) {
      installBtn.hidden = true;
    }
    showToast("Portal instalado en tu dispositivo");
  });

  if (installBtn) {
    installBtn.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      try {
        await deferredInstallPrompt.userChoice;
      } catch (err) {}
      deferredInstallPrompt = null;
      installBtn.hidden = true;
    });
  }
}

function applyRouteFromLocation() {
  const params = new URLSearchParams(window.location.search);
  const eventId = params.get("evento");
  const hashTab = window.location.hash.replace(/^#/, "");

  if (eventId) {
    const match = state.anuncios.find((a) => a.id === eventId);
    if (match) {
      switchTab("anuncios", { updateUrl: false, scroll: false });
      openAnuncioModal(match, { updateUrl: false });
      return;
    }
  }

  closeModal({ updateUrl: false });
  switchTab(VALID_TABS.has(hashTab) ? hashTab : "inicio", {
    updateUrl: false,
    scroll: false
  });
}

function openKiuModal() {
  const hasWebApp = Boolean(KIU_CONFIG.webAppUrl);
  const openBtn = hasWebApp
    ? `<a class="btn btn--primary" href="${escapeHtml(KIU_CONFIG.webAppUrl)}" target="_blank" rel="noopener noreferrer">Abrir App Kiu</a>`
    : "";

  openModal({
    eyebrow: "Aplicación Web Oficial (PWA) · Programa Trasciende CCM",
    title: "¿Cómo funciona la App Kiu?",
    bodyHtml: `
      <p>${escapeHtml(KIU_CONFIG.scopeNote)}</p>
      <p><strong>Acceso rápido:</strong> Es una aplicación web instalable (PWA); puedes usarla desde cualquier navegador o agregarla a la pantalla de inicio de tu celular.</p>
      <p><strong>Sistema de puntos:</strong> Al registrar tu asistencia a sesiones, talleres y vivencias del Programa Trasciende en Campus Ciudad de México (CCM), acumulas puntos que reconocen a los estudiantes más activos.</p>
      <p><strong>Importante:</strong> Las actividades de Catalyst, Grupo Estudiantil, Voces Trasciende, Equipos de Futbol y ADN Trasciende se difunden aquí mismo en la pestaña de Anuncios.</p>
    `,
    footerHtml: `
      ${openBtn}
      <button type="button" class="btn ${hasWebApp ? "btn--secondary" : "btn--primary"}" id="modal-ok-btn">Cerrar</button>
    `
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
      if (goTab.dataset.ecoId) {
        focusEcosystemCard(goTab.dataset.ecoId);
      } else {
        switchTab(goTab.dataset.goTab);
      }
      return;
    }

    if (e.target.closest("#theme-toggle")) {
      const current = normalizeTheme(document.documentElement.dataset.theme);
      const next = THEMES[(THEMES.indexOf(current) + 1) % THEMES.length];
      applyTheme(next);
      showToast(`Aspecto: ${THEME_META[next].label}`);
      return;
    }

    if (e.target.closest("#open-search-btn")) {
      openGlobalSearch();
      return;
    }

    if (e.target.closest("#search-close-btn") || e.target.id === "search-backdrop") {
      closeGlobalSearch();
      return;
    }

    const searchResultBtn = e.target.closest("[data-search-result-idx]");
    if (searchResultBtn) {
      executeGlobalSearchResult(Number(searchResultBtn.dataset.searchResultIdx));
      return;
    }

    const discCampus = e.target.closest("[data-disc-campus]");
    if (discCampus) {
      state.discovery.campus = discCampus.dataset.discCampus;
      document.querySelectorAll("#discovery-campus .chip").forEach((c) => c.classList.toggle("is-active", c === discCampus));
      renderDiscovery();
      return;
    }

    const discStatus = e.target.closest("[data-disc-status]");
    if (discStatus) {
      state.discovery.status = discStatus.dataset.discStatus;
      document.querySelectorAll("#discovery-status .chip").forEach((c) => c.classList.toggle("is-active", c === discStatus));
      renderDiscovery();
      return;
    }

    const discInterest = e.target.closest("[data-disc-interest]");
    if (discInterest) {
      state.discovery.interest = discInterest.dataset.discInterest;
      document.querySelectorAll("#discovery-interest .chip").forEach((c) => c.classList.toggle("is-active", c === discInterest));
      renderDiscovery();
      return;
    }

    const discJump = e.target.closest("[data-discovery-campus]");
    if (discJump) {
      const targetCampus = discJump.dataset.discoveryCampus;
      state.campus = targetCampus;
      document.querySelectorAll("#campus-filters .chip").forEach((c) => {
        c.classList.toggle("is-active", c.dataset.campus === targetCampus);
      });
      renderAnuncios();
      switchTab("anuncios");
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

    const gallerySlideBtn = e.target.closest("[data-gallery-index]");
    if (gallerySlideBtn) {
      openGalleryModal(Number(gallerySlideBtn.dataset.galleryIndex));
      return;
    }

    if (e.target.closest("#gallery-prev")) {
      scrollGalleryBy(-1);
      return;
    }

    if (e.target.closest("#gallery-next")) {
      scrollGalleryBy(1);
      return;
    }

    const galleryDotBtn = e.target.closest("[data-gallery-dot]");
    if (galleryDotBtn) {
      scrollGalleryTo(Number(galleryDotBtn.dataset.galleryDot));
      return;
    }

    const lightboxNavBtn = e.target.closest("[data-lightbox-nav]");
    if (lightboxNavBtn && state.lightboxIndex !== null) {
      const delta = lightboxNavBtn.dataset.lightboxNav === "prev" ? -1 : 1;
      openGalleryModal(state.lightboxIndex + delta);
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

    const genChip = e.target.closest("#generacion-filters .chip");
    if (genChip) {
      state.generacion = genChip.dataset.generacion;
      document.querySelectorAll("#generacion-filters .chip").forEach((c) => c.classList.toggle("is-active", c === genChip));
      renderAnuncios();
      return;
    }

    if (e.target.closest("[data-clear-filters]")) {
      clearAnunciosFilters();
      return;
    }

    const removeFilterBtn = e.target.closest("[data-remove-filter]");
    if (removeFilterBtn) {
      removeFilter(removeFilterBtn.dataset.removeFilter);
      return;
    }

    const toggleFiltersBtn = e.target.closest("#toggle-filters-btn");
    if (toggleFiltersBtn) {
      const bar = document.getElementById("filters-bar");
      if (bar) {
        const expanded = bar.classList.toggle("is-expanded");
        toggleFiltersBtn.setAttribute("aria-expanded", String(expanded));
        if (expanded) {
          requestAnimationFrame(updateScrollHints);
        }
      }
      return;
    }

    const viewBtn = e.target.closest("[data-anuncios-view]");
    if (viewBtn) {
      const nextView = viewBtn.dataset.anunciosView;
      state.anunciosView =
        nextView === "timeline" || nextView === "calendar" ? nextView : "cards";
      try {
        localStorage.setItem("trasciende_anuncios_view", state.anunciosView);
      } catch (err) {}
      document.querySelectorAll("[data-anuncios-view]").forEach((btn) => {
        const active = btn === viewBtn;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
      });
      renderAnuncios();
      return;
    }

    const calNav = e.target.closest("[data-cal-nav]");
    if (calNav) {
      if (!state.calendarMonth) {
        const now = new Date();
        state.calendarMonth = { year: now.getFullYear(), month: now.getMonth() };
      }
      const delta = calNav.dataset.calNav === "prev" ? -1 : 1;
      const moved = new Date(state.calendarMonth.year, state.calendarMonth.month + delta, 1);
      state.calendarMonth = { year: moved.getFullYear(), month: moved.getMonth() };
      renderAnuncios();
      return;
    }

    const calJump = e.target.closest("[data-cal-jump]");
    if (calJump) {
      const [yStr, mStr] = String(calJump.dataset.calJump || "").split("-");
      const y = Number(yStr);
      const m = Number(mStr);
      if (!Number.isNaN(y) && !Number.isNaN(m)) {
        state.calendarMonth = { year: y, month: m };
        renderAnuncios();
      }
      return;
    }

    const pdfPreviewBtn = e.target.closest("[data-preview-pdf]");
    if (pdfPreviewBtn) {
      const box = document.getElementById("modal-pdf-box");
      const frame = document.getElementById("modal-pdf-frame");
      const sheet = document.querySelector("#modal-backdrop .modal-sheet");
      if (box && frame) {
        const willOpen = box.hidden;
        if (willOpen && !frame.getAttribute("src")) {
          frame.setAttribute("src", `${pdfPreviewBtn.dataset.previewPdf}#view=FitH`);
        }
        box.hidden = !willOpen;
        if (sheet) {
          sheet.classList.toggle("modal-sheet--wide", willOpen);
        }
        pdfPreviewBtn.setAttribute("aria-expanded", String(willOpen));
        pdfPreviewBtn.textContent = willOpen ? "Ocultar PDF" : "Vista previa PDF";
      }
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
      updateSavedChip();
      renderFeatured();
      renderAnuncios();
      document.querySelectorAll(`[data-save-id="${CSS.escape(id)}"]`).forEach((btn) => {
        btn.classList.add("just-saved");
        setTimeout(() => btn.classList.remove("just-saved"), 320);
      });
      return;
    }

    const shareBtn = e.target.closest("[data-share-id]");
    if (shareBtn) {
      const item = state.anuncios.find((a) => a.id === shareBtn.dataset.shareId);
      if (item) {
        shareEvent(item, shareBtn);
      }
      return;
    }

    const detailBtn = e.target.closest("[data-detail-id]");
    if (detailBtn) {
      const item = state.anuncios.find((a) => a.id === detailBtn.dataset.detailId);
      if (!item) return;
      openAnuncioModal(item);
      return;
    }

    const infBtn = e.target.closest("[data-informe-id]");
    if (infBtn) {
      const inf = state.informes.find((i) => i.id === infBtn.dataset.informeId);
      if (!inf) return;
      const metricsHtml = Array.isArray(inf.metricas) && inf.metricas.length
        ? `<div class="card__meta">${inf.metricas.map((m) => `<span class="tag tag--kiu">${escapeHtml(m)}</span>`).join("")}</div>`
        : "";
      const ponentesHtml = Array.isArray(inf.ponentes) && inf.ponentes.length
        ? `
          <div>
            <strong>Ponentes</strong>
            <ul class="team-roster" style="margin-top: 8px;">
              ${inf.ponentes
                .map(
                  (p) => `
                <li style="flex-direction: column; align-items: stretch; gap: 4px;">
                  <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 12px;">
                    <span class="team-roster__role">${escapeHtml(p.area || "Ponente")}</span>
                    <span class="team-roster__name">${escapeHtml(p.nombre)}</span>
                  </div>
                  ${p.semblanza ? `<small style="color: var(--text-muted); font-size: 0.82rem;">${escapeHtml(p.semblanza)}</small>` : ""}
                </li>
              `
                )
                .join("")}
            </ul>
          </div>
        `
        : "";
      const detailsHtml = [
        inf.fecha ? `<p><strong>Fecha:</strong> ${escapeHtml(inf.fecha)}</p>` : "",
        inf.sede ? `<p><strong>Sede:</strong> ${escapeHtml(inf.sede)}</p>` : ""
      ]
        .filter(Boolean)
        .join("");
      const coverHtml = inf.imagen
        ? `
          <a class="modal-flyer" href="${escapeHtml(inf.imagen)}" target="_blank" rel="noopener noreferrer">
            <img
              src="${escapeHtml(inf.imagen)}"
              alt="${escapeHtml(inf.titulo)}"
              ${inf.imagenPos ? `style="object-position: ${escapeHtml(inf.imagenPos)};"` : ""}
              loading="lazy"
            />
          </a>
        `
        : "";
      const galleryHtml = Array.isArray(inf.galeria) && inf.galeria.length
        ? `
          <div class="modal-gallery">
            ${inf.galeria
              .map(
                (photo) => `
              <a href="${escapeHtml(photo.imagen)}" target="_blank" rel="noopener noreferrer">
                <img src="${escapeHtml(photo.imagen)}" alt="${escapeHtml(photo.alt || inf.titulo)}" loading="lazy" />
              </a>
            `
              )
              .join("")}
          </div>
        `
        : "";
      const pdfBtn = inf.pdfUrl
        ? `<a class="btn btn--primary" href="${escapeHtml(inf.pdfUrl)}" target="_blank" rel="noopener noreferrer">Descargar PDF</a>`
        : "";
      openModal({
        eyebrow: `${inf.periodo} · ${inf.campus}`,
        title: inf.titulo,
        bodyHtml: `
          ${coverHtml}
          ${metricsHtml}
          ${detailsHtml}
          <p>${escapeHtml(inf.resumen)}</p>
          ${galleryHtml}
          ${ponentesHtml}
        `,
        footerHtml: `
          ${pdfBtn}
          <button type="button" class="btn ${pdfBtn ? "btn--secondary" : "btn--primary"}" id="modal-ok-btn">Cerrar</button>
        `
      });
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

  const globalSearchInput = document.getElementById("global-search-input");
  if (globalSearchInput) {
    globalSearchInput.addEventListener("input", (e) => {
      renderGlobalSearchResults(e.target.value);
    });
  }

  const trapFocus = (e, container) => {
    const focusables = Array.from(
      container.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => el.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  document.addEventListener("keydown", (e) => {
    if (e.key === "Tab") {
      const searchBackdrop = document.getElementById("search-backdrop");
      if (searchBackdrop && !searchBackdrop.hidden) {
        trapFocus(e, searchBackdrop);
        return;
      }
      const modalBackdrop = document.getElementById("modal-backdrop");
      if (modalBackdrop && !modalBackdrop.hidden) {
        trapFocus(e, modalBackdrop);
        return;
      }
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      const searchBackdrop = document.getElementById("search-backdrop");
      if (searchBackdrop && !searchBackdrop.hidden) {
        closeGlobalSearch();
      } else {
        openGlobalSearch();
      }
      return;
    }

    const searchBackdrop = document.getElementById("search-backdrop");
    if (searchBackdrop && !searchBackdrop.hidden) {
      if (e.key === "Escape") {
        closeGlobalSearch();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        updateGlobalSearchSelection(state.globalSearch.selectedIndex + 1);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        updateGlobalSearchSelection(state.globalSearch.selectedIndex - 1);
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        executeGlobalSearchResult(state.globalSearch.selectedIndex);
        return;
      }
    }

    if (e.key === "Escape") {
      const backdrop = document.getElementById("modal-backdrop");
      if (backdrop && !backdrop.hidden) {
        closeModal();
      }
      return;
    }

    if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
      const backdrop = document.getElementById("modal-backdrop");
      if (backdrop && !backdrop.hidden && state.lightboxIndex !== null) {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          openGalleryModal(state.lightboxIndex + 1);
          return;
        }
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          openGalleryModal(state.lightboxIndex - 1);
          return;
        }
      }

      const group = e.target.closest(".desktop-nav, .mobile-tabs, .segmented-control");
      if (!group) return;
      const buttons = Array.from(group.querySelectorAll("button"));
      const idx = buttons.indexOf(e.target);
      if (idx === -1 || !buttons.length) return;

      e.preventDefault();
      let nextIdx = idx;
      if (e.key === "ArrowRight") nextIdx = (idx + 1) % buttons.length;
      if (e.key === "ArrowLeft") nextIdx = (idx - 1 + buttons.length) % buttons.length;
      if (e.key === "Home") nextIdx = 0;
      if (e.key === "End") nextIdx = buttons.length - 1;
      buttons[nextIdx].focus();
    }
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
