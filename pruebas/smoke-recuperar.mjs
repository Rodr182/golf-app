// Recuperar la contraseña con el enlace del correo, en un celular: con la app cerrada, con
// la app ya abierta (en Android el enlace va a parar a la instalada), con un enlace que ya no
// sirve, y cuando el correo no se pudo mandar.
//
// La nube es de mentira (nube-de-mentira.mjs) y el servidor de cuentas también (abajo): no
// sale ningún correo ni se toca ninguna cuenta. No usa el servidor de vista previa ni BASE_URL.
import { chromium } from "playwright";
import { abrirApp, celular, espera, nubeDeMentira, sesionDe } from "./nube-de-mentira.mjs";

const shots = process.env.SHOTS_DIR || ".";
let fallos = 0;
const errores = [];
// Las partes corren a la vez, cada una con su celular y su cuenta; al final se lee en orden.
const parte = async (titulo, hacer) => {
  const lineas = [`\n=== ${titulo} ===`];
  const T = (n, ok, d = "") => { if (!ok) fallos++; lineas.push(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
  try { await hacer(T); } catch (e) { T("se detuvo", false, e.message.split("\n").slice(0, 3).join(" ") + "\n" + (e.stack || "").split("\n").filter((l) => /smoke-recuperar/.test(l)).slice(0, 3).join("\n")); }
  return lineas.join("\n");
};
const hasta = async (que, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await que()) return true; await espera(50); } return false; };

/* ---- lo que trae el enlace, como lo arma el servidor de cuentas ---- */
const sesion = sesionDe("u9");
const SIRVE = `#access_token=${sesion.access_token}&expires_at=${Math.floor(Date.now() / 1000) + 3600}&expires_in=3600&refresh_token=r&token_type=bearer&type=recovery`;
const NO_SIRVE = "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=";
const error = (status, error_code, msg) => ({ status, cuerpo: { code: status, error_code, msg } });
const SIN_CORREO = {
  "hace un momento": error(429, "over_email_send_rate_limit", "For security purposes, you can only request this after 42 seconds."),
  "tope por hora": error(429, "over_email_send_rate_limit", "email rate limit exceeded"),
  "mal escrito": error(400, "validation_failed", "Unable to validate email address: invalid format"),
  "falla el servidor": error(500, "unexpected_failure", "Error sending recovery email"),
  "sin señal": "corta",
};

const [browser, web] = [await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }), await abrirApp()];
/* Un celular de Elsa. `cuenta` es su cuenta en el servidor: la contraseña, y lo que se
   quiera hacer fallar. */
