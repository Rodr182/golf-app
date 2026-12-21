// Anotar en el celular: tocar una casilla con un número y escribir otro tiene
// que dejar el número nuevo. Antes, con un 4 escrito, tocar el 5 dejaba 15.
import { chromium } from "playwright";
const BASE = "http://localhost:4173";
const shots = process.env.SHOTS_DIR || ".";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
// Tamaño de iPhone, con pantalla táctil.
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("dialog", (d) => d.accept());
let fallos = 0;
const T = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
// En el celular el menú es la barra de abajo: cada botón lleva ícono y nombre.
const nav = async (l) => { await page.locator(`button:has(span:text-is("${l}"))`).first().click(); await page.waitForTimeout(350); };
const crearCuenta = async (n, a, e) => {
  await page.click('button:has-text("Crear cuenta")');
  const t = page.locator('input:not([type="email"]):not([type="password"]):not([type="date"]):not([type="number"])');
  await t.first().fill(n); await t.nth(1).fill(a);
  await page.fill('input[type="email"]', e);
  const pw = page.locator('input[type="password"]');
  await pw.nth(0).fill("123456"); await pw.nth(1).fill("123456");
  await page.locator('button:text-is("Crear cuenta")').last().click();
  await page.waitForSelector(`text=Bienvenido, ${n}`);
};
// Lo que quedó guardado para el primer jugador, en orden de casilla.
const guardado = () => page.evaluate(() => {
  const evs = Object.keys(localStorage).filter((k) => k.startsWith("gb_events_v1"))
    .flatMap((k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } })
    .filter((e) => e && !e._deleted);
  const g = evs.flatMap((ev) => ev.groups || [])[0];
  return g ? (g.scores[g.playerIds[0]] || []) : [];
});
// Tocar la casilla como con el dedo y escribir.
const tocarYEscribir = async (loc, teclas, antes = null) => {
  await loc.tap();
  await page.waitForTimeout(80);
  if (antes) await page.keyboard.press(antes);
  for (const t of teclas) { await page.keyboard.type(t); await page.waitForTimeout(60); }
  await page.waitForTimeout(150);
  return loc.inputValue();
};

await page.goto(BASE, { waitUntil: "networkidle" });
await crearCuenta("Rodrigo", "Horna", "a@t.com");
await nav("Comunidades");
await page.click('button:has-text("+ Nueva comunidad")');
await page.locator("input").first().fill("KFB");
await page.click('button:has-text("Crear comunidad")');
await page.waitForTimeout(300);
await page.locator('button:has-text("Entrar")').first().click();
await page.waitForSelector("text=Money List");
await page.click('button:has-text("Eventos")');
await page.click('button:has-text("+ Crear evento")');
await page.fill('input[placeholder*="Fecha 5"]', "Hoy");
await page.click('button:has-text("Crear evento")');
await page.waitForSelector("text=Inscripción abierta");
await page.click('button:has-text("Inscribirme")');
for (const nm of ["Inv A", "Inv B", "Inv C"]) {
  await page.fill('input[placeholder="Nombre del invitado"]', nm);
  await page.locator('button:has-text("+ Agregar")').first().click();
  await page.waitForTimeout(110);
}
await page.click('button:has-text("Cerrar inscripción y armar grupos")');
await page.waitForSelector("text=Grupo 1");
for (const nm of ["Rodrigo Horna", "Inv A", "Inv B", "Inv C"]) {
  await page.locator(`button:text-is("${nm}"), button:text-is("🎟️ ${nm}")`).first().click();
  await page.waitForTimeout(90);
}
await page.locator("select").first().selectOption({ label: "Rodrigo Horna" });
await page.waitForTimeout(250);
await page.click('button:has-text("Confirmar grupos →")');
await page.waitForSelector("text=En juego");
await page.locator('button:has-text("Llenar scores"), button:has-text("Editar")').first().click();
await page.waitForSelector("text=Hándicaps de hoy");

