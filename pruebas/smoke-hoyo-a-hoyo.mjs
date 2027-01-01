// «Ver hoyo a hoyo» en los resultados de una fecha: cada casilla muestra el score, con un
// punto dorado por cada stroke que recibe, y se pinta de verde quien anota. En un celular
// tiene que entrar entero, sin correrlo de lado: antes, al abrirlo, la tarjeta se ensanchaba
// y los hoyos 13 al 18, el Match y el Bye quedaban cortados. Se compara cada casilla con la
// tarjeta y con los puntos de la fecha. También: en un computador, una vuelta dos veces, la
// Regla 8, un apellido larguísimo, una fecha vieja y desde el evento cerrado. Todo con jugadores inventados; las
// fechas se consolidan con el motor de la app.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
const BASE = process.env.BASE_URL || "http://localhost:4173";
const shots = process.env.SHOTS_DIR || ".";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const src = readFileSync(new URL("../frontend/src/App.jsx", import.meta.url), "utf8");
const { computeEvent, canchaDeLaFecha, reglasParaCalcular, scoresPorConcurso } =
  new Function(`${src.slice(src.indexOf("const rnd = (x) =>"), src.indexOf("function SimpleResults"))}; return { computeEvent, canchaDeLaFecha, reglasParaCalcular, scoresPorConcurso };`)();
// La cancha, tal como viene en la app.
const ficha = src.slice(src.indexOf('id: "losinkas"')), lista = (k) => JSON.parse(`[${new RegExp(k + ":\\s*\\[([^\\]]+)\\]").exec(ficha)[1]}]`);
const INKAS = { id: "losinkas", name: "Golf Los Inkas", pars: lista("pars"), strokes: lista("strokes") };

const NOMBRES = [["Ana", "Ríos", 3], ["Fernando", "Tapia", 12], ["Nico", "Halcón", 8], ["Augusto", "Beltrán", 15], ["José Antonio", "Roca", 20], ["Renzo", "Huerta", 10], ["Gonzalo", "De La Lama", 18], ["Felipe", "Beltrán", 7], ["José", "Guinand", 27], ["Nicolás", "Salas", 14]];
const JUG = NOMBRES.map(([name, last, hcp], i) => ({ id: `u${i + 1}`, name, last, last2: "", hcp, email: `u${i + 1}@t.com`, pass: "123456", communities: ["c1"], _rev: 1 }));
const COM = { id: "c1", name: "Los Birdies", gameMode: "Machetero", rulePct: 75, tokenValue: 5, currency: "S/.", bet: { front: 2, back: 2, match: 3, bye: 1 }, medal: { tokens: 0, rulePct: 100 },
  regla8: false, regla8Map: {}, multiStroke: false, armado: "4y3", admin: "u1", admins: [], members: JUG.map((j) => j.id), _rev: 1 };
/* Una fecha de 10 = 4+3+3 ya consolidada. Los golpes salen de una cuenta fija: siempre los
   mismos, con de todo (birdies, un 10, empates). */
function fecha({ reglas = {}, recorrido, starts = [1, 1, 1] } = {}) {
  const course = canchaDeLaFecha(INKAS, recorrido);
  const gross = (i) => course.pars.map((p, h) => (i === 8 && h === 11 ? 10 : p + [0, 1, 1, 0, 2, -1, 1, 0, 1, 3, 0][(i * 7 + h * 5 + i * h) % 11] + (JUG[i].hcp > 14 && (h + i) % 3 === 0 ? 1 : 0)));
  const teams = [[0, 1, 6, 3], [2, 4, 5], [7, 8, 9]].map((ids, k) => ({ id: k + 1, start: starts[k], loanPlayerId: null, dropPlayerId: null,
    players: ids.map((i) => ({ id: JUG[i].id, name: `${JUG[i].name} ${JUG[i].last}`, hcp: JUG[i].hcp, gross: gross(i) })),
    pairs: ids.length === 4 ? [["u1", "u2"], ["u7", "u4"]] : [], ...(ids.length === 4 ? { fueraGvG: ["u7"] } : {}) }));
  const ev = { id: "ev1", courseId: "losinkas", communityId: "c1", date: `${new Date().getFullYear()}-01-01`, teams, eventName: "Domingo Birdies", createdBy: "u2", ...(recorrido ? { recorrido } : {}) };
  return { ...ev, guests: [], correcciones: 0, _rev: 1, results: computeEvent(JSON.parse(JSON.stringify(ev)), course, reglasParaCalcular({ ...COM, ...reglas }, "losinkas")) };
}