async function abrir({ dentro = false, ...opciones } = {}) {
  const nube = nubeDeMentira(), cuenta = { clave: "la-de-antes", correos: 0, correo: null, sinSenal: 0 };
  nube.pon("gb_players_v2", [{ id: "u1", name: "Ana", last: "Ríos", hcp: 8, cuenta: true, _rev: 1 }, { id: "u9", name: "Elsa", last: "Paz", hcp: 12, cuenta: true, _rev: 1 }]);
  nube.pon("gb_comm_v2", [{ id: "c1", name: "Los Birdies", gameMode: "Machetero", rulePct: 75, tokenValue: 5, currency: "S/.", bet: { front: 2, back: 2, match: 3, bye: 1 }, medal: { tokens: 0, rulePct: 100 }, admin: "u1", admins: [], members: ["u1"], _rev: 1 }]);
  const page = await celular(browser, nube, web.url, "u9", { sinSesion: !dentro, ...opciones });
  const cabeceras = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
  const cuentas = async (r) => {
    const q = r.request(), que = new URL(q.url()).pathname.replace("/auth/v1/", "");
    const responde = (cuerpo, status = 200) => r.fulfill({ status, headers: cabeceras, body: JSON.stringify(cuerpo) });
    if (q.method() === "OPTIONS") return responde({});
    await espera(80);
    if (que === "user" && q.method() === "GET" && cuenta.sinSenal-- > 0) return r.abort("internetdisconnected");
    if (que === "user" && q.method() === "PUT") {
      const { password } = q.postDataJSON();
      if (password === cuenta.clave) return responde({ code: 422, error_code: "same_password", msg: "New password should be different from the old password." }, 422);
      cuenta.clave = password;
    }
    if (que === "user") return responde(sesion.user);
    if (que === "recover") { if (cuenta.correo === "corta") return r.abort("internetdisconnected"); if (cuenta.correo) return responde(cuenta.correo.cuerpo, cuenta.correo.status); cuenta.correos++; return responde({}); }
    if (que === "token") return q.postDataJSON().password === cuenta.clave ? responde(sesion) : responde({ code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400);
    return responde({});
  };
  const armar = async (p) => { await p.route((u) => u.pathname.startsWith("/auth/v1/"), cuentas); p.on("pageerror", (e) => errores.push(e.message)); return p; };
  const c = { page: await armar(page), nube, cuenta };
  c.otraVentana = async () => { const p = await page.context().newPage(); p.setDefaultTimeout(10000); return armar(p); };
  c.texto = async (p = page) => (await p.locator("body").innerText()).replace(/\s+/g, " ");
  c.ve = async (p = page) => { const t = await c.texto(p); return /Elige tu contraseña nueva/.test(t) ? "elegir otra" : /Contraseña actualizada|Esa ya es tu contraseña/.test(t) ? "lista" : /Enviarme el enlace/.test(t) ? "pedir el enlace" : /¿Olvidaste tu contraseña\?/.test(t) ? "entrar" : /Bienvenido, Elsa|Salir/.test(t) ? "dentro" : "?"; };
  c.llega = (enlace) => page.evaluate((h) => { window.location.href = window.location.href.split("#")[0] + h; }, enlace);   // el enlace va a parar a la app abierta
  c.elige = async (clave, p = page) => { const campos = p.locator('input[type="password"]'); await campos.nth(0).fill(clave); await campos.nth(1).fill(clave); await p.click('button:text-is("Guardar contraseña")'); };
  c.pideCorreo = async (email) => { if (await c.ve() === "entrar") await page.click('button:has-text("¿Olvidaste tu contraseña?")'); await page.locator('input[type="email"]').fill(email); await page.click('button:text-is("Enviarme el enlace")'); };
  c.seSale = async () => { const n = []; for (const w of [390, 360]) { await page.setViewportSize({ width: w, height: 800 }); await espera(80); n.push(await page.evaluate(() => document.scrollingElement.scrollWidth - document.documentElement.clientWidth)); } return n; };
  return c;
}

/* ---- 1 ---- */
const cerrada = () => parte("1. CON LA APP CERRADA", async (T) => {
  const c = await abrir(); await c.page.goto(web.url + SIRVE);
  T("El enlace lleva a elegir la contraseña nueva", await hasta(async () => await c.ve() === "elegir otra"));
  await c.elige("la-nueva-1");
  T("Se guarda", await hasta(async () => await c.ve() === "lista") && c.cuenta.clave === "la-nueva-1");
  await c.page.click('button:text-is("Continuar")');
  T("y entra", await hasta(async () => await c.ve() === "dentro") && !/access_token/.test(c.page.url()));
});

/* ---- 2 ---- */
const abierta = () => parte("2. CON LA APP YA ABIERTA", async (T) => {
  const c = await abrir(); await c.page.goto(web.url); await hasta(async () => await c.ve() === "entrar");
  await c.pideCorreo("elsa@prueba.invalid");
  T("Pide el correo y le dice que le llegó", await hasta(async () => /le llegó un correo con el enlace/.test(await c.texto())) && c.cuenta.correos === 1);
  await c.llega(SIRVE);
  T("Al tocar el enlace, la app abierta pasa a elegir la contraseña nueva", await hasta(async () => await c.ve() === "elegir otra"), await c.ve());
  await c.elige("la-nueva-2"); await hasta(async () => await c.ve() === "lista"); await c.page.click('button:text-is("Continuar")');
  T("La cambia y entra", await hasta(async () => await c.ve() === "dentro") && c.cuenta.clave === "la-nueva-2");
  await c.page.click('button:text-is("Salir")'); await hasta(async () => await c.ve() === "entrar");
  await c.page.locator('input[type="email"]').fill("elsa@prueba.invalid"); await c.page.locator('input[type="password"]').fill("la-nueva-2"); await c.page.click('button:text-is("Entrar")');
  T("y si sale, vuelve a entrar con la nueva", await hasta(async () => await c.ve() === "dentro"));
});

/* ---- 3 ---- */
const guardando = () => parte("3. SI JUSTO SE ESTABA GUARDANDO ALGO", async (T) => {
  const c = await abrir({ dentro: true, senal: (q) => (["PATCH", "POST"].includes(q.method()) ? 1500 : 0) });
  await c.page.goto(web.url); await c.page.waitForSelector('button:text-is("Salir")');
  await c.page.locator('button:has(span:text-is("Comunidades"))').last().click();
  await c.page.click('button:text-is("Postular")');
  await c.llega(SIRVE);
  T("Primero se guarda, y recién después pasa a elegir la contraseña", await hasta(async () => await c.ve() === "elegir otra", 9000) && (c.nube.lee("gb_comm_v2")[0].applicants || []).includes("u9"), JSON.stringify(c.nube.lee("gb_comm_v2")[0].applicants || []));
  // Salió de su cuenta con algo que no se pudo subir: ya no se va a guardar, y el enlace no lo espera.
  const d = await abrir({ dentro: true, reintentaPronto: true, senal: (q) => (["PATCH", "POST"].includes(q.method()) ? "corta" : 0) });
  await d.page.goto(web.url); await d.page.waitForSelector('button:text-is("Salir")');
  await d.page.locator('button:has(span:text-is("Comunidades"))').last().click(); await d.page.click('button:text-is("Postular")');
  const quedo = await hasta(async () => /No se pudo guardar en la nube/.test(await d.texto()), 12000);
  await d.page.click('button:text-is("Salir")'); await hasta(async () => await d.ve() === "entrar"); await d.llega(SIRVE);
  T("Si salió de su cuenta con algo sin guardar, el enlace igual abre", quedo && await hasta(async () => await d.ve() === "elegir otra"), await d.ve());
});

/* ---- 4 ---- */
const vencido = () => parte("4. UN ENLACE QUE YA NO SIRVE", async (T) => {
  const PORQUE = /Ese enlace ya no sirve: se usó antes, venció o pediste otro después\. Abre el último correo que te llegó, o pide uno nuevo aquí\./;
  const [c, d] = await Promise.all([abrir(), abrir()]);
  await c.page.goto(web.url + NO_SIRVE);
  T("Con la app cerrada: dice por qué y lleva a pedir otro", await hasta(async () => await c.ve() === "pedir el enlace") && PORQUE.test(await c.texto()), (await c.texto()).slice(0, 60));
  const anchos = await c.seSale();
  T("Nada se sale de la pantalla (390 y 360)", anchos.every((x) => x <= 0), anchos.join(" · "));
  await c.page.screenshot({ path: `${shots}/recuperar-1-no-sirve.png`, fullPage: true });
  await c.pideCorreo("elsa@prueba.invalid");
  T("Ahí mismo pide otro", await hasta(async () => /le llegó un correo/.test(await c.texto())) && !PORQUE.test(await c.texto()) && c.cuenta.correos === 1);
  await c.page.reload(); await hasta(async () => await c.ve() === "entrar");
  T("y al volver a abrir la app ya no lo repite", await c.ve() === "entrar" && !PORQUE.test(await c.texto()));
  await d.page.goto(web.url); await hasta(async () => await d.ve() === "entrar"); await d.llega(NO_SIRVE);
  T("Con la app ya abierta, lo mismo", await hasta(async () => await d.ve() === "pedir el enlace") && PORQUE.test(await d.texto()), await d.ve());
});

/* ---- 5 ---- */
const adentro = () => parte("5. UN ENLACE QUE YA NO SIRVE, CON LA SESIÓN ABIERTA", async (T) => {
  const c = await abrir({ dentro: true }); await c.page.goto(web.url); await c.page.waitForSelector('button:text-is("Salir")');
  await c.llega(NO_SIRVE);
  T("Sigue dentro, y se le dice dónde cambiarla", await hasta(async () => /Ese enlace ya no sirve, pero ya estás dentro de tu cuenta/.test(await c.texto())) && await c.ve() === "dentro");
  const anchos = await c.seSale();
  T("Nada se sale de la pantalla (390 y 360)", anchos.every((x) => x <= 0), anchos.join(" · "));
  await c.page.screenshot({ path: `${shots}/recuperar-2-dentro.png` });
  await c.page.click('button:text-is("Ir a «Yo»")');
  T("El botón lleva a su perfil, donde está «Mi contraseña», y el aviso se va", await hasta(async () => /🔑 Mi contraseña/.test(await c.texto())) && !/Ese enlace ya no sirve/.test(await c.texto()));
});

/* ---- 6 ---- */
const laMisma = () => parte("6. SI ESCRIBE LA QUE YA TENÍA, O SE CORTA LA SEÑAL", async (T) => {
  const [c, d] = await Promise.all([abrir(), abrir()]);
  await c.page.goto(web.url + SIRVE); await hasta(async () => await c.ve() === "elegir otra"); await c.elige("la-de-antes");
  T("La misma de antes: se lo dice en español y puede seguir", await hasta(async () => /Esa ya es tu contraseña Puedes seguir entrando con ella/.test(await c.texto())), (await c.texto()).slice(0, 160));
  await c.page.click('button:text-is("Continuar")');
  T("y entra", await hasta(async () => await c.ve() === "dentro"));
  d.cuenta.sinSenal = 1; await d.page.goto(web.url + SIRVE); await hasta(async () => await d.ve() === "elegir otra"); await espera(600);
  await d.elige("la-nueva-6");
  T("Si la señal se cortó al abrir el enlace, igual la puede cambiar", await hasta(async () => await d.ve() === "lista") && d.cuenta.clave === "la-nueva-6", (await d.texto()).slice(0, 200));
  await d.page.click('button:text-is("Continuar")');
  T("y también entra", await hasta(async () => await d.ve() === "dentro"));
});

/* ---- 7 ---- */
const sinCorreo = () => parte("7. SI EL CORREO NO SALIÓ, LO DICE", async (T) => {
  const c = await abrir(); await c.page.goto(web.url); await hasta(async () => await c.ve() === "entrar");
  const DICE = { "hace un momento": /Ya se envió un correo hace poco\. Espera un minuto/, "tope por hora": /En la última hora ya salieron todos los correos.*Vuelve a intentar en una hora/, "mal escrito": /Ese email no parece bien escrito/, "falla el servidor": /No se pudo enviar el correo/, "sin señal": /No se pudo enviar el correo\. Revisa tu conexión/ };
  for (const [caso, como] of Object.entries(SIN_CORREO)) {
    c.cuenta.correo = como; await c.pideCorreo("elsa@prueba.invalid");
    const bien = await hasta(async () => DICE[caso].test(await c.texto()), 4000);
    T(caso[0].toUpperCase() + caso.slice(1), bien && !/le llegó un correo/.test(await c.texto()), bien ? "" : (await c.texto()).slice(120, 420));
  }
  c.cuenta.correo = null; await c.pideCorreo("elsa@prueba.invalid");
  T("y cuando sí sale, también", await hasta(async () => /Si elsa@prueba\.invalid tiene una cuenta, le llegó un correo/.test(await c.texto())) && c.cuenta.correos === 1);
});

/* ---- 8 ---- */
const dosVentanas = () => parte("8. EL ENLACE SE ABRE EN OTRA VENTANA, CON LA APP ABIERTA DETRÁS", async (T) => {
  const c = await abrir(); await c.page.goto(web.url); await hasta(async () => await c.ve() === "entrar");
  const otra = await c.otraVentana(); await otra.goto(web.url + SIRVE); await hasta(async () => await c.ve(otra) === "elegir otra");
  await c.elige("la-nueva-8", otra); await hasta(async () => await c.ve(otra) === "lista"); await otra.click('button:text-is("Continuar")');
  T("En la ventana del enlace la cambia y entra", await hasta(async () => await c.ve(otra) === "dentro") && c.cuenta.clave === "la-nueva-8");
  await otra.close(); await c.page.bringToFront();
  T("y en la app que estaba abierta detrás también entró, sin pedirle la contraseña otra vez", await hasta(async () => await c.ve() === "dentro"), await c.ve());
});

/* ---- 9 ---- */
const versionNueva = () => parte("9. SI JUSTO SALIÓ UNA VERSIÓN NUEVA DE LA APP", async (T) => {
  const c = await abrir(); let cargas = 0;
  c.page.on("load", () => cargas++);
  await c.page.route((u) => u.pathname.endsWith("/version.json"), (r) => r.fulfill({ contentType: "application/json", body: '{"build":"otra"}' }));
  await c.page.goto(web.url + SIRVE); await hasta(async () => await c.ve() === "elegir otra"); await c.page.locator('input[type="password"]').first().fill("la-nue");
  await espera(5500);   // se actualiza sola a los 4 segundos de enterarse
  T("No se actualiza mientras elige la contraseña: no pierde la pantalla ni lo escrito", await c.ve() === "elegir otra" && await c.page.locator('input[type="password"]').first().inputValue() === "la-nue" && cargas === 1, `${await c.ve()} · cargas: ${cargas}`);
  await c.elige("la-nueva-9"); await hasta(async () => await c.ve() === "lista"); await c.page.click('button:text-is("Continuar")');
  T("y al terminar entra y se actualiza", c.cuenta.clave === "la-nueva-9" && await hasta(async () => cargas > 1 && await c.ve() === "dentro", 8000), `cargas: ${cargas}`);
});

console.log((await Promise.all([cerrada(), abierta(), guardando(), vencido(), adentro(), laMisma(), sinCorreo(), dosVentanas(), versionNueva()])).join("\n"));
await browser.close(); web.cerrar();
if (errores.length) { fallos++; console.log("\n✗ FALLA  errores en pantalla: " + errores.slice(0, 4).join(" / ")); }
console.log(`\nRESULTADO: ${fallos === 0 ? "todo correcto" : fallos + " fallo(s)"}`);
process.exit(fallos ? 1 : 0);
