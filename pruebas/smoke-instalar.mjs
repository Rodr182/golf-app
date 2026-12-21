// Instalar GolfBuddy como app: el archivo de instalación y los íconos, que
// Chrome la acepte como instalable, la tarjeta del inicio (con botón donde el
// navegador lo permite y con los pasos en iPhone y Android) y, con la app
// instalada en un iPhone, que la barra de arriba no quede debajo de la hora.
import { chromium, devices } from "playwright";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const BASE = "http://localhost:4173";
const shots = process.env.SHOTS_DIR || ".";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const errors = [];
let fallos = 0;
const T = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };

const nuevaPagina = async (opciones = {}, antes = null) => {
  const ctx = await browser.newContext(opciones);
  if (antes) await ctx.addInitScript(antes);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("dialog", (d) => d.accept());
  return { ctx, page };
};
const crearCuenta = async (page, n, a, e) => {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.click('button:has-text("Crear cuenta")');
  const t = page.locator('input:not([type="email"]):not([type="password"]):not([type="date"]):not([type="number"])');
  await t.first().fill(n); await t.nth(1).fill(a);
  await page.fill('input[type="email"]', e);
  const pw = page.locator('input[type="password"]');
  await pw.nth(0).fill("123456"); await pw.nth(1).fill("123456");
  await page.locator('button:text-is("Crear cuenta")').last().click();
  await page.waitForSelector(`text=Bienvenido, ${n}`);
  await page.waitForTimeout(300);
};
const tarjeta = (page) => page.locator("[data-tarjeta-instalar]");
const hayTarjeta = async (page) => (await tarjeta(page).count()) > 0;
// La página no se corre de lado y nada de la tarjeta se sale de la pantalla.
const cabe = (page) => page.evaluate(() => {
  const ancho = document.documentElement.clientWidth;
  const t = document.querySelector("[data-tarjeta-instalar]");
  const caja = t && t.parentElement;
  const fuera = caja ? [...caja.querySelectorAll("*")].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && (r.right > ancho + 0.5 || r.left < -0.5);
  }).length : 0;
  return { corre: document.documentElement.scrollWidth > ancho, fuera };
});

console.log("=== 1. ARCHIVO DE INSTALACIÓN E ÍCONOS ===");
{
  const { ctx, page } = await nuevaPagina();
  await page.goto(BASE, { waitUntil: "networkidle" });
  const info = await page.evaluate(async () => {
    const href = (sel) => document.querySelector(sel)?.href || "";
    const meta = (n) => document.querySelector(`meta[name="${n}"]`)?.content || "";
    const mUrl = href('link[rel="manifest"]');
    const m = mUrl ? await (await fetch(mUrl)).json() : {};
    const medir = (url) => new Promise((ok) => { const i = new Image(); i.onload = () => ok([i.naturalWidth, i.naturalHeight]); i.onerror = () => ok(null); i.src = url; });
    const iconos = [];
    for (const ic of m.icons || []) iconos.push({ ...ic, medida: await medir(new URL(ic.src, mUrl).href) });
    return {
      mUrl, m, iconos,
      apple: await medir(href('link[rel="apple-touch-icon"]')),
      favicon: await medir(href('link[rel="icon"][type="image/svg+xml"]')),
      titulo: meta("apple-mobile-web-app-title"), barra: meta("apple-mobile-web-app-status-bar-style"),
      capaz: meta("apple-mobile-web-app-capable"),
    };
  });
  T("la página enlaza el archivo de instalación", /manifest\.webmanifest$/.test(info.mUrl), info.mUrl);
  T("nombre en el celular: GolfBuddy", info.m.short_name === "GolfBuddy", info.m.short_name);
  T("se abre a pantalla completa (standalone)", info.m.display === "standalone");
  T("empieza y se queda dentro de la app (rutas relativas)", info.m.start_url === "./" && info.m.scope === "./");
  T("colores de la app (fondo y barra)", info.m.background_color === "#0f3d2e" && info.m.theme_color === "#0a2a20");
  for (const lado of [192, 512]) for (const uso of ["any", "maskable"]) {
    const ic = info.iconos.find((x) => x.sizes === `${lado}x${lado}` && x.purpose === uso);
    T(`ícono ${uso} de ${lado}: carga y mide ${lado}×${lado}`, !!ic && ic.medida && ic.medida[0] === lado && ic.medida[1] === lado, JSON.stringify(ic?.medida));
  }
  T("ícono del iPhone: carga y mide 180×180", info.apple && info.apple[0] === 180 && info.apple[1] === 180, JSON.stringify(info.apple));
  T("ícono de la pestaña (SVG) carga", !!info.favicon);
  T("iPhone: nombre GolfBuddy, pantalla completa y barra de estado transparente",
    info.titulo === "GolfBuddy" && info.capaz === "yes" && info.barra === "black-translucent");
  await ctx.close();
}

