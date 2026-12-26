// Un evento con reglas distintas a las de su comunidad, de principio a fin y en
// un celular: se ponen al crearlo, las ven todos, se anota y se paga con ellas,
// y ni la comunidad ni los demás eventos cambian. También: ponerlas o quitarlas
// después, y que «Personalizar reglas» de una ronda rápida se cumpla de verdad.
// Todo con jugadores inventados, cargados ya armados.
import { chromium } from "playwright";
const BASE = process.env.BASE_URL || "http://localhost:4173";
const shots = process.env.SHOTS_DIR || ".";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
page.setDefaultTimeout(8000);
const errors = [], dialogos = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("dialog", (d) => { dialogos.push(d.message()); d.accept(); });
let fallos = 0;
const T = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pausa = (ms = 130) => page.waitForTimeout(ms);
const texto = () => page.locator("body").innerText();
const foto = (n) => page.screenshot({ path: `${shots}/reglas-${n}.png`, fullPage: true });
const nav = async (l) => { await page.locator(`button:has(span:text-is("${l}"))`).last().click(); await pausa(); };
const leer = (raiz) => page.evaluate((r) => Object.keys(localStorage).filter((k) => k.startsWith(r)).flatMap((k) => JSON.parse(localStorage.getItem(k)) || []), raiz);
const evento = async (nombre) => (await leer("gb_events_v1")).find((e) => e.name.startsWith(nombre) && !e._deleted);
const fechaDe = async (nombre) => (await leer("gb_rounds_v2")).filter((r) => r.eventName && r.eventName.startsWith(nombre) && !r._deleted).pop();
const comunidad = async () => (await leer("gb_comm_v2")).find((c) => c.id === "c1");
const desborde = () => page.evaluate(() => document.scrollingElement.scrollWidth - document.documentElement.clientWidth);
const recargar = async () => { await page.reload(); await page.waitForSelector('button:text-is("Salir")'); };
const comoUsuario = async (id) => {
  await pausa(200);   // que termine de guardar lo anterior
  await page.evaluate((i) => localStorage.setItem("gb_me_v1", JSON.stringify(i)), id);
  await recargar();
};
const aLaComunidad = async () => { await nav("Comunidades"); await page.locator('button:has-text("Entrar")').first().click(); await pausa(); };
const aEventos = async () => { await aLaComunidad(); await page.click('button:has-text("Eventos (")'); await pausa(); };
const abrirEvento = async (nombre) => {
  await aEventos();
  await page.evaluate((n) => [...document.querySelectorAll("button")].find((b) => /Gestionar/.test(b.innerText) && b.parentElement.innerText.includes(n)).click(), nombre);
  await pausa(300);
};
// Escribir como en el celular: tocar la casilla (se marca lo que hay) y teclear.
const escribir = async (campo, valor) => { await page.tap(`[data-regla="${campo}"]`); await pausa(60); await page.keyboard.type(valor); };
const valor = (campo) => page.locator(`[data-regla="${campo}"]`).inputValue();
const cambios = () => page.locator("[data-cambios-reglas]").innerText();
const tarjeta = () => page.locator("[data-reglas-evento]");
// Los golpes se cargan ya anotados: escribir 72 casillas es otra prueba.
const anotar = async (nombre) => {
  await pausa(300);
  await page.evaluate((n) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith("gb_events_v1") && JSON.parse(localStorage.getItem(x)).some((e) => e.name.startsWith(n)));
    const evs = JSON.parse(localStorage.getItem(k)), ev = evs.find((e) => e.name.startsWith(n));
    const par = [4, 4, 5, 3, 4, 3, 4, 5, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4];
    ev.groups.forEach((g) => { g.scores = Object.fromEntries(g.playerIds.map((pid) => [pid, par.map((p, i) => String(p + ((i + pid.length + Number(pid.slice(1))) % 3 === 0 ? 2 : (i * Number(pid.slice(1))) % 2)))])); });
    ev._rev = (ev._rev || 0) + 1;
    localStorage.setItem(k, JSON.stringify(evs));
  }, nombre);
  await recargar();
};
const abrirParaAnotar = async (nombre) => {
  await nav("Ronda");
  await page.evaluate((n) => [...document.querySelectorAll("button")].find((b) => /Anotar scores|Ver en vivo|Continuar|Ver ronda/.test(b.innerText) && b.parentElement.innerText.includes(n)).click(), nombre);
  await pausa(300);
};
const consolidar = async () => { await page.locator('button:has-text("Consolidar resultados")').first().click(); await page.waitForSelector("text=Token ="); await pausa(300); };
const suma = (r) => r.results.rows.reduce((s, x) => s + x.totalMoney, 0);
const hayMedal = (r) => r.results.rows.some((x) => x.contests.some((c) => c.medal));

