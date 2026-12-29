// Postulantes y bloqueados, con varios celulares a la vez: lo que decide un administrador
// (rechazar, desbloquear, bloquear, sacar) se queda como lo dejó, aunque otro celular tenga
// la lista vieja, y quien fue rechazado puede volver a postular.
//
// La nube es de mentira (nube-de-mentira.mjs) y, como la de verdad, solo le acepta esos
// cambios a un administrador. No hay forma de tocar la base real. No usa el servidor de
// vista previa ni BASE_URL.
import { chromium } from "playwright";
import { abrirApp, celular, espera, nubeDeMentira } from "./nube-de-mentira.mjs";

const shots = process.env.SHOTS_DIR || ".";
let fallos = 0;
const errores = [];
// Las partes corren a la vez, cada una con su nube; al final se lee en orden.
const parte = async (titulo, hacer) => {
  const lineas = [`\n=== ${titulo} ===`];
  const T = (n, ok, d = "") => { if (!ok) fallos++; lineas.push(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
  try { await hacer(T); } catch (e) { T("se detuvo", false, e.message.split("\n").slice(0, 3).join(" ") + "\n" + (e.stack || "").split("\n").filter((l) => /smoke-postulantes/.test(l)).slice(0, 3).join("\n")); }
  return lineas.join("\n");
};

/* ---- la gente: Ana y Beto administran, Carla es miembro; Elsa y Fito postularon, y Gino está bloqueado ---- */
const GENTE = { ana: ["u1", "Ana Ríos"], beto: ["u2", "Beto Salas"], carla: ["u3", "Carla Vera"], elsa: ["u5", "Elsa Paz"], fito: ["u6", "Fito Lira"], gino: ["u7", "Gino Mora"] };
const nombreDe = (id) => Object.values(GENTE).find(([x]) => x === id)[1];
const comunidad = (id, name, mas = {}) => ({ id, name, gameMode: "Machetero", rulePct: 75, tokenValue: 5, currency: "S/.", bet: { front: 2, back: 2, match: 3, bye: 1 },
  medal: { tokens: 0, rulePct: 100 }, regla8: false, armado: "4y3", admin: "u1", admins: ["u2"], members: ["u1", "u2", "u3"], applicants: ["u5", "u6"], blocked: ["u7"], _rev: 4, ...mas });
const nubes = [];
function unaNube(mas) {
  const nube = nubeDeMentira();
  nube.pon("gb_players_v2", Object.values(GENTE).map(([id, n], i) => ({ id, name: n.split(" ")[0], last: n.split(" ")[1], last2: "", hcp: 6 + i * 3, cuenta: true, communities: [], _rev: 1 })));
  nube.pon("gb_comm_v2", [comunidad("c1", "Los Birdies", mas), comunidad("c2", "Los Eagles")]);
  const hay = () => nube.lee("gb_comm_v2")[0];
  nubes.push(nube);
  return { nube, hay, abrir: (quien, opciones) => abrir(nube, quien, opciones), quedan: () => `postulantes: ${hay().applicants.map(nombreDe).join(", ") || "nadie"} · bloqueados: ${hay().blocked.map(nombreDe).join(", ") || "nadie"}` };
}
const hasta = async (que, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await que()) return true; await espera(60); } return false; };
const igual = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/* ---- cada celular ---- */
const [browser, web] = [await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }), await abrirApp()];
const CADA = 250;               // las comunidades se piden una de cada cuatro vueltas: cada segundo
const RATO = 3500;              // todos los celulares se ponen al día (y vuelven a guardar) varias veces
const DORMIDO = { cada: 3600000 }; // abierto desde antes, sin ponerse al día
async function abrir(nube, quien, opciones) {
  const [id] = GENTE[quien], page = await celular(browser, nube, web.url, id, { cada: CADA, ...opciones });
  page.on("pageerror", (e) => errores.push(`${quien}: ${e.message}`)); page.on("dialog", (d) => d.accept());
  await page.goto(web.url); await page.waitForSelector('button:text-is("Salir")');
  await page.locator('button:has(span:text-is("Comunidades"))').last().click(); await espera(150);
  const c = { page, id };
  const tarjeta = () => page.locator("div[style*='border-radius: 18px']", { hasText: "Los Birdies" }).last();
  c.entrar = async () => { await tarjeta().locator('button:text-is("Entrar")').click(); await page.click('button:has-text("Jugadores (")'); await espera(150); };
  // Lo que ve quien mira la lista de comunidades: Postular, Postulación enviada, Bloqueado o Entrar.
  c.meDice = async () => ((await tarjeta().innerText()).match(/Postulación enviada|Bloqueado|Postular|Entrar/) || ["?"])[0];
  c.postular = async () => { await tarjeta().locator('button:text-is("Postular")').click(); await espera(100); };
  // Lo que ve un administrador. Los nombres del recuadro que empieza con ese título.
  c.lista = (titulo) => page.evaluate((t) => {
    const cab = [...document.querySelectorAll("div")].find((d) => !d.children.length && d.textContent.includes(t + " ("));
    return cab ? [...cab.nextElementSibling.children].map((f) => f.firstElementChild.textContent) : [];
  }, titulo);
  c.postulantes = () => c.lista("Postulantes"); c.bloqueados = () => c.lista("Bloqueados");
  c.miembros = () => page.evaluate((ns) => ns.filter((n) => [...document.querySelectorAll("div")].some((d) => !d.children.length && d.textContent === n && !d.closest("div[style*='justify-content: space-between']"))), Object.values(GENTE).map((g) => g[1]));
  c.toca = async (nombre, boton) => { await page.locator("div", { has: page.locator(`text="${nombre}"`) }).filter({ has: page.locator(`button:text-is("${boton}")`) }).last().locator(`button:text-is("${boton}")`).click(); await espera(100); };
  return c;
}
const nombres = (...q) => q.map((x) => GENTE[x][1]);

