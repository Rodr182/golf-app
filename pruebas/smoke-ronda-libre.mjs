// Armar una ronda libre en un celular cuando la app tiene decenas de cuentas:
// en vez de la pared de nombres, un buscador. Se busca con o sin tildes, los de
// siempre quedan a la mano, los invitados entran desde la misma casilla, y nada
// se elige dos veces. Después: las reglas de la ronda (con la Regla 8) y cambiar
// a un jugador que no llegó, que en una ronda libre no ofrecía a nadie.
// Todo con jugadores inventados.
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
const foto = (n) => page.screenshot({ path: `${shots}/libre-${n}.png`, fullPage: true });
const nav = async (l) => { await page.locator(`button:has(span:text-is("${l}"))`).last().click(); await pausa(); };
const recargar = async () => { await page.reload(); await page.waitForSelector('button:text-is("Salir")'); };
const filas = (raiz) => page.evaluate((r) => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith(r)).map((k) => [k, JSON.parse(localStorage.getItem(k)) || []])), raiz);
const laRonda = async (nombre) => Object.values(await filas("gb_events_v1")).flat().find((e) => e.name.startsWith(nombre) && !e._deleted);
const desborde = () => page.evaluate(() => document.scrollingElement.scrollWidth - document.documentElement.clientWidth);
const equipo = (n) => page.locator(`[data-equipo="${n}"]`);
const casilla = (n) => equipo(n).locator("[data-buscador] input");
const hallados = (n) => equipo(n).locator("[data-hallados] button:not([data-invitar])");
const enEquipo = (n) => equipo(n).locator("[data-en-equipo] > div:first-child").allInnerTexts();
// Tocar una casilla con un número la deja marcada: lo que se escribe reemplaza.
const escribir = async (campo, valor) => { await page.tap(`[data-regla="${campo}"]`); await pausa(60); await page.keyboard.type(valor); };
const aEquipo2 = async () => { await page.click('button:has-text("+ Añadir equipo")'); await pausa(); };

// ---- 90 cuentas inventadas; Renzo juega seguido con algunas de una comunidad ----
const NOMBRES = ["Alonso", "Beto", "Carlos", "Dante", "Eduardo", "Felipe", "Gonzalo", "Hugo", "Ignacio", "Joaquín", "Lucas", "Marcelo", "Nicolás", "Óscar", "Pablo"];
const APELLIDOS = ["Muñoz", "Arana", "Bravo", "Castro", "Delgado", "Espinoza"];
const JUG = [["yo", "Renzo", "Huerta", "", 12], ...APELLIDOS.flatMap((a, i) => NOMBRES.map((n, j) => [`u${i * 15 + j}`, n, a, "Ríos", (i * 5 + j * 3) % 27]))]
  .map(([id, name, last, last2, hcp]) => ({ id, name, last, last2, hcp, email: `${id}@t.com`, pass: "123456", communities: id === "yo" ? ["c1"] : [], _rev: 1 }));
JUG.push({ id: "tocayo", name: "Beto", last: "Muñoz", last2: "Vidal", hcp: 8, email: "tocayo@t.com", pass: "123456", communities: [], _rev: 1 });
JUG.push({ id: "sincuenta", name: "Carlota", last: "Sin Cuenta", hcp: 8, communities: [], _rev: 1 });
const fecha = (id, date, ids) => ({ id, communityId: "c1", courseId: "losinkas", date, eventName: id, _rev: 1,
  teams: [{ id: 1, start: 1, pairs: [], players: ids.map((x) => ({ id: x, name: x, hcp: 10, gross: Array(18).fill(5) })) }],
  results: { simple: false, eventStart: 1, tokenValue: 5, breakdown: [], rows: ids.map((x) => ({ id: x, name: x, totalMoney: 0, contests: [] })) } });