// ---- Una comunidad con 6 miembros; Beto (u2) organiza sin ser administrador ----
const JUG = [["u1", "Ana", "Ríos", 12], ["u2", "Beto", "Salas", 4], ["u3", "Carlos", "Vera", 18], ["u4", "Dante", "Muñoz", 9], ["u5", "Eva", "Paz", 22], ["u6", "Fabio", "Lira", 15]]
  .map(([id, name, last, hcp]) => ({ id, name, last, last2: "", hcp, email: `${id}@t.com`, pass: "123456", communities: ["c1"], _rev: 1 }));
await page.goto(BASE);
await page.evaluate((jug) => {
  localStorage.setItem("gb_players_v2", JSON.stringify(jug));
  localStorage.setItem("gb_comm_v2", JSON.stringify([{ id: "c1", name: "Los Birdies", gameMode: "Machetero", rulePct: 75, tokenValue: 5, currency: "S/.",
    bet: { front: 2, back: 2, match: 3, bye: 1 }, medal: { tokens: 0, rulePct: 100 }, regla8: true, regla8Map: { losinkas: [4, 13] }, multiStroke: false,
    armado: "4y3", miembrosOrganizan: true, admin: "u1", admins: [], members: jug.map((j) => j.id), _rev: 1 }]));
}, JUG);
await comoUsuario("u2");
const comunidadAntes = JSON.stringify(await comunidad());