/* ---- 1 ---- */
const rechazar = () => parte("1. RECHAZAR UNA POSTULACIÓN", async (T) => {
  const { hay, abrir, quedan } = unaNube(), [ana, beto, elsa] = await Promise.all([abrir("ana"), abrir("beto"), abrir("elsa")]);
  await Promise.all([ana.entrar(), beto.entrar()]);
  T("Los dos administradores ven las dos postulaciones", igual(await ana.postulantes(), nombres("elsa", "fito")) && igual(await beto.postulantes(), nombres("elsa", "fito")) && await elsa.meDice() === "Postulación enviada");
  await ana.toca("Elsa Paz", "Rechazar");
  T("Ana la rechaza y se va de su lista", igual(await ana.postulantes(), nombres("fito")), (await ana.postulantes()).join(", "));
  await espera(RATO);
  T("No vuelve: ni en el celular de Ana, ni en el de Beto (que la tenía de antes), ni en la nube", igual(await ana.postulantes(), nombres("fito")) && igual(await beto.postulantes(), nombres("fito")) && igual(hay().applicants, ["u6"]), quedan());
  T("A Elsa le vuelve a salir «Postular»", await elsa.meDice() === "Postular", await elsa.meDice());
  await elsa.postular();
  T("Si vuelve a postular, a los dos les vuelve a llegar", await hasta(async () => (await ana.postulantes()).includes("Elsa Paz") && (await beto.postulantes()).includes("Elsa Paz")));
  await espera(RATO);
  T("y ahí sigue: el rechazo de antes no la saca", (await ana.postulantes()).includes("Elsa Paz") && (await beto.postulantes()).includes("Elsa Paz") && await elsa.meDice() === "Postulación enviada");
  await beto.toca("Elsa Paz", "Rechazar");
  T("Beto también la puede rechazar, y tampoco vuelve", await hasta(async () => await elsa.meDice() === "Postular") && await espera(RATO).then(() => igual(hay().applicants, ["u6"])) && !(await ana.postulantes()).includes("Elsa Paz"));
  await elsa.postular(); await hasta(async () => (await ana.postulantes()).includes("Elsa Paz"));
  await ana.toca("Elsa Paz", "Aceptar");
  T("Si al final la aceptan, entra y se queda", await hasta(async () => await elsa.meDice() === "Entrar") && await espera(RATO).then(() => hay().members.includes("u5")) && (await beto.miembros()).includes("Elsa Paz") && await elsa.meDice() === "Entrar");
  T("y Fito, que no tuvo nada que ver, sigue esperando", igual(await beto.postulantes(), nombres("fito")) && igual(hay().applicants, ["u6"]));
  await ana.page.screenshot({ path: `${shots}/postulantes-1.png`, fullPage: true });
});

