// «📲 Compartir los grupos», en un celular. Al confirmar los grupos el botón tiene que
// quedar a la vista, sin buscarlo, y abrir WhatsApp con el mensaje ya escrito. Lo puede
// mandar cualquiera que vea la fecha, y si después cambia un jugador, la salida o quién
// anota, el mensaje sale corregido. Con las parejas sorteadas (al armar o después) salen las
// mismas que se ven en la pantalla. También: una fecha con golpes, un solo grupo, rondas
// rápidas y libres, una vuelta dos veces y una fecha cerrada. Todo con jugadores inventados;
// WhatsApp no se abre: se guarda lo que se iba a mandar.
import { chromium } from "playwright";
const BASE = process.env.BASE_URL || "http://localhost:4173";
const shots = process.env.SHOTS_DIR || ".";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });

const JUG = ["Ana Ríos", "Beto Salas", "Carlos Vera", "Dante Muñoz", "Eva Paz", "Fabio Lira", "Gino Mora", "Hugo Nieto"]
  .map((n, i) => ({ id: `u${i + 1}`, name: n.split(" ")[0], last: n.split(" ")[1], last2: "", hcp: 5 + i * 2, email: `u${i + 1}@t.com`, pass: "123456", communities: ["c1"], _rev: 1 }));
const PRIMO = { id: "eg1", name: "Primo de Ana", guest: true };
const grupo = (id, ids, start, scorerId, hoyos = 0) => ({ id, start, playerIds: ids, scorerId, hcps: Object.fromEntries(ids.map((x) => [x, 10])),
  loanPlayerId: null, dropPlayerId: null, scores: hoyos ? Object.fromEntries(ids.map((x) => [x, Array.from({ length: 18 }, (_, i) => (i < hoyos ? "5" : ""))])) : {} });
const DOS = [grupo(1, ["u2", "u3", "u4", "eg1"], 1, "u2"), grupo(2, ["u1", "u5", "u6", "u7"], 10, "u1")];
// Una fecha del sábado 2 de enero de 2027. La organiza Beto, que no es administrador.
const evento = (extra = {}) => ({ id: "ev1", communityId: "c1", courseId: "losinkas", date: "2027-01-02", name: "Sábado Birdies", status: "jugando", createdBy: "u2",
  registered: [...JUG.slice(0, 7).map((j) => j.id), "eg1"], guests: [PRIMO], groups: DOS, resultsRoundId: null, _rev: 3, ...extra });
const FECHA = `2 Ene${new Date().getFullYear() === 2027 ? "" : " 2027"}`;
const MENSAJE = `⛳ *Los Birdies* — grupos confirmados:
*Sábado Birdies*
📅 Sábado ${FECHA} · Golf Los Inkas

*Grupo 1* · salida hoyo 1
• Beto Salas
• Carlos Vera
• Dante Muñoz
• Primo de Ana 🎟️
✍️ Anota Beto Salas

*Grupo 2* · salida hoyo 10
• Ana Ríos
• Eva Paz
• Fabio Lira
• Gino Mora
✍️ Anota Ana Ríos

🎟️ = invitado
Síguelo en vivo en la app: ${BASE}/`;

