// Una fecha completa con la vuelta del 10 al 18 cerrada: se juega del 1 al 9 dos
// veces. Se crea el evento, se arma el grupo, se anotan las 18 casillas en el
// celular del anotador, se consolida y se revisa lo que queda.
// Al final, lo mismo del 10 al 18: se sale por el 10 y la primera pasada es el
// Front, igual que del 1 al 9.
//
// El caso que importa: Diego recibe 3 strokes. Con el índice "gemelo" los recibe
// en el 5 (las dos pasadas) y en el 8 (la primera). Si se repitiera el mismo
// índice en la segunda pasada, también recibiría en el 8 otra vez: uno de más.
import { chromium } from "playwright";
const BASE = "http://localhost:4173";
const shots = process.env.SHOTS_DIR || ".";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const page = await (await browser.newContext({ viewport: { width: 1000, height: 1300 } })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("dialog", (d) => d.accept());
let fallos = 0;
const T = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const nav = async (l) => { await page.locator(`button:text-is("${l}")`).first().click(); await page.waitForTimeout(350); };
const texto = () => page.locator("body").innerText();
const crearCuenta = async (n, a, e, hcp) => {
  await page.click('button:has-text("Crear cuenta")');
  const t = page.locator('input:not([type="email"]):not([type="password"]):not([type="date"]):not([type="number"])');
  await t.first().fill(n); await t.nth(1).fill(a);
  await page.fill('input[type="email"]', e);
  if (hcp != null) await page.locator('input[type="number"]').first().fill(String(hcp));
  const pw = page.locator('input[type="password"]');
  await pw.nth(0).fill("123456"); await pw.nth(1).fill("123456");
  await page.locator('button:text-is("Crear cuenta")').last().click();
  await page.waitForSelector(`text=Bienvenido, ${n}`);
};
const salir = async () => { await page.click('button:text-is("Salir")'); await page.waitForSelector('button:has-text("Crear cuenta")'); };
const entrar = async (e) => {
  await page.fill('input[type="email"]', e);
  await page.locator('input[type="password"]').first().fill("123456");
  await page.locator('button:text-is("Entrar")').last().click();
  await page.waitForSelector("text=Bienvenido,");
};

// Los Inkas, del 1 al 9: par y stroke index de la tarjeta.
const PARES = [4, 4, 5, 3, 4, 3, 4, 5, 4];

await page.goto(BASE, { waitUntil: "networkidle" });
// Rodrigo (hcp 12) es el admin; Diego (hcp 4) es miembro.
await crearCuenta("Rodrigo", "Horna", "a@t.com", 12);
await nav("Comunidades");
await page.click('button:has-text("+ Nueva comunidad")');
await page.locator("input").first().fill("KFB");
await page.click('button:has-text("Crear comunidad")');
await page.waitForTimeout(300);
await salir();
await crearCuenta("Diego", "Guinea", "b@t.com", 4);
await nav("Comunidades");
{ const p = page.locator('button:has-text("Postular")'); if (await p.count()) await p.first().click(); await page.waitForTimeout(250); }
await salir();
await entrar("a@t.com");
await nav("Comunidades");
await page.locator('button:has-text("Entrar")').first().click();
await page.waitForSelector("text=Money List");
{ const ac = page.locator('button:has-text("Aceptar")'); if (await ac.count()) { await ac.first().click(); await page.waitForTimeout(300); } }

console.log("=== 1. AL CREAR LA FECHA SE ELIGE QUÉ HOYOS ESTÁN HABILITADOS ===");
await page.click('button:has-text("Eventos")');
await page.click('button:has-text("+ Crear evento")');
await page.fill('input[placeholder*="Fecha 5"]', "Sábado");
await page.locator('select:has(option[value="ida"])').selectOption("ida");
await page.waitForTimeout(200);
{
  const t = await texto();
  T("explica que se pasa dos veces por el 1 al 9", /pasando dos veces por el 1 al 9/.test(t));
  T("muestra el índice de la 1ª pasada, como en la tarjeta", /SI 1ª pasada\s+9\s+13\s+5\s+15\s+1\s+17\s+11\s+3\s+7/.test(t));
  T("y el de la 2ª, el de al lado", /SI 2ª pasada\s+10\s+14\s+6\s+16\s+2\s+18\s+12\s+4\s+8/.test(t));
}
await page.screenshot({ path: `${shots}/vuelta-1-crear.png`, fullPage: true });
await page.click('button:has-text("Crear evento")');
await page.waitForSelector("text=Inscripción abierta");
T("el evento avisa que se juega del 1 al 9 dos veces", /Del 1 al 9, dos veces/.test(await texto()));

console.log("\n=== 2. EL GRUPO SALE POR EL 1, SIN ELEGIR ===");
await page.click('button:has-text("Inscribirme")');
await page.locator('button:text-is("Diego Guinea")').first().click();
await page.waitForTimeout(150);
for (const nm of ["Inv A", "Inv B"]) {
  await page.fill('input[placeholder="Nombre del invitado"]', nm);
  await page.locator('button:has-text("+ Agregar")').first().click();
  await page.waitForTimeout(110);
}
await page.click('button:has-text("Cerrar inscripción y armar grupos")');
await page.waitForSelector("text=Grupo 1");
for (const nm of ["Rodrigo Horna", "Diego Guinea", "Inv A", "Inv B"]) {
  await page.locator(`button:text-is("${nm}"), button:text-is("🎟️ ${nm}")`).first().click();
  await page.waitForTimeout(90);
}
{
  const botonesSalida = await page.locator('button:text-is("Hoyo 10")').count();
  T("no se puede elegir salir por el 10 (está cerrado)", botonesSalida === 0, `${botonesSalida} botón(es)`);
}
await page.locator("select").first().selectOption({ label: "Rodrigo Horna" });
await page.waitForTimeout(200);
await page.click('button:has-text("Confirmar grupos →")');
await page.waitForSelector("text=En juego");

console.log("\n=== 3. ANOTANDO: LOS HOYOS SON LOS REALES, Y LOS STROKES CAEN DONDE DEBEN ===");
await nav("Iniciar Ronda");
await page.locator('button:has-text("Anotar scores →")').first().click();
await page.waitForTimeout(400);
await page.locator('button:has-text("Llenar scores"), button:has-text("Editar")').first().click();
await page.waitForSelector("text=Hándicaps de hoy");
{
  // Dentro del evento la explicación va plegada (en el celular empujaba la
  // pantalla de anotar). Abierta, no se tiene que volver a plegar sola al
  // anotar: el encabezado se rearma con cada golpe.
  T("la explicación arranca plegada dentro del evento", !/SI 2ª pasada/.test(await texto()));
  await page.locator('button:has-text("¿Cómo se reparten los strokes?")').first().click();
  await page.waitForTimeout(200);
  await page.locator('input[inputmode="numeric"]').first().fill("4");
  await page.waitForTimeout(500);
  T("abierta, sigue abierta aunque se anote un golpe", /SI 2ª pasada/.test(await texto()));
  await page.locator('button:has-text("Ocultar ▲")').first().click();
  await page.waitForTimeout(200);
}
{
  // Los puntos de avance: 1 al 9, dos veces.
  const puntos = await page.evaluate(() => [...document.querySelectorAll("button")]
    .filter((b) => /^Hoyo /.test(b.title || "")).map((b) => b.textContent.trim()));
  T("los puntos de avance van 1–9 y otra vez 1–9", puntos.join(",") === "1,2,3,4,5,6,7,8,9,1,2,3,4,5,6,7,8,9", puntos.join(","));
}
// En un celular cada pasada va entera en su propia fila (antes la segunda se
// partía: 1 y 2 al lado de la primera, y del 3 al 9 en otra línea).
const filasDePasadas = () => page.evaluate(() => [...document.querySelectorAll("[data-pasada]")].map((f) => {
  const botones = [...f.querySelectorAll("button")];
  return {
    etiqueta: (f.querySelector("span") || {}).textContent,
    hoyos: botones.map((b) => b.textContent.trim()).join(","),
    lineas: new Set(botones.map((b) => Math.round(b.getBoundingClientRect().top))).size,
  };
}));
{
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const filas = await filasDePasadas();
  T("en el celular cada pasada va en su propia fila, entera (1ª: 1–9, 2ª: 1–9)",
    filas.length === 2 && filas.every((f) => f.lineas === 1) &&
    filas[0].etiqueta === "1ª" && filas[1].etiqueta === "2ª" &&
    filas.every((f) => f.hoyos === "1,2,3,4,5,6,7,8,9"), JSON.stringify(filas));
  await page.setViewportSize({ width: 1000, height: 1300 });
  await page.waitForTimeout(300);
}
// Diego: en qué casillas recibe stroke, leído de la pantalla de cada hoyo.
const diegoRecibe = [];
const cabeceras = {};
const casillas = () => page.locator('input[inputmode="numeric"]');
for (let h = 0; h < 18; h++) {
  const t = await page.locator("body").innerText();
  const enc = (t.match(/Hoyo \d+\s*\n?\s*(1ª|2ª) pasada[\s\S]{0,60}?Par \d[\s\S]{0,20}?SI \d+/) || [""])[0].replace(/\s+/g, " ");
  if ([0, 4, 9, 16].includes(h)) cabeceras[h] = enc;
  // La fila de Diego dice "recibe N stroke" o "sin stroke aquí".
  const filaDiego = await page.evaluate(() => {
    const filas = [...document.querySelectorAll("div")].filter((d) => d.children.length >= 2 && /^Diego Guinea/.test(d.innerText || "") && /stroke/.test(d.innerText || ""));
    const f = filas.sort((a, b) => a.innerText.length - b.innerText.length)[0];
    return f ? f.innerText : "";
  });
  if (/recibe \d+ stroke/.test(filaDiego)) diegoRecibe.push(h);
  const par = PARES[h % 9];
  // Rodrigo par, Diego bogey, Inv A par, Inv B bogey.
  const golpes = [par, par + 1, par, par + 1];
  for (let j = 0; j < 4; j++) await casillas().nth(j).fill(String(golpes[j]));
  if (h < 17) { await page.locator('button:has-text("Hoyo")').last().click(); await page.waitForTimeout(110); }
}
T("la primera pantalla es el hoyo 1, 1ª pasada, par 4, SI 9", /Hoyo 1 1ª pasada.*Par 4.*SI 9/.test(cabeceras[0]), cabeceras[0]);
T("el hoyo 5 de la 1ª pasada es SI 1", /Hoyo 5 1ª pasada.*SI 1\b/.test(cabeceras[4]), cabeceras[4]);
T("la pantalla 10 es el hoyo 1 OTRA VEZ, 2ª pasada, con SI 10", /Hoyo 1 2ª pasada.*Par 4.*SI 10\b/.test(cabeceras[9]), cabeceras[9]);
T("y la 17 es el hoyo 8 de la 2ª pasada, con SI 4", /Hoyo 8 2ª pasada.*SI 4\b/.test(cabeceras[16]), cabeceras[16]);
// Diego: hcp 4 al 85% = 3 strokes, la base es 0 (los invitados juegan scratch).
T("Diego recibe exactamente 3 strokes", diegoRecibe.length === 3, diegoRecibe.map((h) => h + 1).join(","));
T("en el 5 (1ª y 2ª pasada) y en el 8 (1ª): casillas 5, 8 y 14", diegoRecibe.map((h) => h + 1).join(",") === "5,8,14",
  diegoRecibe.map((h) => h + 1).join(","));
T("y NO en el 8 de la 2ª pasada (repitiendo el índice, ahí recibiría uno de más)", !diegoRecibe.includes(16));
await page.screenshot({ path: `${shots}/vuelta-2-anotando.png`, fullPage: true });
await page.waitForTimeout(400);
await page.locator('button:has-text("← Grupos")').first().click();
await page.waitForTimeout(350);

console.log("\n=== 4. SE CONSOLIDA Y LA FECHA RECUERDA CÓMO SE JUGÓ ===");
await page.locator('button:has-text("Consolidar")').first().click();
await page.waitForTimeout(800);
{ const c = page.locator('button:has-text("Confirmar y consolidar")'); if (await c.count()) { await c.first().click(); await page.waitForTimeout(1000); } }
{
  const t = await texto();
  T("la plata cuadra en 0", /La plata cuadra en 0/.test(t), (t.match(/La plata (cuadra|NO cuadra)[^\n]*/) || [])[0]);
  T("los resultados avisan que fue del 1 al 9 dos veces", /Del 1 al 9, dos veces/.test(t));
  const guardada = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("gb_rounds_v2:"))
    .flatMap((k) => JSON.parse(localStorage.getItem(k)) || []).find((r) => r.eventName === "Sábado"));
  T("la fecha guardada dice que fue del 1 al 9 dos veces", guardada && guardada.recorrido === "ida", guardada && guardada.recorrido);
  T("y salió por el 1", guardada && guardada.teams.every((t2) => t2.start === 1) && guardada.results.eventStart === 1);
}
await page.locator('button:has-text("Ver el detalle")').first().click().catch(() => {});
await page.waitForTimeout(400);
{
  // La tarjeta de la auditoría: hoyos 1–9 | 1ª, 1–9 | 2ª.
  const t = await texto();
  T("la auditoría nombra las mitades por pasada (1ª y 2ª)", /1\s+2\s+3\s+4\s+5\s+6\s+7\s+8\s+9\s+1ª\s+1\s+2\s+3\s+4\s+5\s+6\s+7\s+8\s+9\s+2ª/.test(t));
  T("y el par de la fecha es 72 (36 + 36)", /\b36\s+[\s\S]{0,80}\b36\s+72\b/.test(t));
}
await page.screenshot({ path: `${shots}/vuelta-3-auditoria.png`, fullPage: true });