async function abrir(ronda, { ancho = 390, desde = "Resultados" } = {}) {
  const celular = ancho < 700;
  const page = await (await browser.newContext({ viewport: { width: ancho, height: 844 }, deviceScaleFactor: celular ? 2 : 1, isMobile: celular, hasTouch: celular })).newPage();
  page.setDefaultTimeout(8000);
  const x = { page, errores: [], lineas: [], fallos: 0 };
  page.on("pageerror", (e) => x.errores.push("pageerror: " + e.message));
  x.T = (n, ok, d = "") => { if (!ok) x.fallos++; x.lineas.push(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
  x.pausa = (ms = 200) => page.waitForTimeout(ms);
  x.nav = async (l) => { await page.locator(`button:has(span:text-is("${l}")), button:text-is("${l}")`).last().click(); await x.pausa(); };
  await page.goto(BASE);
  await page.evaluate(([jug, com, r]) => {
    localStorage.clear();
    localStorage.setItem("gb_players_v2", JSON.stringify(jug));
    localStorage.setItem("gb_comm_v2", JSON.stringify([com]));
    localStorage.setItem("gb_rounds_v2:c1", JSON.stringify([r]));
    localStorage.setItem("gb_events_v1:c1", JSON.stringify([{ id: "ev1", communityId: "c1", courseId: "losinkas", date: r.date, name: r.eventName, status: "cerrado", createdBy: "u2", registered: jug.map((j) => j.id), guests: [], resultsRoundId: "ev1", _rev: 9,
      ...(r.recorrido ? { recorrido: r.recorrido } : {}), groups: r.teams.map((t) => ({ id: t.id, start: t.start, playerIds: t.players.map((p) => p.id), scorerId: t.players[0].id, hcps: {}, scores: {} })) }]));
    localStorage.setItem("gb_me_v1", JSON.stringify("u2"));
  }, [JUG, COM, ronda]);
  await page.reload(); await page.waitForSelector('button:text-is("Salir")');
  await x.nav("Comunidades"); await page.locator('button:has-text("Entrar")').first().click(); await x.pausa();
  if (desde === "Resultados") { await page.click('button:has-text("Resultados (")'); await x.pausa(); await page.locator("text=Ver resultados").first().click(); }
  else { await page.click('button:has-text("Eventos (")'); await x.pausa(); await page.locator('button:has-text("Gestionar")').first().click(); }
  await x.pausa(300);
  // Abre el hoyo a hoyo de todos los concursos.
  x.abrirTodos = async () => { const n = ronda.results.breakdown.length; for (let i = 0; i < n; i++) { await page.locator('button:has-text("Ver hoyo a hoyo")').first().click(); } await x.pausa(); };
  // Lo que se ve en cada tabla: por concurso, { "u1·5": { t, anota, puntos, color } }
  x.tablas = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-hoyo-a-hoyo]")].map((t) => [t.dataset.hoyoAHoyo, Object.fromEntries([...t.querySelectorAll("[data-casilla]")].map((c) => {
    const dorados = [...c.querySelectorAll("span span")].filter((s) => s.getBoundingClientRect().width >= 4 && getComputedStyle(s).backgroundColor === "rgb(212, 168, 67)").length;
    return [c.dataset.casilla, { t: c.innerText.trim(), anota: c.dataset.anota === "si", dorados, color: getComputedStyle(c).backgroundColor }];
  }))])));
  /* ¿Se ve todo? Cada número, casilla y título tiene que quedar dentro de la pantalla y de
     las tarjetas que lo contienen. Por defecto se miran las dos tablas de cada concurso. */
  x.cortado = (cuales = "th, td, [data-hoyo-a-hoyo] div") => page.evaluate((cuales) => {
    const mal = new Set(), nada = document.scrollingElement.scrollWidth <= document.documentElement.clientWidth;
    if (!nada) mal.add("la página se corre de lado");
    document.querySelectorAll("[data-hoyo-a-hoyo]").forEach((tabla) => {
      const tarjeta = tabla.parentElement;
      [...tarjeta.querySelectorAll(cuales)].forEach((e) => {
        const r = e.getBoundingClientRect(), que = `${tabla.dataset.hoyoAHoyo}: «${e.innerText.trim().slice(0, 18)}»`;
        if (r.right > innerWidth + .5 || r.left < -.5) mal.add(que + " fuera de la pantalla");
        for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX, a = p.getBoundingClientRect(); if (o !== "visible" && (r.right > a.right + .5 || r.left < a.left - .5)) mal.add(que + " cortado"); }
        if (e.dataset.casilla && e.scrollWidth > e.clientWidth) mal.add(que + " no cabe en su casilla");
      });
    });
    return [...mal];
  }, cuales);
  return x;
}