async function abrir(ev, { quien = "u2", desde = "Comunidades", ancho = 390, alto = 844 } = {}) {
  const celular = ancho < 700;
  const page = await (await browser.newContext({ viewport: { width: ancho, height: alto }, deviceScaleFactor: celular ? 2 : 1, isMobile: celular, hasTouch: celular })).newPage();
  page.setDefaultTimeout(8000);
  const x = { page, errores: [], lineas: [], fallos: 0 };
  page.on("pageerror", (e) => x.errores.push("pageerror: " + e.message));
  page.on("dialog", (d) => d.accept());
  await page.addInitScript(() => { window.__wa = []; window.open = (...a) => { window.__wa.push(a); return null; }; });
  x.T = (n, ok, d = "") => { if (!ok) x.fallos++; x.lineas.push(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
  x.pausa = (ms = 200) => page.waitForTimeout(ms);
  x.texto = () => page.locator("body").innerText();
  x.foto = (n, fullPage = false) => page.screenshot({ path: `${shots}/compartir-${n}.png`, fullPage });
  x.nav = async (l) => { await page.locator(`button:has(span:text-is("${l}")), button:text-is("${l}")`).last().click(); await x.pausa(); };
  x.hay = async (sel) => (await page.locator(sel).count()) > 0;
  x.boton = page.locator("[data-compartir-grupos] button");
  x.caja = () => page.locator("[data-compartir-grupos]").innerText();
  x.sinDesborde = () => page.evaluate(() => document.scrollingElement.scrollWidth <= document.documentElement.clientWidth);
  /* ¿El botón se ve entero, sin mover la pantalla? Se mira qué hay de verdad en su centro y
     en sus cuatro bordes: si la barra de arriba o la de abajo lo tapa, ahí está la barra. */
  x.aLaVista = () => page.evaluate(() => {
    const b = document.querySelector("[data-compartir-grupos] button"); if (!b) return false;
    const r = b.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    return [[cx, cy], [cx, r.top + 3], [cx, r.bottom - 3], [r.left + 3, cy], [r.right - 3, cy]].every(([px, py]) => b.contains(document.elementFromPoint(px, py)));
  });
  x.confirmar = async () => { await page.locator('button:has-text("Confirmar grupos")').click(); await x.pausa(300); };
  // Lo que se iba a mandar por WhatsApp al tocar el botón.
  x.compartir = async () => {
    await page.evaluate(() => { window.__wa = []; });
    await x.boton.click(); await x.pausa(80);
    const abiertas = await page.evaluate(() => window.__wa);
    x.destino = abiertas.length === 1 ? { base: abiertas[0][0].split("?text=")[0], donde: abiertas[0][1] } : null;
    return abiertas.length === 1 ? decodeURIComponent(abiertas[0][0].split("?text=")[1]) : `(se abrieron ${abiertas.length})`;
  };
  /* Lo que dice la pantalla de cada grupo («🎲 Beto & Carlos vs Dante & Primo de Ana») y lo que
     dice el mensaje («• Beto Salas & Carlos Vera / vs / • …»), como listas de cuatro nombres. */
  x.parejasEnPantalla = async () => (await x.texto()).split("\n").filter((l) => /^(🎲|✍️) .+ & .+ vs .+ & .+$/.test(l.trim())).map((l) => l.trim().replace(/^\S+ /, "").split(/ & | vs /));
  x.parejasEnMensaje = (m) => [...m.matchAll(/^• (.+) & (.+)\n   vs\n• (.+) & (.+)$/gm)].map((r) => r.slice(1).map((n) => n.replace(" 🎟️", "")));
  x.sortear = async () => { const b = page.locator('button:text-is("🎲 Sortear")').first(); await b.click(); await page.waitForSelector("text=Sorteando…"); await page.waitForSelector("text=Sorteando…", { state: "detached" }); await x.pausa(80); };
  x.tarjeta = (gid) => page.locator(`div:has(> div > div > div:text-matches("^Grupo ${gid} · salida"))`).last();
  await page.goto(BASE);
  await page.evaluate(([jug, e, yo]) => {
    localStorage.clear();
    localStorage.setItem("gb_players_v2", JSON.stringify(jug));
    localStorage.setItem("gb_comm_v2", JSON.stringify([{ id: "c1", name: "Los Birdies", gameMode: "Machetero", rulePct: 75, tokenValue: 5, currency: "S/.", bet: { front: 2, back: 2, match: 3, bye: 1 },
      medal: { tokens: 0, rulePct: 100 }, regla8: false, armado: "4y3", admin: "u1", admins: [], members: jug.map((j) => j.id), _rev: 1 }]));
    localStorage.setItem(e.communityId === "libre" ? `gb_events_v1:libre:${e.id}` : "gb_events_v1:c1", JSON.stringify([e]));
    localStorage.setItem("gb_me_v1", JSON.stringify(yo));
  }, [JUG, ev, quien]);
  await page.reload(); await page.waitForSelector('button:text-is("Salir")');
  if (desde === "Comunidades") {
    await x.nav("Comunidades"); await page.locator('button:has-text("Entrar")').first().click(); await x.pausa();
    await page.click('button:has-text("Eventos (")'); await x.pausa();
    await page.locator('button:has-text("Gestionar")').first().click();
  } else {
    await x.nav("Ronda");
    await page.locator('button:has-text("Anotar scores"), button:has-text("Ver en vivo"), button:has-text("Gestionar →")').first().click();
  }
  await x.pausa(300);
  return x;
}

const casos = {
  async "Quien organiza confirma los grupos y los comparte"() {
    const x = await abrir(evento({ status: "grupos" })), { T } = x;
    T("Mientras se arman todavía no hay nada que compartir", !(await x.hay("[data-compartir-grupos]")));
    T("pero dice que al confirmar se podrá", /Al confirmar podrás compartir los grupos por WhatsApp/.test(await x.texto()));
    await x.confirmar();
    T("Al confirmar, el botón se ve entero sin mover la pantalla", await x.aLaVista());
    T("y dice cuántos son", /2 grupos confirmados · 8 jugadores/.test(await x.caja()), (await x.caja()).split("\n")[0]);
    await x.foto("1-confirmados");
    const m = await x.compartir();
    T("Abre WhatsApp con el mensaje ya escrito, palabra por palabra", m === MENSAJE, m === MENSAJE ? "" : "\n" + m);
    T("para elegir a qué chat va, sin cerrar la app", x.destino && x.destino.base === "https://wa.me/" && x.destino.donde === "_blank", JSON.stringify(x.destino));
    return x;
  },

  async "Si algo cambia, el mensaje sale corregido"() {
    const x = await abrir(evento({ status: "grupos" })), { page, T } = x;
    await x.confirmar();
    await x.tarjeta(2).locator("select").first().selectOption({ label: "Eva Paz" }); await x.pausa();
    await x.tarjeta(1).locator('button:text-is("Hoyo 10")').click(); await x.pausa();
    await x.tarjeta(1).locator('button:has-text("Cambiar jugador")').click(); await x.pausa();
    await page.locator("[data-sale]").selectOption({ label: "Dante Muñoz" });
    await page.locator("[data-quien-entra]").selectOption({ label: "Hugo Nieto" }); await x.pausa();
    await page.locator('[data-cambio] button:has-text("Confirmar cambio")').click(); await x.pausa(300);
    let m = await x.compartir();
    T("Con otro jugador, otra salida y otro anotador", /\*Grupo 1\* · salida hoyo 10\n/.test(m) && /• Hugo Nieto\n/.test(m) && !/Dante/.test(m) && /✍️ Anota Eva Paz/.test(m) && !/Anota Ana/.test(m), "\n" + m);
    await x.tarjeta(2).locator('button:has-text("Cambiar jugador")').click(); await x.pausa();
    await page.locator("[data-sale]").selectOption({ label: "Gino Mora" });
    await page.locator("[data-quien-entra]").selectOption({ index: 1 }); await x.pausa();   // «Nadie: no llegó»
    await page.locator('[data-cambio] button:has-text("Sacar a")').click(); await x.pausa(300);
    m = await x.compartir();
    T("Quien no llegó deja de salir, y la cuenta baja a 7", !/Gino/.test(m) && /2 grupos confirmados · 7 jugadores/.test(await x.caja()));
    await page.locator('button:text-is("← Grupos")').click(); await x.pausa(300);
    T("Al volver a armar los grupos, el botón se va", !(await x.hay("[data-compartir-grupos]")));
    await x.confirmar();
    T("y al confirmar otra vez vuelve a quedar a la vista", await x.aLaVista());
    T("con los grupos de ahora", (await x.compartir()) === m);
    return x;
  },

  async "Sortear las parejas al armar los grupos, confirmar y compartir"() {
    const x = await abrir(evento({ status: "grupos" })), { page, T } = x;
    T("La pantalla dice que se pueden sortear ya", /las parejas se pueden sortear ya o en el tee/.test(await x.texto()));
    await x.sortear(); await x.sortear();
    const sorteo = await x.parejasEnPantalla();
    await x.confirmar();
    const m = await x.compartir(), enviadas = x.parejasEnMensaje(m);
    const iguales = (a, b) => a.length === 2 && b.length === 2 && a.every((g, i) => g.every((n, j) => b[i][j] === n || b[i][j].startsWith(n + " ")));
    T("El mensaje lleva las parejas que salieron en el sorteo, las de los dos grupos", iguales(sorteo, enviadas), `${JSON.stringify(sorteo)} → ${JSON.stringify(enviadas)}`);
    T("y siguen siendo las de la pantalla después de confirmar", iguales(await x.parejasEnPantalla(), enviadas));
    T("el resto del mensaje es el de siempre", m.split("\n").filter((l) => !/^(• |   vs)/.test(l)).join("\n") === MENSAJE.split("\n").filter((l) => !/^• /.test(l)).join("\n"));
    T("El botón sigue entero a la vista, y avisa que las parejas también van", await x.aLaVista() && /Si las parejas ya están, también van/.test(await x.caja()));
    await x.foto("5-con-parejas", true);
    // Con la fecha ya confirmada, el grupo 1 las cambia a mano.
    const uno = x.tarjeta(1);
    await uno.locator('button:has-text("✍️ cambiar")').click(); await x.pausa();
    await uno.locator('button:text-is("Beto")').click(); await uno.locator('button:text-is("Dante")').click(); await x.pausa();
    const otra = await x.compartir();
    T("Si las cambian a mano, sale lo nuevo", /hoyo 1\n• Beto Salas & Dante Muñoz\n   vs\n• Carlos Vera & Primo de Ana 🎟️\n✍️/.test(otra) && JSON.stringify(x.parejasEnMensaje(otra)[1]) === JSON.stringify(enviadas[1]), "\n" + otra.split("\n").slice(4, 9).join("\n"));
    // Y después entra otro jugador: las parejas de ese grupo ya no valen.
    await uno.locator('button:has-text("Cambiar jugador")').click(); await x.pausa();
    await page.locator("[data-sale]").selectOption({ label: "Dante Muñoz" });
    await page.locator("[data-quien-entra]").selectOption({ label: "Hugo Nieto" }); await x.pausa();
    await page.locator('[data-cambio] button:has-text("Confirmar cambio")').click(); await x.pausa(300);
    const cambio = await x.compartir();
    T("Si entra otro, ese grupo queda con las parejas por definir y el otro conserva las suyas", /• Hugo Nieto\n/.test(cambio) && !/Dante/.test(cambio) && (cambio.match(/🎲 Parejas por definir/g) || []).length === 1 && JSON.stringify(x.parejasEnMensaje(cambio)) === JSON.stringify([enviadas[1]]), "\n" + cambio.split("\n").slice(4, 11).join("\n"));
    await x.sortear();
    T("y al sortear de nuevo vuelven a salir las de los dos", iguales(await x.parejasEnPantalla(), x.parejasEnMensaje(await x.compartir())));
    return x;
  },

  async "Parejas ya sorteadas: las ve igual quien entra desde otro celular"() {
    const sorteados = [{ ...DOS[0], drawnOrder: ["u4", "u2", "eg1", "u3"], drawnMode: "sorteo" }, { ...DOS[1], drawnOrder: ["u7", "u1", "u5", "u6"], drawnMode: "manual" }];
    const x = await abrir(evento({ groups: sorteados }), { quien: "u5", desde: "Ronda" }), { T } = x;
    T("Eva no organiza y manda las mismas parejas", JSON.stringify(x.parejasEnMensaje(await x.compartir())) === JSON.stringify([["Dante Muñoz", "Beto Salas", "Primo de Ana", "Carlos Vera"], ["Gino Mora", "Ana Ríos", "Eva Paz", "Fabio Lira"]]));
    const cinco = await abrir(evento({ registered: JUG.map((j) => j.id), guests: [], groups: [
      { ...grupo(1, ["u1", "u2", "u3", "u4", "u5"], 1, "u2"), drawnOrder: ["u3", "u5", "u1", "u4", "u2"], drawnMode: "sorteo" }, grupo(2, ["u6", "u7", "u8"], 10, "u6")] }));
    const m = await cinco.compartir();
    T("En un grupo de 5, la pareja fija y los que rotan, como en la pantalla", /Pareja fija: Carlos & Eva · rotan: Ana, Dante, Beto/.test(await cinco.texto()) && /• Carlos Vera & Eva Paz \(pareja fija\)\n   vs\n• Ana Ríos, Dante Muñoz, Beto Salas \(rotan\)\n/.test(m), "\n" + m.split("\n").slice(4, 9).join("\n"));
    T("y el de 3, su lista", /hoyo 10\n• Fabio Lira\n• Gino Mora\n• Hugo Nieto\n✍️/.test(m) && !/por definir/.test(m));
    x.errores.push(...cinco.errores);
    return x;
  },

  async "Quien no organiza también lo puede mandar"() {
    const x = await abrir(evento(), { quien: "u5", desde: "Ronda" }), { page, T } = x;
    T("Eva juega y entra por «Ronda»: ve el botón, y el mensaje es el mismo", (await x.compartir()) === MENSAJE);
    T("Compartir no le da permiso de cambiar nada", !(await x.hay('button:has-text("Cambiar jugador")')) && !(await x.hay('button:text-is("← Grupos")')) && !(await page.locator("select").count()));
    const y = await abrir(evento(), { quien: "u8" });
    T("Hugo es miembro y no juega: también", (await y.compartir()) === MENSAJE);
    x.errores.push(...y.errores);
    return x;
  },

  async "Con golpes ya anotados"() {
    const x = await abrir(evento({ groups: [grupo(1, ["u2", "u3", "u4", "eg1"], 1, "u2", 4), DOS[1]] })), { T } = x;
    const fondo = await x.boton.evaluate((b) => getComputedStyle(b).backgroundColor);
    T("El botón sigue, sin llamar la atención", fondo === "rgba(0, 0, 0, 0)" && !/Avísales/.test(await x.caja()), fondo);
    T("y manda lo mismo", (await x.compartir()) === MENSAJE);
    await x.foto("2-con-golpes", true);
    return x;
  },

  async "Un solo grupo"() {
    const x = await abrir(evento({ status: "grupos", groups: [DOS[0]], registered: DOS[0].playerIds })), { T } = x;
    await x.confirmar();
    T("Habla en singular", /1 grupo confirmado · 4 jugadores/.test(await x.caja()) && /Compartir el grupo/.test(await x.boton.innerText()));
    T("también en el mensaje", /— grupo confirmado:/.test(await x.compartir()));
    return x;
  },

  async "Rondas rápidas y libres"() {
    const rapida = (n) => evento({ name: "Ronda rápida · 2027-01-02", quick: true, groups: DOS.slice(0, n) });
    const uno = await abrir(rapida(1), { desde: "Ronda" }), { T } = uno;
    T("Una ronda rápida de un solo grupo no lo muestra: no hay a quién avisarle", /Grupo 1 · salida hoyo 1/.test(await uno.texto()) && !(await uno.hay("[data-compartir-grupos]")));
    const dos = await abrir(rapida(2), { desde: "Ronda" });
    T("Con dos grupos, sí", (await dos.compartir()) === MENSAJE.replace("Sábado Birdies", "Ronda rápida · 2027-01-02"));
    const libre = await abrir(evento({ communityId: "libre", name: "Los del sábado", quick: true,
      rules: { rulePct: 100, tokenValue: 1, currency: "S/.", bet: { front: 2, back: 2, match: 3, bye: 1 }, medal: { tokens: 0, rulePct: 100 } } }), { desde: "Ronda" });
    const m = await libre.compartir();
    T("En una ronda libre va con su nombre, una sola vez", m === MENSAJE.replace("*Los Birdies*", "*Los del sábado*").replace("*Sábado Birdies*\n", ""), m.split("\n").slice(0, 3).join(" / "));
    uno.errores.push(...dos.errores, ...libre.errores);
    return uno;
  },

  async "Del 10 al 18, dos veces"() {
    const x = await abrir(evento({ recorrido: "vuelta", groups: DOS.map((g) => ({ ...g, start: 1 })) })), { T } = x;
    const m = await x.compartir();
    T("Todos salen por el 10, como en la pantalla", (m.match(/salida hoyo 10\n/g) || []).length === 2 && /Grupo 2 · salida hoyo 10/.test(await x.texto()));
    T("y el mensaje dice qué hoyos se juegan", /Golf Los Inkas \(del 10 al 18, dos veces\)/.test(m));
    return x;
  },

  async "Una fecha ya cerrada"() {
    const x = await abrir(evento({ status: "cerrado" })), { T } = x;
    T("Ya no se comparten los grupos", /Evento consolidado/.test(await x.texto()) && !(await x.hay("[data-compartir-grupos]")));
    return x;
  },

  async "En otras pantallas"() {
    const chico = await abrir(evento({ status: "grupos" }), { ancho: 360, alto: 640 }), { T } = chico;
    await chico.confirmar();
    T("En un celular chico (360 × 640) también queda a la vista", await chico.aLaVista());
    T("y nada se sale de la pantalla", await chico.sinDesborde());
    await chico.foto("3-celular-chico");
    const pc = await abrir(evento({ status: "grupos" }), { ancho: 1100, alto: 800 });
    await pc.confirmar();
    T("En un computador también", await pc.aLaVista() && await pc.sinDesborde());
    await pc.foto("4-computador");
    chico.errores.push(...pc.errores);
    return chico;
  },
};

const res = await Promise.all(Object.entries(casos).map(async ([nombre, f]) => {
  try { const x = await f(); if (x.errores.length) x.T("Sin errores en la página", false, x.errores.join(" / ")); return { nombre, lineas: x.lineas, fallos: x.fallos }; }
  catch (e) { return { nombre, lineas: [`✗ FALLA  se detuvo — ${e.message.split("\n").slice(0, 4).join(" ")}\n${(e.stack || "").split("\n").filter((l) => /smoke-compartir/.test(l)).slice(0, 3).join("\n")}`], fallos: 1 }; }
}));
res.forEach((r) => console.log(`\n— ${r.nombre}\n${r.lineas.join("\n")}`));
const fallos = res.reduce((s, r) => s + r.fallos, 0);
await browser.close();
console.log(fallos ? `\n${fallos} FALLA(S)` : "\nTodo pasó.");
process.exit(fallos ? 1 : 0);