console.log("\n=== 5. EN EL PERFIL, CADA GOLPE VA A SU HOYO REAL ===");
await nav("Jugador (yo)");
await page.waitForTimeout(400);
{
  const t = await texto();
  T("la fecha aparece en Mis fechas, del 1 al 9 dos veces", /Sábado[\s\S]{0,120}del 1 al 9, dos veces/.test(t));
  // Hoyo por hoyo: Rodrigo hizo par en todo → 0.0 en los 9 hoyos jugados, nada en el 10–18.
  const hoyos = await page.evaluate(() => [...document.querySelectorAll("div[title^='Hoyo ']")]
    .map((d) => ({ t: d.getAttribute("title"), v: d.innerText.split("\n")[0] })));
  const jugados = hoyos.filter((h) => / 2 vez/.test(h.t)).length;
  const sinDatos = hoyos.filter((h) => / 0 vez/.test(h.t)).length;
  T("hoyo por hoyo: los 9 hoyos jugados tienen 2 golpes cada uno", jugados === 9, `${jugados} de 9`);
  T("y los 9 cerrados, ninguno", sinDatos === 9, `${sinDatos} de 9`);
  T("las estadísticas cuentan 18 pares (cada golpe contra el par de su hoyo)", /Par\s+18\s+·\s+100%/.test(t), (t.match(/Par\s+\d+\s+·\s+\d+%/) || [""])[0]);
}
await page.screenshot({ path: `${shots}/vuelta-4-perfil.png`, fullPage: true });

