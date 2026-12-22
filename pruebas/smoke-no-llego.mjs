// Un jugador no llegó y se avisa recién con la fecha en juego y golpes ya anotados
// en varios grupos: se lo saca sin perder nada de lo que anotaron los demás. En un
// evento, una ronda rápida y una libre; como organizador y como anotador; con el
// grupo que queda corto, el anotador que se va, el deshacer y las cuentas al final.
// Todo con jugadores inventados, en un celular.
import { chromium } from "playwright";
const BASE = process.env.BASE_URL || "http://localhost:4173";
const shots = process.env.SHOTS_DIR || ".";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const JUG = ["Ana Ríos", "Beto Salas", "Carlos Vera", "Dante Muñoz", "Eva Paz", "Fabio Lira", "Gino Mora", "Hugo Nieto", "Iván Osorio", "Jorge Pinto", "Kike Quiroz", "Luis Robles"]
  .map((n, i) => ({ id: `u${i + 1}`, name: n.split(" ")[0], last: n.split(" ")[1], last2: "", hcp: 5 + i * 2, email: `u${i + 1}@t.com`, pass: "123456", communities: ["c1"], _rev: 1 }));
const hcpDe = (id) => (JUG.find((j) => j.id === id) || { hcp: 12 }).hcp;
const par = [4, 4, 5, 3, 4, 3, 4, 5, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4];
const num = (pid) => Number(String(pid).replace(/\D/g, "").slice(-2));
const tarjeta = (pid, hasta = 18) => par.map((p, i) => (i < hasta ? String(p + ((i + num(pid)) % 3 === 0 ? 2 : (i * num(pid)) % 2)) : ""));
/* grupos: [[ids], ...] · hoyos: cuántos lleva anotados cada grupo · sin: quién no tiene nada */
const evento = (name, grupos, { hoyos = [], sin = [], ...extra } = {}) => ({
  id: "ev1", communityId: "c1", courseId: "losinkas", date: "2026-12-22", name, status: "jugando", createdBy: "u1", registered: grupos.flat(),
  groups: grupos.map((ids, i) => ({ id: i + 1, start: 1, playerIds: ids, hcps: Object.fromEntries(ids.map((x) => [x, hcpDe(x)])),
    scorerId: ids[0], loanPlayerId: null, dropPlayerId: null, drawnOrder: ids.length > 3 ? ids : null, drawnMode: ids.length > 3 ? "sorteo" : null,
    scores: Object.fromEntries(ids.filter((x) => !sin.includes(x)).map((x) => [x, tarjeta(x, hoyos[i] ?? 18)])) })),
  resultsRoundId: null, _rev: 3, ...extra });

