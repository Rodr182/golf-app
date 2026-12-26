// Graba los videos tutoriales de GolfBuddy, con la app de verdad.
//
//   cd frontend && npm run build:local && npm run preview -- --port 4173   (en otra terminal)
//   node scripts/videos/grabar.mjs            → prepara los datos y graba los 5
//   node scripts/videos/grabar.mjs 3          → solo el video 3 (con los datos ya preparados)
//   node scripts/videos/grabar.mjs 2,4        → los videos 2 y 4
//
// Los datos son de una comunidad inventada ("Los Birdies") en la versión local
// de la app (build:local): nunca se toca la base de datos real. Los videos (y
// la imagen de portada de cada uno) quedan en frontend/public/videos, que se
// publica con la app: ahí los ve la sección «Cómo se usa». Con SALIDA=otra/ruta
// van a otro lado.
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BASE, abrirNavegador, nuevoContexto, grabar, portada, tocar, senalar, escribir, deslizar, arriba, mostrar, pausa, armarVideo, portadaJpg, duracionDe, limpiar } from "./herramientas.mjs";

const SALIDA = path.resolve(process.env.SALIDA || fileURLToPath(new URL("../../frontend/public/videos", import.meta.url)));
const TRABAJO = path.resolve(process.env.TRABAJO || "/tmp/gb-videos");
const ESTADOS = path.join(TRABAJO, "estados");
mkdirSync(SALIDA, { recursive: true });
mkdirSync(ESTADOS, { recursive: true });

const COMUNIDAD = "Los Birdies";
const ADMIN = { nombre: "Carlos", apellido: "Mendoza", email: "carlos@ejemplo.com", hcp: 9 };
const MIEMBROS = [
  { nombre: "Andrés", apellido: "Paredes", email: "andres@ejemplo.com", hcp: 12 },
  { nombre: "Luis", apellido: "Rojas", email: "luis@ejemplo.com", hcp: 15 },
  { nombre: "Jorge", apellido: "Salas", email: "jorge@ejemplo.com", hcp: 7 },
  { nombre: "Martín", apellido: "Vega", email: "martin@ejemplo.com", hcp: 18 },
  { nombre: "Diego", apellido: "Torres", email: "diego@ejemplo.com", hcp: 10 },
  { nombre: "Pablo", apellido: "Ríos", email: "pablo@ejemplo.com", hcp: 20 },
  { nombre: "Raúl", apellido: "Castro", email: "raul@ejemplo.com", hcp: 14 },
];
const [ANDRES, LUIS, JORGE, MARTIN, DIEGO, PABLO, RAUL] = MIEMBROS;
const TODOS = [ADMIN, ...MIEMBROS];
const nombreDe = (p) => `${p.nombre} ${p.apellido}`;

/* ---------- preparar los datos (en un computador, sin grabar) ---------- */
const nav = async (page, l) => { await page.locator(`button:text-is("${l}")`).first().click(); await page.waitForTimeout(350); };
async function crearCuenta(page, p) {
  await page.click('button:has-text("Crear cuenta")');
  const t = page.locator('input:not([type="email"]):not([type="password"]):not([type="date"]):not([type="number"])');
  await t.first().fill(p.nombre); await t.nth(1).fill(p.apellido);
  await page.fill('input[type="email"]', p.email);
  await page.locator('input[type="number"]').first().fill(String(p.hcp));
  const pw = page.locator('input[type="password"]');
  await pw.nth(0).fill("123456"); await pw.nth(1).fill("123456");
  await page.locator('button:text-is("Crear cuenta")').last().click();
  await page.waitForSelector(`text=Bienvenido, ${p.nombre}`);
}
const salir = async (page) => { await page.click('button:text-is("Salir")'); await page.waitForSelector('button:has-text("Crear cuenta")'); };
async function entrar(page, p) {
  await page.fill('input[type="email"]', p.email);
  await page.locator('input[type="password"]').first().fill("123456");
  await page.locator('button:text-is("Entrar")').last().click();
  await page.waitForSelector("text=Bienvenido,");
}
const como = async (page, p) => { await salir(page); await entrar(page, p); };
async function aLaComunidad(page) {
  await nav(page, "Comunidades");
  await page.locator('button:has-text("Entrar")').first().click();
  await page.waitForSelector("text=Money List");
}
async function aEventos(page) { await aLaComunidad(page); await page.click('button:has-text("Eventos")'); await page.waitForTimeout(300); }
/* El botón «Gestionar» de una fecha en particular (en la lista hay varias). */
const botonGestionar = (page, nombre) => page.locator("div").filter({ hasText: nombre })
  .filter({ has: page.locator('button:has-text("Gestionar")') }).last().locator('button:has-text("Gestionar")').first();