console.log("=== 2. CHROME LA ACEPTA COMO INSTALABLE ===");
{
  // En una ventana de incógnito Chrome nunca instala: hace falta un perfil normal.
  const dir = mkdtempSync(join(tmpdir(), "gb-perfil-"));
  const ctx = await chromium.launchPersistentContext(dir, { executablePath: "/opt/pw-browsers/chromium" });
  const page = ctx.pages()[0] || await ctx.newPage();
  await page.goto(BASE, { waitUntil: "networkidle" });
  const cdp = await ctx.newCDPSession(page);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  T("Chrome no encuentra nada que impida instalarla", installabilityErrors.length === 0, JSON.stringify(installabilityErrors));
  const { errors: erroresManifest } = await cdp.send("Page.getAppManifest");
  T("el archivo de instalación no tiene errores", erroresManifest.length === 0, JSON.stringify(erroresManifest));
  await ctx.close();
  rmSync(dir, { recursive: true, force: true });
}

console.log("=== 3. COMPUTADOR: BOTÓN INSTALAR ===");
{
  const { ctx, page } = await nuevaPagina({ viewport: { width: 1100, height: 800 } });
  await crearCuenta(page, "Rodrigo", "Horna", "a@t.com");
  T("sin aviso del navegador, en el computador no hay tarjeta", !(await hayTarjeta(page)));
  // Lo que hace Chrome cuando decide que se puede instalar.
  await page.evaluate(() => {
    const e = new Event("beforeinstallprompt", { cancelable: true });
    e.prompt = () => { window.__pidio = (window.__pidio || 0) + 1; };
    e.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });
    window.dispatchEvent(e);
    window.__cancelado = e.defaultPrevented;
  });
  await page.waitForTimeout(200);
  T("con el aviso de Chrome aparece la tarjeta", await hayTarjeta(page));
  T("…dice «en este computador»", await page.locator("text=Instala GolfBuddy en este computador").isVisible());
  T("la app toma el aviso (Chrome no muestra el suyo encima)", await page.evaluate(() => window.__cancelado === true));
  await page.screenshot({ path: `${shots}/instalar-computador.png` });
  await page.locator('button:text-is("Instalar")').click();
  await page.waitForTimeout(300);
  T("«Instalar» abre la ventana de Chrome una vez", (await page.evaluate(() => window.__pidio)) === 1);
  T("instalada: la tarjeta se va", !(await hayTarjeta(page)));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("text=Bienvenido, Rodrigo");
  T("al volver a entrar ya no sale", !(await hayTarjeta(page)));
  await ctx.close();
}