console.log("=== 1. AL CREAR EL EVENTO SE PUEDE ELEGIR ===");
await aEventos();
await page.click('button:has-text("+ Crear evento")');
{
  const t = await texto();
  T("la opción está y viene apagada", !(await page.locator("[data-reglas-distintas]").isChecked()));
  T("dice con qué reglas se juega si no se toca", /Si no, se juega con las de Los Birdies: Hándicap 75% · Token S\/\.5 · Front 2, Back 2, Match 3, Bye 1 · Regla 8: hoyos 4 y 13\./.test(t.replace(/\s+/g, " ")));
}
await page.locator("[data-reglas-distintas]").check();
{
  const v = {};
  for (const k of ["rulePct", "tokenValue", "front", "back", "match", "bye", "medalTokens", "medalPct"]) v[k] = await valor(k);
  T("el formulario arranca con las reglas de la comunidad", igual(Object.values(v), ["75", "5", "2", "2", "3", "1", "0", "100"]), Object.values(v).join(" · "));
  T("con la Regla 8 en sus hoyos (4 y 13)", igual(await page.locator('[data-hoyo-regla8][aria-pressed="true"]').allInnerTexts(), ["4", "13"]));
  T("y avisa que todavía no cambió nada", /Por ahora es igual a las reglas de Los Birdies/.test(await cambios()));
}
await escribir("rulePct", "100");
await escribir("tokenValue", "20");
await escribir("medalTokens", "2");
await page.tap('[data-hoyo-regla8="8"]');
T("al tocar una casilla y escribir, reemplaza (100, no 75100)", await valor("rulePct") === "100" && await valor("tokenValue") === "20", `${await valor("rulePct")} · ${await valor("tokenValue")}`);
{
  const c = await cambios();
  T("muestra lo que cambia y cómo es en la comunidad", /Cambia: Hándicap 100%; Token S\/\.20; Medal 2 \(100%\); Regla 8: hoyos 4, 8 y 13\. En Los Birdies: Hándicap 75%; Token S\/\.5; Sin Medal; Regla 8: hoyos 4 y 13\./.test(c), c);
}
await page.tap('[data-regla="match"]'); await page.keyboard.press("Backspace");
T("si se borra un campo, se ve en gris lo de la comunidad", await valor("match") === "" && await page.locator('[data-regla="match"]').getAttribute("placeholder") === "3" && !/M/.test((await cambios()).split("En Los")[0].replace("Medal", "")));
{
  const chicos = await page.evaluate(() => [...document.querySelectorAll("input, select")].filter((x) => x.type !== "checkbox" && parseFloat(getComputedStyle(x).fontSize) < 16).length);
  T("ningún campo tiene letra chica (el iPhone no se acerca al tocarlo)", chicos === 0, `${chicos}`);
  T("nada se sale de la pantalla", await desborde() <= 0);
  await page.setViewportSize({ width: 360, height: 740 }); await pausa(150);
  T("ni en un celular más angosto (360)", await desborde() <= 0);
  await foto("1-crear"); await page.setViewportSize({ width: 390, height: 844 });
}
await page.click('button:text-is("Crear evento")'); await pausa();
T("sin nombre no se crea, y dice qué falta", /Falta el nombre del evento/.test(await texto()) && !(await leer("gb_events_v1")).length);
await page.fill('input[placeholder*="Fecha 5"]', "Clásico");
await page.click('button:text-is("Crear evento")');
await page.waitForSelector("text=Inscripción abierta"); await pausa(300);
{
  const ev = await evento("Clásico");
  T("el evento guarda sus reglas", igual(ev.reglasPropias, { rulePct: 100, tokenValue: 20, bet: { front: 2, back: 2, match: 3, bye: 1 }, medal: { tokens: 2, rulePct: 100 }, multiStroke: false, regla8: true, regla8Map: { losinkas: [4, 8, 13] } }), JSON.stringify(ev.reglasPropias));
  T("y quién las puso", ev.reglasPor === "u2" && ev.reglasAt > 0);
  T("la comunidad no cambió en nada", JSON.stringify(await comunidad()) === comunidadAntes);
  T("la tarjeta del evento lo dice", /Este evento tiene sus propias reglas/.test(await tarjeta().innerText()) && /Hándicap 100%/.test(await tarjeta().innerText()));
}
await foto("2-evento");

console.log("\n=== 2. LA CONVOCATORIA Y LOS DEMÁS MIEMBROS LO VEN ===");
{
  await page.evaluate(() => { window.__abiertos = []; window.open = (u) => { window.__abiertos.push(String(u)); return null; }; navigator.share = undefined; });
  await page.locator('button:has-text("Avisar por WhatsApp")').click(); await pausa();
  const url = decodeURIComponent((await page.evaluate(() => window.__abiertos[0])) || "");
  T("el aviso por WhatsApp dice las reglas", /Reglas solo de este evento: Hándicap 100% · Token S\/\.20/.test(url), (url.match(/⚙️[^\n]*/) || [url])[0]);
}
await comoUsuario("u3");
await aEventos();
T("en la lista, el evento lleva «Reglas propias»", /Clásico[^\n]*\n?[^\n]*\n?⚙️ Reglas propias/.test(await texto()));
await abrirEvento("Clásico");
T("un miembro que no organiza las ve", /Este evento tiene sus propias reglas/.test(await tarjeta().innerText()) && /Las puso Beto Salas/.test(await tarjeta().innerText()));
T("pero no las puede cambiar", await tarjeta().locator("button").count() === 0);