const leerEventos = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("gb_events_v1"))
  .flatMap((k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } }));
const leerJugadores = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("gb_players_v2") || "[]"));

/* Golpes creíbles y distintos para cada jugador y cada hoyo (sin azar: los
   videos salen siempre iguales). */
const PARES = [4, 4, 5, 3, 4, 3, 4, 5, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4];
const golpe = (h, j, sesgo) => PARES[h] + [0, 1, 0, 1, 2, 0, 1, 0, 1][(h * 3 + j * 5 + sesgo) % 9] - ((h + j + sesgo) % 7 === 0 ? 1 : 0);
const botonSiguienteHoyo = (page) => page.locator("button", { hasText: /^Hoyo \d+ →$/ });

/* Llena los 18 hoyos de una tarjeta y vuelve a la lista de grupos. */
async function llenarTarjeta(page, boton, sesgo) {
  await boton.click();
  await page.waitForSelector("text=Hándicaps de hoy");
  const casillas = page.locator('input[inputmode="numeric"]');
  const n = await casillas.count();
  for (let h = 0; h < 18; h++) {
    for (let j = 0; j < n; j++) await casillas.nth(j).fill(String(golpe(h, j, sesgo)));
    if (h < 17) { await botonSiguienteHoyo(page).click(); await page.waitForTimeout(90); }
  }
  await page.waitForTimeout(400);
  await page.locator('button:has-text("← Grupos")').first().click();
  await page.waitForTimeout(350);
}
/* Quien organiza toma la anotación de todos los grupos y los llena. */
async function anotarTodo(page, organizador, sesgo) {
  const anota = page.locator(`select:has(option:text-matches("^${nombreDe(organizador)}"))`);
  const n = await anota.count();
  for (let i = 0; i < n; i++) {
    const ops = await anota.nth(i).locator("option").allTextContents();
    await anota.nth(i).selectOption({ label: ops.find((o) => o.startsWith(nombreDe(organizador))) });
    await page.waitForTimeout(150);
  }
  await nav(page, "Iniciar Ronda");
  await page.locator('button:has-text("Anotar scores →")').first().click();
  await page.waitForTimeout(450);
  const grupos = await page.locator('button:has-text("Llenar scores"), button:has-text("Editar")').count();
  for (let i = 0; i < grupos; i++) await llenarTarjeta(page, page.locator('button:has-text("Llenar scores"), button:has-text("Editar")').nth(i), sesgo + i * 2);
}
/* Cada anotador designado entra con su cuenta y llena la tarjeta de su grupo. */
async function anotarComoAnotadores(page, nombreFecha, sesgo) {
  const ev = (await leerEventos(page)).find((e) => e.name === nombreFecha && !e._deleted && e.status === "jugando");
  const jugadores = await leerJugadores(page);
  for (const [i, g] of ev.groups.entries()) {
    const pj = jugadores.find((p) => p.id === g.scorerId);
    const persona = TODOS.find((t) => t.nombre === pj.name && t.apellido === pj.last);
    await como(page, persona);
    await nav(page, "Iniciar Ronda");
    await page.locator('button:has-text("Anotar scores →")').first().click();
    await page.waitForTimeout(450);
    await llenarTarjeta(page, page.locator('button:has-text("Llenar scores")').first(), sesgo + i * 2);
  }
}
async function crearFecha(page, nombre, fecha) {
  await page.click('button:has-text("+ Crear evento")');
  await page.fill('input[placeholder*="Fecha 5"]', nombre);
  if (fecha) await page.locator('input[type="date"]').first().fill(fecha);
  await page.click('button:has-text("Crear evento")');
  await page.waitForSelector("text=Inscripción abierta");
}
async function inscribir(page, personas) {
  for (const p of personas) {
    await page.locator(`button:text-is("${nombreDe(p)}")`).first().click();
    await page.waitForTimeout(120);
  }
}
/* Una fecha jugada de punta a punta por el admin: inscribe a todos, arma al
   azar, anota y consolida. */
