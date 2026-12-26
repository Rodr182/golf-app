// Un miembro (que NO es administrador) organiza una fecha de principio a fin:
// la crea, inscribe, cierra la inscripción con grupos al azar, designa
// anotadores y consolida. Con 10 = 4+3+3 hay más grupos de 3 que de 4: en
// Grupos vs. Grupos cada grupo juega con 3 y en el de 4 sale uno POR SORTEO,
// que queda guardado y no se repite. Reabrir y auditar siguen siendo del admin.
// Y si la comunidad lo deja solo a sus administradores, un miembro no puede crear.
import { chromium } from "playwright";
const BASE = "http://localhost:4173";
const shots = process.env.SHOTS_DIR || ".";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const PC = { width: 1000, height: 1300 }, CEL = { width: 390, height: 844 };
const page = await (await browser.newContext({ viewport: PC })).newPage();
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
const comoUsuario = async (e) => { await salir(); await entrar(e); };
const aLaComunidad = async () => {
  await nav("Comunidades");
  await page.locator('button:has-text("Entrar")').first().click();
  await page.waitForSelector("text=Money List");
};
const aEventos = async () => { await aLaComunidad(); await page.click('button:has-text("Eventos")'); await page.waitForTimeout(300); };
// Lo guardado en este navegador (la prueba corre sin nube).
const eventos = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("gb_events_v1"))
  .flatMap((k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } }));
const laFecha = async () => (await eventos()).find((e) => e.name === "Sábado KFB" && !e._deleted);
const comunidad = () => page.evaluate(() => (JSON.parse(localStorage.getItem("gb_comm_v2") || "[]")).find((c) => c.name === "KFB"));
const idDe = (nombre) => page.evaluate((n) => (JSON.parse(localStorage.getItem("gb_players_v2") || "[]")).find((p) => p.name === n)?.id, nombre);
const abrirReglas = async () => { await page.locator('button:has-text("⚙️ Reglas")').first().click(); await page.waitForSelector("text=Reglas de KFB"); };

await page.goto(BASE, { waitUntil: "networkidle" });
// Rodrigo crea la comunidad (es el admin). Diego y Pepe son miembros comunes.
await crearCuenta("Rodrigo", "Horna", "a@t.com", 12);
await nav("Comunidades");
await page.click('button:has-text("+ Nueva comunidad")');
await page.locator("input").first().fill("KFB");
await page.click('button:has-text("Crear comunidad")');
await page.waitForTimeout(300);
for (const [n, a, e, h] of [["Diego", "Guinea", "b@t.com", 4], ["Pepe", "Lucho", "c@t.com", 18]]) {
  await salir();
  await crearCuenta(n, a, e, h);
  await nav("Comunidades");
  { const p = page.locator('button:has-text("Postular")'); if (await p.count()) await p.first().click(); await page.waitForTimeout(250); }
}
await comoUsuario("a@t.com");
await aLaComunidad();
for (let i = 0; i < 2; i++) { const ac = page.locator('button:has-text("Aceptar")'); if (await ac.count()) { await ac.first().click(); await page.waitForTimeout(300); } }
const ID = { rodrigo: await idDe("Rodrigo"), diego: await idDe("Diego"), pepe: await idDe("Pepe") };

console.log("=== 1. POR DEFECTO, CUALQUIER MIEMBRO CREA EVENTOS ===");
await abrirReglas();
{
  T("Reglas: el armado por defecto es «de 4, y si no se llena, de 3»", await page.locator("select[data-armado]").inputValue() === "4y3");
  const txt = await texto();
  T("y lo explica con ejemplos (10 → 4+3+3, 13 → 4+3+3+3)", /10 inscritos → 1 grupo de 4 · 2 grupos de 3; 13 → 1 grupo de 4 · 3 grupos de 3/.test(txt),
    (txt.match(/Ejemplos:[^\n]*/) || [])[0]);
  T("«Cualquier miembro puede crear eventos» viene encendido", await page.locator("input[data-miembros-organizan]").isChecked());
}
await page.screenshot({ path: `${shots}/org-0-reglas.png`, fullPage: true });
await page.click('button:has-text("Cancelar")');
await comoUsuario("b@t.com");
await aEventos();
T("Diego (miembro) ve «+ Crear evento» en una comunidad recién creada", await page.locator('button:has-text("+ Crear evento")').count() === 1);

