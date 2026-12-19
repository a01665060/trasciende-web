# Ecosistema Trasciende — Portal Web (Región CDMX)

Portal informativo modular para el Ecosistema Trasciende del Tecnológico de Monterrey (Campus Ciudad de México, Santa Fe y Estado de México).

Sitio en producción: **https://trasciende-web-lac.vercel.app**

---

## Estructura del proyecto

```text
trasciende-web/
├── index.html                  # Estructura base, metadatos sociales y pestañas
├── styles.css                  # Diseño responsivo dual (móvil/escritorio) y modo claro/oscuro
├── app.js                      # Lógica de rutas, filtros, línea de tiempo, calendario, modales y tema
├── favicon.svg                 # Ícono del portal (flecha oficial de Trasciende)
├── og-image.png                # Imagen previa para compartir en WhatsApp y redes (1200x630)
├── assets/
│   ├── eventos/                # PDFs y flyers de eventos (ej. verano-trasciende-2027-praga.pdf)
│   └── galeria/                # Fotos optimizadas para el carrusel de recuerdos
├── data/
│   ├── anuncios.json           # Próximos eventos, convocatorias y avisos
│   ├── ecosistema.json         # Las 7 iniciativas del ecosistema y sus enlaces
│   ├── episodios.json          # Episodios de ADN Trasciende (si está vacío [] muestra "Próximamente")
│   ├── informes.json           # Informes semestrales (si está vacío [] muestra "Próximamente")
│   ├── equipo.json             # Coordinación regional, Mesa Directiva y aliados estratégicos
│   ├── galeria.json            # Catálogo de recuerdos del carrusel en Inicio
│   ├── plantilla-anuncios-sheets.csv # Plantilla de Anuncios para Google Sheets
│   ├── plantilla-faq-sheets.csv # Plantilla de pestaña FAQ para Google Sheets
│   ├── plantilla-mesa-sheets.csv # Plantilla de pestaña Mesa Directiva para Google Sheets
│   └── faq.json                # Preguntas frecuentes
└── integrations/
    ├── kiu.js                  # URL oficial de la PWA de Kiu y adaptador futuro para su API
    └── sheets.js               # Conexión a Google Sheets (Anuncios, FAQ y Mesa Directiva) con respaldo local
```

---

## Funcionalidades principales

- **Diseño dual y 3 aspectos visuales:** vista compacta interactiva en móvil (`< 900px`), diagrama orbital animado en 3 niveles en escritorio (`>= 900px`) y selector de tema **Editorial / Trasciende / Alto Contraste** persistido en `localStorage`.
- **Banner superior dinámico y cuenta regresiva:** el aviso superior toma los eventos con `"urgente": true` y el bloque de Inicio calcula automáticamente los días faltantes al próximo evento con fecha confirmada (`"calendario"`).
- **Anuncios filtrables y Línea de tiempo:** filtros por campus, iniciativa, generación, buscador sin acentos, vista **Tarjetas / Línea de tiempo** y chip de **Guardados** con contador.
- **Enlaces compartibles y calendario:** cada evento tiene URL propia (`?evento=<id>#anuncios`), botón para compartir, botón a **Google Calendar** y descarga `.ics`.
- **PDFs y flyers en eventos:** soporte nativo para adjuntar presentaciones PDF e imágenes promocionales dentro del modal de cada evento.
- **Analítica:** Vercel Web Analytics activado (`/_vercel/insights/script.js`).

---

## Guía rápida para actualizar contenido (sin tocar código)

### 1. Agregar o editar un evento (`data/anuncios.json`)

Si tienes un flyer (`.png`/`.jpg`) o presentación (`.pdf`), súbelo primero a `assets/eventos/` y referencia la ruta relativa (`./assets/eventos/tu-archivo.pdf`).

Copia y pega un bloque como este dentro del arreglo `[ ... ]` en `data/anuncios.json`:

```json
{
  "id": "evento-ejemplo-2027",
  "titulo": "Nombre del evento o convocatoria",
  "iniciativa": "Programa Trasciende",
  "campus": ["CCM", "Santa Fe", "CEM"],
  "generacion": "Todas",
  "fecha": "15 de abril de 2027 · 17:00 h",
  "mesEtiqueta": "Abril 2027",
  "calendario": {
    "inicio": "2027-04-15",
    "fin": "2027-04-16",
    "todoElDia": true
  },
  "pdfUrl": "./assets/eventos/folleto-ejemplo.pdf",
  "pdfLabel": "Ver PDF",
  "flyerUrl": "./assets/eventos/flyer-ejemplo.png",
  "categoria": "Evento",
  "destacado": true,
  "urgente": false,
  "kiuPoints": true,
  "kiuLabel": "Programa Trasciende · Consultar en Kiu",
  "resumen": "Descripción corta para la tarjeta.",
  "detalle": "Descripción completa para el modal.",
  "ubicacion": "Campus Ciudad de México (CCM)",
  "ctaTexto": "Consultar en App Kiu",
  "ctaUrl": "#kiu"
}
```