async function fechaJugada(page, nombre, fecha, sesgo) {
  await aEventos(page);
  await crearFecha(page, nombre, fecha);
  await page.click('button:has-text("Inscribirme")');
  await page.waitForTimeout(150);
  await inscribir(page, MIEMBROS);
  await page.click('button:has-text("Cerrar inscripción y armar al azar")');
  await page.waitForSelector("text=Armando grupos");
  await page.click('button:has-text("Confirmar grupos →")');
  await page.waitForSelector("text=En juego");
  await anotarTodo(page, ADMIN, sesgo);
  await page.locator('button:has-text("Consolidar resultados")').first().click();
  await page.waitForTimeout(600);
  const conf = page.locator('button:has-text("Confirmar y consolidar")');
  if (await conf.count()) {
    const sortear = page.locator('button:has-text("Sortear quién no cuenta")');
    if (await sortear.count()) { await sortear.click(); await page.waitForTimeout(300); }
    await conf.first().click();
  }
  await page.waitForSelector("text=Evento consolidado");
  console.log(`  ${nombre} jugada y consolidada`);
}
const guardar = async (ctx, nombre) => writeFileSync(path.join(ESTADOS, nombre + ".json"), JSON.stringify(await ctx.storageState()));
const estado = (nombre) => JSON.parse(readFileSync(path.join(ESTADOS, nombre + ".json"), "utf8"));

async function preparar(browser) {
  console.log("Preparando los datos de ejemplo…");
  const ctx = await nuevoContexto(browser, { celular: false });
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => console.log("  error JS:", e.message));
  await page.goto(BASE, { waitUntil: "networkidle" });
  // El admin crea la comunidad; los demás crean su cuenta y postulan.
  await crearCuenta(page, ADMIN);
  await nav(page, "Comunidades");
  await page.click('button:has-text("+ Nueva comunidad")');
  await page.locator("input").first().fill(COMUNIDAD);
  await page.click('button:has-text("Crear comunidad")');
  await page.waitForTimeout(300);
  for (const m of MIEMBROS) {
    await salir(page);
    await crearCuenta(page, m);
    await nav(page, "Comunidades");
    await page.locator('button:has-text("Postular")').first().click();
    await page.waitForTimeout(200);
  }
  await como(page, ADMIN);
  await aLaComunidad(page);
  for (let i = 0; i < MIEMBROS.length; i++) {
    const ac = page.locator('button:has-text("Aceptar")');
    if (!(await ac.count())) break;
    await ac.first().click(); await page.waitForTimeout(250);
  }
  // Los miembros pueden crear eventos (viene así; hace falta para el video 5).
  await page.locator('button:has-text("⚙️ Reglas")').first().click();
  await page.locator("input[data-miembros-organizan]").check();
  await page.click('button:has-text("Guardar reglas")');
  await page.waitForTimeout(300);
  console.log("  comunidad lista: 8 miembros");
  // Video 1: la comunidad ya existe y quien mira todavía no tiene cuenta.
  await salir(page);
  await guardar(ctx, "v1");
  await entrar(page, ADMIN);
  // Dos fechas ya jugadas: hay resultados, Money List y perfil con datos.
  await fechaJugada(page, "Fecha 1", "2026-12-12", 0);
  await fechaJugada(page, "Fecha 2", "2026-12-19", 3);
  await como(page, ANDRES);
  await guardar(ctx, "v4");          // Andrés mira resultados
  await como(page, JORGE);
  await guardar(ctx, "v5a");         // Jorge organiza una fecha
  // Video 2: una fecha nueva con la inscripción abierta; Andrés todavía no se anotó.
  await como(page, ADMIN);
  await aEventos(page);
  await crearFecha(page, "Sábado 26", "2026-12-26");
  await page.click('button:has-text("Inscribirme")');
  await page.waitForTimeout(150);
  await inscribir(page, [JORGE, MARTIN, PABLO]);
  await como(page, ANDRES);
  await guardar(ctx, "v2");
  // Video 3: la misma fecha ya en juego; Luis anota su grupo.
  await como(page, ADMIN);
  await aEventos(page);
  await page.locator('button:has-text("Inscribirme / Gestionar")').first().click();
  await page.waitForSelector("text=Inscripción abierta");
  await inscribir(page, [ANDRES, LUIS, DIEGO, RAUL]);
  await page.click('button:has-text("Cerrar inscripción y armar al azar")');
  await page.waitForSelector("text=Armando grupos");
  const ev = (await leerEventos(page)).find((e) => e.name === "Sábado 26" && !e._deleted);
  const idLuis = (await leerJugadores(page)).find((p) => p.name === "Luis").id;
  const gi = ev.groups.findIndex((g) => g.playerIds.includes(idLuis));
  await page.locator('select:has(option:text-is("Elegir…"))').nth(gi).selectOption({ label: "Luis Rojas" });
  await page.waitForTimeout(250);
  await page.click('button:has-text("Confirmar grupos →")');
  await page.waitForSelector("text=En juego");
  await como(page, LUIS);
  await guardar(ctx, "v3");
  await ctx.close();
  console.log("Datos listos.");
}