console.log("\n=== 3. OTRO EVENTO DE LA MISMA COMUNIDAD SIGUE NORMAL ===");
await comoUsuario("u2");
await aEventos();
await page.click('button:has-text("+ Crear evento")');
T("la casilla no quedó marcada del evento anterior", !(await page.locator("[data-reglas-distintas]").isChecked()));
await page.fill('input[placeholder*="Fecha 5"]', "Sábado normal");
await page.fill('input[type="date"]', new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));   // otro día: no puede haber dos iguales
// Marcarla y no cambiar nada es lo mismo que no marcarla.
await page.locator("[data-reglas-distintas]").check();
await page.click('button:text-is("Crear evento")');
await page.waitForSelector("text=Inscripción abierta"); await pausa(300);
{
  const ev = await evento("Sábado normal");
  T("con la casilla marcada pero sin cambios, sigue a la comunidad", !("reglasPropias" in ev));
  T("a quien organiza se le ofrece usar otras", /Se juega con las reglas de Los Birdies/.test(await tarjeta().innerText()) && await tarjeta().locator('button:has-text("Usar otras reglas solo en este evento")').count() === 1);
}
await comoUsuario("u3"); await abrirEvento("Sábado normal");
T("a los demás no se les muestra nada de más", await tarjeta().count() === 0);

console.log("\n=== 4. SE ANOTA Y SE PAGA CON LAS REGLAS DEL EVENTO ===");
await comoUsuario("u2");
const inscribirYJugar = async (nombre) => {
  await abrirEvento(nombre);
  for (const n of ["Ana Ríos", "Beto Salas", "Carlos Vera", "Dante Muñoz"]) { await page.locator(`button:text-is("${n}")`).first().click(); await pausa(100); }
  await page.click('button:has-text("🎲 Cerrar inscripción y armar al azar")'); await page.waitForSelector("text=Armando grupos"); await pausa(200);
};
await inscribirYJugar("Clásico");
T("mientras se arman los grupos, también se ven", /Este evento tiene sus propias reglas/.test(await tarjeta().innerText()));
await page.click('button:has-text("Confirmar grupos →")'); await page.waitForSelector("text=En juego");
{ // Beto (organiza) anota.
  await page.locator('select:has(option:text-matches("^Beto Salas"))').first().selectOption("u2"); await pausa();
}
await anotar("Clásico");
await abrirParaAnotar("Clásico");
await page.locator('button:has-text("Llenar scores"), button:has-text("Editar")').first().click();
await page.waitForSelector("text=Hándicaps de hoy"); await pausa();
{
  const t = await texto();
  T("al anotar, una línea recuerda las reglas del evento", /Reglas solo de este evento: Hándicap 100% · Token S\/\.20/.test(t.replace(/\s+/g, " ")));
  T("la Regla 8 avisa los hoyos del evento (4, 8, 13)", /Regla 8 activa[^\n]*4, 8, 13/.test(t), (t.match(/Regla 8 activa[^\n]*/) || [])[0]);
  await page.locator('button:has-text("Hándicaps de hoy"), div:has-text("Hándicaps de hoy") button:has-text("Editar"), button:has-text("Corregir")').first().click().catch(() => {}); await pausa();
  const aj = (await texto()).match(/Aj\. \d+/g) || [];
  T("los hándicaps se ajustan al 100% (12 → 12, 18 → 18)", aj.includes("Aj. 12") && aj.includes("Aj. 18") && !aj.includes("Aj. 14"), aj.join(" "));
  T("y nada se sale de la pantalla", await desborde() <= 0);
}
await foto("3-anotar");
await page.locator('button:has-text("← Grupos")').first().click(); await pausa();
await consolidar();
let jugada = await fechaDe("Clásico");
{
  const r = jugada, t = await texto();
  T("los resultados salen con token de 20 y al 100%", r.results.tokenValue === 20 && r.results.rules.rulePct === 100, `token ${r.results.tokenValue} · ${r.results.rules.rulePct}%`);
  T("con la Regla 8 del evento y con Medal", igual(r.results.rules.regla8Holes, [4, 8, 13]) && hayMedal(r));
  T("la plata cuadra en 0 y se mide en caminos de 20", Math.abs(suma(r)) < 0.005 && r.results.rows.every((x) => Math.abs(x.totalMoney - x.totalTok * 20) < 0.005), r.results.rows.map((x) => x.totalMoney).join(" · "));
  T("la pantalla muestra ese token, no el de la comunidad", /Token = S\/\.20\.00/.test(t) && !/Token = S\/\.5\.00/.test(t));
  T("y que la fecha tuvo reglas propias", /Se jugó con reglas propias: Hándicap 100%/.test((await page.locator("[data-reglas-ronda]").innerText()).replace(/\s+/g, " ")));
  T("la fecha guardada recuerda con cuáles se jugó", r.reglasPropias && r.reglasPropias.tokenValue === 20);
}
await foto("4-resultados");

