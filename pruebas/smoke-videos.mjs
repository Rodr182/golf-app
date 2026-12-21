// «Cómo se usa»: los videos tutoriales dentro de la app. Se llega desde la
// pantalla de entrar (sin cuenta), desde el inicio y con el enlace app#videos,
// que va en la invitación por WhatsApp. Cada video se abre en un reproductor
// que cabe entero en el celular, con anterior / siguiente. Revisa también que
// los archivos estén publicados (MP4 listo para reproducir mientras baja, con
// su portada) y que la duración que muestra la lista sea la del video.
//
// El Chromium de Playwright no trae H.264, así que aquí los videos no se
// reproducen: se revisa todo lo demás. En Chrome y Safari de verdad sí.
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
const BASE = "http://localhost:4173";
const shots = process.env.SHOTS_DIR || ".";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const CEL = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
let fallos = 0;
const errors = [];
const T = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const nuevaPagina = async (opts = CEL) => {
  const page = await (await browser.newContext(opts)).newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("dialog", (d) => d.accept());
  // WhatsApp se abre con window.open: se guarda lo que se iba a mandar.
  await page.addInitScript(() => { window.__abierto = []; window.open = (u) => { window.__abierto.push(u); return null; }; });
  return page;
};
const texto = (page) => page.locator("body").innerText();
const IDS = ["1-crea-tu-cuenta", "2-inscribete", "3-anota-los-scores", "4-resultados", "5-organiza-una-fecha"];
const segundos = (s) => { const m = s.match(/(?:(\d+) min)?\s*(?:(\d+) s)?/); return (parseInt(m[1] || 0) * 60) + parseInt(m[2] || 0); };

console.log("=== 1. SIN CUENTA: DESDE LA PANTALLA DE ENTRAR ===");
let page = await nuevaPagina();
await page.goto(BASE, { waitUntil: "networkidle" });
T("la pantalla de entrar ofrece los videos", await page.locator("[data-ver-videos]").count() === 1
  && /¿Primera vez\? Mira cómo se usa GolfBuddy/.test(await texto(page)));
await page.screenshot({ path: `${shots}/videos-0-entrar.png` });
await page.click("[data-ver-videos]");
await page.waitForSelector("[data-como-se-usa]");
{
  const ids = await page.locator("[data-video]").evaluateAll((els) => els.map((e) => e.getAttribute("data-video")));
  T("aparecen los 5 videos, en orden", JSON.stringify(ids) === JSON.stringify(IDS), ids.join(", "));
  const txt = await texto(page);
  T("con su título y de qué trata", /1\. Crea tu cuenta y únete a tu comunidad/.test(txt) && /5\. Organiza una fecha/.test(txt)
    && /sorteo de Grupos vs\. Grupos/.test(txt));
  T("avisa que no tienen sonido", /No tienen sonido: todo va en los subtítulos/.test(txt));
  T("la lista no descarga ningún video", await page.locator("video").count() === 0);
}
await page.screenshot({ path: `${shots}/videos-1-lista.png`, fullPage: true });
await page.click('button:has-text("← Entrar o crear cuenta")');
await page.waitForTimeout(250);
T("«← Entrar o crear cuenta» vuelve a la pantalla de entrar", await page.locator('button:text-is("Entrar")').count() === 1);