await page.goto(BASE);
await page.evaluate(([jug, rondas]) => {
  localStorage.setItem("gb_players_v2", JSON.stringify(jug));
  localStorage.setItem("gb_comm_v2", JSON.stringify([{ id: "c1", name: "Los Birdies", gameMode: "Machetero", rulePct: 75, tokenValue: 5, currency: "S/.",
    bet: { front: 2, back: 2, match: 3, bye: 1 }, medal: { tokens: 0, rulePct: 100 }, regla8: false, admin: "yo", admins: [], members: ["yo", "u2", "u3"], _rev: 1 }]));
  localStorage.setItem("gb_rounds_v2:c1", JSON.stringify(rondas));
  localStorage.setItem("gb_me_v1", JSON.stringify("yo"));
}, [JUG, [fecha("f1", "2026-12-05", ["yo", "u2", "u3"]), fecha("f2", "2026-12-12", ["yo", "u2", "u20"])]]);
await recargar();

console.log("=== 1. UN BUSCADOR EN VEZ DE 90 NOMBRES ===");
await nav("Ronda");
await page.locator('select:has(option[value="libre"])').selectOption("libre");
await page.click('button:has-text("Siguiente")'); await pausa();
{
  const n = await page.evaluate((nombres) => [...document.querySelectorAll("button")].filter((b) => nombres.some((x) => b.innerText.includes(x))).length, APELLIDOS);
  T("ya no salen todos: solo los de siempre", n === 3, `${n} nombres a la vista, de ${JUG.length}`);
  T("a la mano: uno mismo y con quienes juega seguido, del que más al que menos",
    igual(await equipo(1).locator("[data-rapidos] button").allInnerTexts(), ["+ Renzo Huerta (tú)", "+ Carlos Muñoz", "+ Felipe Arana", "+ Dante Muñoz"]),
    (await equipo(1).locator("[data-rapidos] button").allInnerTexts()).join(" · "));
  T("la casilla para buscar está", await casilla(1).count() === 1);
}
await foto("1-inicio");

console.log("\n=== 2. BUSCAR ===");
await page.tap('[data-equipo="1"] [data-buscador] input');
await page.keyboard.type("munoz"); await pausa();
{
  const h = await hallados(1).allInnerTexts();
  T("sin tilde ni eñe encuentra a los Muñoz, de a 8", h.length === 8 && h.every((x) => /Muñoz/.test(x)), h.map((x) => x.split("\n")[0]).join(" · "));
  T("y dice cuántos más hay", /Hay 8 más: escribe nombre y apellido\./.test(await equipo(1).innerText()));
  T("mientras se escribe, los de siempre se esconden", await equipo(1).locator("[data-rapidos]").count() === 0);
}
await casilla(1).fill("beto m"); await pausa();
{
  const h = (await hallados(1).allInnerTexts()).map((x) => x.split("\n")[0]);
  T("dos que se llaman igual se distinguen por el segundo apellido", igual(h, ["Beto Muñoz Ríos", "Beto Muñoz Vidal"]), h.join(" · "));
  await casilla(1).press("Enter"); await pausa();
  T("con dos posibles, «Intro» no elige por uno", (await enEquipo(1)).length === 0);
}
await casilla(1).fill("vidal"); await pausa();
T("se puede buscar por el segundo apellido", igual((await hallados(1).allInnerTexts()).map((x) => x.split("\n")[0]), ["Beto Muñoz Vidal"]));
await casilla(1).press("Enter"); await pausa();
T("si hay uno solo, «Intro» lo agrega", igual(await enEquipo(1), ["Beto Muñoz Vidal"]), (await enEquipo(1)).join(" · "));
T("y la casilla queda vacía y lista para el siguiente", await casilla(1).inputValue() === "" && await page.evaluate(() => document.activeElement === document.querySelector('[data-equipo="1"] [data-buscador] input')));
await page.keyboard.type("dante cas"); await pausa();
await hallados(1).first().tap(); await pausa();
T("tocar el resultado también lo agrega, y se puede seguir escribiendo", igual(await enEquipo(1), ["Beto Muñoz Vidal", "Dante Castro"]) && await page.evaluate(() => document.activeElement.tagName === "INPUT"));
await casilla(1).fill("dante cas"); await pausa();
T("quien ya está no se puede agregar otra vez", await hallados(1).first().isDisabled() && /ya está/.test(await hallados(1).first().innerText()));
await casilla(1).fill("carlota"); await pausa();
T("quien no tiene cuenta no aparece entre las cuentas", await hallados(1).count() === 0 && /Nadie con cuenta coincide/.test(await equipo(1).innerText()));
await casilla(1).fill(""); await pausa();
await equipo(1).locator('[data-rapidos] button:has-text("(tú)")').click(); await pausa();
T("uno mismo entra con un toque", (await enEquipo(1)).includes("Renzo Huerta (tú)"));

