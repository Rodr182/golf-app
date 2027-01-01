// Entrar y crear la cuenta, en un celular. Quien todavía no tiene cuenta (y no lo sabe) llega a
// crearla en vez de dar vueltas entre «incorrectos» y un correo que nunca va a llegar; quien ya
// tiene, no crea otra; y cuando falla otra cosa (la señal, el email en blanco) no se le dice
// que la contraseña está mal.
//
// La nube es de mentira (nube-de-mentira.mjs) y el servidor de cuentas también (abajo): no
// sale ningún correo ni se crea ninguna cuenta. No usa el servidor de vista previa ni BASE_URL.
import { chromium } from "playwright";
import { abrirApp, celular, espera, nubeDeMentira, sesionDe } from "./nube-de-mentira.mjs";

const shots = process.env.SHOTS_DIR || ".";
let fallos = 0;
const errores = [];
// Las partes corren a la vez, cada una con su celular y sus cuentas; al final se lee en orden.
const parte = async (titulo, hacer) => {
  const lineas = [`\n=== ${titulo} ===`];
  const T = (n, ok, d = "") => { if (!ok) fallos++; lineas.push(`${ok ? "✓" : "✗ FALLA"}  ${n}${d !== "" ? " — " + d : ""}`); };
  try { await hacer(T); } catch (e) { T("se detuvo", false, e.message.split("\n").slice(0, 3).join(" ") + "\n" + (e.stack || "").split("\n").filter((l) => /smoke-entrar/.test(l)).slice(0, 3).join("\n")); }
  return lineas.join("\n");
};
const hasta = async (que, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await que()) return true; await espera(40); } return false; };

const NORA = "nora@prueba.invalid", ELSA = "elsa@prueba.invalid";   // Nora no tiene cuenta; Elsa sí
const INCORRECTOS = /Email o contraseña incorrectos\./, NO_TIENES = /¿Todavía no tienes cuenta\?/, NO_LLEGA = /¿No te llega\?/;
const error = (status, error_code, msg) => ({ status, cuerpo: { code: status, error_code, msg } });

const [browser, web] = [await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }), await abrirApp()];
/* Un celular sin entrar, con su servidor de cuentas: las que hay, los correos que salieron y
   los pedidos que le llegaron. `falla` es lo que contesta en vez de lo suyo, y `tarda`, cuánto. */
async function abrir({ seCansaPronto = false, ...opciones } = {}) {
  const nube = nubeDeMentira(), s = { cuentas: new Map([[ELSA, { id: "u9", clave: "la-de-elsa", data: {} }]]), correos: 0, pedidos: [], falla: null, tarda: 80 };
  nube.pon("gb_players_v2", [{ id: "u1", name: "Ana", last: "Ríos", hcp: 8, cuenta: true, _rev: 1 }, { id: "u9", name: "Elsa", last: "Paz", hcp: 12, cuenta: true, _rev: 1 }]);
  const page = await celular(browser, nube, web.url, "", { sinSesion: true, ...opciones });
  const cabeceras = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
  const sesion = (email) => { const c = s.cuentas.get(email), x = sesionDe(c.id); return { ...x, user: { ...x.user, email, user_metadata: c.data } }; };
  await page.route((u) => u.pathname.startsWith("/auth/v1/"), async (r) => {
    const q = r.request(), que = new URL(q.url()).pathname.replace("/auth/v1/", "");
    const responde = ({ status = 200, cuerpo }) => r.fulfill({ status, headers: cabeceras, body: JSON.stringify(cuerpo) }).catch(() => {});
    if (q.method() === "OPTIONS") return responde({ cuerpo: {} });
    if (!["token", "signup", "recover"].includes(que)) return responde({ cuerpo: {} });
    const { email = "", password, data } = q.postDataJSON(), cuenta = s.cuentas.get(email.toLowerCase());
    s.pedidos.push(que); await espera(s.tarda);
    if (s.falla === "corta") return r.abort("internetdisconnected");
    if (s.falla) return responde(s.falla);
    if (que === "recover") { if (cuenta) s.correos++; return responde({ cuerpo: {} }); }
    if (que === "token") return responde(!email ? error(400, "validation_failed", "missing email or phone") : cuenta && cuenta.clave === password ? { cuerpo: sesion(email.toLowerCase()) } : error(400, "invalid_credentials", "Invalid login credentials"));
    if (cuenta) return responde(error(422, "user_already_exists", "User already registered"));
    s.cuentas.set(email.toLowerCase(), { id: `n${s.cuentas.size}`, clave: password, data }); return responde({ cuerpo: sesion(email.toLowerCase()) });
  });
  page.on("pageerror", (e) => errores.push(e.message));
  if (seCansaPronto) await page.addInitScript(() => { const real = window.setTimeout; window.setTimeout = (f, t, ...r) => real(f, t === 15000 ? 700 : t, ...r); });
  const c = { page, nube, s };
  const casilla = (n) => page.locator(`label:has(span:text-is("${n}")) input`);
  c.texto = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ");
  c.ve = async (que) => que.test(await c.texto());
  c.dentro = async () => await page.locator('button:text-is("Salir")').count() > 0;
  c.caja = page.locator("[data-otro-camino]");
  c.entra = async (email, clave) => { await casilla("Email*").fill(email); await casilla("Contraseña*").fill(clave); await page.click('button:text-is("Entrar")'); };
  c.escrito = async () => ({ email: await casilla("Email*").inputValue(), clave: await casilla("Contraseña*").inputValue(), nombre: await casilla("Nombre*").count() ? await casilla("Nombre*").inputValue() : null });
  c.creando = async () => await casilla("Nombre*").count() > 0;
  c.llena = async (nombre, apellido, clave) => { await casilla("Nombre*").fill(nombre); await casilla("Apellido").fill(apellido); await casilla("Contraseña*").fill(clave); await casilla("Repetir contraseña*").fill(clave); };
  c.crea = () => page.locator('button:text-is("Crear cuenta")').nth(1).click();   // el primero es la pestaña
  c.contestado = () => hasta(async () => await page.locator('button:text-is("Entrando…"), button:text-is("Creando tu cuenta…"), button:text-is("Enviando…")').count() === 0);
  c.foto = (n) => page.screenshot({ path: `${shots}/entrar-${n}.png` });
  await page.goto(web.url); await page.waitForSelector('button:text-is("Entrar")');
  return c;
}