/* Compara cada casilla con la fecha: el score, el verde y los puntos dorados. */
async function revisar(x, ronda, nombre, community = COM) {
  const { T } = x, tablas = await x.tablas(), esperados = scoresPorConcurso(ronda, canchaDeLaFecha(INKAS, ronda.recorrido), community);
  let casillas = 0; const mal = [], verdes = new Set(), otros = new Set();
  ronda.results.breakdown.forEach((b, i) => {
    const t = tablas[b.name]; if (!t) { mal.push("falta " + b.name); return; }
    b.contestants.forEach((c) => c.points.forEach((anota, h) => {
      const v = t[`${c.key}·${h + 1}`], e = esperados[i] && esperados[i][c.key][h]; casillas++;
      const texto = e ? String(e.gross) : anota ? "●" : "·", dorados = e && e.neto != null ? e.gross - e.neto : 0;
      if (!v || v.t !== texto || v.anota !== !!anota || v.dorados !== dorados) mal.push(`${b.name} ${c.label} hoyo ${h + 1}: ${JSON.stringify(v)} y era ${texto}, ${anota ? "anota" : "no anota"}, ${dorados} stroke(s)`);
      (anota ? verdes : otros).add(v && v.color);
    }));
  });
  T(`${nombre}: cada casilla muestra el score, los strokes y si anotó`, mal.length === 0 && casillas > 300, mal.length ? mal.slice(0, 3).join(" / ") : `${casillas} casillas`);
  const canales = (c) => (String(c).match(/[\d.]+/g) || []).map(Number), [r, g, a] = [...verdes].map(canales)[0] || [];
  T(`${nombre}: quien anota va pintado de verde, y nadie más`, verdes.size === 1 && g > r && g > a && ![...otros].some((c) => verdes.has(c)), `${[...verdes].join()} · los demás ${[...otros].join()}`);
}