/* ---------- los videos (en un celular, grabando) ---------- */
const navCel = (page, l) => page.locator(`button:has(span:text-is("${l}"))`).first();

async function enCelular(browser, nombreEstado, trabajo, fn) {
  const ctx = await nuevoContexto(browser, { estado: estado(nombreEstado) });
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => console.log("  error JS:", e.message));
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const g = await grabar(page, trabajo);
  await fn(page, g);
  await g.detener();
  const final = await ctx.storageState();
  await ctx.close();
  return { g, final };
}

const VIDEOS = {
  1: { archivo: "1-crea-tu-cuenta.mp4", titulo: "1 · Crea tu cuenta y únete", async grabar(browser, dir) {
    const { g } = await enCelular(browser, "v1", dir, async (page, g) => {
      await portada(page, "Crea tu cuenta y únete a tu comunidad", "GolfBuddy · tutorial 1 de 5");
      g.paso("Entra a GolfBuddy con el enlace que te pasaron y toca «Crear cuenta»");
      await pausa(page, 1200);
      await tocar(page, page.locator('button:has-text("Crear cuenta")').first());
      g.paso("Escribe tu nombre y tu apellido");
      const t = page.locator('input:not([type="email"]):not([type="password"]):not([type="date"]):not([type="number"])');
      await escribir(page, t.first(), "Tomás");
      await escribir(page, t.nth(1), "Herrera");
      g.paso("Tu correo y tu hándicap (si eres +2, escríbelo como −2)");
      await escribir(page, page.locator('input[type="email"]'), "tomas@ejemplo.com");
      await escribir(page, page.locator('input[type="number"]').first(), "16", { despues: 900 });
      g.paso("Elige una contraseña y repítela");
      const pw = page.locator('input[type="password"]');
      await escribir(page, pw.nth(0), "123456", { despues: 200 });
      await escribir(page, pw.nth(1), "123456");
      g.paso("Toca «Crear cuenta» y listo: ya estás dentro");
      await tocar(page, page.locator('button:text-is("Crear cuenta")').last(), { despues: 2200 });
      const ver = page.locator('button:has-text("Ver cómo instalarla")');
      if (await ver.count()) {
        g.paso("Instálala en tu celular: queda con su ícono, como cualquier app");
        await pausa(page, 1500);
        await tocar(page, ver.first(), { despues: 900 });
        await mostrar(page, page.locator('li:has-text("Agregar a inicio")'));
        g.paso("En iPhone: Compartir y luego «Agregar a inicio». En Android: «Instalar»");
        await pausa(page, 4800);
      }
      g.paso("Ahora únete a tu comunidad: toca «Comunidades»");
      await pausa(page, 600);
      await tocar(page, navCel(page, "Comunidades"), { despues: 1400 });
      g.paso("Busca la tuya y toca «Postular»");
      await tocar(page, page.locator('button:has-text("Postular")').first(), { despues: 1800 });
      g.paso("Un administrador acepta tu postulación y ya puedes jugar");
      await pausa(page, 3800);
    });
    return [g];
  } },

  2: { archivo: "2-inscribete.mp4", titulo: "2 · Inscríbete en una fecha", async grabar(browser, dir) {
    const { g } = await enCelular(browser, "v2", dir, async (page, g) => {
      await portada(page, "Inscríbete en una fecha", "GolfBuddy · tutorial 2 de 5");
      g.paso("Cuando hay una fecha nueva, te avisa en el inicio");
      await senalar(page, page.locator("text=Nuevo evento: Sábado 26").first(), 2800);
      g.paso("Toca «Inscribirme» en el aviso para abrir la fecha");
      await tocar(page, page.locator('button:has-text("Inscribirme →")').first(), { despues: 1700 });
      g.paso("Aquí ves quiénes van. Toca «Inscribirme»");
      await pausa(page, 1200);
      await tocar(page, page.locator('button:text-is("Inscribirme")').first(), { despues: 1300 });
      g.paso("Listo: ya estás en la lista de inscritos");
      await mostrar(page, page.locator('button[title="Retirar a Andrés Paredes"]'));
      await pausa(page, 3000);
      g.paso("Si al final no puedes ir, toca «Salir del evento»");
      await senalar(page, page.locator('button:has-text("Salir del evento")').first(), 3200);
      g.paso("Con «Avisar por WhatsApp» le avisas al grupo de la fecha");
      await senalar(page, page.locator('button:has-text("Avisar por WhatsApp")').first(), 3200);
      g.paso("Quien organiza cierra la inscripción y arma los grupos. Tu grupo aparece en «Ronda»");
      await pausa(page, 4500);
    });
    return [g];
  } },

  3: { archivo: "3-anota-los-scores.mp4", titulo: "3 · Anota los scores de tu grupo", async grabar(browser, dir) {
    const { g } = await enCelular(browser, "v3", dir, async (page, g) => {
      await portada(page, "Anota los scores de tu grupo", "GolfBuddy · tutorial 3 de 5");
      g.paso("El día de la fecha, toca «Ronda»");
      await pausa(page, 900);
      await tocar(page, navCel(page, "Ronda"), { despues: 1300 });
      g.paso("Si te toca anotar, aparece «Anotar scores». Tócalo");
      await tocar(page, page.locator('button:has-text("Anotar scores")').first(), { despues: 1400 });
      g.paso("Busca tu grupo y toca «Llenar scores»");
      await tocar(page, page.locator('button:has-text("Llenar scores")').first(), { despues: 1500 });
      g.paso("Arriba están los hándicaps del día y los golpes que recibe cada uno");
      await pausa(page, 3200);
      g.paso("Hoyo por hoyo: toca la casilla de cada jugador y escribe sus golpes");
      const casillas = page.locator('input[inputmode="numeric"]');
      const n = await casillas.count();
      // El último jugador se anota con + (su casilla queda vacía hasta entonces).
      const hoyo1 = [4, 5, 4, 6, 5];
      for (let j = 0; j < n - 1; j++) {
        await tocar(page, casillas.nth(j), { antes: 260, despues: 160 });
        await casillas.nth(j).pressSequentially(String(hoyo1[j]), { delay: 80 });
        await pausa(page, 380);
      }
      await pausa(page, 700);
      g.paso("O usa los botones + y −: el primer toque pone el par");
      await tocar(page, page.locator('button[aria-label="más"]').nth(n - 1), { despues: 1100 });
      await tocar(page, page.locator('button[aria-label="más"]').nth(n - 1), { despues: 1500 });
      g.paso("Pasa al hoyo siguiente con el botón de abajo");
      await tocar(page, botonSiguienteHoyo(page).first(), { despues: 1200 });
      const hoyo2 = [4, 4, 5, 4, 5];
      for (let j = 0; j < n; j++) {
        await tocar(page, casillas.nth(j), { antes: 200, despues: 120 });
        await casillas.nth(j).pressSequentially(String(hoyo2[j]), { delay: 80 });
        await pausa(page, 260);
      }
      g.paso("Todo se guarda solo: puedes salir y volver cuando quieras");
      await pausa(page, 3200);
      g.paso("En «Tarjeta completa» ves los 18 hoyos de todo el grupo");
      await arriba(page);
      await tocar(page, page.locator('button:text-is("Tarjeta completa")').first(), { despues: 1200 });
      await deslizar(page, 330, 1200);
      await pausa(page, 2200);
      g.paso("Solo tú escribes en tu grupo; los demás lo ven en vivo desde su celular");
      await pausa(page, 4000);
    });
    return [g];
  } },

  4: { archivo: "4-resultados.mp4", titulo: "4 · Resultados, Money List y tu perfil", async grabar(browser, dir) {
    const { g } = await enCelular(browser, "v4", dir, async (page, g) => {
      await portada(page, "Resultados, Money List y tu perfil", "GolfBuddy · tutorial 4 de 5");
      g.paso("Toca «Comunidades» y entra a la tuya");
      await pausa(page, 700);
      await tocar(page, navCel(page, "Comunidades"), { despues: 1100 });
      await tocar(page, page.locator('button:has-text("Entrar")').first(), { despues: 1500 });
      g.paso("«Money List»: lo que ganó o perdió cada uno en la temporada");
      await tocar(page, page.locator('button:has-text("Money List")').first(), { despues: 1300 });
      await deslizar(page, 430, 1400);
      await pausa(page, 3000);
      g.paso("«Resultados»: cada fecha jugada. Toca una para ver el detalle");
      await arriba(page);
      await tocar(page, page.locator('button:has-text("Resultados")').first(), { despues: 1300 });
      await tocar(page, page.locator("text=Ver resultados ▼").first(), { despues: 1300 });
      g.paso("Ahí está cada concurso y lo que cobra o paga cada jugador");
      await deslizar(page, 520, 1400);
      await pausa(page, 1800);
      await deslizar(page, 620, 1400);
      await pausa(page, 2200);
      g.paso("En «Yo» está tu plata de la temporada y tu juego");
      await tocar(page, navCel(page, "Yo"), { despues: 1800 });
      await deslizar(page, 560, 1400);
      await pausa(page, 2400);
      await deslizar(page, 640, 1400);
      await pausa(page, 2600);
    });
    return [g];
  } },

  5: { archivo: "5-organiza-una-fecha.mp4", titulo: "5 · Organiza una fecha", async grabar(browser, dir) {
    const a = await enCelular(browser, "v5a", path.join(dir, "a"), async (page, g) => {
      await portada(page, "Organiza una fecha", "GolfBuddy · tutorial 5 de 5");
      g.paso("Si tu comunidad lo permite, cualquier miembro puede organizar una fecha");
      await pausa(page, 1000);
      await tocar(page, navCel(page, "Comunidades"), { despues: 900 });
      await tocar(page, page.locator('button:has-text("Entrar")').first(), { despues: 1200 });
      g.paso("En «Eventos», toca «+ Crear evento»");
      await tocar(page, page.locator('button:has-text("Eventos")').first(), { despues: 1000 });
      await tocar(page, page.locator('button:has-text("+ Crear evento")').first(), { despues: 1000 });
      g.paso("Ponle nombre, elige la cancha y el día, y toca «Crear evento»");
      await escribir(page, page.locator('input[placeholder*="Fecha 5"]'), "Sábado 26");
      await page.locator('input[type="date"]').first().fill("2026-12-26");
      await pausa(page, 1100);
      await tocar(page, page.locator('button:text-is("Crear evento")').last(), { despues: 1500 });
      g.paso("Inscríbete tú y, si hace falta, inscribe a los demás");
      await tocar(page, page.locator('button:text-is("Inscribirme")').first(), { despues: 700 });
      for (const m of [ADMIN, ANDRES, LUIS, MARTIN, DIEGO, PABLO, RAUL]) {
        await tocar(page, page.locator(`button:text-is("${nombreDe(m)}")`).first(), { antes: 220, despues: 280 });
      }
      g.paso("También puedes agregar invitados que no son de la comunidad");
      for (const inv of ["Felipe", "Óscar"]) {
        await escribir(page, page.locator('input[placeholder="Nombre del invitado"]').first(), inv, { despues: 250 });
        await tocar(page, page.locator('button:has-text("+ Agregar")').first(), { antes: 250, despues: 500 });
      }
      g.paso("Con 10 inscritos: 1 grupo de 4 y 2 de 3. Se sale de a 4 y, si no se llena, de a 3");
      await mostrar(page, page.locator("text=10 inscritos →").first());
      await pausa(page, 4200);
      g.paso("Toca «Cerrar inscripción y armar al azar»");
      await tocar(page, page.locator('button:has-text("Cerrar inscripción y armar al azar")'), { despues: 1200 });
      await arriba(page);
      g.paso("Los grupos salen sorteados, con su hándicap y su anotador");
      await deslizar(page, 420, 1300);
      await pausa(page, 1700);
      await deslizar(page, 560, 1300);
      await pausa(page, 1900);
      g.paso("Puedes cambiar a mano lo que quieras: jugadores, salida o anotador");
      await deslizar(page, 620, 1300);
      await pausa(page, 2400);
      g.paso("Cuando esté todo bien, toca «Confirmar grupos»");
      await tocar(page, page.locator('button:has-text("Confirmar grupos")'), { despues: 2000 });
    });
    // Fuera de cámara: cada anotador llena la tarjeta de su grupo.
    {
      const ctx = await nuevoContexto(browser, { celular: false, estado: a.final });
      const page = await ctx.newPage();
      page.on("dialog", (d) => d.accept());
      await page.goto(BASE, { waitUntil: "networkidle" });
      await anotarComoAnotadores(page, "Sábado 26", 5);
      await como(page, JORGE);
      await guardar(ctx, "v5b");
      await ctx.close();
    }
    const b = await enCelular(browser, "v5b", path.join(dir, "b"), async (page, g) => {
      g.paso("Cuando todos los grupos terminan de anotar, entra a la fecha");
      await pausa(page, 900);
      await tocar(page, navCel(page, "Comunidades"), { despues: 900 });
      await tocar(page, page.locator('button:has-text("Entrar")').first(), { despues: 1000 });
      await tocar(page, page.locator('button:has-text("Eventos")').first(), { despues: 900 });
      await tocar(page, botonGestionar(page, "Sábado 26"), { despues: 1300 });
      g.paso("Toca «Consolidar resultados»");
      await tocar(page, page.locator('button:has-text("Consolidar resultados")').first(), { despues: 1300 });
      g.paso("Más grupos de 3 que de 4: en Grupos vs. Grupos, del grupo de 4 sale uno por sorteo");
      await mostrar(page, page.locator('button:has-text("Sortear quién no cuenta")'));
      await pausa(page, 4600);
      g.paso("Toca «Sortear quién no cuenta». El que sale sigue jugando y cobrando todo lo demás");
      await tocar(page, page.locator('button:has-text("Sortear quién no cuenta")'), { despues: 3000 });
      g.paso("El sorteo queda guardado y no se repite. Toca «Confirmar y consolidar»");
      await pausa(page, 1200);
      await tocar(page, page.locator('button:has-text("Confirmar y consolidar")'), { despues: 1800 });
      g.paso("Listo: los resultados quedan en la comunidad y en la Money List");
      await arriba(page);
      await pausa(page, 1500);
      await deslizar(page, 600, 1400);
      await pausa(page, 2800);
    });
    return [a.g, b.g];
  } },
};

