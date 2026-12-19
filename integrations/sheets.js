/**
 * Integración con Google Sheets (gestión sin tocar código)
 * --------------------------------------------------------
 * Usa un mismo documento de Google Sheets identificado por `gid` de cada pestaña:
 *   - Anuncios (gid 1583980028)
 *   - FAQ (gid 433857356)
 *   - Mesa Directiva (gid 1978967214)
 *
 * Al usar `gid`, puedes renombrar las pestañas libremente sin romper la conexión.
 * Si una pestaña falla o la red no responde, el portal usa automáticamente data/*.json.
 */

export const SHEETS_CONFIG = {
  enabled: true,
  spreadsheetId: "1F5rl5fIU1ZTbYiPyhktW2GVQYiKmKHDZLvluGa_bSQ4",
  gids: {
    anuncios: "1583980028",
    faq: "433857356",
    mesaDirectiva: "1978967214"
  },
  mode: "replace", // "replace" usa la hoja en lugar de anuncios.json; "merge" combina ambos por id
  timeoutMs: 6000
};

function buildCsvUrl(gid = "") {
  if (!SHEETS_CONFIG.spreadsheetId) return "";
  const base = `https://docs.google.com/spreadsheets/d/${SHEETS_CONFIG.spreadsheetId}/gviz/tq?tqx=out:csv`;
  const cleanGid = String(gid || "").trim();
  const gidParam = cleanGid ? `&gid=${encodeURIComponent(cleanGid)}` : "";
  return `${base}${gidParam}&_t=${Date.now()}`;
}

function cleanCell(value) {
  const trimmed = String(value ?? "").trim();
  const match = trimmed.match(/^"([\s\S]*)"$/);
  return match ? match[1].trim() : trimmed;
}