console.log("\n=== 5. EL MISMO EVENTO, DE VUELTA A LAS REGLAS DE LA COMUNIDAD ===");
await comoUsuario("u1");
await abrirEvento("Clásico");
T("la auditoría dice que tuvo reglas propias, con sus caminos y su Medal", await (async () => {
  await page.click('button:has-text("Ver el detalle")'); await pausa();
  const t = await texto(); return /Reglas propias del evento/.test(t) && /Medal 2 \(100%\)/.test(t);
})());
await page.click('button:has-text("Reabrir para corregir")'); await page.waitForSelector("text=En juego"); await pausa();
dialogos.length = 0;
await page.click('button:has-text("Volver a las de Los Birdies")'); await pausa();
T("con golpes anotados, antes avisa que se recalcula", /Los golpes anotados no se borran/.test(dialogos[0] || ""), (dialogos[0] || "").split("\n").pop());
{
  const ev = await evento("Clásico");
  T("el evento deja de tener reglas propias, y los golpes siguen", ev.reglasPropias === null && Object.keys(ev.groups[0].scores).length === 4);
}
await consolidar();
{
  const r = await fechaDe("Clásico");
  T("ahora paga con el token de la comunidad (5) y al 75%", r.results.tokenValue === 5 && r.results.rules.rulePct === 75 && !hayMedal(r));
  T("y ya no dice que tuvo reglas propias", !r.reglasPropias && await page.locator("[data-reglas-ronda]").count() === 0 && /Token = S\/\.5\.00/.test(await texto()));
}

console.log("\n=== 6. PONERLAS DESPUÉS DE CREADO, CON LA FECHA EN JUEGO ===");
await comoUsuario("u2");
await inscribirYJugar("Sábado normal");
await page.click('button:has-text("Confirmar grupos →")'); await page.waitForSelector("text=En juego"); await pausa();
await page.locator('select:has(option:text-matches("^Beto Salas"))').first().selectOption("u2");
await anotar("Sábado normal");
await abrirEvento("Sábado normal");
await tarjeta().locator('button:has-text("Usar otras reglas solo en este evento")').click(); await pausa();
T("avisa que ya hay golpes y que se recalcula", /Ya hay golpes anotados\. No se borran/.test(await tarjeta().innerText()));
await escribir("bye", "4");
await page.click('button:text-is("Cancelar")'); await pausa();
T("«Cancelar» no cambia nada", !(await evento("Sábado normal")).reglasPropias && /Se juega con las reglas de Los Birdies/.test(await tarjeta().innerText()));
await tarjeta().locator('button:has-text("Usar otras reglas solo en este evento")').click(); await pausa();
await escribir("tokenValue", "2,5");
await page.locator('[data-regla="regla8"]').uncheck();
await foto("5-cambiar-en-juego");
await page.click('button:text-is("Guardar reglas")'); await pausa(300);
{
  const ev = await evento("Sábado normal");
  T("quedan guardadas: token 2.50 y sin Regla 8", ev.reglasPropias && ev.reglasPropias.tokenValue === 2.5 && ev.reglasPropias.regla8 === false, JSON.stringify(ev.reglasPropias && [ev.reglasPropias.tokenValue, ev.reglasPropias.regla8]));
  T("la tarjeta marca lo que cambia", /En Los Birdies: Token S\/\.5; Regla 8: hoyos 4 y 13\./.test((await tarjeta().innerText()).replace(/\s+/g, " ")));
}