console.log("=== 4. IPHONE: LOS PASOS ===");
for (const ancho of [390, 360]) {
  const { ctx, page } = await nuevaPagina({ ...devices["iPhone 13"], viewport: { width: ancho, height: 760 } });
  await crearCuenta(page, "Rodrigo", "Horna", "a@t.com");
  T(`(${ancho} px) la tarjeta sale en el inicio`, await hayTarjeta(page));
  T(`(${ancho} px) dice «en tu celular»`, await page.locator("text=Instala GolfBuddy en tu celular").isVisible());
  T(`(${ancho} px) en el iPhone no hay botón Instalar (no existe): hay pasos`,
    (await page.locator('button:text-is("Instalar")').count()) === 0 && await page.locator('button:text-is("Ver cómo instalarla")').isVisible());
  await page.locator('button:text-is("Ver cómo instalarla")').tap();
  await page.waitForTimeout(200);
  const texto = await tarjeta(page).locator("xpath=..").innerText();
  T(`(${ancho} px) paso 1: Compartir, con su dibujo`, /Compartir/.test(texto) && (await page.locator('svg[aria-label="Compartir"]').count()) === 1);
  T(`(${ancho} px) paso 2: «Agregar a inicio»`, /Agregar a inicio/.test(texto));
  T(`(${ancho} px) avisa que puede pedir correo y contraseña`, /correo y contraseña/.test(texto));
  const c = await cabe(page);
  T(`(${ancho} px) nada se sale de la pantalla`, !c.corre && c.fuera === 0, JSON.stringify(c));
  if (ancho === 390) await page.screenshot({ path: `${shots}/instalar-iphone.png` });
  await page.locator('button:text-is("Ahora no")').tap();
  await page.waitForTimeout(200);
  T(`(${ancho} px) «Ahora no» la esconde`, !(await hayTarjeta(page)));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("text=Bienvenido, Rodrigo");
  T(`(${ancho} px) sigue escondida al volver a entrar`, !(await hayTarjeta(page)));
  // Pasado un mes vuelve a aparecer.
  await page.evaluate(() => localStorage.setItem("gb_instalar_oculta", String(Date.now() - 31 * 864e5)));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("text=Bienvenido, Rodrigo");
  T(`(${ancho} px) después de un mes vuelve a aparecer`, await hayTarjeta(page));
  await ctx.close();
}

console.log("=== 5. ANDROID SIN BOTÓN DEL NAVEGADOR: LOS PASOS ===");
{
  const { ctx, page } = await nuevaPagina({ ...devices["Pixel 5"] });
  await crearCuenta(page, "Rodrigo", "Horna", "a@t.com");
  T("la tarjeta sale en el inicio", await hayTarjeta(page));
  await page.locator('button:text-is("Ver cómo instalarla")').tap();
  await page.waitForTimeout(200);
  const texto = await tarjeta(page).locator("xpath=..").innerText();
  T("los pasos hablan del menú y de «Instalar app»", /menú/.test(texto) && /Instalar app/.test(texto));
  T("y de qué hacer si se abrió desde WhatsApp", /WhatsApp/.test(texto) && /Abrir en Chrome/.test(texto));
  // Si Chrome avisa después, aparece el botón directo en vez de los pasos.
  await page.evaluate(() => {
    const e = new Event("beforeinstallprompt", { cancelable: true });
    e.prompt = () => {}; e.userChoice = Promise.resolve({ outcome: "dismissed", platform: "web" });
    window.dispatchEvent(e);
  });
  await page.waitForTimeout(200);
  T("si Chrome avisa, sale el botón Instalar", await page.locator('button:text-is("Instalar")').isVisible());
  await page.locator('button:text-is("Instalar")').tap();
  await page.waitForTimeout(300);
  T("si la persona dice que no, la tarjeta queda (con los pasos a mano)", await hayTarjeta(page) && (await page.locator('button:text-is("Instalar")').count()) === 0);
  await ctx.close();
}

console.log("=== 6. ABIERTA DESDE EL ÍCONO ===");
{
  // iPhone: Safari marca navigator.standalone al abrir desde el ícono.
  const { ctx, page } = await nuevaPagina({ ...devices["iPhone 13"] },
    () => Object.defineProperty(Navigator.prototype, "standalone", { get: () => true }));
  await crearCuenta(page, "Rodrigo", "Horna", "a@t.com");
  T("iPhone, desde el ícono: no invita a instalar lo que ya está instalado", !(await hayTarjeta(page)));
  await ctx.close();
}
{
  // Android y computador: la app instalada se abre en modo "standalone".
  const { ctx, page } = await nuevaPagina({ ...devices["Pixel 5"] }, () => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : original(q));
  });
  await crearCuenta(page, "Rodrigo", "Horna", "a@t.com");
  T("Android, desde el ícono: tampoco", !(await hayTarjeta(page)));
  await ctx.close();
}