/* ---- 1 ---- */
const sinCuenta = () => parte("1. TODAVÍA NO TIENE CUENTA, Y QUIERE ENTRAR", async (T) => {
  const c = await abrir();
  await c.entra(NORA, "mi-clave-1");
  T("Le dice que no coinciden, y le pregunta si todavía no tiene cuenta", await hasta(() => c.ve(NO_TIENES)) && await c.ve(INCORRECTOS), (await c.texto()).slice(0, 220));
  const abajo = await c.caja.boundingBox();
  T("Lo ve sin mover la pantalla", abajo.y + abajo.height <= 844 && await c.page.evaluate(() => window.scrollY) === 0, `termina en ${Math.round(abajo.y + abajo.height)} de 844`);
  await c.foto("1-sin-cuenta");
  await c.page.click('button:text-is("Crear mi cuenta")');
  const e = await c.escrito();
  T("El botón lleva a crearla, con el email ya puesto y la contraseña por escribir", await c.creando() && e.email === NORA && e.clave === "" && !await c.ve(INCORRECTOS), JSON.stringify(e));
  await c.llena("Nora", "Vidal", "mi-clave-1"); await c.crea();
  T("La crea y entra", await hasta(() => c.dentro()) && c.s.cuentas.get(NORA)?.clave === "mi-clave-1");
  T("y queda en la lista de jugadores con su nombre", await hasta(() => c.nube.lee("gb_players_v2").some((p) => p.name === "Nora" && p.last === "Vidal")));
});

/* ---- 2 ---- */
const esperandoElCorreo = () => parte("2. TODAVÍA NO TIENE CUENTA, Y PIDE RECUPERAR LA CONTRASEÑA", async (T) => {
  const c = await abrir(); await c.entra(NORA, "mi-clave-1"); await hasta(() => c.ve(INCORRECTOS));
  await c.page.click('button:text-is("¿Olvidaste tu contraseña?")');
  T("El email pasa solo", await c.page.locator('input[type="email"]').inputValue() === NORA && !await c.ve(NO_LLEGA));
  await c.page.click('button:text-is("Enviarme el enlace")');
  T("Le explica qué pasa si no le llega", await hasta(() => c.ve(NO_LLEGA)) && await c.ve(/Puede que todavía no tengas cuenta, o que la hicieras con otro email/) && c.s.correos === 0);
  await c.foto("2-no-llega");
  await c.page.click('button:text-is("Crear mi cuenta")'); await c.llena("Nora", "Vidal", "mi-clave-2"); await c.crea();
  T("y de ahí la crea y entra", await hasta(() => c.dentro()) && c.s.cuentas.has(NORA));
});