console.log("\n=== 2. EL ENLACE app#videos Y EL REPRODUCTOR ===");
page = await nuevaPagina();
await page.goto(BASE + "/#videos", { waitUntil: "networkidle" });
T("el enlace abre los videos directo, sin cuenta", await page.locator("[data-como-se-usa]").count() === 1);
await page.click('[data-video="3-anota-los-scores"]');
await page.waitForSelector('[data-reproductor="3-anota-los-scores"]');
{
  const v = page.locator("[data-reproductor] video");
  const a = await v.evaluate((el) => ({ src: el.getAttribute("src"), poster: el.getAttribute("poster"), controls: el.controls,
    inline: el.hasAttribute("playsinline"), muted: el.muted, autoplay: el.autoplay }));
  T("abre el video 3 con su portada", a.src === "./videos/3-anota-los-scores.mp4" && a.poster === "./videos/3-anota-los-scores.jpg", JSON.stringify(a));
  T("con controles, dentro de la página en el iPhone y arranca solo", a.controls && a.inline && a.muted && a.autoplay);
  await page.waitForTimeout(400);
  const b = await v.boundingBox();
  T("el video cabe entero en la pantalla del celular", b && b.y >= 0 && b.y + b.height <= 844 && b.width <= 390,
    b && `${Math.round(b.width)}×${Math.round(b.height)} desde y=${Math.round(b.y)}`);
  T("y es vertical como el video (720 × 1862)", b && Math.abs(b.width / b.height - 720 / 1862) < 0.02);
  const cerrar = await page.locator('button:has-text("✕ Cerrar")').boundingBox();
  T("el botón de cerrar se ve", cerrar && cerrar.y >= 0 && cerrar.y + cerrar.height <= 844);
  const sig = await page.locator('[data-reproductor] button:has-text("Siguiente →")').boundingBox();
  T("«Siguiente» también se ve sin bajar", sig && sig.y + sig.height <= 844, sig && `termina en y=${Math.round(sig.y + sig.height)}`);
}
await page.screenshot({ path: `${shots}/videos-2-reproductor.png` });
await page.click('[data-reproductor] button:has-text("Siguiente →")');
await page.waitForTimeout(200);
T("«Siguiente →» pasa al video 4", await page.locator('[data-reproductor="4-resultados"]').count() === 1);
await page.click('[data-reproductor] button:has-text("← Anterior")');
await page.waitForTimeout(200);
T("«← Anterior» vuelve al 3", await page.locator('[data-reproductor="3-anota-los-scores"]').count() === 1);
await page.keyboard.press("Escape");
await page.waitForTimeout(200);
T("Escape cierra el reproductor", await page.locator("[data-reproductor]").count() === 0);
await page.click('[data-video="5-organiza-una-fecha"]');
await page.waitForTimeout(200);
T("el último no tiene «Siguiente», sino «Listo»", await page.locator('[data-reproductor] button:has-text("Siguiente")').count() === 0
  && await page.locator('[data-reproductor] button:text-is("Listo")').count() === 1);
await page.click('button:has-text("✕ Cerrar")');
await page.waitForTimeout(200);
T("«✕ Cerrar» lo cierra", await page.locator("[data-reproductor]").count() === 0);
await page.click('button:has-text("Compartir por WhatsApp")');
{
  const u = (await page.evaluate(() => window.__abierto)).pop() || "";
  const msg = decodeURIComponent(u.split("text=")[1] || "");
  T("«Compartir por WhatsApp» manda el enlace directo a los videos", u.startsWith("https://wa.me/") && msg.includes(BASE + "/#videos"), msg.split("\n").pop());
}
await page.click('button:has-text("← Entrar o crear cuenta")');
await page.waitForTimeout(250);
T("al volver, el enlace deja de apuntar a los videos (recargar no vuelve ahí)", (await page.evaluate(() => window.location.hash)) === "");

console.log("\n=== 3. LOS ARCHIVOS PUBLICADOS ===");
const labels = {};
{
  page = await nuevaPagina();
  await page.goto(BASE + "/#videos", { waitUntil: "networkidle" });
  for (const id of IDS) labels[id] = (await page.locator(`[data-video="${id}"] > span`).last().innerText()).trim();
}
const hayFfprobe = (() => { try { execFileSync("ffprobe", ["-version"]); return true; } catch { return false; } })();
for (const id of IDS) {
  const r = await page.request.get(`${BASE}/videos/${id}.mp4`);
  const cuerpo = await r.body();
  const ok = r.status() === 200 && /video\/mp4/.test(r.headers()["content-type"] || "") && cuerpo.length > 200_000;
  // «moov» antes de «mdat»: el celular empieza a mostrarlo mientras baja.
  const cabeza = cuerpo.subarray(0, Math.min(cuerpo.length, 400_000)).toString("latin1");
  const rapido = cabeza.indexOf("moov") > 0 && (cabeza.indexOf("mdat") === -1 || cabeza.indexOf("moov") < cabeza.indexOf("mdat"));
  const p = await page.request.get(`${BASE}/videos/${id}.jpg`);
  const portadaOk = p.status() === 200 && /image\/jpeg/.test(p.headers()["content-type"] || "");
  let detalle = `${(cuerpo.length / 1e6).toFixed(1)} MB`;
  let medidas = true, duracion = true;
  const local = new URL(`../frontend/public/videos/${id}.mp4`, import.meta.url);
  if (hayFfprobe && existsSync(local)) {
    const [w, h, d] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration",
      "-of", "csv=p=0:s=,", local.pathname]).toString().trim().split(/[\n,]+/).map(Number);
    medidas = w === 720 && h <= 1920;
    duracion = Math.abs(segundos(labels[id]) - d) <= 2;
    detalle += ` · ${w}×${h} · dura ${d.toFixed(1)} s, la lista dice «${labels[id]}»`;
  }
  T(`${id}: publicado, listo para reproducir mientras baja, con portada`, ok && rapido && portadaOk, detalle);
  if (hayFfprobe) T(`${id}: 720 de ancho y no más de 1920 de alto (cualquier celular lo reproduce), y la duración de la lista es la real`, medidas && duracion);
}
if (!hayFfprobe) console.log("(sin ffprobe: no se revisan medidas ni duraciones)");

