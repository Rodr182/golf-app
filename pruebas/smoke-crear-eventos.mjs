// Crear eventos: lo puede hacer cualquier miembro, salvo que la comunidad lo deje solo a
// sus administradores, y no puede haber dos iguales (el mismo día, en la misma cancha) en
// una comunidad. Con dos celulares se prueba lo que pasa cuando todos pueden crear: uno lo
// creó y el otro todavía no se enteró, los dos tocan a la vez, o no hay señal.
//
// La nube es de mentira (nube-de-mentira.mjs): no hay forma de tocar la base real. No usa
// el servidor de vista previa ni BASE_URL.
import { chromium } from "playwright";
import { abrirApp, celular, espera, nubeDeMentira } from "./nube-de-mentira.mjs";

const shots = process.env.SHOTS_DIR || ".";
let fallos = 0;
const errores = [];
// Las partes corren a la vez; cada una junta lo suyo y al final se lee en orden.
const parte = async (titulo, hacer) => {
  const lineas = [`\n=== ${titulo} ===`];
  const T = (n, ok, d = "") => { if (!ok) fallos++; lineas.push(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
  try { await hacer(T); } catch (e) { T("se detuvo", false, e.message.split("\n").slice(0, 3).join(" ") + "\n" + (e.stack || "").split("\n").filter((l) => /smoke-crear/.test(l)).slice(0, 3).join("\n")); }
  return lineas.join("\n");
};

// El año que viene: la app no escribe el año cuando es el actual, y aquí se mira que lo diga.
const ANIO = new Date().getFullYear() + 1;
/* ---- cuatro personas y tres comunidades (una por cada grupo de partes) ---- */
const JUG = [["u1", "Ana", "Ríos"], ["u2", "Beto", "Salas"], ["u3", "Carlos", "Vera"], ["u4", "Dante", "Muñoz"]]
  .map(([id, name, last], i) => ({ id, name, last, last2: "", hcp: 6 + i * 4, cuenta: true, communities: ["c1", "c2", "c3"], _rev: 1 }));
const comunidad = (id, name, mas = {}) => ({ id, name, gameMode: "Machetero", rulePct: 75, tokenValue: 5, currency: "S/.", bet: { front: 2, back: 2, match: 3, bye: 1 },
  medal: { tokens: 0, rulePct: 100 }, regla8: false, armado: "4y3", admin: "u1", admins: [], members: JUG.map((j) => j.id), _rev: 1, ...mas });
const evento = (id, date, name, mas = {}) => ({ id, communityId: "c1", courseId: "losinkas", date, name, status: "inscripcion", createdBy: "u3", registered: ["u3", "u4"], groups: [], resultsRoundId: null, _rev: 1, ...mas });
const nube = nubeDeMentira(), { pon, lee } = nube;
pon("gb_players_v2", JUG);
// Traen guardado el «no» de antes, cuando venía cerrado sin que nadie lo decidiera.
pon("gb_comm_v2", [comunidad("c1", "Los Birdies", { miembrosOrganizan: false }), comunidad("c2", "Los Eagles", { miembrosOrganizan: false }), comunidad("c3", "Los Pares")]);
pon("gb_events_v1:c1", [
  evento("ev1", `${ANIO}-01-02`, "Sábado Birdies"),
  evento("ev2", `${ANIO}-01-09`, "Ronda rápida", { quick: true, status: "jugando" }),
  evento("ev3", `${ANIO}-01-16`, "Fecha 3", { status: "cerrado" }),
  evento("ev4", `${ANIO}-01-23`, "Se borró", { _deleted: true, _rev: 2 }),
]);
pon("gb_events_v1:c2", [evento("ev5", `${ANIO}-01-30`, "Sábado Eagles", { communityId: "c2" })]);
pon("gb_events_v1:c3", [evento("ev6", `${ANIO}-02-27`, "Mal escrito", { communityId: "c3", createdBy: "u4", registered: [] })]);
const enLaNube = (fecha, cid = "c1") => lee(`gb_events_v1:${cid}`).filter((e) => e.date === fecha && !e._deleted);
const hasta = async (que, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await que()) return true; await espera(60); } return false; };