/* ---- 3 ---- */
const conCuenta = () => parte("3. YA TIENE CUENTA Y NO SE ACUERDA", async (T) => {
  const [c, otra] = await Promise.all([abrir(), abrir()]);
  await Promise.all([c.entra(ELSA, "no-es-esta"), otra.entra(NORA, "no-es-esta")]); await Promise.all([c, otra].map((x) => hasta(() => x.ve(INCORRECTOS))));
  T("Dice lo mismo que a quien no tiene: no se puede averiguar quién tiene cuenta", await c.texto() === await otra.texto() && await c.ve(NO_TIENES));
  await Promise.all([c, otra].map(async (x) => { await x.page.click('button:text-is("¿Olvidaste tu contraseña?")'); await x.page.click('button:text-is("Enviarme el enlace")'); await hasta(() => x.ve(NO_LLEGA)); }));
  T("y al pedir el enlace, también", (await c.texto()).replace(ELSA, "X") === (await otra.texto()).replace(NORA, "X") && c.s.correos === 1 && otra.s.correos === 0);
  await c.page.click('button:text-is("Crear mi cuenta")'); await c.llena("Elsa", "Paz", "otra-clave"); await c.crea();
  T("Si quiere crear otra con ese email, le dice que ya tiene", await hasta(() => c.ve(/Ese email ya está registrado\./)) && await c.ve(/Entonces ya tienes cuenta/) && c.s.cuentas.size === 1);
  await c.caja.scrollIntoViewIfNeeded(); await c.foto("3-ya-tienes");
  await c.page.click('button:text-is("Ir a iniciar sesión")');
  T("y la lleva a entrar, con el email puesto", !await c.creando() && (await c.escrito()).email === ELSA && (await c.escrito()).clave === "");
  await c.entra(ELSA, "tampoco-es");
  T("Ahí, si se equivoca, le dice que es la contraseña y ya no le ofrece crear otra", await hasta(() => c.ve(/Esa no es la contraseña de tu cuenta\. Si no la recuerdas, toca «¿Olvidaste tu contraseña\?»/)) && await c.caja.count() === 0);
  await c.page.click('button:text-is("¿Olvidaste tu contraseña?")'); await c.page.click('button:text-is("Enviarme el enlace")');
  T("ni al pedir el enlace", await hasta(() => c.ve(/le llegó un correo/)) && await c.caja.count() === 0 && c.s.correos === 2);
  await c.page.click('button:has-text("Volver a iniciar sesión")'); await c.entra(ELSA, "la-de-elsa");
  T("y con la suya entra", await hasta(() => c.dentro()) && c.s.cuentas.size === 1);
});

