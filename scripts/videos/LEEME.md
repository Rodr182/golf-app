# Videos tutoriales

Cinco videos cortos, en formato de celular y con subtítulos en español, para
quien recién empieza a usar GolfBuddy. Se ven dentro de la app, en
**Cómo se usa** (inicio, pantalla de entrar o el enlace `app#videos`):

| Video | Qué enseña |
|---|---|
| `1-crea-tu-cuenta.mp4` | Crear la cuenta, instalar la app en el celular y postular a la comunidad |
| `2-inscribete.mp4` | Inscribirse en una fecha (y salirse, y avisar por WhatsApp) |
| `3-anota-los-scores.mp4` | Anotar los scores del grupo, hoyo por hoyo |
| `4-resultados.mp4` | Money List, resultados de cada fecha y el perfil («Yo») |
| `5-organiza-una-fecha.mp4` | Crear una fecha, armar los grupos al azar, el sorteo de Grupos vs. Grupos y consolidar |

Se graban con la app de verdad, en la versión local (`build:local`), con una
comunidad inventada («Los Birdies») y personas inventadas. No se toca la base
de datos real ni aparece ningún miembro de verdad.

Quedan en `frontend/public/videos/`, cada uno con su portada (`.jpg`, la
imagen que se ve mientras carga), y se publican con la app. Salen de 720 × 1862
en H.264: con más de 1920 de alto, algunos Android no los reproducen.

## Volver a grabarlos

Cuando la app cambie y los videos queden viejos:

```bash
cd frontend
npm run build:local
npm run preview -- --port 4173 --strictPort     # dejarlo corriendo

# en otra terminal, desde la raíz del repositorio
ln -sfn frontend/node_modules node_modules       # para que encuentre Playwright
node scripts/videos/grabar.mjs                   # prepara los datos y graba los 5
node scripts/videos/grabar.mjs 3                 # o solo uno (con los datos ya preparados)
rm node_modules
```

Al terminar cada video, el script dice cuánto dura. Si cambió, hay que poner la
duración nueva en `VIDEOS_AYUDA` (en `frontend/src/App.jsx`), que es lo que
muestra la lista; `pruebas/smoke-videos.mjs` avisa si no coinciden.

Necesita el Chromium de Playwright y `ffmpeg` con `libx264` y `libass`. Graba
con la pantalla que manda el propio Chromium y `ffmpeg` arma el MP4 con la
franja de subtítulos arriba. Con `SALIDA=otra/carpeta` los videos van a otro
lado (por ejemplo, para probar sin tocar los publicados).

- `herramientas.mjs`: grabar, tocar (con el círculo dorado), escribir, la portada y el armado del MP4.
- `grabar.mjs`: los datos de ejemplo y el guion de cada video (lo que se toca y el subtítulo de cada paso).