function normalizeHeader(value) {
  return String(value || "")
    .replace(/^\uFEFF/, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function parseBool(value, defaultValue = false) {
  const raw = String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  if (!raw) return defaultValue;
  if (["si", "true", "1", "yes", "x", "activo"].includes(raw)) return true;
  if (["no", "false", "0", "inactivo"].includes(raw)) return false;
  return defaultValue;
}

/**
 * Parser CSV compatible con RFC-4180 (comillas, comas internas, comillas escapadas "" y saltos de línea).
 */
export function parseCsv(text) {
  const input = String(text || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += 1;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => String(cell || "").trim() !== ""));
}

async function fetchSheetRows(gid = "", label = "Anuncios") {
  const url = buildCsvUrl(gid);
  if (!SHEETS_CONFIG.enabled || !url) {
    return { source: "local", headers: [], rows: [] };
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), SHEETS_CONFIG.timeoutMs || 6000)
    : null;

  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: controller ? controller.signal : undefined
    });
    if (!response.ok) {
      throw new Error(`Error Google Sheets HTTP ${response.status}`);
    }
    const text = await response.text();
    const parsed = parseCsv(text);
    if (parsed.length < 2) {
      return { source: "fallback", headers: [], rows: [] };
    }

    const headers = parsed[0].map(normalizeHeader);
    const rows = parsed.slice(1).map((cells) => {
      const obj = {};
      headers.forEach((h, colIdx) => {
        if (h) obj[h] = cells[colIdx] ?? "";
      });
      return obj;
    });

    return { source: "sheets", headers, rows };
  } catch (error) {
    console.warn(`[Sheets Integration] Respaldo local (${label}):`, error);
    return { source: "fallback", headers: [], rows: [] };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function splitCampus(raw) {
  const list = String(raw || "")
    .split(/[,/|]+/)
    .map((c) => c.trim())
    .filter(Boolean);
  return list.length ? list : ["CCM"];
}

function slugifyId(text, fallbackIndex) {
  const slug = String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `sheet-evento-${fallbackIndex + 1}`;
}

function mapRowToAnuncio(obj, idx) {
  const titulo = cleanCell(obj.titulo);
  if (!titulo) return null;

  const isActivo = parseBool(obj.activo, true);
  if (!isActivo) return null;

  const calInicio = (obj.calendario_inicio || obj.cal_inicio || "").trim();
  const calFin = (obj.calendario_fin || obj.cal_fin || "").trim();
  const calTodoElDia = parseBool(
    obj.calendario_todoeldia || obj.calendario_todo_el_dia || obj.todoeldia,
    true
  );

  const rawMes = (obj.mesetiqueta || obj.mes_etiqueta || obj.mes || "").trim() || "Próximamente";
  const mesEtiqueta = rawMes.charAt(0).toUpperCase() + rawMes.slice(1);
  const resumen = cleanCell(obj.resumen);

  const item = {
    id: (obj.id || "").trim() || slugifyId(titulo, idx),
    titulo,
    iniciativa: (obj.iniciativa || "").trim() || "Programa Trasciende",
    campus: splitCampus(obj.campus),
    generacion: (obj.generacion || "").trim() || "Todas",
    fecha: (obj.fecha || "").trim() || "Próximamente",
    mesEtiqueta,
    categoria: (obj.categoria || "").trim() || "Evento",
    destacado: parseBool(obj.destacado, false),
    urgente: parseBool(obj.urgente, false),
    kiuPoints: parseBool(obj.kiupoints || obj.kiu_points, false),
    kiuLabel: (obj.kiulabel || obj.kiu_label || "").trim() || "Consultar detalles",
    resumen,
    detalle: cleanCell(obj.detalle) || resumen,
    ubicacion: (obj.ubicacion || "").trim() || "Por confirmar",
    ctaTexto: (obj.ctatexto || obj.cta_texto || "").trim() || "Entendido",
    ctaUrl: (obj.ctaurl || obj.cta_url || "").trim() || "#"
  };

  if (calInicio) {
    item.calendario = {
      inicio: calInicio,
      fin: calFin || calInicio,
      todoElDia: calTodoElDia
    };
  }

  const pdfUrl = (obj.pdfurl || obj.pdf_url || "").trim();
  if (pdfUrl) {
    item.pdfUrl = pdfUrl;
    const pdfLabel = (obj.pdflabel || obj.pdf_label || "").trim();
    if (pdfLabel) item.pdfLabel = pdfLabel;
  }

  const flyerUrl = (obj.flyerurl || obj.flyer_url || "").trim();
  if (flyerUrl) {
    item.flyerUrl = flyerUrl;
  }

  return item;
}

/**
 * Descarga anuncios desde la pestaña principal del Google Sheet.
 */
export async function fetchSheetsAnuncios() {
  const result = await fetchSheetRows(SHEETS_CONFIG.gids.anuncios, "Anuncios");
  if (result.source !== "sheets" || !result.headers.includes("titulo")) {
    return { source: "fallback", items: [] };
  }

  const items = result.rows.map((obj, idx) => mapRowToAnuncio(obj, idx)).filter(Boolean);
  return items.length ? { source: "sheets", items } : { source: "fallback", items: [] };
}

/**
 * Descarga preguntas frecuentes desde la pestaña FAQ del Google Sheet (por GID).
 * Valida que existan encabezados "pregunta" y "respuesta".
 */
export async function fetchSheetsFaq() {
  const result = await fetchSheetRows(SHEETS_CONFIG.gids.faq, "FAQ");
  if (
    result.source !== "sheets" ||
    !result.headers.includes("pregunta") ||
    !result.headers.includes("respuesta")
  ) {
    return { source: "fallback", items: [] };
  }

  const items = result.rows
    .filter((obj) => parseBool(obj.activo, true))
    .map((obj) => ({
      pregunta: cleanCell(obj.pregunta),
      respuesta: cleanCell(obj.respuesta)
    }))
    .filter((item) => item.pregunta && item.respuesta);

  return items.length ? { source: "sheets", items } : { source: "fallback", items: [] };
}

/**
 * Descarga integrantes de la Mesa Directiva desde la pestaña Mesa Directiva (por GID).
 * Valida que existan encabezados "cargo" y "nombre".
 */
export async function fetchSheetsMesaDirectiva() {
  const result = await fetchSheetRows(SHEETS_CONFIG.gids.mesaDirectiva, "Mesa Directiva");
  if (
    result.source !== "sheets" ||
    !result.headers.includes("cargo") ||
    !result.headers.includes("nombre")
  ) {
    return { source: "fallback", items: [] };
  }

  const items = result.rows
    .filter((obj) => parseBool(obj.activo, true))
    .map((obj) => ({
      cargo: cleanCell(obj.cargo),
      nombre: cleanCell(obj.nombre)
    }))
    .filter((item) => item.cargo && item.nombre);

  return items.length ? { source: "sheets", items } : { source: "fallback", items: [] };
}