console.log("\n=== 3. INVITADOS, DESDE LA MISMA CASILLA ===");
await casilla(1).fill("Primo de Luis"); await pausa();
await foto("2-invitado");
await equipo(1).locator("[data-invitar]").tap(); await pausa();
T("el invitado entra derecho al equipo", (await enEquipo(1)).includes("🎟️ Primo de Luis"), (await enEquipo(1)).join(" · "));
await casilla(1).fill("primo de luis"); await pausa();
T("el mismo nombre no crea otro invitado", await equipo(1).locator("[data-invitar]").count() === 0 && await hallados(1).count() === 1);
await casilla(1).fill("");
{
  const anota = await equipo(1).locator("select").first().locator("option").allInnerTexts();
  T("un invitado no puede ser anotador", !anota.some((x) => /Primo/.test(x)), anota.join(" · "));
}

console.log("\n=== 4. DOS EQUIPOS ===");
await aEquipo2();
await casilla(2).fill("dante"); await pausa();
{
  const h = await hallados(2).allInnerTexts();
  const castro = h.find((x) => /Castro/.test(x)) || "";
  T("quien está en otro equipo sale, pero dice dónde está", /en el Equipo 1/.test(castro) && await hallados(2).nth(h.indexOf(castro)).isDisabled(), castro.replace("\n", ": "));
}
await foto("3-dos-equipos");
await casilla(2).fill("");
T("entre los de siempre ya no se ofrece a quien ya juega", !(await equipo(2).locator("[data-rapidos] button").allInnerTexts()).some((x) => /tú/.test(x)));
T("con un equipo vacío no se puede empezar", await page.locator('button:has-text("Empezar ronda")').isDisabled());
await equipo(2).locator('button:text-is("Quitar")').click(); await pausa();
T("pero un equipo de más se puede quitar", await page.locator("[data-equipo]").count() === 1 && !(await page.locator('button:has-text("Empezar ronda")').isDisabled()) && dialogos.length === 0);
await aEquipo2();
for (const n of ["felipe b", "hugo d", "lucas e"]) { await casilla(2).fill(n); await casilla(2).press("Enter"); await pausa(60); }
T("un equipo se arma escribiendo y con «Intro»", igual(await enEquipo(2), ["Felipe Bravo", "Hugo Delgado", "Lucas Espinoza"]), (await enEquipo(2)).join(" · "));
await equipo(1).locator('button:text-is("Quitar")').click(); await pausa();
T("quitar un equipo con jugadores pide confirmar, y el otro pasa a ser el 1", dialogos.length === 1 && /¿Quitar el Equipo 1\?/.test(dialogos[0]) && igual(await enEquipo(1), ["Felipe Bravo", "Hugo Delgado", "Lucas Espinoza"]));
await aEquipo2();
T("y sus jugadores quedan libres, con el invitado a la mano", /\+ 🎟️ Primo de Luis/.test(await equipo(2).locator("[data-rapidos]").innerText()));
await equipo(2).locator('[data-rapidos] button:has-text("(tú)")').click(); await pausa();
await equipo(2).locator('[data-rapidos] button:has-text("Primo")').click(); await pausa();
for (const n of ["dante cas", "pablo a", "oscar b"]) { await casilla(2).fill(n); await casilla(2).press("Enter"); await pausa(60); }
T("un equipo de 5 ya no ofrece agregar a nadie", (await enEquipo(2)).length === 5 && await casilla(2).count() === 0 && /ya tiene 5 jugadores/.test(await equipo(2).innerText()), (await enEquipo(2)).join(" · "));
await equipo(2).locator('button[aria-label="Quitar a Óscar Bravo"]').click(); await pausa();
T("con la ✕ se saca a uno, y se puede agregar otro", (await enEquipo(2)).length === 4 && await casilla(2).count() === 1);
for (const w of [390, 360]) { await page.setViewportSize({ width: w, height: 800 }); await pausa(); T(`nada se sale de la pantalla (${w})`, await desborde() <= 0); if (w === 360) await foto("4-equipos-360"); }
await page.setViewportSize({ width: 390, height: 844 });