console.log("=== 1. HOYO POR HOYO ===");
const casilla = page.locator('input[placeholder="·"]').first();
T("escribir 4 en una casilla vacía deja 4", (await tocarYEscribir(casilla, ["4"])) === "4");
T("tocar la casilla con 4 y escribir 5 deja 5 (antes quedaba 15)", (await tocarYEscribir(casilla, ["5"])) === "5", await casilla.inputValue());
T("con el cursor al final y escribiendo 6, deja 6", (await tocarYEscribir(casilla, ["6"], "End")) === "6", await casilla.inputValue());
T("con el cursor al principio y escribiendo 7, deja 7", (await tocarYEscribir(casilla, ["7"], "Home")) === "7", await casilla.inputValue());
T("un 10 se escribe con el 1 y el 0", (await tocarYEscribir(casilla, ["1", "0"])) === "10", await casilla.inputValue());
T("un 0 no es un score: no cambia nada", (await tocarYEscribir(casilla, ["0"])) === "10", await casilla.inputValue());
T("y no pasa de 15", (await tocarYEscribir(casilla, ["1", "9"])) !== "19", await casilla.inputValue());
await tocarYEscribir(casilla, ["4"]);
T("lo que se escribe queda guardado", (await guardado())[0] === 4, JSON.stringify((await guardado()).slice(0, 3)));
{
  const fs = await casilla.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  T("letra de la casilla de 16 px o más (si no, el iPhone hace zoom)", fs >= 16, `${fs}px`);
  const ta = await casilla.evaluate((el) => getComputedStyle(el).touchAction);
  T("dos toques rápidos no acercan la pantalla", ta === "manipulation", ta);
}
await page.screenshot({ path: `${shots}/casilla-1-hoyo.png` });

console.log("\n=== 2. TARJETA COMPLETA ===");
await page.click('button:has-text("Tarjeta completa")');
await page.waitForTimeout(300);
const celdas = page.locator('div[style*="overflow-x: auto"] input[inputmode="numeric"]');
const c0 = celdas.first();
T("la casilla del hoyo 1 muestra el 4 de antes", (await c0.inputValue()) === "4", await c0.inputValue());
T("tocarla y escribir 5 deja 5", (await tocarYEscribir(c0, ["5"])) === "5", await c0.inputValue());
T("con el cursor al final, escribir 3 deja 3", (await tocarYEscribir(c0, ["3"], "End")) === "3", await c0.inputValue());
T("un 12 se escribe con el 1 y el 2", (await tocarYEscribir(c0, ["1", "2"])) === "12", await c0.inputValue());
{
  // Antes esta casilla aceptaba cualquier cosa: 45, 453, hasta 1452.
  const v = await tocarYEscribir(c0, ["4", "5"], "End");
  T("ya no acepta números imposibles: siempre de 1 a 15", /^\d+$/.test(v) && +v >= 1 && +v <= 15, v);
}
const c1 = celdas.nth(1);
T("el hoyo 2 vacío acepta un 6", (await tocarYEscribir(c1, ["6"])) === "6");
{
  const g = await guardado();
  T("y queda guardado", g[1] === 6, JSON.stringify(g.slice(0, 3)));
  const fs = await c0.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  T("letra de 16 px en la tarjeta completa", fs >= 16, `${fs}px`);
}
await page.screenshot({ path: `${shots}/casilla-2-tarjeta.png` });

console.log("\n=== 3. LOS DEMÁS CAMPOS TAMPOCO HACEN ZOOM ===");
{
  const chicos = await page.locator('input:not([type="checkbox"]):not([type="radio"]), select').evaluateAll((els) =>
    els.filter((e) => e.offsetParent !== null && parseFloat(getComputedStyle(e).fontSize) < 16)
      .map((e) => `${e.tagName.toLowerCase()} ${getComputedStyle(e).fontSize}`));
  T("ningún campo visible con letra menor a 16 px", chicos.length === 0, chicos.slice(0, 5).join(", "));
}

console.log("\nerrores JS:", errors.length, errors.slice(0, 3));
console.log(fallos === 0 ? "RESULTADO: todo correcto" : `RESULTADO: ${fallos} fallo(s)`);
await browser.close();
process.exit(fallos || errors.length ? 1 : 0);