console.log("\n=== 2. EL ADMIN PUEDE DEJARLO SOLO A LOS ADMINISTRADORES, Y VOLVER A ABRIRLO ===");
const permitir = async (si) => {
  await comoUsuario("a@t.com");
  await aLaComunidad();
  await abrirReglas();
  await page.locator("input[data-miembros-organizan]").setChecked(si);
  const txt = await texto();
  await page.click('button:has-text("Guardar reglas")');
  await page.waitForTimeout(400);
  return txt;
};
T("al desmarcarlo dice qué pasa", /Desactivado: solo los administradores crean eventos/.test(await permitir(false)));
await comoUsuario("b@t.com");
await aEventos();
{
  const txt = await texto();
  T("Diego ya no ve «+ Crear evento»", await page.locator('button:has-text("+ Crear evento")').count() === 0);
  T("y se le dice que los crean los administradores", /Los administradores crean los eventos/.test(txt));
}
T("al volver a marcarlo explica qué sigue siendo del admin", /Reabrir un evento cerrado y la auditoría siguen siendo de los administradores/.test(await permitir(true)));
{
  const c = await comunidad();
  T("queda guardado en la comunidad", c && c.soloAdminsCrean === false && c.miembrosOrganizan === true && c.armado === "4y3", JSON.stringify({ soloAdminsCrean: c?.soloAdminsCrean, miembrosOrganizan: c?.miembrosOrganizan, armado: c?.armado }));
}

console.log("\n=== 3. DIEGO CREA LA FECHA E INSCRIBE ===");
await comoUsuario("b@t.com");
await aEventos();
{
  const txt = await texto();
  T("Diego vuelve a ver «+ Crear evento»", await page.locator('button:has-text("+ Crear evento")').count() === 1);
  T("y se le explica lo que puede hacer", /Cualquier miembro puede crear un evento\. Si lo creas tú, lo organizas/.test(txt));
}
await page.click('button:has-text("+ Crear evento")');
await page.fill('input[placeholder*="Fecha 5"]', "Sábado KFB");
await page.click('button:has-text("Crear evento")');
await page.waitForSelector("text=Inscripción abierta");
{
  const txt = await texto();
  T("la fecha dice quién organiza", /Organiza Diego Guinea \(tú\)/.test(txt), (txt.match(/Organiza[^\n]*/) || [])[0]);
  T("Diego ve «Inscribir miembros» (sin «(admin)»)", /INSCRIBIR MIEMBROS|Inscribir miembros/.test(txt) && !/Inscribir miembros \(admin\)/i.test(txt));
  const ev = await laFecha();
  T("la fecha queda a nombre de Diego", ev && ev.createdBy === ID.diego);
}
await page.click('button:has-text("Inscribirme")');
await page.waitForTimeout(150);
await page.locator('button:text-is("Rodrigo Horna")').first().click();   // inscribe a un miembro
await page.waitForTimeout(150);
for (const nm of ["Inv A", "Inv B", "Inv C", "Inv D", "Inv E", "Inv F", "Inv G"]) {
  await page.fill('input[placeholder="Nombre del invitado"]', nm);
  await page.locator('button:has-text("+ Agregar")').first().click();
  await page.waitForTimeout(110);
}

console.log("\n=== 4. PEPE (MIEMBRO, NO ORGANIZA) SE INSCRIBE Y NADA MÁS ===");
await comoUsuario("c@t.com");
await aEventos();
await page.locator('button:has-text("Inscribirme / Gestionar")').first().click();
await page.waitForSelector("text=Inscripción abierta");
await page.click('button:has-text("Inscribirme")');
await page.waitForTimeout(250);
{
  const txt = await texto();
  T("Pepe ve quién organiza y que cierra él", /Organiza Diego Guinea: cerrará la inscripción y armará los grupos/.test(txt));
  T("Pepe no tiene los botones de cerrar la inscripción", await page.locator('button:has-text("Cerrar inscripción")').count() === 0);
  T("ni puede inscribir a otros miembros", !/Inscribir miembros/i.test(txt));
  // Solo se puede sacar a sí mismo: una sola ✕, la suya.
  T("solo puede retirarse a sí mismo", await page.locator('button[title^="Retirar a"]').count() === 1
    && await page.locator('button[title="Retirar a Pepe Lucho"]').count() === 1);
  T("no puede cambiar los hoyos habilitados", !/Hoyos habilitados/i.test(txt));
}

