/**
 * Módulo de Integración con App Kiu (y fuentes externas futuras)
 * -------------------------------------------------------------
 * Aquí se centraliza cualquier conexión futura a la API de Kiu,
 * un Google Sheet publicado o un backend propio.
 */

export const KIU_CONFIG = {
  enabled: false, // Cambiar a true cuando exista un endpoint oficial
  endpointUrl: "", // Ej: "https://api.kiu.example.com/v1/activities"
  webAppUrl: "https://plataforma-trasciende-oficial.pages.dev/",
  appStoreUrl: "#",
  playStoreUrl: "#",
  scopeNote:
    "Kiu (aplicación web instalable / PWA) es exclusiva de Campus Ciudad de México (CCM): publica únicamente actividades del Programa Trasciende en CCM y gestiona su sistema de puntos. No incluye Catalyst ni el resto de iniciativas del ecosistema."
};

/**
 * Obtiene actividades desde Kiu si la integración está activa.
 * Si está desactivada o falla la red, devuelve [] sin romper la web.
 */
export async function fetchKiuActivities() {
  if (!KIU_CONFIG.enabled || !KIU_CONFIG.endpointUrl) {
    return [];
  }

  try {
    const response = await fetch(KIU_CONFIG.endpointUrl, {
      headers: { Accept: "application/json" }
    });
    if (!response.ok) {
      throw new Error(`Error Kiu HTTP ${response.status}`);
    }
    const raw = await response.json();
    // Normaliza la respuesta de Kiu al formato de anuncios.json
    return Array.isArray(raw)
      ? raw.map((item, idx) => ({
          id: item.id || `kiu-${idx}`,
          titulo: item.title || "Actividad Programa Trasciende",
          iniciativa: "Programa Trasciende",
          campus: item.campus || ["CCM", "Santa Fe", "CEM"],
          fecha: item.date || "Por confirmar",
          categoria: "Programa Trasciende (Kiu)",
          destacado: Boolean(item.featured),
          urgente: false,
          kiuPoints: true,
          kiuLabel: item.points ? `Suma ${item.points} pts en Kiu` : "Suma puntos en Kiu",
          resumen: item.summary || "",
          detalle: item.description || item.summary || "",
          ubicacion: item.location || "Consultar en App Kiu",
          ctaTexto: "Abrir en Kiu",
          ctaUrl: item.url || "#kiu"
        }))
      : [];
  } catch (error) {
    console.warn("[Kiu Integration] No se pudo sincronizar:", error);
    return [];
  }
}