/* ---- 4 ---- */
const otraCosa = () => parte("4. CUANDO EL PROBLEMA NO ES LA CONTRASEÑA", async (T) => {
  const c = await abrir();
  const dice = async (caso, que) => { await c.contestado(); const bien = await hasta(() => c.ve(que), 4000); T(caso, bien && !await c.ve(INCORRECTOS) && await c.caja.count() === 0, bien ? "" : (await c.texto()).slice(0, 260)); };
  await c.page.click('button:text-is("Entrar")'); await dice("Las casillas en blanco: se lo pide, sin preguntarle al servidor", /Escribe tu email y tu contraseña\./);
  T("(no salió ningún pedido)", c.s.pedidos.length === 0, c.s.pedidos.join());
  const CASOS = { "Sin señal": ["corta", /No se pudo entrar\. Revisa tu conexión y vuelve a intentar\./], "Muchos intentos seguidos": [error(429, "over_request_rate_limit", "Request rate limit reached"), /No se pudo entrar\. Hubo muchos intentos seguidos: espera unos minutos/],
    "El servidor falla": [error(500, "unexpected_failure", "Database error"), /No se pudo entrar\. Revisa tu conexión/], "Otra cosa: dice cuál": [error(400, "user_banned", "User is banned"), /No se pudo entrar\. User is banned/] };
  for (const [caso, [como, que]] of Object.entries(CASOS)) { c.s.falla = como; await c.entra(ELSA, "la-de-elsa"); await dice(caso, que); }
  c.s.falla = null; await c.page.click('button:text-is("Entrar")');
  T("y cuando vuelve la señal entra, sin escribir nada otra vez", await hasta(() => c.dentro()));
  const d = await abrir(); await d.page.click('button:text-is("Crea tu cuenta")');
  T("«¿Primera vez? Crea tu cuenta» se puede tocar", await d.creando());
  await d.llena("Nora", "Vidal", "mi-clave-4"); const email = d.page.locator('input[type="email"]');
  const diceD = async (caso, que) => { await d.contestado(); const bien = await hasta(() => d.ve(que), 4000); T(caso, bien && await d.caja.count() === 0 && !await d.dentro(), bien ? "" : (await d.texto()).slice(0, 400)); };
  await email.fill("nora@prueba"); await d.crea(); await diceD("Al crearla: si al email le falta el final, se lo dice y no la crea", /Ese email no parece bien escrito\. Revísalo\./);
  T("(tampoco salió ningún pedido)", d.s.pedidos.length === 0 && d.s.cuentas.size === 1);
  await email.fill(NORA); d.s.falla = error(400, "validation_failed", "Unable to validate email address: invalid format"); await d.crea(); await diceD("Si es el servidor el que no lo acepta, también, en español", /Ese email no parece bien escrito\. Revísalo\./);
  d.s.falla = "corta"; await d.crea(); await diceD("Sin señal", /No se pudo crear la cuenta\. Revisa tu conexión y vuelve a intentar\./);
  d.s.falla = null; await d.crea(); T("y cuando vuelve la señal la crea, sin escribir nada otra vez", await hasta(() => d.dentro()) && d.s.cuentas.has(NORA));
});

/* ---- 5 ---- */
const guardadaEnElTelefono = () => parte("5. LA CONTRASEÑA GUARDADA EN EL TELÉFONO", async (T) => {
  const c = await abrir();   // se rellena sola sin avisarle a la página, como hacen algunos navegadores
  await c.page.evaluate(([e, p]) => { document.querySelector('input[type="email"]').value = e; document.querySelector('input[type="password"]').value = p; }, [ELSA, "la-de-elsa"]);
  await c.page.click('button:text-is("Entrar")');
  T("Si se rellena sola, entra", await hasta(() => c.dentro()), (await c.texto()).slice(0, 160));
  const d = await abrir(); await d.page.evaluate(([e, p]) => { document.querySelector('input[type="email"]').value = e; document.querySelector('input[type="password"]').value = p; }, [ELSA, "la-vieja"]);
  await d.page.click('button:text-is("Entrar")'); await hasta(() => d.ve(INCORRECTOS)); const e = await d.escrito();
  T("y si no es esa, lo que se había rellenado no se borra", e.email === ELSA && e.clave === "la-vieja", JSON.stringify(e));
});

/* ---- 6 ---- */
const lenta = () => parte("6. CON LA SEÑAL LENTA", async (T) => {
  const c = await abrir(); c.s.tarda = 1200; await c.entra(NORA, "mi-clave-6");
  const boton = c.page.locator('button:text-is("Entrando…")');
  T("El botón dice «Entrando…»", await hasta(async () => await boton.count() === 1, 800) && await boton.isDisabled());
  await boton.click({ force: true }).catch(() => {}); await boton.click({ force: true }).catch(() => {});
  await hasta(() => c.ve(NO_TIENES));
  T("y por más que lo toque, pregunta una sola vez", c.s.pedidos.length === 1, c.s.pedidos.length);
  await c.page.click('button:text-is("Entrar")'); await hasta(async () => await boton.count() === 1, 800);
  T("Al volver a intentar, el aviso no desaparece mientras tanto (los botones no se corren)", await c.caja.count() === 1 && await c.ve(INCORRECTOS));
  await c.page.locator('button:text-is("Crear cuenta")').first().click(); await c.llena("Nora", "Vidal", "mi-clave-6"); await espera(1500);
  T("Si pasó a crear la cuenta antes de la respuesta, ahí ya no aparece", c.s.pedidos.length === 2 && await c.creando() && !await c.ve(INCORRECTOS) && await c.caja.count() === 0);
  await c.page.locator('button:text-is("Crear cuenta")').first().click();
  T("Tocar otra vez la pestaña «Crear cuenta», que se llama igual que el botón, no borra lo escrito", (await c.escrito()).clave === "mi-clave-6" && (await c.escrito()).nombre === "Nora");
  await c.crea(); T("Al crearla también avisa que está en eso", await hasta(async () => await c.page.locator('button:text-is("Creando tu cuenta…")').count() === 1, 800) && await hasta(() => c.dentro()));
  const d = await abrir({ seCansaPronto: true }); d.s.tarda = 2000; await d.entra(ELSA, "la-de-elsa");
  T("Si el pedido queda colgado, deja de esperar y lo dice", await hasta(() => d.ve(/No se pudo entrar\. Revisa tu conexión y vuelve a intentar\./), 1800) && await d.page.locator('button:text-is("Entrar")').isEnabled());
  d.s.tarda = 80; await d.page.click('button:text-is("Entrar")'); T("y al volver a intentar entra", await hasta(() => d.dentro()));
});

