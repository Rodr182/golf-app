// Varios celulares a la vez, cada uno con su app abierta y sincronizando con la misma
// nube: tres anotadores cargan golpes sin parar mientras quien organiza saca al que
// no llegó y pasa a otro jugador de grupo. Nadie reaparece, no se pierde un golpe,
// todos terminan viendo lo mismo y, al calmarse, nadie sigue escribiendo. Después se
// consolida, se reabre para sacar a otro más y se vuelve a consolidar: a todos les
// queda el resultado corregido.
//
// La nube es de mentira y vive en esta prueba: la app se compila en una carpeta
// temporal con una dirección inventada, así que no hay forma de tocar la base real
// (ni se toca config.js). No usa el servidor de vista previa ni BASE_URL.
//
//   VERSION_ANTERIOR=<commit> node pruebas/smoke-varios-celulares.mjs
// deja al anotador del grupo del ausente con esa versión de la app, como cuando se
// publica un cambio con la ronda en marcha.
import { chromium } from "playwright";
import { execFileSync, execSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS_DIR || ".";
const NUBE = "https://nube-de-prueba.invalid";
const dir = mkdtempSync(join(tmpdir(), "golf-varios-"));
let fallos = 0;
const T = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---- compilar la app apuntando a la nube de mentira ---- */
function compilar(nombre, version) {
  const d = join(dir, nombre);
  if (version) { execSync(`mkdir -p "${d}" && git -C "${RAIZ}" archive ${version.replace(/[^\w./-]/g, "")} frontend | tar x -C "${d}" --strip-components=1`); }
  else ["index.html", "package.json", "vite.config.js", "src", "public"].forEach((f) => cpSync(join(RAIZ, "frontend", f), join(d, f), { recursive: true }));
  writeFileSync(join(d, "src", "config.js"), `export const SUPABASE_URL = "${NUBE}";\nexport const SUPABASE_ANON_KEY = "clave-de-prueba";\n`);
  symlinkSync(join(RAIZ, "frontend", "node_modules"), join(d, "node_modules"));
  execFileSync(process.execPath, [join(RAIZ, "frontend", "node_modules", "vite", "bin", "vite.js"), "build", "--logLevel", "error"], { cwd: d, env: { ...process.env, VITE_LOCAL: "" } });
  return join(d, "dist");
}
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const servir = (carpeta) => new Promise((listo) => {
  const s = createServer((q, r) => {
    const ruta = join(carpeta, decodeURIComponent(q.url.split("?")[0]).replace(/\.\./g, "").replace(/\/$/, "/index.html"));
    if (!existsSync(ruta)) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { "content-type": TIPOS[extname(ruta)] || "application/octet-stream" }); r.end(readFileSync(ruta));
  }).listen(0, "127.0.0.1", () => listo({ url: `http://127.0.0.1:${s.address().port}/`, cerrar: () => s.close() }));
});

/* ---- la nube: una tabla de filas (clave → valor), con la demora de un celular en la cancha ---- */
const filas = new Map(); let escrituras = 0, choques = 0;
const pon = (clave, valor, hora = "2026-12-22T12:00:00+00:00") => filas.set(clave, { value: JSON.stringify(valor), updated_at: hora });
const lee = (clave) => (filas.has(clave) ? JSON.parse(filas.get(clave).value) : null);
const CABECERAS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
async function nube(route) {
  const q = route.request(), u = new URL(q.url());
  if (q.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CABECERAS });
  await espera(40 + Math.random() * 160);
  const responde = (cuerpo, status = 200) => route.fulfill({ status, headers: CABECERAS, body: JSON.stringify(cuerpo) }).catch(() => {});
  if (u.pathname !== "/rest/v1/collections") return responde({});
  if (q.method() === "POST") { const f = [].concat(q.postDataJSON())[0]; pon(f.key, f.value, f.updated_at); escrituras++; return responde(null, 201); }
  const filtro = u.searchParams.get("key") || "";
  if (q.method() === "PATCH") {   // guardar solo si nadie guardó desde que se leyó
    const k = filtro.slice(3), f = q.postDataJSON(), hora = (u.searchParams.get("updated_at") || "").slice(3);
    if (!filas.has(k) || filas.get(k).updated_at !== hora) { choques++; return responde([]); }
    pon(k, f.value, f.updated_at); escrituras++; return responde([{ key: k }]);
  }
  const claves = filtro.startsWith("eq.") ? [filtro.slice(3)]
    : filtro.startsWith("like.") ? [...filas.keys()].filter((k) => k.startsWith(filtro.slice(5).replace(/%$/, "")))
      : (filtro.match(/"([^"]+)"|[\w:]+/g) || []).slice(1).map((k) => k.replace(/"/g, ""));
  return responde(claves.filter((k) => filas.has(k)).map((k) => ({ key: k, value: lee(k), updated_at: filas.get(k).updated_at })));
}