/* ---- 2 ---- */
const desbloquear = () => parte("2. DESBLOQUEAR Y BLOQUEAR", async (T) => {
  const { hay, abrir, quedan } = unaNube(), [ana, beto, gino] = await Promise.all([abrir("ana"), abrir("beto"), abrir("gino")]);
  await Promise.all([ana.entrar(), beto.entrar()]);
  T("Gino está bloqueado y no puede postular", igual(await ana.bloqueados(), nombres("gino")) && await gino.meDice() === "Bloqueado");
  await ana.toca("Gino Mora", "Desbloquear"); await espera(RATO);
  T("Ana lo desbloquea y así se queda, en su celular, en el de Beto y en la nube", !(await ana.bloqueados()).length && !(await beto.bloqueados()).length && !hay().blocked.length, quedan());
  T("A Gino le sale «Postular»", await gino.meDice() === "Postular", await gino.meDice());
  await gino.postular(); await hasta(async () => (await beto.postulantes()).includes("Gino Mora"));
  await beto.toca("Gino Mora", "Aceptar");
  T("Postula, Beto lo acepta y entra", await hasta(async () => await gino.meDice() === "Entrar") && await espera(RATO).then(() => hay().members.includes("u7")));
  await ana.toca("Gino Mora", "Bloquear");
  T("Si lo vuelven a bloquear, sale de la comunidad y queda bloqueado", await hasta(async () => await gino.meDice() === "Bloqueado") && await espera(RATO).then(() => igual(hay().blocked, ["u7"])) && !hay().members.includes("u7") && !hay().applicants.includes("u7"));
  await beto.toca("Gino Mora", "Desbloquear"); await espera(RATO);
  T("y desbloquearlo otra vez también se queda, sin que vuelva su postulación vieja", !hay().blocked.length && !hay().applicants.includes("u7") && !(await ana.bloqueados()).length && await gino.meDice() === "Postular", await gino.meDice());
});

/* ---- 3 ---- */
const dormido = () => parte("3. OTRO ADMINISTRADOR QUE NO SE ENTERÓ", async (T) => {
  const { hay, abrir, quedan } = unaNube(), [ana, beto] = await Promise.all([abrir("ana"), abrir("beto", DORMIDO)]);
  await Promise.all([ana.entrar(), beto.entrar()]);
  await ana.toca("Elsa Paz", "Rechazar"); await ana.toca("Gino Mora", "Desbloquear");
  await hasta(() => !hay().applicants.includes("u5") && !hay().blocked.length); await espera(1200);
  T("El celular de Beto sigue con la lista vieja", igual(await beto.postulantes(), nombres("elsa", "fito")) && igual(await beto.bloqueados(), nombres("gino")));
  await beto.toca("Fito Lira", "Aceptar");      // lo que guarda Beto lleva su lista vieja
  T("Beto acepta a Fito: entra", await hasta(() => hay().members.includes("u6"))); await espera(RATO);
  T("y se queda, sin revivir la postulación de Elsa ni el bloqueo de Gino", hay().members.includes("u6") && !hay().applicants.length && !hay().blocked.length && (await ana.miembros()).includes("Fito Lira") && !(await ana.postulantes()).length && !(await ana.bloqueados()).length, quedan());
});

/* ---- 4 ---- */
const sacar = () => parte("4. SACAR A UN MIEMBRO", async (T) => {
  const { hay, abrir, quedan } = unaNube(), [ana, beto, elsa] = await Promise.all([abrir("ana"), abrir("beto", DORMIDO), abrir("elsa")]);
  await Promise.all([ana.entrar(), beto.entrar()]);
  await ana.toca("Elsa Paz", "Aceptar"); await hasta(async () => await elsa.meDice() === "Entrar");
  await ana.toca("Elsa Paz", "Sacar"); await hasta(() => !hay().members.includes("u5"));
  await beto.toca("Fito Lira", "Rechazar");     // Beto tiene a Elsa como postulante, de antes
  await espera(RATO);
  T("Entró y la sacaron: no reaparece como postulante por la lista vieja de otro celular", !hay().members.includes("u5") && !hay().applicants.length && !(await ana.postulantes()).length, quedan());
  T("y si quiere, puede volver a postular", await elsa.meDice() === "Postular", await elsa.meDice());
});