console.log("\n=== 4. CON CUENTA: DESDE EL INICIO Y EN LA INVITACIÓN ===");
page = await nuevaPagina();
await page.goto(BASE + "/#videos", { waitUntil: "networkidle" });
await page.click('button:has-text("← Entrar o crear cuenta")');
await page.click('button:has-text("Crear cuenta")');
{
  const t = page.locator('input:not([type="email"]):not([type="password"]):not([type="date"]):not([type="number"])');
  await t.first().fill("Ana"); await t.nth(1).fill("Prueba");
  await page.fill('input[type="email"]', "ana@t.com");
  const pw = page.locator('input[type="password"]');
  await pw.nth(0).fill("123456"); await pw.nth(1).fill("123456");
  await page.locator('button:text-is("Crear cuenta")').last().click();
  await page.waitForSelector("text=Bienvenido, Ana");
}
T("quien llegó por el enlace, volvió y creó su cuenta, aterriza en el inicio", await page.locator("[data-como-se-usa]").count() === 0);
await page.click('button:has-text("▶ Cómo se usa")');
await page.waitForSelector("[data-como-se-usa]");
T("el inicio tiene «▶ Cómo se usa» y abre los videos", await page.locator("[data-video]").count() === 5);
await page.click('button:has-text("← Volver")');
await page.waitForTimeout(250);
T("«← Volver» regresa al inicio", /Bienvenido, Ana/.test(await texto(page)));
// Con la sesión abierta, el enlace también entra directo.
await page.goto(BASE + "/#videos", { waitUntil: "networkidle" });
await page.waitForTimeout(300);
T("con la sesión abierta, el enlace abre los videos dentro de la app", await page.locator("[data-como-se-usa]").count() === 1
  && await page.locator('button:has(span:text-is("Inicio"))').count() === 1);
await page.locator('button:has(span:text-is("Inicio"))').click();
await page.waitForTimeout(250);
T("y al ir a otra pantalla el enlace se limpia", (await page.evaluate(() => window.location.hash)) === "");
// La invitación de la comunidad lleva el enlace a los videos.
await page.locator('button:has(span:text-is("Comunidades"))').click();
await page.click('button:has-text("+ Nueva comunidad")');
await page.locator("input").first().fill("Prueba Videos");
await page.click('button:has-text("Crear comunidad")');
await page.waitForTimeout(300);
await page.locator('button:has-text("Entrar")').first().click();
await page.waitForTimeout(300);
await page.click('button:has-text("📲 Invitar")');
{
  const u = (await page.evaluate(() => window.__abierto)).pop() || "";
  const msg = decodeURIComponent(u.split("text=")[1] || "");
  T("«📲 Invitar» manda el enlace a los videos para quien es nuevo", msg.includes(`🎬 Si es tu primera vez, mira cómo se usa (videos cortos): ${BASE}/#videos`),
    (msg.match(/🎬[^\n]*/) || [""])[0]);
}

console.log("\nerrores JS:", errors.length, errors.slice(0, 3));
console.log(fallos === 0 && errors.length === 0 ? "RESULTADO: todo correcto" : `RESULTADO: ${fallos} fallo(s), ${errors.length} error(es) JS`);
await browser.close();
process.exit(fallos || errors.length ? 1 : 0);
