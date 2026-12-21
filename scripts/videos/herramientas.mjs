// Herramientas para grabar los videos tutoriales de GolfBuddy.
//
// Se graba la app de verdad, en tamaño de celular, con los cuadros que manda
// el propio Chromium (Page.startScreencast). Después ffmpeg los arma en un MP4
// con una franja arriba donde van los subtítulos en español.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

export const BASE = process.env.BASE || "http://localhost:4173";
export const CEL = { width: 390, height: 844 };      // un iPhone 13 / 14
const ESCALA = 2;                                    // píxeles reales por punto
export const ANCHO = CEL.width * ESCALA;             // 780
export const ALTO_APP = CEL.height * ESCALA;         // 1688
export const FRANJA = 330;                           // franja de subtítulos (arriba)
// El MP4 final sale de 720 de ancho (720 × 1862): con más de 1920 de alto,
// algunos Android no lo pueden reproducir.
export const ANCHO_VIDEO = 720;
const VERDE = "0x0a2a20";

// El formato de las fechas (dd/mm/aaaa) lo toma Chromium del idioma del
// sistema, no del contexto: por eso va en español de Perú también aquí.
export const abrirNavegador = () => chromium.launch({
  executablePath: "/opt/pw-browsers/chromium",
  env: { ...process.env, LANG: "es_PE.UTF-8", LANGUAGE: "es_PE:es", LC_ALL: "es_PE.UTF-8" },
  args: ["--lang=es-PE"],
});

/* Un contexto de celular (para grabar) o de computador (para preparar datos).
   `estado` es lo guardado por un contexto anterior: así cada video empieza con
   la comunidad, las fechas y la sesión que necesita. */
export async function nuevoContexto(browser, { estado, celular = true } = {}) {
  const ctx = await browser.newContext(celular ? {
    viewport: CEL, deviceScaleFactor: ESCALA, isMobile: true, hasTouch: true, locale: "es-PE", timezoneId: "America/Lima",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    ...(estado ? { storageState: estado } : {}),
  } : { viewport: { width: 1000, height: 1300 }, locale: "es-PE", timezoneId: "America/Lima", ...(estado ? { storageState: estado } : {}) });
  await ctx.addInitScript(() => {
    // El círculo dorado que marca cada toque (en el video no hay dedo).
    const css = `.gb-toque{position:fixed;z-index:2147483647;width:54px;height:54px;margin:-27px 0 0 -27px;border-radius:50%;
      background:rgba(212,168,67,.38);border:3px solid rgba(212,168,67,.95);pointer-events:none;box-shadow:0 0 0 4px rgba(255,255,255,.35);
      animation:gbToque 1s ease-out forwards}
      @keyframes gbToque{0%{transform:scale(.45);opacity:1}55%{transform:scale(1);opacity:1}100%{transform:scale(1.35);opacity:0}}
      .gb-portada{position:fixed;inset:0;z-index:2147483646;background:#0a2a20;display:flex;flex-direction:column;align-items:center;justify-content:center;
      gap:22px;color:#f4ecd8;font-family:'Fraunces',Georgia,serif;text-align:center;padding:0 34px;transition:opacity .5s}
      .gb-portada img{width:132px;height:132px;border-radius:30px;box-shadow:0 10px 30px rgba(0,0,0,.35)}
      .gb-portada .t{font-size:31px;font-weight:600;line-height:1.2}
      .gb-portada .s{font-family:'Spline Sans',system-ui,sans-serif;font-size:16px;color:#d4a843;letter-spacing:.4px}`;
    const poner = () => { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); };
    if (document.head) poner(); else document.addEventListener("DOMContentLoaded", poner);
    window.__gbMarca = (x, y) => {
      const d = document.createElement("div"); d.className = "gb-toque";
      d.style.left = x + "px"; d.style.top = y + "px";
      document.body.appendChild(d); setTimeout(() => d.remove(), 1100);
    };
  });
  return ctx;
}

