# Ecosistema Trasciende — Portal Web (Región CDMX)

Portal informativo modular para estudiantes destacados del Tecnológico de Monterrey (CCM, Santa Fe y CEM).

## Estructura del proyecto

```text
trasciende-web/
├── index.html              # Estructura base y pestañas
├── styles.css              # Diseño responsivo dual (<900px móvil, >=900px laptop)
├── app.js                  # Lógica de pestañas, filtros, modales y reproductor ADN
├── data/
│   ├── anuncios.json       # Avisos y convocatorias (edita aquí para publicar nuevos)
│   ├── ecosistema.json     # Las 7 iniciativas del ecosistema
│   ├── episodios.json      # Episodios de ADN Trasciende
│   ├── informes.json       # Informes semestrales de actividades
│   ├── equipo.json         # Equipo de liderazgo y aliados estratégicos
│   └── faq.json            # Preguntas frecuentes
└── integrations/
    └── kiu.js              # Módulo reservado para futura conexión con API de Kiu
```

## Cómo actualizar contenido sin tocar el código

- **Nuevo anuncio:** abre `data/anuncios.json`, copia uno de los bloques `{ ... }` y actualiza título, fecha, campus e iniciativa.
- **Nuevo episodio de radio:** agrega un objeto al inicio de `data/episodios.json`.
- **Nuevo informe:** agrega el periodo y enlace real al PDF en `data/informes.json`.

## Cómo subirlo a GitHub y Vercel

1. Crea un repositorio en GitHub (ej. `trasciende-web`).
2. Sube el contenido de esta carpeta (asegúrate de que `index.html` quede en la raíz del repositorio).
3. Entra a [vercel.com](https://vercel.com), importa el repositorio y haz clic en **Deploy**.
4. Para aprobar cambios antes de publicarlos, crea una rama nueva en GitHub, edita tus archivos y abre un **Pull Request** para revisar la vista previa de Vercel antes de dar **Merge**.