/* ---- 7 ---- */
const enCualquiera = () => parte("7. EN CUALQUIER CELULAR, CON UN EMAIL LARGUÍSIMO", async (T) => {
  const c = await abrir(), largo = "maria.de.los.angeles.fernandezmontenegro@empresa-con-nombre-largo.invalid";
  const mide = async () => { const n = []; for (const [w, h] of [[390, 844], [360, 640], [320, 568]]) { await c.page.setViewportSize({ width: w, height: h }); await espera(60); n.push(await c.page.evaluate(() => Math.max(document.scrollingElement.scrollWidth - document.documentElement.clientWidth, ...[...document.querySelectorAll("[data-otro-camino], [data-otro-camino] *")].map((e) => e.scrollWidth - e.clientWidth - 2)))); } return n; };
  const entero = async (n) => { const x = await mide(); T(`${n}: nada se sale (390, 360 y 320)`, x.every((v) => v <= 0), x.join(" · ")); };
  await c.entra(largo, "mi-clave-7"); await hasta(() => c.ve(NO_TIENES)); await entero("Al entrar");
  const alto = await c.caja.boundingBox(); T("En el más chico, la pregunta asoma sin mover la pantalla", alto.y + 36 < 568, `empieza en ${Math.round(alto.y)} de 568`);
  await c.foto("4-chico");
  await c.page.click('button:text-is("¿Olvidaste tu contraseña?")'); await c.page.click('button:text-is("Enviarme el enlace")'); await hasta(() => c.ve(NO_LLEGA)); await entero("Al pedir el enlace");
  await c.page.evaluate(() => window.scrollTo(0, 9999)); await c.page.click('button:text-is("Crear mi cuenta")');
  T("Al pasar a crearla, empieza desde arriba", await c.page.evaluate(() => window.scrollY) === 0);
  await c.llena("María", "Fernández", "mi-clave-7"); c.s.cuentas.set(largo, { id: "u7", clave: "x", data: {} }); await c.crea(); await hasta(() => c.ve(/Entonces ya tienes cuenta/)); await entero("Al decirle que ya tiene");
  // Quien toca dos veces «Entrar» no puede caer en otro botón porque el aviso los corrió.
  const bajoElDedo = await Promise.all([[430, 932], [390, 844], [390, 800], [390, 740], [390, 664], [375, 553], [360, 640], [1100, 800]].map(async ([width, height]) => {
    const x = await abrir({ viewport: { width, height } }), b = await x.page.locator('button:text-is("Entrar")').boundingBox();
    await x.entra(NORA, "mi-clave-7"); await hasta(() => x.ve(NO_TIENES)); await espera(60);
    return `${width}x${height}: ${await x.page.evaluate(([a, o]) => document.elementFromPoint(a, o)?.closest("button")?.textContent || "nada", [b.x + b.width / 2, b.y + b.height / 2])}`;
  }));
  T("Después del aviso, donde tenía el dedo sigue «Entrar» (o nada)", bajoElDedo.every((x) => /: (Entrar|nada)$/.test(x)), bajoElDedo.join(" · "));
});

console.log((await Promise.all([sinCuenta(), esperandoElCorreo(), conCuenta(), otraCosa(), guardadaEnElTelefono(), lenta(), enCualquiera()])).join("\n"));
await browser.close(); web.cerrar();
if (errores.length) { fallos++; console.log("\n✗ FALLA  errores en pantalla: " + errores.slice(0, 4).join(" / ")); }
console.log(`\nRESULTADO: ${fallos === 0 ? "todo correcto" : fallos + " fallo(s)"}`);
process.exit(fallos ? 1 : 0);