/* ---- cada celular ---- */
const [browser, web] = [await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }), await abrirApp()];
async function abrir(quien, opciones) {
  const page = await celular(browser, nube, web.url, quien, opciones);
  const c = { page, dialogos: [], acepta: true };
  page.on("pageerror", (e) => errores.push(`${quien}: ${e.message}`));
  page.on("dialog", (d) => { c.dialogos.push(d.message()); return c.acepta ? d.accept() : d.dismiss(); });
  if (opciones && opciones.hora) await page.clock.setFixedTime(new Date(opciones.hora));
  await page.goto(web.url); await page.waitForSelector('button:text-is("Salir")');
  c.texto = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ");
  c.nav = async (l) => { await page.locator(`button:has(span:text-is("${l}"))`).last().click(); await espera(150); };
  c.comunidad = async (n) => {
    await c.nav("Comunidades");
    await page.evaluate((x) => [...document.querySelectorAll("button")].find((b) => b.innerText.trim().startsWith("Entrar") && b.closest("div[style*='border-radius: 18px']").innerText.includes(x)).click(), n);
    await espera(150);
  };
  c.eventos = async (n = "Los Birdies") => { await c.comunidad(n); await page.click('button:has-text("Eventos (")'); await espera(150); };
  c.puedeCrear = () => page.locator('button:has-text("+ Crear evento")').count().then((n) => n === 1);
  c.formulario = async ({ nombre, fecha, cancha }) => {
    if (!(await page.locator('input[placeholder*="Fecha 5"]').count())) await page.click('button:has-text("+ Crear evento")');
    if (nombre != null) await page.fill('input[placeholder*="Fecha 5"]', nombre);
    if (fecha != null) await page.fill('input[type="date"]', fecha);
    if (cancha) await page.locator("select").first().selectOption(cancha);
    await espera(80);
  };
  c.boton = page.locator('button:text-is("Crear evento")');
  c.aviso = async () => { const a = page.locator("[data-ya-hay]"); return (await a.count()) ? `${await a.getAttribute("data-ya-hay")}: ${(await a.innerText()).replace(/\s+/g, " ")}` : ""; };
  c.creado = (ms = 5000) => page.waitForSelector("text=Inscripción abierta", { timeout: ms }).then(() => true, () => false);
  c.seSale = () => page.evaluate(() => document.scrollingElement.scrollWidth - document.documentElement.clientWidth);
  return c;
}