console.log("\n=== 5. LAS REGLAS DE LA RONDA ===");
await page.click('button:has-text("← Atrás")'); await pausa();
await page.fill('input[placeholder*="Sábado en Los Inkas"]', "Domingo libre");
await page.locator("[data-personalizar-reglas]").check();
T("parte de las de una ronda libre (100%, token 1)", await page.locator('[data-regla="rulePct"]').inputValue() === "100" && await page.locator('[data-regla="tokenValue"]').inputValue() === "1");
await escribir("tokenValue", "10");
await page.locator('[data-regla="regla8"]').check(); await pausa();
T("si se prende la Regla 8, pide marcar los hoyos", /Marca al menos un hoyo/.test(await texto()));
await page.tap('[data-hoyo-regla8="4"]'); await page.tap('[data-hoyo-regla8="17"]');
await page.locator('select:has(option[value="libre"])').selectOption("c1"); await pausa();
T("al pasar a una comunidad, lo personalizado parte de las de ella", await page.locator('[data-regla="rulePct"]').inputValue() === "75" && await page.locator('[data-regla="tokenValue"]').inputValue() === "5");
await page.locator('select:has(option[value="libre"])').selectOption("libre"); await pausa();
await escribir("tokenValue", "10");
await page.locator('[data-regla="regla8"]').check(); await page.tap('[data-hoyo-regla8="4"]'); await page.tap('[data-hoyo-regla8="17"]');
await page.click('button:has-text("Siguiente")'); await pausa();
T("los equipos siguen armados", (await enEquipo(1)).length === 3 && (await enEquipo(2)).length === 4);
await page.click('button:has-text("Empezar ronda")'); await page.waitForSelector("text=En juego"); await pausa(250);
{
  const ev = await laRonda("Domingo libre");
  const claves = Object.keys(await filas("gb_events_v1:libre"));
  T("la ronda se guarda en su propia fila", claves.length === 1 && claves[0] === `gb_events_v1:libre:${ev.id}`, claves.join(" "));
  T("con todos inscritos, y el invitado marcado como tal", ev.registered.length === 7 && ev.guests.length === 1 && ev.guests[0].name === "Primo de Luis" && ev.guests[0].guest === true && ev.registered.includes(ev.guests[0].id));
  T("cada equipo tiene un anotador con cuenta", ev.groups.every((g) => JUG.some((j) => j.id === g.scorerId)));
  T("las reglas quedan en la ronda, con los hoyos de la Regla 8", ev.rules.tokenValue === 10 && ev.rules.rulePct === 100 && ev.rules.regla8 === true && igual(ev.rules.regla8Map.losinkas, [4, 17]), JSON.stringify(ev.rules));
  T("y no se le ofrecen reglas de ninguna comunidad", await page.locator("[data-reglas-evento]").count() === 0);
}