/* ---- la fecha: 4+4+3, Hugo no llegó ---- */
const JUG = ["Ana Ríos", "Beto Salas", "Carlos Vera", "Dante Muñoz", "Eva Paz", "Fabio Lira", "Gino Mora", "Hugo Nieto", "Iván Osorio", "Jorge Pinto", "Kike Quiroz"]
  .map((n, i) => ({ id: `u${i + 1}`, name: n.split(" ")[0], last: n.split(" ")[1], last2: "", hcp: 5 + i * 2, cuenta: true, communities: ["c1"], _rev: 1 }));
const nombre = (id) => { const j = JUG.find((x) => x.id === id); return `${j.name} ${j.last}`; };
const GRUPOS = [["u1", "u2", "u3", "u4"], ["u5", "u6", "u7", "u8"], ["u9", "u10", "u11"]];
pon("gb_players_v2", JUG);
pon("gb_comm_v2", [{ id: "c1", name: "Los Birdies", gameMode: "Machetero", rulePct: 75, tokenValue: 5, currency: "S/.", bet: { front: 2, back: 2, match: 3, bye: 1 },
  medal: { tokens: 0, rulePct: 100 }, regla8: false, armado: "4y3", admin: "u3", admins: [], members: JUG.map((j) => j.id), _rev: 1 }]);
pon("gb_events_v1:c1", [{ id: "ev1", communityId: "c1", courseId: "losinkas", date: "2026-12-22", name: "Domingo", status: "jugando", createdBy: "u3", registered: GRUPOS.flat(), _rev: 3, resultsRoundId: null,
  groups: GRUPOS.map((ids, i) => ({ id: i + 1, start: 1, playerIds: ids, hcps: Object.fromEntries(ids.map((x) => [x, JUG.find((j) => j.id === x).hcp])), scorerId: ids[0], loanPlayerId: null, dropPlayerId: null, drawnOrder: null, drawnMode: null, scores: {} })) }]);
const enLaNube = () => lee("gb_events_v1:c1")[0];