/* ---- 1 a 4: Beto, en su celular ---- */
const seguidas = async () => {
  const salida = [], [beto, ana] = await Promise.all([abrir("u2"), abrir("u1")]);
  const reglas = async () => { await ana.page.locator('button:has-text("⚙️ Reglas")').first().click(); await ana.page.waitForSelector("text=Reglas de Los Eagles"); };
  const guardar = async () => { await ana.page.click('button:has-text("Guardar reglas")'); await espera(200); };
  const enComunidad = () => lee("gb_comm_v2").find((x) => x.id === "c2");

  salida.push(await parte("1. CUALQUIER MIEMBRO PUEDE CREAR EVENTOS", async (T) => {
    // En la otra comunidad, para no cerrarles la puerta a las demás partes de esta prueba.
    await beto.eventos("Los Eagles");
    T("Beto, que no es administrador, ve «+ Crear evento», aunque la comunidad tuviera guardado el «no» de antes", await beto.puedeCrear());
    T("y se le explica que si lo crea lo organiza", /Cualquier miembro puede crear un evento\. Si lo creas tú, lo organizas/.test(await beto.texto()));
    await ana.comunidad("Los Eagles"); await reglas();
    const casilla = ana.page.locator("input[data-miembros-organizan]");
    T("En ⚙️ Reglas viene marcado, y dice qué sigue siendo de los administradores", await casilla.isChecked() && /Reabrir un evento cerrado y la auditoría siguen siendo de los administradores/.test(await ana.texto()));
    await casilla.uncheck(); await guardar();
    T("Si la administradora lo apaga, a Beto se le va el botón", await hasta(async () => !(await beto.puedeCrear())) && /Los administradores crean los eventos; tú te inscribes/.test(await beto.texto()));
    T("y queda guardado, también para quien tenga la versión anterior", enComunidad().soloAdminsCrean === true && enComunidad().miembrosOrganizan === false);
    await ana.page.click('button:has-text("Eventos (")'); await espera(150);
    T("Ella sí puede seguir creando, y ve cómo volver a abrirlo", await ana.puedeCrear() && /Se puede abrir a todos en ⚙️ Reglas/.test(await ana.texto()));
    await reglas(); await casilla.check(); await guardar();
    T("Al volver a marcarlo, Beto lo recupera", await hasta(beto.puedeCrear) && enComunidad().soloAdminsCrean === false);
  }));

  salida.push(await parte("2. NO PUEDE HABER DOS IGUALES", async (T) => {
    await beto.eventos();
    await beto.formulario({ nombre: "Mi sábado", fecha: `${ANIO}-01-02` });
    const a = await beto.aviso();
    T("El mismo día en la misma cancha: dice cuál hay, quién lo organiza y cuántos van", /^igual: Ya hay un evento el 2 Ene 20\d\d en Golf Los Inkas Sábado Birdies Inscripción Golf Los Inkas · organiza Carlos Vera · 2 inscritos/.test(a), a);
    await beto.boton.click({ force: true }).catch(() => {}); await espera(900);
    T("y el botón de crear no funciona", await beto.boton.isDisabled() && enLaNube(`${ANIO}-01-02`).length === 1 && /Ya hay un evento ese día en esa cancha \(arriba\)/.test(await beto.texto()));
    const anchos = [await beto.seSale()];
    await beto.page.screenshot({ path: `${shots}/crear-1-igual.png`, fullPage: true });
    await beto.page.setViewportSize({ width: 360, height: 740 }); await espera(100); anchos.push(await beto.seSale()); await beto.page.setViewportSize({ width: 390, height: 844 });
    T("Nada se sale de la pantalla (390 y 360)", anchos.every((x) => x <= 0), anchos.join(" · "));
    await beto.formulario({ fecha: `${ANIO}-01-16` });
    T("Cuenta también si el que hay ya está cerrado", /^igual: .*Fecha 3 Cerrado/.test(await beto.aviso()), await beto.aviso());
    const libres = {};
    for (const [que, fecha] of [["ronda rápida", `${ANIO}-01-09`], ["borrado", `${ANIO}-01-23`], ["otra comunidad", `${ANIO}-01-30`], ["nada", `${ANIO}-02-03`]]) { await beto.formulario({ fecha }); libres[que] = !(await beto.aviso()) && await beto.boton.isEnabled(); }
    T("No cuentan una ronda rápida, un evento borrado ni el de otra comunidad", Object.values(libres).every(Boolean), JSON.stringify(libres));
    await beto.formulario({ fecha: `${ANIO}-01-02` });
    await beto.page.click('button:has-text("Ver ese evento →")'); await espera(200);
    T("Desde el aviso se entra al que ya existe, para inscribirse", /Sábado Birdies.*Organiza Carlos Vera/.test(await beto.texto()) && await beto.page.locator('button:has-text("Inscribirme")').count() === 1);
    await beto.page.click('button:has-text("← Volver a eventos")'); await espera(150);
  }));

  salida.push(await parte("3. EL MISMO DÍA, EN OTRA CANCHA", async (T) => {
    await beto.formulario({ nombre: "Sábado en Asia", fecha: `${ANIO}-01-02`, cancha: "asia" });
    T("Avisa que ese día ya hay otro, y deja seguir", /^otro: El 2 Ene 20\d\d ya hay otro evento, en otra cancha Sábado Birdies/.test(await beto.aviso()) && await beto.boton.isEnabled(), await beto.aviso());
    beto.acepta = false; await beto.boton.click(); await hasta(() => beto.dialogos.length, 4000); await espera(300);
    T("Pregunta antes de crear otro", /El 2 Ene 20\d\d ya hay otro evento: «Sábado Birdies», en Golf Los Inkas\.\s+¿Crear uno más, en Asia Golf\?/.test(beto.dialogos.at(-1) || ""), (beto.dialogos.at(-1) || "").replace(/\s+/g, " "));
    T("Si dice que no, no se crea y no pierde lo que escribió", await beto.page.inputValue('input[placeholder*="Fecha 5"]') === "Sábado en Asia" && enLaNube(`${ANIO}-01-02`).length === 1);
    beto.acepta = true; await beto.boton.click();
    T("Si dice que sí, se crea a su nombre", await beto.creado() && await hasta(() => enLaNube(`${ANIO}-01-02`).some((e) => e.courseId === "asia" && e.createdBy === "u2")));
    await beto.page.click('button:has-text("← Volver a eventos")'); await espera(150);
    await beto.formulario({ nombre: "Otra vez", fecha: `${ANIO}-01-02`, cancha: "asia" });
    T("y a partir de ahí en Asia tampoco se puede repetir", /^igual: .*Sábado en Asia/.test(await beto.aviso()));
    T("En la lista no se marca como repetido: son dos canchas", await beto.page.click('button:text-is("Cancelar")').then(() => espera(100)).then(() => beto.page.locator("[data-repetido]").count()) === 0);
  }));

  salida.push(await parte("4. SI FALTA ALGO, LO DICE", async (T) => {
    await beto.formulario({ nombre: "", fecha: `${ANIO}-02-04` }); await beto.boton.click(); await espera(100);
    T("Sin nombre", /Falta el nombre del evento/.test(await beto.texto()));
    await beto.formulario({ nombre: "Jueves", fecha: "" }); await beto.boton.click(); await espera(100);
    T("Sin fecha", /Falta la fecha del evento/.test(await beto.texto()));
    await beto.formulario({ fecha: `${ANIO}-02-04` }); await beto.boton.click();
    T("Con todo, se crea", await beto.creado() && await hasta(() => enLaNube(`${ANIO}-02-04`).length === 1));
  }));
  return salida;
};