console.log("\n=== 5. DIEGO CIERRA LA INSCRIPCIÓN Y ARMA AL AZAR ===");
await comoUsuario("b@t.com");
await aEventos();
await page.locator('button:has-text("Inscribirme / Gestionar")').first().click();
await page.waitForSelector("text=Inscripción abierta");
{
  const txt = await texto();
  T("10 inscritos → 1 grupo de 4 y 2 de 3", /10 inscritos → 1 grupo de 4 · 2 grupos de 3/.test(txt), (txt.match(/\d+ inscritos →[^\n]*/) || [])[0]);
  T("explica la regla: de a 4 y, si no se llena, de a 3", /Se sale de a 4 y, si no se llena, de a 3/.test(txt));
  T("y nadie queda en espera", !/espera/.test(txt.split("Inscritos (10)")[1]?.split("Inscribir miembros")[0] || ""));
}
await page.setViewportSize(CEL);
await page.waitForTimeout(300);
await page.screenshot({ path: `${shots}/org-1-inscripcion-celular.png`, fullPage: true });
await page.setViewportSize(PC);
await page.click('button:has-text("🎲 Cerrar inscripción y armar al azar")');
await page.waitForSelector("text=Armando grupos");
await page.waitForTimeout(300);
let grupos;
{
  const ev = await laFecha();
  grupos = ev.groups;
  const ids = grupos.flatMap((g) => g.playerIds);
  T("quedan 3 grupos: de 4, de 3 y de 3", JSON.stringify(grupos.map((g) => g.playerIds.length)) === "[4,3,3]", JSON.stringify(grupos.map((g) => g.playerIds.length)));
  T("juegan los 10 y nadie está en dos grupos", ids.length === 10 && new Set(ids).size === 10 && ev.registered.every((id) => ids.includes(id)));
  T("cada grupo sale con anotador", grupos.every((g) => g.scorerId));
  T("el anotador tiene cuenta (o es quien organiza)", grupos.every((g) => [ID.rodrigo, ID.diego, ID.pepe].includes(g.scorerId)),
    grupos.map((g) => g.scorerId).join(", "));
  T("y cada jugador con su hándicap", grupos.every((g) => g.playerIds.every((pid) => typeof g.hcps[pid] === "number")));
  T("Diego anota su propio grupo", grupos.find((g) => g.playerIds.includes(ID.diego)).scorerId === ID.diego);
  T("queda registrado quién armó al azar", ev.armadoAlAzar && ev.armadoAlAzar.por === ID.diego);
  const txt = await texto();
  T("la pantalla dice quién los sorteó", /Los grupos de abajo los sorteó Diego Guinea/.test(txt));
  T("el grupo de 4 avisa que en Grupos vs. Grupos sale uno por sorteo", await page.locator("[data-nota-sorteo]").count() === 1);
  T("y ningún grupo de 3 pide jugador prestado", !/jugador prestado/.test(txt));
}
// Volver a sortear rearma todo (se confirma) y sigue cumpliendo la regla.
await page.click('button:has-text("🎲 Armar al azar")');
await page.waitForTimeout(400);
{
  const ev = await laFecha();
  const ids = ev.groups.flatMap((g) => g.playerIds);
  T("«Armar al azar» de nuevo vuelve a cumplir 4+3+3 con los 10", JSON.stringify(ev.groups.map((g) => g.playerIds.length)) === "[4,3,3]" && new Set(ids).size === 10);
  grupos = ev.groups;
}
await page.setViewportSize(CEL);
await page.waitForTimeout(300);
await page.screenshot({ path: `${shots}/org-2-grupos-al-azar-celular.png`, fullPage: true });
await page.setViewportSize(PC);
await page.waitForTimeout(200);

console.log("\n=== 6. DIEGO DESIGNA ANOTADORES ===");
{
  // En el grupo de Rodrigo, Diego lo designa a él como anotador.
  const gi = grupos.findIndex((g) => g.playerIds.includes(ID.rodrigo));
  const sel = page.locator('select:has(option:text-is("Elegir…"))').nth(gi);
  await sel.selectOption({ label: "Rodrigo Horna" });
  await page.waitForTimeout(250);
  const ev = await laFecha();
  T("Diego designa a Rodrigo como anotador de su grupo", ev.groups[gi].scorerId === ID.rodrigo);
}
await page.click('button:has-text("Confirmar grupos →")');
await page.waitForSelector("text=En juego");
{
  // Ya en juego, quien organiza puede pasar la anotación de un grupo a otro (o
  // tomarla él): cada grupo tiene su selector «Anota».
  T("en juego, Diego puede tomar la anotación de un grupo donde no juega", await page.locator('select:has(option:has-text("(organizas)"))').count() >= 1);
  const anota = page.locator('select:has(option:text-matches("^Diego Guinea"))');
  const n = await anota.count();
  T("y cambiar el anotador de los tres grupos", n === 3, `${n} selector(es)`);
  for (let i = 0; i < n; i++) {
    const ops = await anota.nth(i).locator("option").allTextContents();
    await anota.nth(i).selectOption({ label: ops.find((o) => /^Diego Guinea/.test(o)) });
    await page.waitForTimeout(200);
  }
  const ev = await laFecha();
  T("y se pone él a anotar los tres", ev.groups.every((g) => g.scorerId === ID.diego), ev.groups.map((g) => g.scorerId).join(", "));
}