console.log("=== 7. IPHONE CON LA APP INSTALADA: LA HORA NO TAPA NADA ===");
{
  const { ctx, page } = await nuevaPagina({ ...devices["iPhone 13"] });
  await crearCuenta(page, "Rodrigo", "Horna", "a@t.com");
  // De paso: los círculos de adorno del inicio no se quedan con los toques.
  // Antes, en el celular, la mitad derecha de "Mis comunidades" no respondía.
  for (const ancho of [390, 360]) {
    await page.setViewportSize({ width: ancho, height: 760 });
    const sordos = await page.evaluate(() => {
      const b = [...document.querySelectorAll("button")].find((x) => x.textContent === "Mis comunidades");
      b.scrollIntoView({ block: "center" });
      const q = b.getBoundingClientRect();
      const fuera = [];
      for (let fx = 0.05; fx < 1; fx += 0.05) for (const fy of [0.3, 0.5, 0.7]) {
        if (!b.contains(document.elementFromPoint(q.left + q.width * fx, q.top + q.height * fy))) fuera.push(Math.round(fx * 100) + "%");
      }
      return [...new Set(fuera)];
    });
    T(`(${ancho} px) todo el botón «Mis comunidades» responde al toque`, sordos.length === 0, sordos.join(" "));
  }
  await page.setViewportSize(devices["iPhone 13"].viewport);
  await page.evaluate(() => window.scrollTo(0, 0));
  const medir = () => page.evaluate(() => {
    const barra = [...document.querySelectorAll("div")].find((d) => d.textContent.startsWith("GolfBuddy") && getComputedStyle(d).position === "sticky");
    const cubre = getComputedStyle(document.body, "::before");
    return { barra: barra ? Math.round(barra.getBoundingClientRect().top) : null, franja: parseFloat(cubre.height) || 0, color: cubre.backgroundColor };
  });
  const normal = await medir();
  T("en el navegador todo queda igual que antes (barra arriba del todo)", normal.barra === 0 && normal.franja === 0, JSON.stringify(normal));
  // Instalada en un iPhone con isla: 47 px de hora y batería arriba, 34 abajo.
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47, bottom: 34 } });
  await page.waitForTimeout(200);
  const app = await medir();
  T("instalada: la franja de la hora se pinta verde", app.franja === 47 && app.color === "rgb(10, 42, 32)", JSON.stringify(app));
  T("instalada: la barra de GolfBuddy empieza debajo de la hora", app.barra === 47, JSON.stringify(app));
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.waitForTimeout(200);
  const bajando = await medir();
  T("al bajar, la barra se queda pegada debajo de la hora (no se mete abajo)", bajando.barra === 47, JSON.stringify(bajando));
  const menu = await page.evaluate(() => {
    const nav = [...document.querySelectorAll("div")].find((d) => getComputedStyle(d).position === "fixed" && getComputedStyle(d).bottom === "0px");
    const r = nav.getBoundingClientRect();
    return { abajo: Math.round(innerHeight - r.bottom), relleno: getComputedStyle(nav).paddingBottom };
  });
  T("el menú de abajo deja libre la raya de inicio del iPhone", menu.abajo === 0 && menu.relleno === "34px", JSON.stringify(menu));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${shots}/instalar-iphone-instalada.png` });
  await ctx.close();
}

console.log("=== 8. LA PANTALLA DE ENTRAR LLENA TODO EL ALTO ===");
// Antes el fondo verde terminaba donde terminaba el formulario y abajo quedaba
// una franja blanca; en la app instalada (toda la pantalla) se notaba mucho.
for (const [nombre, alto, arriba] of [["en el navegador", 664, 0], ["instalada en el iPhone", 844, 47], ["en un computador alto", 1200, 0]]) {
  const opciones = nombre.includes("computador") ? { viewport: { width: 1280, height: alto } } : { ...devices["iPhone 13"], viewport: { width: 390, height: alto } };
  const { ctx, page } = await nuevaPagina(opciones);
  if (arriba) await (await ctx.newCDPSession(page)).send("Emulation.setSafeAreaInsetsOverride", { insets: { top: arriba, bottom: 34 } });
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForTimeout(200);
  const r = await page.evaluate(() => {
    const el = document.elementFromPoint(innerWidth / 2, innerHeight - 2);
    return { verde: !!el && getComputedStyle(el).backgroundImage.includes("gradient"), sobra: document.documentElement.scrollHeight - innerHeight };
  });
  T(`entrar, ${nombre}: el fondo verde llega hasta abajo, sin scroll de más`, r.verde && r.sobra === 0, JSON.stringify(r));
  await ctx.close();
}

T("sin errores de la página", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(fallos ? `\nRESULTADO: ${fallos} cosa(s) fallaron` : "\nRESULTADO: todo correcto");
process.exit(fallos ? 1 : 0);