/* Graba una página: guarda cada cuadro que manda Chromium con su hora. */
export async function grabar(page, dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const cuadros = [];
  let n = 0;
  cdp.on("Page.screencastFrame", async (f) => {
    const archivo = path.join(dir, `c${String(n++).padStart(6, "0")}.jpg`);
    writeFileSync(archivo, Buffer.from(f.data, "base64"));
    cuadros.push({ archivo, t: f.metadata.timestamp });
    try { await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }); } catch {}
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: ANCHO, maxHeight: ALTO_APP, everyNthFrame: 1 });
  const subs = [];
  const g = {
    cuadros, subs,
    // Cambia el subtítulo desde este momento hasta el próximo.
    paso: (texto) => subs.push({ t: Date.now() / 1000, texto }),
    detener: async () => {
      await page.waitForTimeout(300);
      g.fin = Date.now() / 1000;
      await cdp.send("Page.stopScreencast");
      await page.waitForTimeout(200);
    },
  };
  return g;
}

/* ---- acciones a ritmo de persona ---- */
export const pausa = (page, ms) => page.waitForTimeout(ms);
export async function mostrar(page, loc) {
  await loc.waitFor({ state: "visible" });
  const dentro = await loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= 70 && r.bottom <= window.innerHeight - 90;
  });
  if (!dentro) {
    await loc.evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center" }));
    await page.waitForTimeout(750);
  }
}
export async function tocar(page, loc, { antes = 380, despues = 850 } = {}) {
  await mostrar(page, loc);
  const box = await loc.boundingBox();
  if (box) await page.evaluate(({ x, y }) => window.__gbMarca(x, y), { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await page.waitForTimeout(antes);
  await loc.click();
  await page.waitForTimeout(despues);
}
/* Marca un botón sin tocarlo, para mostrar dónde está. */
export async function senalar(page, loc, ms = 1200) {
  await mostrar(page, loc);
  const box = await loc.boundingBox();
  if (box) await page.evaluate(({ x, y }) => window.__gbMarca(x, y), { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await page.waitForTimeout(ms);
}
export async function escribir(page, loc, texto, { despues = 500 } = {}) {
  await tocar(page, loc, { despues: 250 });
  await loc.fill("");
  await loc.pressSequentially(texto, { delay: 75 });
  await page.waitForTimeout(despues);
}
export async function elegir(page, loc, opcion, { despues = 800 } = {}) {
  await mostrar(page, loc);
  const box = await loc.boundingBox();
  if (box) await page.evaluate(({ x, y }) => window.__gbMarca(x, y), { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await page.waitForTimeout(380);
  await loc.selectOption(opcion);
  await page.waitForTimeout(despues);
}
export async function deslizar(page, dy, ms = 900) {
  await page.evaluate((d) => window.scrollBy({ top: d, behavior: "smooth" }), dy);
  await page.waitForTimeout(ms);
}
export async function arriba(page) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await page.waitForTimeout(700);
}
/* Portada: el logo y el título, unos segundos antes de empezar. */
export async function portada(page, titulo, sub, ms = 2600) {
  await page.evaluate(({ titulo, sub }) => {
    const d = document.createElement("div"); d.className = "gb-portada"; d.id = "gb-portada";
    d.innerHTML = `<img src="./icono-512.png" alt=""><div class="t"></div><div class="s"></div>`;
    d.querySelector(".t").textContent = titulo; d.querySelector(".s").textContent = sub;
    document.body.appendChild(d);
  }, { titulo, sub });
  await page.waitForTimeout(ms);
  await page.evaluate(() => { const d = document.getElementById("gb-portada"); d.style.opacity = "0"; setTimeout(() => d.remove(), 520); });
  await page.waitForTimeout(600);
}

/* ---- armado del MP4 ---- */
const assTiempo = (s) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return `${h}:${String(m).padStart(2, "0")}:${x.toFixed(2).padStart(5, "0")}`;
};
const assTexto = (t) => t.replace(/\\/g, "\\\\").replace(/\{/g, "(").replace(/\}/g, ")").replace(/\n/g, "\\N");

/* Arma el video: cuadros → MP4 de 30 cuadros por segundo, con la franja de
   subtítulos arriba. `titulo` queda fijo en la franja; cada `paso` abajo. */
export function armarVideo(g, { titulo, salida, recorteInicio = 0 }) {
  const { cuadros } = g;
  if (!cuadros.length) throw new Error("no se grabó ningún cuadro");
  const t0 = cuadros[0].t + recorteInicio;
  const usar = cuadros.filter((c, i) => c.t >= t0 || (cuadros[i + 1] && cuadros[i + 1].t > t0));
  const dir = path.dirname(usar[0].archivo);
  let lista = "";
  usar.forEach((c, i) => {
    const desde = Math.max(c.t, t0);
    const hasta = i + 1 < usar.length ? usar[i + 1].t : g.fin;
    lista += `file '${path.basename(c.archivo)}'\nduration ${Math.max(0.001, hasta - desde).toFixed(4)}\n`;
  });
  lista += `file '${path.basename(usar[usar.length - 1].archivo)}'\n`;
  writeFileSync(path.join(dir, "lista.txt"), lista);

  const total = g.fin - t0;
  const eventos = [];
  eventos.push(`Dialogue: 0,${assTiempo(0)},${assTiempo(total + 2)},Titulo,,0,0,0,,${assTexto(titulo)}`);
  g.subs.forEach((s, i) => {
    const desde = Math.max(0, s.t - t0);
    const hasta = i + 1 < g.subs.length ? g.subs[i + 1].t - t0 : total + 2;
    if (hasta > desde && s.texto) eventos.push(`Dialogue: 0,${assTiempo(desde)},${assTiempo(hasta)},Paso,,0,0,0,,${assTexto(s.texto)}`);
  });
  const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: ${ANCHO}
PlayResY: ${ALTO_APP + FRANJA}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Titulo,Inter,30,&H0043A8D4,&H0043A8D4,&H00000000,&H00000000,-1,0,0,0,100,100,0.5,0,1,0,0,8,40,40,34,1
Style: Paso,Inter,41,&H00F4F7F6,&H00F4F7F6,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,8,44,44,98,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${eventos.join("\n")}
`;
  const assArchivo = path.join(dir, "subs.ass");
  writeFileSync(assArchivo, ass);
  const filtro = `fps=30,scale=${ANCHO}:${ALTO_APP}:flags=lanczos,pad=${ANCHO}:${ALTO_APP + FRANJA}:0:${FRANJA}:color=${VERDE},` +
    `drawbox=x=0:y=${FRANJA - 6}:w=${ANCHO}:h=6:color=0xd4a843@1:t=fill,subtitles=subs.ass,` +
    `scale=${ANCHO_VIDEO}:-2:flags=lanczos,format=yuv420p`;
  // H.264 High 4.0: lo reproduce cualquier celular. (Forzar cuadros completos
  // más seguidos duplica el peso: la pantalla casi no cambia entre uno y otro.)
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", "lista.txt",
    "-vf", filtro, "-c:v", "libx264", "-preset", "slow", "-crf", "23", "-tune", "animation",
    "-profile:v", "high", "-level:v", "4.0",
    "-movflags", "+faststart", "-an", path.resolve(salida)], { cwd: dir, stdio: "inherit" });
  return { duracion: total };
}

/* La imagen que se ve antes de que arranque el video: un cuadro de la portada. */
export function portadaJpg(mp4, jpg, segundo = 1.3) {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", String(segundo), "-i", mp4, "-frames:v", "1",
    "-vf", "scale=360:-2:flags=lanczos", "-q:v", "4", jpg]);
}

export const duracionDe = (mp4) => parseFloat(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration",
  "-of", "csv=p=0", mp4]).toString());

export const limpiar = (dir) => { if (existsSync(dir)) rmSync(dir, { recursive: true, force: true }); };