// Diego anota los tres grupos.
await nav("Iniciar Ronda");
await page.locator('button:has-text("Anotar scores →")').first().click();
await page.waitForTimeout(450);
const llenar = async (i, golpes) => {
  await page.locator('button:has-text("Llenar scores"), button:has-text("Editar"), button:has-text("Ver en vivo")').nth(i).click();
  await page.waitForSelector("text=Hándicaps de hoy");
  const casillas = () => page.locator('input[inputmode="numeric"]');
  for (let h = 0; h < 18; h++) {
    for (let j = 0; j < golpes.length; j++) await casillas().nth(j).fill(String(golpes[j]));
    if (h < 17) { await page.locator('button:has-text("Hoyo")').last().click(); await page.waitForTimeout(100); }
  }
  await page.waitForTimeout(400);
  await page.locator('button:has-text("← Grupos")').first().click();
  await page.waitForTimeout(350);
};
await llenar(0, [4, 5, 4, 6]);
await llenar(1, [5, 4, 4]);
await llenar(2, [4, 4, 5]);

console.log("\n=== 7. AL CONSOLIDAR: SORTEO DE QUIÉN NO CUENTA EN GRUPOS VS. GRUPOS ===");
await page.locator('button:has-text("Consolidar resultados")').first().click();
await page.waitForTimeout(600);
{
  const txt = await texto();
  T("Diego (que organiza) puede consolidar: aparece el paso del sorteo", /Grupos vs\. Grupos: cada grupo juega con 3/.test(txt));
  T("explica que nadie se presta y que sale uno por sorteo", /no se presta a nadie/.test(txt) && /sale uno, por sorteo/.test(txt));
  T("antes del sorteo no deja confirmar", await page.locator('button:has-text("Confirmar y consolidar")').first().isDisabled());
  T("y dice qué falta", /Falta sortear quién no cuenta/.test(txt));
}
await page.click('button:has-text("🎲 Sortear quién no cuenta")');
await page.waitForTimeout(400);
let fuera, nombreFuera;
{
  const ev = await laFecha();
  const g4 = ev.groups.find((g) => g.playerIds.length === 4);
  fuera = g4.fueraGvG || [];
  T("sale uno del grupo de 4, que es de ese grupo", fuera.length === 1 && g4.playerIds.includes(fuera[0]), JSON.stringify(fuera));
  T("el sorteo queda guardado en la fecha, con quién lo hizo", g4.fueraGvGPor === ID.diego && !!g4.fueraGvGEl);
  T("los grupos de 3 no sortean nada", ev.groups.filter((g) => g.playerIds.length === 3).every((g) => !(g.fueraGvG || []).length));
  nombreFuera = await page.locator(`[data-sorteo-grupo="${g4.id}"] b`).last().innerText();
  const txt = await texto();
  T("la pantalla muestra quién no cuenta", new RegExp(`No cuenta en Grupos vs\\. Grupos: ${nombreFuera}`).test(txt), nombreFuera);
  T("y que el sorteo no se repite", /El sorteo quedó guardado en la fecha y no se repite/.test(txt)
    && await page.locator('button:has-text("Sortear quién no cuenta")').count() === 0);
  T("ya deja confirmar", !(await page.locator('button:has-text("Confirmar y consolidar")').first().isDisabled()));
}
await page.setViewportSize(CEL);
await page.waitForTimeout(300);
await page.locator("[data-sorteo-grupo]").first().scrollIntoViewIfNeeded();
await page.screenshot({ path: `${shots}/org-3-sorteo-celular.png`, fullPage: true });
await page.setViewportSize(PC);
await page.waitForTimeout(200);
// Cancelar y volver: el sorteo es el mismo (no se puede "sortear hasta que salga otro").
await page.click('button:text-is("Cancelar")');
await page.waitForTimeout(300);
{
  const txt = await texto();
  T("en el grupo queda escrito quién no cuenta", await page.locator("[data-sorteo-hecho]").count() === 1 && txt.includes(`No cuenta en Grupos vs. Grupos: ${nombreFuera} (sorteo)`));
}
await page.locator('button:has-text("Consolidar resultados")').first().click();
await page.waitForTimeout(500);
{
  const ev = await laFecha();
  const g4 = ev.groups.find((g) => g.playerIds.length === 4);
  T("al volver, el sorteo es el mismo", JSON.stringify(g4.fueraGvG) === JSON.stringify(fuera));
  T("y no hay botón para volver a sortear", await page.locator('button:has-text("Sortear quién no cuenta")').count() === 0);
}
await page.click('button:has-text("Confirmar y consolidar")');
await page.waitForTimeout(1200);