console.log("\n=== 6. DEL 10 AL 18 DOS VECES: SE SALE POR EL 10 Y LA 1ª PASADA ES EL FRONT ===");
await nav("Comunidades");
await page.locator('button:has-text("Entrar")').first().click();
await page.waitForSelector("text=Money List");
await page.click('button:has-text("Eventos")');
await page.click('button:has-text("+ Crear evento")');
await page.fill('input[placeholder*="Fecha 5"]', "Domingo");
await page.fill('input[type="date"]', new Date(Date.now() + 864e5).toISOString().slice(0, 10));   // otro día: no puede haber dos iguales
await page.locator('select:has(option[value="vuelta"])').selectOption("vuelta");
await page.waitForTimeout(200);
{
  const t = await texto();
  T("la explicación dice que todos salen por el hoyo 10", /todos salen por el\s+hoyo 10\b/.test(t));
  T("y que el Front es la primera pasada y el Back la segunda", /El Front es la primera\s+pasada y el Back la segunda/.test(t));
}
await page.click('button:has-text("Crear evento")');
await page.waitForSelector("text=Inscripción abierta");
await page.click('button:has-text("Inscribirme")');
await page.locator('button:text-is("Diego Guinea")').first().click();
await page.waitForTimeout(150);
for (const nm of ["Inv C", "Inv D"]) {
  await page.fill('input[placeholder="Nombre del invitado"]', nm);
  await page.locator('button:has-text("+ Agregar")').first().click();
  await page.waitForTimeout(110);
}
await page.click('button:has-text("Cerrar inscripción y armar grupos")');
await page.waitForSelector("text=Grupo 1");
for (const nm of ["Rodrigo Horna", "Diego Guinea", "Inv C", "Inv D"]) {
  await page.locator(`button:text-is("${nm}"), button:text-is("🎟️ ${nm}")`).first().click();
  await page.waitForTimeout(90);
}
{
  const t = await texto();
  const botonHoyo1 = await page.locator('button:text-is("Hoyo 1")').count();
  T("al armar el grupo, la salida ya es el hoyo 10, sin elegir", /SALIDA\s+Hoyo 10\b/.test(t) && botonHoyo1 === 0,
    `${(t.match(/SALIDA\s+[^\n]*/) || [""])[0]} · ${botonHoyo1} botón(es) "Hoyo 1"`);
}
await page.locator("select").first().selectOption({ label: "Rodrigo Horna" });
await page.waitForTimeout(200);
await page.click('button:has-text("Confirmar grupos →")');
await page.waitForSelector("text=En juego");
T("el grupo dice que sale por el hoyo 10", /Grupo 1 · salida hoyo 10\b/.test(await texto()), ((await texto()).match(/Grupo 1 · salida hoyo \d+/) || [""])[0]);
await nav("Iniciar Ronda");
await page.locator('button:has-text("Anotar scores →")').first().click();
await page.waitForTimeout(400);
await page.locator('button:has-text("Llenar scores"), button:has-text("Editar")').first().click();
await page.waitForSelector("text=Hándicaps de hoy");
{
  const puntos = await page.evaluate(() => [...document.querySelectorAll("button")]
    .filter((b) => /^Hoyo /.test(b.title || "")).map((b) => b.textContent.trim()));
  T("los puntos de avance van 10–18 y otra vez 10–18", puntos.join(",") === "10,11,12,13,14,15,16,17,18,10,11,12,13,14,15,16,17,18", puntos.join(","));
  const filas = await filasDePasadas();
  T("y cada fila lleva su etiqueta: 1ª arriba, 2ª abajo",
    filas.length === 2 && filas[0].etiqueta === "1ª" && filas[1].etiqueta === "2ª" &&
    filas.every((f) => f.hoyos === "10,11,12,13,14,15,16,17,18"), JSON.stringify(filas));
  const enc = () => page.locator("body").innerText().then((t) => (t.match(/Hoyo \d+ (1ª|2ª) pasada[\s\S]{0,60}?SI \d+/) || [""])[0].replace(/\s+/g, " "));
  const primera = await enc();
  T("se empieza por el hoyo 10, 1ª pasada, con su índice de la tarjeta (SI 8)", /Hoyo 10 1ª pasada.*SI 8\b/.test(primera), primera);
  for (let i = 0; i < 9; i++) { await page.locator('button:has-text("Hoyo")').last().click(); await page.waitForTimeout(90); }
  const decima = await enc();
  T("y la pantalla 10 es el 10 otra vez, 2ª pasada, con el gemelo (SI 7)", /Hoyo 10 2ª pasada.*SI 7\b/.test(decima), decima);
}
// Se anota la fecha entera, se consolida y se mira cómo quedó.
{
  const PARES_V = [4, 4, 4, 3, 5, 4, 5, 3, 4];   // Los Inkas, del 10 al 18
  await page.locator('button[title="Hoyo 10"]').first().click();   // de vuelta a la primera casilla
  await page.waitForTimeout(150);
  for (let h = 0; h < 18; h++) {
    const par = PARES_V[h % 9];
    const golpes = [par, par + 1, par, par + 1];
    for (let j = 0; j < 4; j++) await casillas().nth(j).fill(String(golpes[j]));
    if (h < 17) { await page.locator('button:has-text("Hoyo")').last().click(); await page.waitForTimeout(110); }
  }
  await page.waitForTimeout(400);
  await page.locator('button:has-text("← Grupos")').first().click();
  await page.waitForTimeout(350);
  await page.locator('button:has-text("Consolidar")').first().click();
  await page.waitForTimeout(800);
  { const c = page.locator('button:has-text("Confirmar y consolidar")'); if (await c.count()) { await c.first().click(); await page.waitForTimeout(1000); } }
  const t = await texto();
  T("se consolida y la plata cuadra en 0", /La plata cuadra en 0/.test(t), (t.match(/La plata (cuadra|NO cuadra)[^\n]*/) || [])[0]);
  T("los resultados dicen que se salió por el hoyo 10", /Salida del evento: hoyo 10\b/.test(t), (t.match(/Salida del evento: hoyo \d+/) || [""])[0]);
  T("el Front es la 1ª pasada y el Back la 2ª (no al revés)", /Front \(1ra\)/.test(t) && /Back \(2da\)/.test(t) && !/Front \(2da\)|Back \(1ra\)/.test(t),
    [...new Set(t.match(/(Front|Back) \(\d\w+\)/g) || [])].join(", "));
  T("cada concurso dice salida hoyo 10", /salida hoyo 10\b/.test(t) && !/salida hoyo 1\b/.test(t));
  const guardada = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("gb_rounds_v2:"))
    .flatMap((k) => JSON.parse(localStorage.getItem(k)) || []).find((r) => r.eventName === "Domingo"));
  T("la fecha guardada dice del 10 al 18, saliendo por la primera casilla",
    guardada && guardada.recorrido === "vuelta" && guardada.teams.every((t2) => t2.start === 1) && guardada.results.eventStart === 1,
    guardada && `${guardada.recorrido} · salida ${guardada.results.eventStart}`);
}
await page.locator('button:has-text("Ver el detalle")').first().click().catch(() => {});
await page.waitForTimeout(400);
{
  const t = await texto();
  T("la auditoría muestra primero la 1ª pasada y después la 2ª",
    /10\s+11\s+12\s+13\s+14\s+15\s+16\s+17\s+18\s+1ª\s+10\s+11\s+12\s+13\s+14\s+15\s+16\s+17\s+18\s+2ª/.test(t));
  T("y que se salió por el hoyo 10", /Salida hoyo 10\b/.test(t), (t.match(/Salida hoyo \d+/) || [""])[0]);
}
await page.screenshot({ path: `${shots}/vuelta-5-resultados-10al18.png`, fullPage: true });

console.log("\nerrores JS:", errors.length, errors.slice(0, 3));
console.log(fallos === 0 ? "RESULTADO: todo correcto" : `RESULTADO: ${fallos} fallo(s)`);
await browser.close();
process.exit(fallos || errors.length ? 1 : 0);