/* ---- 5 ---- */
const deSiempre = () => parte("5. LO DE SIEMPRE: NINGUNA POSTULACIÓN SE PIERDE", async (T) => {
  const { hay, abrir, quedan } = unaNube({ applicants: [], blocked: [] }), [ana, beto, elsa, gino] = await Promise.all([abrir("ana"), abrir("beto", DORMIDO), abrir("elsa"), abrir("gino")]);
  await Promise.all([ana.entrar(), beto.entrar()]);
  const reglas = async (c, v) => { await c.page.locator('button:has-text("⚙️ Reglas")').first().click(); await c.page.locator('input[type="number"]').first().fill(v); await c.page.click('button:has-text("Guardar reglas")'); };
  // Postulan mientras los dos administradores guardan reglas.
  await Promise.all([elsa.postular(), gino.postular(), reglas(ana, "80"), reglas(beto, "85")]); await espera(RATO);
  T("Postulan dos a la vez, mientras los administradores guardan reglas: quedan los dos", igual(hay().applicants, ["u5", "u7"]) && igual(await ana.postulantes(), nombres("elsa", "gino")), quedan());
  await ana.toca("Elsa Paz", "Rechazar"); await espera(RATO);
  T("Rechazar a una no toca al otro", igual(hay().applicants, ["u7"]) && await gino.meDice() === "Postulación enviada" && await elsa.meDice() === "Postular", quedan());
});

/* ---- 6 ---- */
const sinSenal = () => parte("6. SI LA NUBE SE QUEDÓ SIN LA DECISIÓN", async (T) => {
  const { nube, hay, abrir, quedan } = unaNube(), corte = { hay: false };
  const [ana, carla] = await Promise.all([abrir("ana", { senal: () => (corte.hay ? "corta" : 0), reintentaPronto: true }), abrir("carla")]);
  await ana.entrar();
  const vieja = nube.lee("gb_comm_v2");
  await ana.toca("Elsa Paz", "Rechazar"); await ana.toca("Fito Lira", "Aceptar"); await hasta(() => hay().members.includes("u6")); await espera(1500);
  nube.pon("gb_comm_v2", vieja);                // otro celular, con la versión anterior, guarda su lista encima
  T("Si otro guarda encima su lista vieja, el celular de Ana lo repone solo", await hasta(() => hay().members.includes("u6") && !hay().applicants.length), quedan());
  corte.hay = true;                             // en la cancha, sin señal
  await ana.toca("Gino Mora", "Desbloquear");
  T("Sin señal, avisa que no se pudo guardar", await hasta(async () => /No se pudo guardar en la nube/.test(await ana.page.locator("body").innerText()), 15000) && igual(hay().blocked, ["u7"]));
  corte.hay = false;
  T("y al volver la señal se guarda solo, y el aviso se va", await hasta(() => !hay().blocked.length) && await hasta(async () => !/No se pudo guardar/.test(await ana.page.locator("body").innerText())), quedan());
  const n = nube.cuenta.escrituras; nube.pon("gb_comm_v2", nube.lee("gb_comm_v2").map((c) => ({ ...c, decididoAt: undefined })));
  await carla.page.waitForTimeout(100); await espera(RATO);
  T("Carla, que no administra, no se pone a insistir", nube.cuenta.escrituras - n < 8, `${nube.cuenta.escrituras - n} guardados`);
});

const partes = await Promise.all([rechazar(), desbloquear(), dormido(), sacar(), deSiempre(), sinSenal()]);
// Con todo decidido y los celulares todavía abiertos: si dos se contestaran sin parar, se vería aquí.
partes.push(await parte("7. AL FINAL, NADIE SE QUEDA GUARDANDO", async (T) => {
  const cuantos = () => nubes.reduce((n, x) => n + x.cuenta.escrituras, 0);
  await espera(1500); const antes = cuantos(); await espera(3000);
  T("Con todos los celulares abiertos y poniéndose al día, no se guarda nada más", cuantos() === antes, `${cuantos() - antes} guardados en 3 s (${antes} en toda la prueba)`);
}));
console.log(partes.join("\n"));
await browser.close(); web.cerrar();
if (errores.length) { fallos++; console.log("\n✗ FALLA  errores en pantalla: " + errores.slice(0, 4).join(" / ")); }
console.log(`\nRESULTADO: ${fallos === 0 ? "todo correcto" : fallos + " fallo(s)"}`);
process.exit(fallos ? 1 : 0);