/* ---- un celular ---- */
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const errores = [];
async function celular(quien, base, entrar) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  // Nada sale de aquí: solo esta app y la nube de mentira.
  await ctx.route((u) => !u.href.startsWith(base), (r) => (r.request().url().startsWith(NUBE) ? nube(r) : r.abort()));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"), vence = Math.floor(Date.now() / 1000) + 86400;
  const user = { id: quien, aud: "authenticated", role: "authenticated", email: `${quien}@prueba.invalid`, user_metadata: {}, app_metadata: {} };
  const sesion = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: quien, exp: vence, role: "authenticated" })}.${b64({ x: 1 })}`, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: vence, user };
  await ctx.addInitScript((s) => {
    localStorage.setItem("sb-nube-de-prueba-auth-token", JSON.stringify(s));
    // La puesta al día de cada 15 segundos, a un segundo para no esperar tanto.
    const real = window.setInterval; window.setInterval = (f, ms, ...r) => real(f, ms === 15000 ? 1000 : ms, ...r);
  }, sesion);
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errores.push(`${quien}: ${e.message}`)); page.on("dialog", (d) => d.accept());
  await page.goto(base); await page.waitForSelector('button:text-is("Salir")');
  const nav = async (l) => { await page.locator(`button:has(span:text-is("${l}"))`).last().click(); await espera(200); };
  if (entrar === "organizar") {
    await nav("Comunidades"); await page.locator('button:has-text("Entrar")').first().click(); await espera(200);
    await page.click('button:has-text("Eventos (")'); await espera(200); await page.locator('button:has-text("Gestionar")').first().click();
  } else { await nav("Ronda"); await page.locator('button:has-text("Anotar scores"), button:has-text("Ver en vivo")').first().click(); }
  await page.waitForSelector("text=/Grupo 1 · salida/");
  // Los nombres de cada grupo, tal como se leen en la pantalla.
  const ve = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("div")].filter((d) => !d.children.length && /^Grupo \d+ · salida/.test(d.textContent))
    .map((d) => [d.textContent.match(/\d+/)[0], d.nextElementSibling.textContent])));
  return { page, quien, ve, anotados: {} };
}
/* Anotar tocando la pantalla, hoyo por hoyo y con una pausa entre uno y otro (ahí
   se guarda): a quien le falta el score le pone el par (con «+»), y a algunos uno
   más. Repasa hasta que en su grupo no falte nadie. */
async function anotar(c) {
  await c.page.locator('button:has-text("Llenar scores")').click(); await c.page.waitForSelector("text=/\\/18 completos/");
  for (let vuelta = 0; vuelta < 4; vuelta++) {
    let puestos = 0;
    for (let h = 1; h <= 18; h++) {
      const habia = puestos;
      await c.page.locator(`button[title="Hoyo ${h}"]`).first().click();
      const filasJug = c.page.locator('div:has(> button[aria-label="más"])');
      for (let i = 0; i < await filasJug.count(); i++) {
        const f = filasJug.nth(i), dato = await f.evaluate((e) => [e.firstElementChild.firstElementChild.textContent, e.querySelector("input").value]).catch(() => null);
        if (!dato || dato[1] !== "" || dato[0].includes("Hugo")) continue;   // Hugo no llegó: se lo deja en blanco
        const toques = (h + i) % 4 === 0 ? 2 : 1;
        for (let t = 0; t < toques; t++) await f.locator('button[aria-label="más"]').click().catch(() => {});
        const v = await f.locator("input").inputValue().catch(() => null), quien = JUG.find((j) => dato[0].includes(`${j.name} ${j.last}`));
        if (quien && v) { (c.anotados[quien.id] = c.anotados[quien.id] || {})[h - 1] = v; puestos++; }
      }
      if (puestos > habia) await espera(650 + Math.random() * 350);
    }
    if (!puestos) break;
    await espera(1500);   // por si llegó alguien de otro grupo mientras tanto
  }
  await c.page.locator('button:has-text("Guardar y")').first().click();
}

/* ---- la prueba ---- */
const vieja = process.env.VERSION_ANTERIOR || "";
const [nuevaDist, viejaDist] = [compilar("nueva"), vieja ? compilar("vieja", vieja) : null];
const web = await servir(nuevaDist), webVieja = viejaDist ? await servir(viejaDist) : null;
try {
  const [organiza, a1, a2, a3] = await Promise.all([celular("u3", web.url, "organizar"), celular("u1", web.url), celular("u5", (webVieja || web).url), celular("u9", web.url)]);
  T(`Cuatro celulares abiertos en la misma fecha${vieja ? " (el del Grupo 2, con la versión anterior)" : ""}`, igual(await organiza.ve(), await a2.ve()));

  let sacado = 0, movido = 0; const reaparece = [], vistos = [];
  const mira = setInterval(async () => { const v = await organiza.ve().catch(() => null); if (v && sacado) { vistos.push(1); if (JSON.stringify(v).includes("Hugo")) reaparece.push(Date.now() - sacado); } }, 250);
  const trabaja = Promise.all([anotar(a1), anotar(a2), anotar(a3)]); trabaja.catch(() => {});
  // A la mitad de todo eso, quien organiza saca a Hugo…
  await organiza.page.waitForFunction(() => /Eva Paz: falta/.test(document.body.innerText), null, { timeout: 20000 });
  await organiza.page.locator('[data-no-llego="u8"]').click(); await espera(150);
  await organiza.page.locator('[data-cambio] button:has-text("Sacar a")').click(); sacado = Date.now();
  await espera(2500);
  // …y pasa a Dante del Grupo 1 al 3, con lo que llevaba anotado.
  const boton = organiza.page.locator('button:has-text("Cambiar jugador")').first();
  await boton.click(); await organiza.page.locator("[data-sale]").selectOption("u4"); await organiza.page.locator("[data-quien-entra]").selectOption("grupo:3");
  await organiza.page.locator('[data-cambio] button:has-text("Pasar al Grupo")').click(); movido = Date.now();
  await trabaja; clearInterval(mira);
  T("Los anotadores no pararon mientras se hacían los cambios", movido > sacado && vistos.length > 8, `${vistos.length} miradas a la pantalla de quien organiza`);
  T("Hugo no volvió a aparecer ni un instante", reaparece.length === 0, reaparece.length ? `a los ${reaparece[0]} ms` : "");

  // Que todos terminen de ponerse al día; después, nadie debería seguir escribiendo.
  await espera(4000); const antes = escrituras; await espera(3500);
  T("Al calmarse, ningún celular sigue escribiendo", escrituras === antes, `${escrituras} guardados en total; ${choques} veces dos celulares guardaban a la vez y ninguno pisó al otro`);
  const e = enLaNube(), gente = e.groups.map((g) => g.playerIds.join("+")).join(" | ");
  T("En la nube: Hugo fuera, Dante en el Grupo 3, nadie repetido", gente === "u1+u2+u3 | u5+u6+u7 | u9+u10+u11+u4" && !e.registered.includes("u8"), gente);
  const pantallas = await Promise.all([organiza, a1, a2, a3].map((c) => c.ve()));
  T("Los cuatro celulares ven lo mismo", pantallas.every((p) => igual(p, pantallas[0])), JSON.stringify(pantallas[0]));
  const perdidos = [], distintos = [];
  [a1, a2, a3].forEach((c) => Object.entries(c.anotados).forEach(([pid, hoyos]) => { const g = e.groups.find((x) => x.playerIds.includes(pid)); if (!g) return;
    Object.entries(hoyos).forEach(([h, v]) => { const q = String((g.scores[pid] || [])[h] ?? ""); if (!q) perdidos.push(`${nombre(pid)} ${+h + 1}`); else if (q !== v && [a1, a2, a3].filter((x) => (x.anotados[pid] || {})[h]).length === 1) distintos.push(`${nombre(pid)} ${+h + 1}: ${v}→${q}`); }); }));
  const total = [a1, a2, a3].reduce((s, c) => s + Object.values(c.anotados).reduce((t, x) => t + Object.keys(x).length, 0), 0);
  T("Ni un golpe perdido ni cambiado, de todos los que se tocaron en pantalla", total >= 180 && !perdidos.length && !distintos.length, `${total} golpes${perdidos.length ? " · perdidos: " + perdidos.join(", ") : ""}${distintos.length ? " · cambiados: " + distintos.join(", ") : ""}`);
  T("Las diez tarjetas, completas", e.groups.every((g) => g.playerIds.every((p) => (g.scores[p] || []).filter((v) => v !== "" && v != null).length === 18)));
  const nuevo = await celular("u10", web.url);
  T("Un celular recién abierto ve lo mismo", igual(await nuevo.ve(), pantallas[0]));
  await organiza.page.screenshot({ path: `${shots}/varios-celulares.png`, fullPage: true });

  // Y se consolida.
  const consolida = async () => {
    await organiza.page.locator('button:has-text("Consolidar resultados")').click(); await espera(300);
    const sorteo = organiza.page.locator('button:has-text("Sortear quién no cuenta")'); if (await sorteo.count()) { await sorteo.click(); await espera(300); }
    // Con todos los grupos de 3 no hay nada que sortear: cierra sin preguntar.
    const confirma = organiza.page.locator('button:has-text("Confirmar y consolidar")'); if (await confirma.count()) await confirma.click();
    await organiza.page.waitForSelector("text=Evento consolidado");
  };
  const cuadra = (r, n) => { const m = r ? r.results.rows.map((x) => x.totalMoney) : []; return m.length === n && m.some((v) => v > 0) && Math.abs(m.reduce((t, v) => t + v, 0)) < 0.01; };
  const enLaFecha = () => (lee("gb_rounds_v2:c1") || [])[0];
  // Lo que cada anotador lee en su pantalla: los nombres del resultado, o que no hay.
  const leen = (que, ms = 15000) => Promise.all([a1, a2, a3].map((c) => c.page.waitForFunction(que, null, { timeout: ms }).then(() => true, () => false)));
  await consolida();
  const cerrada = await leen(() => /Evento consolidado/.test(document.body.innerText) && /Money List|S\/\./.test(document.body.innerText) && /Kike Quiroz/.test(document.body.innerText));
  T("Se consolida con los diez y la plata cuadra en cero", cuadra(enLaFecha(), 10) && enLaNube().status === "cerrado");
  T("A todos les queda cerrada, con el resultado a la vista", cerrada.every(Boolean), cerrada.join(" "));

  // Recién ahora avisan que Kike tampoco jugó: se reabre, se lo saca y se vuelve a cerrar.
  await organiza.page.locator('button:has-text("Reabrir para corregir")').click();
  const reabierta = await Promise.all([a1, a2, a3].map((c) => c.page.waitForFunction(() => /"_deleted":true/.test(localStorage.getItem("gb_mirror_gb_rounds_v2:c1") || ""), null, { timeout: 15000 }).then(() => true, () => false)));
  await organiza.page.locator('button:has-text("Cambiar jugador")').nth(2).click(); await organiza.page.locator("[data-sale]").selectOption("u11"); await organiza.page.locator("[data-quien-entra]").selectOption("nadie");
  await organiza.page.locator('[data-cambio] button:has-text("Sacar a")').click(); await espera(300);
  await consolida();
  const corregida = await leen(() => /Evento consolidado/.test(document.body.innerText) && /Jorge Pinto/.test(document.body.innerText) && !/Kike Quiroz/.test(document.body.innerText));
  await espera(3000);
  T("Reabierta y corregida: los demás ven el resultado nuevo, sin Kike", reabierta.every(Boolean) && corregida.every(Boolean), `la vieron reabierta ${reabierta.join(" ")} · corregida ${corregida.join(" ")}`);
  T("Y en la nube queda la corregida: nueve jugadores y la plata en cero", cuadra(enLaFecha(), 9) && !enLaFecha()._deleted && enLaFecha().correcciones === 1);
  T("Sin errores en ninguna pantalla", !errores.length, errores.join(" / "));
} catch (e) { T("se detuvo", false, e.message.split("\n").slice(0, 4).join(" ") + "\n" + (e.stack || "").split("\n").filter((l) => /varios-celulares/.test(l)).slice(0, 3).join("\n")); }
await browser.close(); web.cerrar(); if (webVieja) webVieja.cerrar();
rmSync(dir, { recursive: true, force: true });
console.log(fallos ? `\n${fallos} FALLA(S)` : "\nTodo pasó.");
process.exit(fallos ? 1 : 0);