/* ---------- principal ---------- */
const pedido = process.argv[2] || "todo";
const browser = await abrirNavegador();
if (pedido === "todo" || pedido === "preparar") await preparar(browser);
const cuales = pedido === "todo" ? Object.keys(VIDEOS) : pedido === "preparar" ? [] : pedido.split(",");
for (const k of cuales) {
  const v = VIDEOS[k];
  const dir = path.join(TRABAJO, "v" + k);
  console.log(`Grabando ${v.archivo}…`);
  const partes = await v.grabar(browser, dir);
  const salida = path.join(SALIDA, v.archivo);
  if (partes.length === 1) {
    armarVideo(partes[0], { titulo: v.titulo, salida, recorteInicio: 0.3 });
  } else {
    const piezas = partes.map((p, i) => {
      const s = path.join(dir, `parte${i}.mp4`);
      armarVideo(p, { titulo: v.titulo, salida: s, recorteInicio: 0.3 });
      return s;
    });
    writeFileSync(path.join(dir, "partes.txt"), piezas.map((s) => `file '${s}'`).join("\n") + "\n");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", path.join(dir, "partes.txt"), "-c", "copy", "-movflags", "+faststart", salida]);
  }
  portadaJpg(salida, salida.replace(/\.mp4$/, ".jpg"));
  // La sección «Cómo se usa» muestra cuánto dura cada video (VIDEOS_AYUDA, en App.jsx).
  console.log(`  ${v.archivo}: ${Math.round(duracionDe(salida))} s`);
  // Los cuadros sueltos pesan mucho: se borran apenas está el MP4.
  if (!process.env.GUARDAR_CUADROS) for (const p of partes) limpiar(path.dirname(p.cuadros[0].archivo));
}
await browser.close();