const casos = {
  async "En un celular"() {
    const ronda = fecha(), x = await abrir(ronda), { page, T } = x;
    T("Los hoyos vienen cerrados, como siempre", await page.locator("[data-hoyo-a-hoyo]").count() === 0 && await page.locator('button:has-text("Ver hoyo a hoyo")').count() === ronda.results.breakdown.length);
    await x.abrirTodos();
    await revisar(x, ronda, "Todos los concursos");
    const general = page.locator('[data-hoyo-a-hoyo="Individual general"]');
    await general.locator("xpath=..").screenshot({ path: `${shots}/hoyos-1-general.png` });
    let c = await x.cortado();
    T("Con todo abierto se ve entero, sin correr nada de lado: los 18 hoyos, el Match y el Bye", c.length === 0, c.slice(0, 3).join(" / "));
    T("El Front va arriba y el Back abajo", await general.evaluate((t) => { const y = (h) => t.querySelector(`[data-casilla="u1·${h}"]`).getBoundingClientRect(); return y(10).top > y(9).bottom && Math.abs(y(1).left - y(10).left) < 1 && y(1).top === y(9).top; }));
    const texto = (await general.innerText()).replace(/\s+/g, " ");
    T("Explica el verde y el punto dorado", /En verde, quien anota el hoyo: el mejor neto; si empatan, anotan todos\./.test(texto) && /El punto dorado es un stroke que recibe en ese hoyo\./.test(texto) && !/Regla 8/.test(texto));
    T("Con el total de cada vuelta, el mismo de la tabla de arriba", ronda.results.breakdown.find((b) => b.name === "Individual general").contestants.every((k) => new RegExp(`${k.label}( \\d+){9} ${k.frontPts}\\b`).test(texto) && new RegExp(`${k.label}( \\d+){9} ${k.backPts}\\b`).test(texto)));
    T("En Grupos vs. Grupos dice que es el score que contó", /Se ve el score que contó, el del mejor neto del grupo/.test(await page.locator('[data-hoyo-a-hoyo="Grupos vs. Grupos"]').innerText()));
    for (const ancho of [360, 320]) {   // 320 es también un iPhone con la pantalla ampliada
      await page.setViewportSize({ width: ancho, height: 740 }); await x.pausa(); c = await x.cortado();
      T(`En uno más angosto (${ancho}) también se ve entero`, c.length === 0, c.slice(0, 3).join(" / "));
      await general.locator("xpath=..").screenshot({ path: `${shots}/hoyos-2-general-${ancho}.png` });
    }
    return x;
  },

  async "Con un apellido larguísimo"() {
    const ronda = JSON.parse(JSON.stringify(fecha()).replaceAll("José Antonio Roca", "José Antonio Rocamadourdelaquintanavieja")), x = await abrir(ronda, { ancho: 360 }), { page, T } = x;
    await x.abrirTodos();
    const c = await x.cortado("[data-hoyo-a-hoyo] div"), general = page.locator('[data-hoyo-a-hoyo="Individual general"]');
    T("La tarjeta no se ensancha: los 18 hoyos se ven enteros", c.length === 0, c.slice(0, 3).join(" / "));
    T("Y si la tabla de arriba no cabe, se puede correr dentro de su tarjeta", await general.evaluate((t) => { const caja = t.parentElement.querySelector("table").parentElement; caja.scrollLeft = 9999; const ult = [...caja.querySelectorAll("th")].pop().getBoundingClientRect(); return ult.right <= caja.getBoundingClientRect().right + .5 && ult.right <= innerWidth; }));
    return x;
  },

  async "En un computador"() {
    const ronda = fecha({ starts: [10, 10, 1] }), x = await abrir(ronda, { ancho: 1100 }), { page, T } = x;
    await x.abrirTodos();
    await revisar(x, ronda, "Saliendo por el 10");
    const general = page.locator('[data-hoyo-a-hoyo="Individual general"]'), c = await x.cortado();
    T("Los 18 hoyos van en una sola línea", c.length === 0 && await general.evaluate((t) => { const y = (h) => t.querySelector(`[data-casilla="u1·${h}"]`).getBoundingClientRect().top; return y(1) === y(18); }), c.slice(0, 2).join(" / "));
    T("Al pasar el mouse dice el neto", /^Hoyo \d+ · \d+ con 1 stroke: neto \d+/.test(await general.locator('[data-strokes="1"]').first().getAttribute("title")));
    await general.locator("xpath=..").screenshot({ path: `${shots}/hoyos-3-computador.png` });
    return x;
  },

  async "Una vuelta dos veces, con Regla 8 y más de un stroke por hoyo"() {
    const reglas = { regla8: true, regla8Map: { losinkas: [4, 13, 17] }, multiStroke: true, rulePct: 100 };
    const ronda = fecha({ recorrido: "vuelta", reglas }), x = await abrir(ronda), { page, T } = x;
    await x.abrirTodos();
    await revisar(x, ronda, "Del 10 al 18", { ...COM, ...reglas });
    const general = page.locator('[data-hoyo-a-hoyo="Individual general"]'), texto = (await general.innerText()).replace(/\s+/g, " ");
    T("Los hoyos son los reales, dos veces", (texto.match(/Hoyo 10 11 12 13 14 15 16 17 18/g) || []).length === 2);
    T("Quien recibe dos en un hoyo lleva dos puntos", (await general.locator('[data-strokes="2"]').count()) > 0);
    T("Avisa en qué hoyos el stroke solo llega al par (los par 3 de esa vuelta)", /Regla 8: en los hoyos 13 y 17 el stroke solo sirve para llegar al par\./.test(texto), (texto.match(/Regla 8[^.]*\./) || [])[0]);
    const c = await x.cortado(); T("Y se ve entero", c.length === 0, c.slice(0, 3).join(" / "));
    return x;
  },

  async "Una fecha vieja, que ya no se puede rehacer"() {
    // Se pagó con otro porcentaje y no quedó escrito con cuál (así eran las primeras).
    const ronda = fecha({ reglas: { rulePct: 100, multiStroke: true } }); delete ronda.results.rules;
    const x = await abrir(ronda), { page, T } = x;
    await x.abrirTodos();
    await revisar(x, ronda, "Fecha vieja");
    const general = page.locator('[data-hoyo-a-hoyo="Individual general"]');
    T("Los individuales muestran los golpes, sin inventar strokes", (await general.locator('[data-strokes]:not([data-strokes="0"])').count()) === 0 && !/punto dorado/.test(await general.innerText()) && /^\d+$/.test((await general.locator("[data-casilla]").first().innerText()).trim()));
    T("Grupos vs. Grupos queda con puntos, como antes", /●/.test(await page.locator('[data-hoyo-a-hoyo="Grupos vs. Grupos"]').innerText()) && !/score que contó/.test(await page.locator('[data-hoyo-a-hoyo="Grupos vs. Grupos"]').innerText()));
    return x;
  },

  async "Desde el evento cerrado"() {
    const ronda = fecha(), x = await abrir(ronda, { desde: "Eventos" }), { T } = x;
    await x.abrirTodos();
    await revisar(x, ronda, "En el evento");
    const c = await x.cortado(); T("También se ve entero", c.length === 0, c.slice(0, 3).join(" / "));
    return x;
  },
};

const res = await Promise.all(Object.entries(casos).map(async ([nombre, f]) => {
  try { const x = await f(); if (x.errores.length) x.T("Sin errores en la página", false, x.errores.join(" / ")); return { nombre, lineas: x.lineas, fallos: x.fallos }; }
  catch (e) { return { nombre, lineas: [`✗ FALLA  se detuvo — ${e.message.split("\n").slice(0, 4).join(" ")}\n${(e.stack || "").split("\n").filter((l) => /smoke-hoyo/.test(l)).slice(0, 3).join("\n")}`], fallos: 1 }; }
}));
res.forEach((r) => console.log(`\n— ${r.nombre}\n${r.lineas.join("\n")}`));
const fallos = res.reduce((s, r) => s + r.fallos, 0);
await browser.close();
console.log(fallos ? `\n${fallos} FALLA(S)` : "\nTodo pasó.");
process.exit(fallos ? 1 : 0);