/* ---- 5: dos celulares ---- */
const aLaVez = () => parte("5. DOS CELULARES CREANDO A LA VEZ", async (T) => {
  // Con la puesta al día de verdad (cada 15 segundos): Carlos todavía no se enteró.
  const [beto, carlos] = await Promise.all([abrir("u2", { cada: 15000 }), abrir("u3", { cada: 15000 })]);
  await Promise.all([beto, carlos].map((c) => c.eventos()));
  await Promise.all([beto.formulario({ nombre: "Sábado de Beto", fecha: `${ANIO}-02-06` }), carlos.formulario({ nombre: "Sábado de Carlos", fecha: `${ANIO}-02-06` })]);
  await beto.boton.click(); await hasta(() => enLaNube(`${ANIO}-02-06`).length === 1);
  const sinEnterarse = !(await carlos.aviso());
  await carlos.boton.click();
  const seEntera = await hasta(async () => /^igual: .*Sábado de Beto .*organiza Beto Salas/.test(await carlos.aviso()), 4000);
  await espera(1200);
  T("Beto acaba de crearlo y Carlos no lo ve todavía: al tocar «Crear evento» se entera, y no se duplica", sinEnterarse && seEntera && enLaNube(`${ANIO}-02-06`).length === 1, sinEnterarse ? await carlos.aviso() : "Carlos ya lo veía: la prueba no sirvió");
  await Promise.all([beto, carlos].map((c) => c.page.context().close()));

  // Los dos en el mismo segundo: ahí ninguno puede saber del otro. Quedan dos, y se avisa.
  const [b, c] = await Promise.all([abrir("u2"), abrir("u3")]);
  await Promise.all([b, c].map((x) => x.eventos()));
  await Promise.all([b.formulario({ nombre: "Trece de Beto", fecha: `${ANIO}-02-13` }), c.formulario({ nombre: "Trece de Carlos", fecha: `${ANIO}-02-13` })]);
  // Dos celulares nunca tienen el reloj idéntico; aquí, en la misma computadora, sí. El número
  // de un evento sale de la hora: en el mismo milisegundo salían dos con el mismo, y fallaba.
  await c.page.evaluate(() => { const real = Date.now; Date.now = () => real() + 5000; });
  await Promise.all([b.boton.click(), c.boton.click()]);
  const seVen = await Promise.all([hasta(async () => /Hay otro evento igual el 13 Feb 20\d\d Trece de Carlos/.test(await b.aviso())), hasta(async () => /Hay otro evento igual el 13 Feb 20\d\d Trece de Beto/.test(await c.aviso()))]);
  T("Si los dos tocan en el mismo segundo quedan dos, y a cada uno se le avisa del otro", seVen.every(Boolean) && enLaNube(`${ANIO}-02-13`).length === 2, seVen.join(" "));
  await c.page.screenshot({ path: `${shots}/crear-2-repetido.png`, fullPage: true });
  await b.page.click('button:has-text("← Volver a eventos")'); await espera(150);
  T("En la lista, los dos salen como repetidos", await b.page.locator("[data-repetido]").count() === 2);
  await c.page.click('button:has-text("🗑 Eliminar")');
  T("Carlos elimina el suyo y el aviso desaparece para Beto", await hasta(async () => await b.page.locator("[data-repetido]").count() === 0) && enLaNube(`${ANIO}-02-13`).map((e) => e.name).join() === "Trece de Beto");
});