**Notas rápidas sobre los campos:**
- `"generacion"`: usa `"Todas"` o una cohorte específica (ej. `"Gen 2025"`, `"Gen 2026"`). Los valores distintos a `"Todas"` crean automáticamente un chip de filtro y una etiqueta verde en la tarjeta.
- `"calendario"`: opcional; si se incluye (`YYYY-MM-DD` o `YYYY-MM-DDTHH:MM` con `"todoElDia": false`), activa la cuenta regresiva en Inicio y los botones de Google Calendar / `.ics`.
- `"pdfUrl"` / `"flyerUrl"` (u opcionalmente `"materiales": [{ "label": "...", "url": "...", "tipo": "pdf" }]`): opcionales; si no existen, simplemente omite esas líneas.
- `"urgente": true`: muestra el evento en el banner superior de toda la web.
- `"destacado": true`: lo incluye en **Destacados de la semana** en Inicio (máximo 3).
- `"ctaUrl": "#kiu"`: el botón principal abrirá la PWA oficial de Kiu (`https://plataforma-trasciende-oficial.pages.dev/`).

### 2. Actualizar equipo y aliados (`data/equipo.json`)

Cada tarjeta en `"equipo"` o `"aliados"` acepta opcionalmente:
- `"miembros"`: lista de `{ "cargo": "...", "nombre": "..." }` (útil para Mesas Directivas).
- `"enlaces"`: lista de `{ "label": "...", "url": "..." }` (LinkedIn, Instagram o `mailto:correo@tec.mx`).

### 3. Actualizar iniciativas (`data/ecosistema.json`)

Puedes editar descripciones, acceso o agregar botones externos dentro de `"enlaces": [{ "label": "@cuenta", "url": "https://..." }]`.

### 4. Informes (`data/informes.json`) y ADN Trasciende (`data/episodios.json`)

- Mientras permanezcan vacíos (`[]`), el portal muestra automáticamente un estado limpio de **"Próximamente"**.
- Cuando subas informes en `data/informes.json` (con `"anio": "2027"`, etc.), los filtros por año aparecerán automáticamente sin editar HTML.

### 5. Preguntas frecuentes (`data/faq.json`)

Agrega o edita objetos con `{ "pregunta": "...", "respuesta": "..." }`.

### 6. Galería de recuerdos (`data/galeria.json` + `assets/galeria/`)

1. Guarda la imagen optimizada (`.jpg`, `.png` o `.webp`) dentro de `assets/galeria/`.
2. Agrega una entrada en `data/galeria.json` con `{ "id": "...", "evento": "Nombre del evento", "imagen": "./assets/galeria/archivo.jpg", "alt": "Descripción breve" }`.

### 7. Gestionar contenido desde Google Sheets (`integrations/sheets.js`)

El portal está conectado al documento de Google Sheets configurado en `SHEETS_CONFIG.spreadsheetId` y soporta 3 pestañas dentro del mismo archivo (con respaldo automático a `data/*.json` si alguna pestaña aún no existe o falla la red):

1. **Primera pestaña (Anuncios):** ya activa. Basada en `data/plantilla-anuncios-sheets.csv`. Usa la columna `activo` (`si`/`no`) para mostrar u ocultar eventos.
2. **Pestaña `FAQ`:** crea una pestaña nueva llamada exactamente **`FAQ`** e importa `data/plantilla-faq-sheets.csv` (`activo,pregunta,respuesta`).
3. **Pestaña `Mesa Directiva`:** crea una pestaña nueva llamada exactamente **`Mesa Directiva`** e importa `data/plantilla-mesa-sheets.csv` (`activo,cargo,nombre`).

Asegúrate de mantener el documento con acceso de lectura (*Cualquier persona con el enlace puede ver*).

---

## Publicar cambios en GitHub y Vercel

1. Edita el archivo JSON o sube tu PDF/flyer en `assets/eventos/`.
2. Haz `commit` y `push` a la rama `main`:
   ```bash
   git add .
   git commit -m "Actualización de eventos y contenido"
   git push origin main
   ```
3. **Vercel** detecta el cambio en `main` y actualiza https://trasciende-web-lac.vercel.app automáticamente en unos segundos.