async function abrir(ev, { quien = "u1", desde = "Comunidades", ancho = 390 } = {}) {
  const page = await (await browser.newContext({ viewport: { width: ancho, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
  page.setDefaultTimeout(8000);
  const x = { page, dialogos: [], errores: [], lineas: [], fallos: 0 };
  page.on("pageerror", (e) => x.errores.push("pageerror: " + e.message));
  page.on("dialog", (d) => { x.dialogos.push(d.message()); d.accept(); });
  x.T = (n, ok, d = "") => { if (!ok) x.fallos++; x.lineas.push(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
  x.pausa = (ms = 150) => page.waitForTimeout(ms);
  x.texto = () => page.locator("body").innerText();
  x.foto = (n, fullPage = false) => page.screenshot({ path: `${shots}/no-llego-${n}.png`, fullPage });
  x.nav = async (l) => { await page.locator(`button:has(span:text-is("${l}"))`).last().click(); await x.pausa(); };
  x.leer = (raiz) => page.evaluate((r) => Object.keys(localStorage).filter((k) => k.startsWith(r)).flatMap((k) => JSON.parse(localStorage.getItem(k)) || []), raiz);
  x.ev = async () => { await x.pausa(250); return (await x.leer("gb_events_v1"))[0]; };
  x.hay = async (sel) => (await page.locator(sel).count()) > 0;
  x.sinDesborde = () => page.evaluate(() => document.scrollingElement.scrollWidth <= document.documentElement.clientWidth);
  x.entrar = async (id, donde = desde) => {
    await x.pausa(250);
    await page.evaluate((i) => localStorage.setItem("gb_me_v1", JSON.stringify(i)), id);
    await page.reload(); await page.waitForSelector('button:text-is("Salir")');
    if (donde === "Comunidades") {
      await x.nav("Comunidades"); await page.locator('button:has-text("Entrar")').first().click(); await x.pausa();
      await page.click('button:has-text("Eventos (")'); await x.pausa();
      await page.locator('button:has-text("Gestionar")').first().click();
    } else {
      await x.nav("Ronda");
      await page.locator('button:has-text("Anotar scores"), button:has-text("Ver en vivo"), button:has-text("Continuar"), button:has-text("Ver ronda")').first().click();
    }
    await x.pausa(300);
  };
  // El panel: elegir en «Sale» y «Entra» y confirmar.
  x.abrirPanel = async (gid) => { await page.locator(`div:has(> div:text-matches("Grupo ${gid} · salida"))`).last().waitFor(); await page.evaluate((n) => {
    const t = [...document.querySelectorAll("div")].filter((d) => d.children.length === 0 && d.textContent.startsWith(`Grupo ${n} · salida`)).pop();
    let c = t; while (c && ![...c.querySelectorAll("button")].some((b) => /Cambiar jugador/.test(b.textContent))) c = c.parentElement;
    [...c.querySelectorAll("button")].find((b) => /Cambiar jugador/.test(b.textContent)).click(); }, gid); await x.pausa(); };
  x.sale = async (nombre) => { await page.locator("[data-sale]").selectOption({ label: nombre }); await x.pausa(); };
  x.entra = async (etiqueta) => { await page.locator("[data-quien-entra]").selectOption({ label: etiqueta }); await x.pausa(); };
  x.opciones = () => page.locator("[data-quien-entra] option").allInnerTexts();
  x.dice = () => page.locator("[data-como-queda]").innerText();
  x.confirmar = async (t = "") => { await page.locator(`[data-cambio] button:has-text("${t || "Sacar a"}")`).click(); await x.pausa(300); };
  // Completa las tarjetas de quienes juegan (escribir 18 hoyos por cabeza es otra prueba).
  x.completar = async () => {
    await x.pausa(300);
    await page.evaluate(([p]) => {
      const k = Object.keys(localStorage).find((q) => q.startsWith("gb_events_v1") && JSON.parse(localStorage.getItem(q)).length);
      const evs = JSON.parse(localStorage.getItem(k)), num = (id) => Number(String(id).replace(/\D/g, "").slice(-2));
      evs[0].groups.forEach((g) => g.playerIds.forEach((pid) => { const t = g.scores[pid] || Array(18).fill("");
        g.scores[pid] = p.map((v, i) => (t[i] !== "" && t[i] != null ? t[i] : String(v + ((i + num(pid)) % 3 === 0 ? 2 : (i * num(pid)) % 2)))); }));
      evs[0]._rev += 1; localStorage.setItem(k, JSON.stringify(evs));
    }, [par]);
  };
  x.consolidar = async () => {
    await page.locator('button:has-text("Consolidar resultados"), button:has-text("Terminar ronda")').click(); await x.pausa(250);
    if (await x.hay('button:has-text("Sortear quién no cuenta")')) { await page.click('button:has-text("Sortear quién no cuenta")'); await x.pausa(250); }
    const presta = page.locator('label:has-text("Prestado para el Grupo") select, div:has(> label:has-text("Prestado para")) select');
    for (let i = 0; i < await presta.count(); i++) await presta.nth(i).selectOption({ index: 1 });
    if (await x.hay('button:has-text("Confirmar y consolidar")')) await page.click('button:has-text("Confirmar y consolidar")');
    await x.pausa(500);
    return (await x.leer("gb_rounds_v2")).filter((r) => !r._deleted).pop();
  };
  await page.goto(BASE);
  await page.evaluate(([jug, e]) => {
    localStorage.clear();
    localStorage.setItem("gb_players_v2", JSON.stringify(jug));
    localStorage.setItem("gb_comm_v2", JSON.stringify([{ id: "c1", name: "Los Birdies", gameMode: "Machetero", rulePct: 75, tokenValue: 5, currency: "S/.", bet: { front: 2, back: 2, match: 3, bye: 1 },
      medal: { tokens: 0, rulePct: 100 }, regla8: false, armado: "4y3", admin: "u1", admins: [], members: jug.map((j) => j.id), _rev: 1 }]));
    localStorage.setItem(e.communityId === "libre" ? `gb_events_v1:libre:${e.id}` : "gb_events_v1:c1", JSON.stringify([e]));
  }, [JUG, ev]);
  await x.entrar(quien);
  return x;
}
const conjunto = (e) => e.groups.filter((g) => g.playerIds.length).map((g) => g.playerIds.join("+")).join(" | ");
const golpesIguales = (antes, despues, ids) => ids.every((id) => {
  const de = (e) => (e.groups.find((g) => g.playerIds.includes(id)) || { scores: {} }).scores[id];
  return igual(de(antes), de(despues));
});
const pagos = (r) => r.results.rows.map((f) => [f.id, f.totalMoney]).sort();
// Las cuentas cierran: alguien cobra, alguien paga, y todo suma cero.
const cuadra = (r) => { const m = r.results.rows.map((f) => f.totalMoney); return m.every(Number.isFinite) && m.some((v) => v > 0) && Math.abs(m.reduce((s, v) => s + v, 0)) < 0.01; };
const plata = (r) => pagos(r).map(([id, v]) => `${id} ${Math.round(v * 100) / 100}`).join(", ");

const casos = {
  async "Evento de 4+4+3: Hugo no llegó y ya hay 9, 9 y 6 hoyos anotados"() {
    const G = [["u1", "u2", "u3", "u4"], ["u5", "u6", "u7", "u8"], ["u9", "u10", "u11"]], antes = evento("Domingo", G, { hoyos: [9, 9, 6], sin: ["u8"] });
    const x = await abrir(antes), { page, T } = x, demas = G.flat().filter((p) => p !== "u8");
    T("«Falta esto» ofrece sacarlo ahí mismo, y solo a él", igual(await page.locator("[data-no-llego]").evaluateAll((l) => l.map((b) => b.dataset.noLlego)), ["u8"]));
    await page.click("[data-no-llego]"); await x.pausa(300);
    T("Se abre con él ya elegido y «no llegó» marcado", await page.locator("[data-sale]").inputValue() === "u8" && await page.locator("[data-quien-entra]").inputValue() === "nadie");
    const dice = await x.dice();
    T("Dice cómo queda el grupo y que no se toca nada", /El Grupo 2 sigue con Eva, Fabio y Gino: con 3 se juega individual/.test(dice) && /Lo que ya anotaron los demás no se toca/.test(dice), dice);
    await x.foto("1-panel");
    await x.confirmar();
    let e = await x.ev();
    T("Sale del grupo y de los inscritos, y la fecha sigue en juego", conjunto(e) === "u1+u2+u3+u4 | u5+u6+u7 | u9+u10+u11" && !e.registered.includes("u8") && e.registered.length === 10 && e.status === "jugando");
    T("Los golpes de los otros diez, idénticos", golpesIguales(antes, e, demas));
    T("Los demás grupos quedan igual: hándicaps, anotador, salida y parejas", igual(antes.groups[0], e.groups[0]) && igual(antes.groups[2], e.groups[2]) && e.groups[1].scorerId === "u5" && igual(demas.slice(4, 7).map((p) => e.groups[1].hcps[p]), [13, 15, 17]));
    T("Queda dicho en la tarjeta de su grupo, sin hacer ninguna pregunta", /Hugo Nieto no llegó/.test(await page.locator('[data-ausente="u8"]').innerText()) && !x.dialogos.length);
    await x.foto("2-despues", true);
    T("La pantalla no se corre para los lados", await x.sinDesborde());
    await page.locator('[data-ausente="u8"] button').click();
    e = await x.ev();
    T("«Volver a ponerlo»: otra vez en su grupo y entre los inscritos, sin mover un golpe", conjunto(e) === "u1+u2+u3+u4 | u5+u6+u7+u8 | u9+u10+u11" && e.registered.includes("u8") && golpesIguales(antes, e, demas) && e.groups[1].hcps.u8 === 19 && !(await x.hay("[data-ausente]")));
    await page.click("[data-no-llego]"); await x.pausa(250); await x.confirmar();
    await x.completar(); await x.entrar("u1");
    const r = await x.consolidar(); e = await x.ev();
    T("Se consolida con los diez y la suma da cero", e.status === "cerrado" && r.results.rows.length === 10 && cuadra(r), plata(r));
    T("Hugo no aparece ni paga", !r.results.rows.some((f) => f.id === "u8") && !JSON.stringify(r.results).includes("Hugo"));
    // La misma fecha, armada desde el principio sin Hugo (y con el mismo sorteo de Grupos vs. Grupos).
    const sinHugo = evento("Domingo", G.map((g) => g.filter((p) => p !== "u8")));
    sinHugo.groups[0].fueraGvG = r.teams[0].fueraGvG;
    const y = await abrir(sinHugo), r2 = await y.consolidar();
    T("Cada uno cobra y paga lo mismo que si Hugo nunca hubiera estado", igual(pagos(r), pagos(r2)) && cuadra(r2));
    x.errores.push(...y.errores);
    return x;
  },

  async "Queda con 2 (4+4+3): se trae a uno de otro grupo con sus golpes"() {
    const antes = evento("Corto", [["u1", "u2", "u3", "u4"], ["u5", "u6", "u7", "u8"], ["u9", "u10", "u11"]], { hoyos: [7, 9, 6], sin: ["u11"] });
    const x = await abrir(antes, { ancho: 360 }), { page, T } = x;
    await page.click("[data-no-llego]"); await x.pausa(250);
    const dice = await x.dice();
    T("Avisa que quedan 2 y las dos salidas que hay", /queda con 2 y el mínimo es 3: después hay que pasar a Iván y Jorge a otro grupo, o traer a alguien del Grupo 1 o del 2\./.test(dice), dice);
    await x.confirmar();
    T("La tarjeta del grupo lo dice y ofrece las dos", /Quedó con 2 y el mínimo es 3/.test(await page.locator('[data-corto="3"]').innerText())
      && igual(await page.locator('[data-corto="3"] button').allInnerTexts(), ["Pasarlos a otro grupo", "Traer a uno del Grupo 1", "Traer a uno del Grupo 2"]));
    T("Así no se puede consolidar", await page.locator('button:has-text("Consolidar resultados")').isDisabled());
    await page.locator('[data-corto="3"] button:has-text("del Grupo 1")').click(); await x.pausa(250);
    await x.sale("Dante Muñoz");
    const pasa = await x.dice();
    T("Dice con qué se va y cómo quedan los dos grupos", /Dante pasa al Grupo 3 con sus 7 hoyos anotados y su hándicap de hoy; ahí serán 3\. El Grupo 1 sigue con Ana, Beto y Carlos/.test(pasa), pasa);
    await x.foto("3-traer"); T("En un celular angosto entra completo", await x.sinDesborde());
    await x.confirmar("Pasar al Grupo 3");
    const e = await x.ev();
    T("Pasa con sus golpes y su hándicap; no queda nada suyo atrás", conjunto(e) === "u1+u2+u3 | u5+u6+u7+u8 | u9+u10+u4" && igual(e.groups[2].scores.u4, antes.groups[0].scores.u4) && e.groups[2].hcps.u4 === 11 && !e.groups[0].scores.u4 && e.groups[0].hcps.u4 == null);
    T("Los demás, igual", golpesIguales(antes, e, ["u1", "u2", "u3", "u5", "u6", "u7", "u8", "u9", "u10"]) && !(await x.hay("[data-corto]")));
    await x.completar(); await x.entrar("u1");
    const r = await x.consolidar();
    T("Se consolida: diez jugadores y la suma da cero", r.results.rows.length === 10 && cuadra(r), plata(r));
    return x;
  },

  async "Queda con 2 (3+3+3): se pasan los dos y el grupo desaparece"() {
    const antes = evento("Tres y tres", [["u1", "u2", "u3"], ["u4", "u5", "u6"], ["u7", "u8", "u9"]], { sin: ["u6"] });
    const x = await abrir(antes), { page, T } = x;
    await x.abrirPanel(2); await x.sale("Fabio Lira"); await x.entra("Nadie: no llegó"); await x.confirmar();
    T("Sin grupos de 4, la única salida es pasarlos", igual(await page.locator('[data-corto="2"] button').allInnerTexts(), ["Pasarlos a otro grupo"]));
    await page.locator('[data-corto="2"] button').click(); await x.pausa(250);
    T("Se abre con el primero ya elegido", await page.locator("[data-sale]").inputValue() === "u4");
    await x.entra("Nadie: pasa al Grupo 1"); await x.confirmar("Pasar al Grupo 1");
    T("Sigue solo con el que falta", await page.locator("[data-sale]").inputValue() === "u5");
    await x.entra("Nadie: pasa al Grupo 3");
    T("Avisa que el grupo desaparece", /El Grupo 2 se queda sin nadie y desaparece/.test(await x.dice()));
    await x.confirmar("Pasar al Grupo 3");
    const e = await x.ev(), t = await x.texto();
    T("Quedan dos grupos de 4, cada uno con sus golpes", conjunto(e) === "u1+u2+u3+u4 | u7+u8+u9+u5" && golpesIguales(antes, e, ["u1", "u2", "u3", "u4", "u5", "u7", "u8", "u9"]) && !/Grupo 2 · salida/.test(t));
    T("El que no llegó sigue a la vista, sin grupo a dónde volver… salvo el suyo, vacío", /Fabio Lira no llegó \(Grupo 2\)/.test(t));
    const r = await x.consolidar();
    T("Se consolida y los resultados nombran los mismos grupos que se vieron en la cancha", r.results.rows.length === 8 && cuadra(r) && igual(r.teams.map((q) => q.id), [1, 3]));
    return x;
  },

  async "El que no llegó era el anotador"() {
    const antes = evento("Sin anotador", [["u1", "u2", "u3", "u4"], ["u5", "u6", "u7", "u8"]], { hoyos: [9, 0], sin: ["u5", "u6", "u7", "u8"] });
    const x = await abrir(antes), { page, T } = x;
    T("Si en su grupo nadie tiene golpes todavía, «Falta esto» no propone sacar a nadie", !(await x.hay("[data-no-llego]")));
    await x.abrirPanel(2); await x.sale("Eva Paz"); await x.entra("Nadie: no llegó");
    T("Dice quién pasa a anotar", /Eva era quien anotaba: ahora anota Fabio Lira/.test(await page.locator("[data-anotaria]").innerText()));
    await x.confirmar();
    T("Y queda designado", (await x.ev()).groups[1].scorerId === "u6");
    await x.entrar("u6", "Ronda");
    T("Fabio puede anotar desde su celular", await x.hay('button:has-text("Llenar scores")'));
    return x;
  },

  async "Lo hace el anotador del grupo, que no organiza"() {
    const antes = evento("Anotador", [["u1", "u2", "u3", "u4"], ["u5", "u6", "u7"]], { hoyos: [9, 9], sin: ["u7"] });
    const x = await abrir(antes, { quien: "u5", desde: "Ronda" }), { page, T } = x;
    T("Solo ve el botón en su grupo", await page.locator('button:has-text("Cambiar jugador")').count() === 1);
    await x.abrirPanel(2); await x.sale("Gino Mora");
    const op = await x.opciones();
    T("Puede decir que no llegó, pero no mover gente entre grupos", op.includes("Nadie: no llegó") && !op.some((o) => /pasa al Grupo/.test(o)));
    await x.entra("Nadie: no llegó");
    T("Le dice que lo que sigue lo hace quien organiza", /después quien organiza tiene que traer a alguien del Grupo 1/.test(await x.dice()), await x.dice());
    await x.confirmar();
    T("Queda sacado y su tarjeta sigue igual", conjunto(await x.ev()) === "u1+u2+u3+u4 | u5+u6" && golpesIguales(antes, await x.ev(), ["u1", "u5", "u6"]));
    await x.entrar("u2", "Ronda");
    T("Un jugador cualquiera lo ve, pero no puede cambiar a nadie", /Gino Mora no llegó/.test(await x.texto()) && !(await x.hay('button:has-text("Cambiar jugador")')) && !(await x.hay("[data-ausente] button")) && !(await x.hay("[data-corto] button")));
    return x;
  },

  async "Se retiró a la mitad, y cambio por otro"() {
    const antes = evento("Retiro", [["u1", "u2", "u3", "u4"], ["u5", "u6", "u7", "u8"]], { hoyos: [9, 9] });
    const x = await abrir(antes), { page, T } = x;
    await x.abrirPanel(1); await x.sale("Carlos Vera");
    T("Con golpes anotados dice «se retira»", (await x.opciones()).includes("Nadie: se retira"));
    await x.entra("Nadie: se retira");
    T("Y avisa que esos golpes dejan de contar", /Carlos Vera ya tiene 9 hoyos anotados, que dejarán de contar/.test(await x.texto()));
    await x.confirmar();
    T("Queda como «se retiró»", /Carlos Vera se retiró/.test(await page.locator('[data-ausente="u3"]').innerText()));
    await page.locator('[data-ausente="u3"] button').click();
    T("Si vuelve, vuelve con sus 9 hoyos", golpesIguales(antes, await x.ev(), ["u3"]));
    await x.abrirPanel(2); await x.sale("Hugo Nieto"); await x.entra("Luis Robles"); await x.confirmar("Confirmar cambio");
    const e = await x.ev();
    T("Entra otro en su lugar, inscrito, con su hándicap y sin golpes", conjunto(e).endsWith("u5+u6+u7+u12") && e.registered.includes("u12") && e.groups[1].hcps.u12 === 27 && !e.groups[1].scores.u12);
    T("Un reemplazo no deja a nadie como ausente", !(await x.hay("[data-ausente]")) && golpesIguales(antes, e, ["u1", "u2", "u3", "u4", "u5", "u6", "u7"]));
    return x;
  },

  async "«← Grupos»: pasar a alguien tocando su nombre"() {
    const antes = evento("A mano", [["u1", "u2", "u3", "u4"], ["u5", "u6", "u7"], ["u9", "u10", "u11"]], { hoyos: [9, 9, 9] });
    antes.registered = antes.registered.filter((p) => p !== "u11"); antes.unregAt = { u11: 1000 };   // reapareció en el grupo sin estar inscrito
    const x = await abrir(antes), { page, T } = x;
    await page.click('button:has-text("← Grupos")'); await x.pausa(250);
    const chip = (n, i) => page.locator(`button:text-is("${n}")`).nth(i);
    T("Quien está en un grupo sin estar inscrito también sale, para poder quitarlo", await page.locator('button:text-is("Kike Quiroz")').count() === 1);
    await chip("Dante Muñoz", 0).click(); await x.pausa(); await chip("Dante Muñoz", 1).click();
    let e = await x.ev();
    T("Pasa al otro grupo con sus golpes y su hándicap", conjunto(e) === "u1+u2+u3 | u5+u6+u7+u4 | u9+u10+u11" && golpesIguales(antes, e, ["u4"]) && e.groups[1].hcps.u4 === 11);
    await page.locator('button:text-is("Eliminar")').nth(1).click();
    e = await x.ev();
    T("Un grupo con golpes no se elimina: explica qué hacer", e.groups.length === 3 && /ya tiene golpes anotados y se perderían/.test(x.dialogos.join()));
    await page.locator('button[title="Retirar a Jorge Pinto"]').click();
    e = await x.ev();
    T("La ✕ avisa y no toca a los demás", /Lo que ya anotaron los demás no se toca/.test(x.dialogos.join()) && conjunto(e).endsWith("u9+u11") && golpesIguales(antes, e, ["u1", "u5", "u9"]));
    return x;
  },

  async "Ronda rápida: no tiene «← Grupos», se saca desde la tarjeta"() {
    const antes = evento("Rápida", [["u1", "u2", "u3", "u4"], ["u5", "u6", "u7"]], { hoyos: [9, 9], sin: ["u4", "u7"], quick: true });
    const x = await abrir(antes, { desde: "Ronda" }), { page, T } = x;
    await page.click('[data-no-llego="u4"]'); await x.pausa(250); await x.confirmar();
    T("De 4 a 3: siguen las apuestas", await x.hay('button:has-text("Consolidar resultados")'));
    await page.click('[data-no-llego="u7"]'); await x.pausa(250);
    const dice = await x.dice();
    T("De 3 a 2: avisa que la ronda queda sin apuestas y cómo evitarlo", /toda la ronda queda sin apuestas, solo tarjeta\. Para seguir apostando hay que pasar a Eva y Fabio a otro grupo\./.test(dice), dice);
    await x.confirmar();
    T("Se puede terminar igual, como ronda simple", await x.hay('button:has-text("Terminar ronda")') && !(await x.hay("[data-corto]")));
    await x.abrirPanel(2); await x.sale("Eva Paz"); await x.entra("Nadie: pasa al Grupo 1"); await x.confirmar("Pasar al Grupo 1");
    T("Al pasar a uno, el otro queda listo para el mismo grupo", await page.locator("[data-sale]").inputValue() === "u6" && await page.locator("[data-quien-entra]").inputValue() === "grupo:1");
    await x.confirmar("Pasar al Grupo 1");
    T("Juntos vuelven las apuestas", conjunto(await x.ev()) === "u1+u2+u3+u5+u6" && await x.hay('button:has-text("Consolidar resultados")'));
    await x.completar(); await x.entrar("u1");
    const r = await x.consolidar();
    T("Se consolida: cinco jugadores y la suma da cero", r.results.rows.length === 5 && cuadra(r), plata(r));
    return x;
  },

  async "Ronda libre: con el buscador, y un invitado que no llegó"() {
    const antes = evento("Libre", [["u1", "u2", "u3", "eguest77"]], { hoyos: [9], sin: ["eguest77"], quick: true, communityId: "libre", guests: [{ id: "eguest77", name: "Tío Pepe", guest: true }],
      rules: { rulePct: 75, tokenValue: 5, currency: "S/.", bet: { front: 2, back: 2, match: 3, bye: 1 }, medal: { tokens: 0, rulePct: 100 } } });
    const x = await abrir(antes, { desde: "Ronda" }), { page, T } = x;
    await x.abrirPanel(1);
    T("Junto al buscador está «Nadie: no llegó»", await x.hay("[data-buscador] input") && await x.hay("[data-nadie]"));
    await page.locator("[data-sale]").selectOption("eguest77"); await page.click("[data-nadie]"); await x.pausa();
    T("Queda elegido y se puede cambiar de idea", /Entra nadie: no llegó/.test(await page.locator("[data-entra]").innerText()) && await x.hay('[data-entra] button:has-text("Elegir a otro")'));
    await x.foto("4-libre");
    await x.confirmar();
    let e = await x.ev();
    T("Sale el invitado; los golpes de los otros, iguales", conjunto(e) === "u1+u2+u3" && !e.guests.length && !e.registered.includes("eguest77") && golpesIguales(antes, e, ["u1", "u2", "u3"]));
    T("Se lo nombra aunque ya no esté en la lista", /Tío Pepe no llegó/.test(await page.locator("[data-ausente]").innerText()));
    await page.locator("[data-ausente] button").click(); e = await x.ev();
    T("Y si llegó, vuelve con su nombre", conjunto(e) === "u1+u2+u3+eguest77" && e.guests.length === 1 && /Tío Pepe/.test(await x.texto()));
    return x;
  },
};

const res = await Promise.all(Object.entries(casos).map(async ([nombre, f]) => {
  try { const x = await f(); if (x.errores.length) x.T("Sin errores en la página", false, x.errores.join(" / ")); return { nombre, lineas: x.lineas, fallos: x.fallos }; }
  catch (e) { return { nombre, lineas: [`✗ FALLA  se detuvo — ${e.message.split("\n").slice(0, 4).join(" ")}\n${(e.stack || "").split("\n").filter((l) => /smoke-no-llego/.test(l)).slice(0, 3).join("\n")}`], fallos: 1 }; }
}));
res.forEach((r) => console.log(`\n— ${r.nombre}\n${r.lineas.join("\n")}`));
const fallos = res.reduce((s, r) => s + r.fallos, 0);
await browser.close();
console.log(fallos ? `\n${fallos} FALLA(S)` : "\nTodo pasó.");
process.exit(fallos ? 1 : 0);