console.log("\n=== 7. SI LA COMUNIDAD CAMBIA SUS REGLAS ===");
await comoUsuario("u1");
await aLaComunidad();
await page.locator('button:has-text("⚙️ Reglas")').first().click(); await page.waitForSelector("text=Reglas de Los Birdies");
await page.locator('input[type="number"]').first().fill("90");
await page.click('button:has-text("Guardar reglas")'); await pausa(400);
T("la comunidad pasa al 90%", (await comunidad()).rulePct === 90);
await page.click('button:has-text("Eventos (")'); await pausa();
await page.click('button:has-text("+ Crear evento")');
T("un evento nuevo parte de las nuevas", /Si no, se juega con las de Los Birdies: Hándicap 90%/.test((await texto()).replace(/\s+/g, " ")));
await page.click('button:text-is("Cancelar")');
await abrirEvento("Sábado normal");
T("el que tiene las suyas se queda con ellas (75%), y lo muestra", (await evento("Sábado normal")).reglasPropias.rulePct === 75 && /Hándicap 75%/.test(await tarjeta().innerText()) && /En Los Birdies: Hándicap 90%/.test((await tarjeta().innerText()).replace(/\s+/g, " ")));

console.log("\n=== 8. RONDA RÁPIDA EN LA COMUNIDAD CON «PERSONALIZAR REGLAS» ===");
await comoUsuario("u2");
await aLaComunidad();
await page.click('button:has-text("Ronda rápida")'); await pausa();
await page.locator("[data-personalizar-reglas]").check();
await escribir("tokenValue", "50");
T("parte de las reglas de la comunidad", await valor("rulePct") === "90" && /Cambia: Token S\/\.50\. En Los Birdies: Token S\/\.5\./.test((await cambios()).replace(/\s+/g, " ")), await cambios());
await page.click('button:has-text("Siguiente")'); await pausa();
T("en una comunidad se eligen los miembros con un toque, como siempre", await page.locator("[data-buscador]").count() === 0 && await page.locator('button:text-is("Eva Paz")').count() === 1);
for (const n of ["Beto Salas", "Eva Paz", "Fabio Lira", "Ana Ríos"]) await page.locator(`button:text-is("${n}")`).first().click();
await page.click('button:has-text("Empezar ronda")'); await page.waitForSelector("text=En juego"); await pausa(300);
{
  const ev = await evento("Ronda rápida");
  T("la ronda guarda sus reglas", ev.reglasPropias && ev.reglasPropias.tokenValue === 50 && ev.reglasPropias.rulePct === 90);
  T("y lo dice como «Esta ronda»", /Esta ronda tiene sus propias reglas/.test(await tarjeta().innerText()));
}
await anotar("Ronda rápida");
await abrirParaAnotar("Ronda rápida");
await consolidar();
{
  const r = await fechaDe("Ronda rápida");
  T("y se paga con ellas: token de 50 (antes se ignoraban y pagaba con el de la comunidad)", r.results.tokenValue === 50 && Math.abs(suma(r)) < 0.005, `token ${r.results.tokenValue}`);
}
{
  const solo = (c) => ({ token: c.tokenValue, bet: c.bet, medal: c.medal, regla8: c.regla8, hoyos: c.regla8Map.losinkas, multi: !!c.multiStroke, admin: c.admin, miembros: c.members });
  const ahora = solo(await comunidad()), antes = solo(JSON.parse(comunidadAntes));
  T("después de todo, las reglas de la comunidad son las suyas (solo cambió el 90% que puso la administradora)", igual(ahora, antes), JSON.stringify(ahora));
}

T("sin errores de la página", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(`\nRESULTADO: ${fallos === 0 ? "todo correcto" : fallos + " fallo(s)"}`);
process.exit(fallos ? 1 : 0);