console.log("\n=== 6. CAMBIAR A UN JUGADOR QUE NO LLEGÓ ===");
const abrirCambio = async (i) => { await page.locator('button:has-text("Cambiar jugador")').nth(i).click(); await pausa(); };
await abrirCambio(1);
const sale = (nombre) => page.locator(`select:has(option:text-is("${nombre}"))`).last().selectOption({ label: nombre });
await sale("Pablo Arana");
await page.locator("[data-buscador] input").fill("felipe b"); await pausa();
T("quien ya está jugando no se puede elegir", /ya está jugando/.test(await page.locator("[data-hallados]").innerText()));
await page.locator("[data-buscador] input").fill("nico a"); await pausa();
await page.locator("[data-hallados] button").first().tap(); await pausa();
T("se elige buscando entre todas las cuentas", /Entra Nicolás Arana/.test(await page.locator("[data-entra]").innerText()));
await foto("5-cambio");
await page.click('button:has-text("Confirmar cambio")'); await pausa(250);
{
  const ev = await laRonda("Domingo libre"), nico = JUG.find((j) => j.name === "Nicolás" && j.last === "Arana").id, pablo = JUG.find((j) => j.name === "Pablo" && j.last === "Arana").id;
  T("entra Nicolás y sale Pablo", ev.groups[1].playerIds.includes(nico) && !ev.groups[1].playerIds.includes(pablo) && typeof ev.groups[1].hcps[nico] === "number");
  T("queda inscrito con su hora: si no, su celular no recibiría la ronda", ev.registered.includes(nico) && ev.regAt[nico] > 0);
}
// Sale el anotador del grupo 1 y entra alguien sin cuenta.
const antes = (await laRonda("Domingo libre")).groups[0].scorerId;
const nombreAnota = (() => { const j = JUG.find((x) => x.id === antes); return `${j.name} ${j.last}`; })();
await abrirCambio(0);
await sale(nombreAnota);
await page.locator("[data-buscador] input").fill("El Vecino"); await page.locator("[data-buscador] input").press("Enter"); await pausa();
T("también puede entrar un invitado sin cuenta", /Entra 🎟️ El Vecino/.test(await page.locator("[data-entra]").innerText()));
await page.click('button:has-text("Confirmar cambio")'); await pausa(250);
{
  const ev = await laRonda("Domingo libre"), g = ev.groups[0], inv = ev.guests.find((x) => x.name === "El Vecino");
  T("el invitado queda en el grupo y en la ronda", inv && g.playerIds.includes(inv.id) && ev.registered.includes(inv.id));
  T("si salió quien anotaba, anota otro del grupo que tenga cuenta", g.scorerId !== antes && g.playerIds.includes(g.scorerId) && g.scorerId !== inv.id, `${antes} → ${g.scorerId}`);
  T("y en la pantalla se lee su nombre", /El Vecino/.test(await texto()) && !/eguest/.test(await texto()));
}

console.log("\n=== 7. SE JUEGA Y SE PAGA CON ESAS REGLAS ===");
{
  const id = (await laRonda("Domingo libre")).id;
  await pausa(250);
  await page.evaluate((k) => {
    const evs = JSON.parse(localStorage.getItem(k)), par = [4, 4, 5, 3, 4, 3, 4, 5, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4];
    evs[0].groups.forEach((g) => { g.scores = Object.fromEntries(g.playerIds.map((pid, j) => [pid, par.map((p, i) => String(p + ((i * (j + 2) + g.id) % 3)))])); });
    evs[0]._rev++;
    localStorage.setItem(k, JSON.stringify(evs));
  }, `gb_events_v1:libre:${id}`);
  await recargar();
  await nav("Ronda");
  await page.locator('button:has-text("Anotar scores"), button:has-text("Ver en vivo")').first().click(); await pausa();
  await page.locator('button:has-text("Editar"), button:has-text("Ver en vivo")').first().click();
  await page.waitForSelector("text=Hándicaps de hoy");
  T("al anotar, la Regla 8 aplica en los hoyos marcados (antes nunca aplicaba)", /Regla 8 activa[^\n]*4, 17/.test(await texto()), ((await texto()).match(/[^\n]*Regla 8[^\n]*/) || [])[0]);
  await page.locator('button:has-text("← Grupos")').first().click(); await pausa();
  await page.locator('button:has-text("Consolidar resultados")').first().click(); await pausa(300);
  // 4 + 3: al grupo de 3 se le presta uno del de 4.
  const presta = page.locator("select").last();
  await presta.selectOption((await presta.locator("option").evaluateAll((o) => o.map((x) => x.value))).find(Boolean));
  await page.click('button:has-text("Confirmar y consolidar")');
  await page.waitForSelector("text=Token ="); await pausa(250);
  const r = Object.values(await filas("gb_rounds_v2:libre")).flat()[0];
  T("con token de 10, al 100% y con la Regla 8 en el 4 y el 17", r.results.tokenValue === 10 && r.results.rules.rulePct === 100 && r.results.rules.regla8 === true && igual(r.results.rules.regla8Holes, [4, 17]), JSON.stringify(r.results.rules));
  T("y la plata cuadra en 0", Math.abs(r.results.rows.reduce((s, x) => s + x.totalMoney, 0)) < 0.005);
}

T("sin errores de la página", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(`\nRESULTADO: ${fallos === 0 ? "todo correcto" : fallos + " fallo(s)"}`);
process.exit(fallos ? 1 : 0);