console.log("\n=== 8. LOS RESULTADOS ===");
{
  const txt = await texto();
  T("la fecha queda consolidada", /Evento consolidado/.test(txt));
  T("Grupos vs. Grupos dice que cada grupo jugó con 3 scores", /Cada grupo con 3 scores/.test(txt));
  T(`el grupo de 4 juega «sin ${nombreFuera} (sorteo)»`, txt.includes(`sin ${nombreFuera} (sorteo)`));
  T("y en su fila dice que su score no contó (sorteo)", /su score no contó \(sorteo\)/.test(txt));
  const rondas = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("gb_rounds_v2"))
    .flatMap((k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } }));
  const r = rondas.find((x) => x.eventName === "Sábado KFB" && !x._deleted);
  const suma = r ? r.results.rows.reduce((s, x) => s + x.totalMoney, 0) : NaN;
  T("la plata cuadra en 0", Math.abs(suma) < 0.005, String(suma));
  T("la fecha guardada lleva el sorteo", r && r.teams.some((t) => JSON.stringify(t.fueraGvG) === JSON.stringify(fuera)));
  T("Diego (organiza, no es admin) no puede reabrir", !/Reabrir para corregir/.test(txt));
  T("ni ve la auditoría", !/Auditoría de la fecha/.test(txt));
}
await page.screenshot({ path: `${shots}/org-4-resultados.png`, fullPage: true });

console.log("\n=== 9. EL ADMIN SIGUE AUDITANDO Y PUEDE REABRIR ===");
await comoUsuario("a@t.com");
await aEventos();
await page.locator('button:has-text("Gestionar")').first().click();
await page.waitForTimeout(500);
{
  const txt = await texto();
  T("Rodrigo ve «Reabrir para corregir»", /Reabrir para corregir/.test(txt));
  T("y la auditoría", /Auditoría de la fecha/.test(txt));
  T("la plata cuadra en 0", /La plata cuadra en 0/.test(txt));
}
await page.locator('button:has-text("Ver el detalle")').first().click();
await page.waitForTimeout(400);
{
  const txt = await texto();
  T("la auditoría explica que cada grupo jugó con 3", /cada grupo jugó con 3 scores, sin préstamo/.test(txt));
  T(`y que en el grupo de 4 no contó ${nombreFuera} (sorteo)`, txt.includes(`no contó ${nombreFuera} (sorteo)`));
}

console.log("\n=== 10. LA MISMA FECHA NO SE PUEDE CREAR DOS VECES ===");
await comoUsuario("b@t.com");
await aEventos();
await page.click('button:has-text("+ Crear evento")');
await page.waitForTimeout(200);
T("aunque ya esté cerrada, avisa que ese día ya hay una en esa cancha", /Ya hay un evento el .* en Golf Los Inkas\s+Sábado KFB\s+Cerrado/.test(await texto()) && await page.locator('button:text-is("Crear evento")').isDisabled());
await page.fill('input[type="date"]', "2030-01-05");
await page.waitForTimeout(150);
T("en otra fecha, sí", !/Ya hay un evento/.test(await texto()) && await page.locator('button:text-is("Crear evento")').isEnabled());

console.log("\nerrores JS:", errors.length, errors.slice(0, 3));
console.log(fallos === 0 && errors.length === 0 ? "RESULTADO: todo correcto" : `RESULTADO: ${fallos} fallo(s), ${errors.length} error(es) JS`);
await browser.close();
process.exit(fallos || errors.length ? 1 : 0);