/* ---- 6: la señal ---- */
const conMalaSenal = () => parte("6. CON MALA SEÑAL", async (T) => {
  let como = () => 0;
  const dante = await abrir("u4", { cada: 15000, senal: (p) => como(p) });
  const alaLista = async () => { await dante.page.click('button:has-text("← Volver a eventos")'); await espera(100); };
  await dante.eventos("Los Pares");
  // Borró uno mal escrito y lo vuelve a crear, pero el borrado todavía no llegó a la nube.
  await dante.page.locator('button:has-text("Gestionar")').first().click(); await espera(150);
  como = (p) => (["PATCH", "POST"].includes(p.method()) ? 4000 : 0);
  await dante.page.click('button:has-text("🗑 Eliminar")'); await espera(100);
  await dante.formulario({ nombre: "Bien escrito", fecha: `${ANIO}-02-27` });
  const sigueArriba = enLaNube(`${ANIO}-02-27`, "c3").some((e) => e.name === "Mal escrito");
  await dante.boton.click();
  T("Quien borra uno y lo rehace enseguida puede, aunque el borrado no haya llegado a la nube", sigueArriba && await dante.creado(), sigueArriba ? "" : "el borrado ya había llegado: la prueba no sirvió");
  T("y al final queda solo el nuevo", await hasta(() => enLaNube(`${ANIO}-02-27`, "c3").map((e) => e.name).join() === "Bien escrito", 15000));
  await alaLista();
  // La nube tarda muchísimo: no se queda esperando.
  como = (p) => (p.method() === "GET" ? 9000 : 0);
  await dante.formulario({ nombre: "Con señal lenta", fecha: `${ANIO}-03-06` });
  let t = Date.now(); await dante.boton.click();
  const espero = await dante.page.locator('button:text-is("Creando…")').isDisabled().catch(() => false), listo = await dante.creado(6000), lento = Date.now() - t;
  T("Si la nube no contesta, espera hasta 3 segundos y lo crea igual", espero && listo && lento > 2500 && lento < 4800, `${lento} ms`);
  await alaLista();
  como = () => "corta"; await dante.page.context().setOffline(true);
  await dante.formulario({ nombre: "Sin señal", fecha: `${ANIO}-03-13` });
  t = Date.now(); await dante.boton.click();
  const sin = await dante.creado(6000), rapido = Date.now() - t;
  T("Sin señal se crea al instante", sin && rapido < 1500, `${rapido} ms`);
  como = () => 0; await dante.page.context().setOffline(false);
  T("y al volver la señal se sube solo", await hasta(() => enLaNube(`${ANIO}-03-13`, "c3").length === 1, 25000));
});

/* ---- 7: el día de hoy ---- */
const deNoche = () => parte("7. A LAS 8 DE LA NOCHE EN LIMA, «HOY» ES HOY", async (T) => {
  const c = await abrir("u2", { timezoneId: "America/Lima", hora: "2026-12-06T01:00:00Z" });   // en Londres ya es 6
  await c.eventos(); await c.page.click('button:has-text("+ Crear evento")');
  T("El evento nace con la fecha de hoy", await c.page.inputValue('input[type="date"]') === "2026-12-05", await c.page.inputValue('input[type="date"]'));
  await c.page.click('button:text-is("Cancelar")'); await c.page.click('button:has-text("Ronda rápida")'); await c.page.waitForSelector('input[type="date"]');
  T("y la ronda rápida también", await c.page.inputValue('input[type="date"]') === "2026-12-05", await c.page.inputValue('input[type="date"]'));
});

const [primeras, ...demas] = await Promise.all([seguidas(), aLaVez(), conMalaSenal(), deNoche()]);
console.log([...primeras, ...demas].join("\n"));
await browser.close(); web.cerrar();
if (errores.length) { fallos++; console.log("\n✗ FALLA  errores en pantalla: " + errores.slice(0, 4).join(" / ")); }
console.log(fallos ? `\n${fallos} FALLA(S)` : "\nTodo pasó.");
process.exit(fallos ? 1 : 0);
