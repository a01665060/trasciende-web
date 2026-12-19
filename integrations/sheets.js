/**
 * Integración opcional con Google Sheets (gestión sin tocar código)
 * ----------------------------------------------------------------
 * 1. Importa data/plantilla-anuncios-sheets.csv en una hoja de Google Sheets.
 * 2. Archivo -> Compartir -> Publicar en la web -> selecciona la hoja -> formato CSV.
 * 3. Pega la URL publicada en `csvUrl` y cambia `enabled` a `true`.
 *
 * Si `enabled` es `false` o si falla la conexión, el portal usa data/anuncios.json
 * como respaldo automático sin mostrar errores al usuario.
 */

export const SHEETS_CONFIG = {
  enabled: true,
  csvUrl: "https://docs.google.com/spreadsheets/d/1F5rl5fIU1ZTbYiPyhktW2GVQYiKmKHDZLvluGa_bSQ4/gviz/tq?tqx=out:csv",
  mode: "replace", // "replace" usa la hoja en lugar de anuncios.json; "merge" combina ambos por id
  timeoutMs: 6000
};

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
  const titulo = (obj.titulo || "").trim();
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
    resumen: (obj.resumen || "").trim(),
    detalle: (obj.detalle || obj.resumen || "").trim(),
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
 * Descarga anuncios desde una hoja pública de Google Sheets (CSV).
 * Nunca lanza excepción para que el portal caiga siempre a data/anuncios.json si algo falla.
 */
export async function fetchSheetsAnuncios() {
  if (!SHEETS_CONFIG.enabled || !SHEETS_CONFIG.csvUrl) {
    return { source: "local", items: [] };
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), SHEETS_CONFIG.timeoutMs || 6000)
    : null;

  try {
    const response = await fetch(SHEETS_CONFIG.csvUrl, {
      cache: "no-store",
      signal: controller ? controller.signal : undefined
    });
    if (!response.ok) {
      throw new Error(`Error Google Sheets HTTP ${response.status}`);
    }
    const text = await response.text();
    const rows = parseCsv(text);
    if (rows.length < 2) {
      return { source: "fallback", items: [] };
    }

    const headers = rows[0].map(normalizeHeader);
    const items = rows
      .slice(1)
      .map((cells, idx) => {
        const obj = {};
        headers.forEach((h, colIdx) => {
          if (h) obj[h] = cells[colIdx] ?? "";
        });
        return mapRowToAnuncio(obj, idx);
      })
      .filter(Boolean);

    if (!items.length) {
      return { source: "fallback", items: [] };
    }

    return { source: "sheets", items };
  } catch (error) {
    console.warn("[Sheets Integration] Usando respaldo local data/anuncios.json:", error);
    return { source: "fallback", items: [] };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
