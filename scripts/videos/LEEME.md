# Videos tutoriales

Cinco videos cortos, en formato de celular y con subtítulos en español, para
quien recién empieza a usar GolfBuddy:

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

## Volver a grabarlos

Cuando la app cambie y los videos queden viejos:

```bash
cd frontend
npm run build:local
npm run preview -- --port 4173 --strictPort     # dejarlo corriendo

# en otra terminal, desde la raíz del repositorio
ln -sfn frontend/node_modules node_modules       # para que encuentre Playwright
SALIDA=videos node scripts/videos/grabar.mjs     # prepara los datos y graba los 5
node scripts/videos/grabar.mjs 3                 # o solo uno (con los datos ya preparados)
rm node_modules
```

Necesita el Chromium de Playwright y `ffmpeg` con `libx264` y `libass`. Graba
con la pantalla que manda el propio Chromium y `ffmpeg` arma el MP4 con la
franja de subtítulos arriba. Los MP4 no se suben al repositorio.

- `herramientas.mjs`: grabar, tocar (con el círculo dorado), escribir, la portada y el armado del MP4.
- `grabar.mjs`: los datos de ejemplo y el guion de cada video (lo que se toca y el subtítulo de cada paso).
