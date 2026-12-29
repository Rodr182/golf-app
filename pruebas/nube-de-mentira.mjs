// No es una prueba: es lo que usan las pruebas con varios celulares a la vez.
//
// La nube es de mentira y vive en la memoria de cada prueba. La app se compila en una
// carpeta temporal con una dirección inventada, así que no hay forma de tocar la base
// real (ni se toca config.js). No usa el servidor de vista previa ni BASE_URL.
import { execFileSync, execSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const NUBE = "https://nube-de-prueba.invalid";
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
export const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/* La app compilada contra la nube de mentira y servida en un puerto libre: la de esta
   carpeta o, con `version` (un commit), la de entonces. Con VERSION_APP=<commit> se corre
   una prueba entera contra esa versión: así se ve si de verdad falla donde tenía que fallar. */
export async function abrirApp(version = process.env.VERSION_APP || "") {
  const d = mkdtempSync(join(tmpdir(), "golf-nube-"));
  if (version) execSync(`git -C "${RAIZ}" archive ${version.replace(/[^\w./-]/g, "")} frontend | tar x -C "${d}" --strip-components=1`);
  else ["index.html", "package.json", "vite.config.js", "src", "public"].forEach((f) => cpSync(join(RAIZ, "frontend", f), join(d, f), { recursive: true }));
  writeFileSync(join(d, "src", "config.js"), `export const SUPABASE_URL = "${NUBE}";\nexport const SUPABASE_ANON_KEY = "clave-de-prueba";\n`);
  symlinkSync(join(RAIZ, "frontend", "node_modules"), join(d, "node_modules"));
  execFileSync(process.execPath, [join(RAIZ, "frontend", "node_modules", "vite", "bin", "vite.js"), "build", "--logLevel", "error"], { cwd: d, env: { ...process.env, VITE_LOCAL: "" } });
  const s = createServer((q, r) => {
    const ruta = join(d, "dist", decodeURIComponent(q.url.split("?")[0]).replace(/\.\./g, "").replace(/\/$/, "/index.html"));
    if (!existsSync(ruta)) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { "content-type": TIPOS[extname(ruta)] || "application/octet-stream" }); r.end(readFileSync(ruta));
  });
  await new Promise((listo) => s.listen(0, "127.0.0.1", listo));
  return { url: `http://127.0.0.1:${s.address().port}/`, cerrar: () => { s.close(); rmSync(d, { recursive: true, force: true }); } };
}

/* La base no guarda lo que mande cualquiera (supabase/reglas/proteger_listas.sql): de una
   comunidad, quien no la administra solo puede postular, retirar su postulación, salir y
   dejar sugerencias. Lo demás se descarta sin avisar. Aquí pasa lo mismo; si no, una prueba
   daría por bueno algo que la base de verdad tira. */
export function comoLaBase(viejas, mandadas, yo) {
  const esta = (c, lista) => (c[lista] || []).includes(yo), sinMi = (lista) => (lista || []).filter((x) => x !== yo);
  const quedan = viejas.map((o) => {
    const n = mandadas.find((x) => x.id === o.id);
    if (!n || o.admin === yo || esta(o, "admins")) return n || o;
    const r = { ...o };
    if (esta(n, "applicants") && !["applicants", "members", "blocked"].some((l) => esta(o, l))) r.applicants = [...(o.applicants || []), yo];
    else if (esta(o, "applicants") && !esta(n, "applicants")) r.applicants = sinMi(o.applicants);
    if (esta(o, "members") && !esta(n, "members")) r.members = sinMi(o.members);
    const nuevas = (n.sugerencias || []).filter((s) => s.de === yo && !(o.sugerencias || []).some((x) => x.id === s.id)).slice(0, 3);
    if (nuevas.length) r.sugerencias = [...nuevas, ...(o.sugerencias || [])];
    return JSON.stringify(r) === JSON.stringify(o) ? o : { ...r, _rev: (o._rev || 0) + 1 };
  });
  return [...quedan, ...mandadas.filter((n) => n.admin === yo && !viejas.some((o) => o.id === n.id))];
}
// De quién es la sesión con la que llega un pedido.
const quienPide = (q) => { try { return JSON.parse(Buffer.from((q.headers().authorization || "").split(".")[1], "base64url")).sub; } catch { return null; } };

/* La nube: una tabla de filas (clave → valor) que contesta con la demora de un celular en
   la cancha. `cuenta` lleva lo guardado y las veces que dos guardaban a la vez. */
const CABECERAS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
export function nubeDeMentira() {
  const filas = new Map(), cuenta = { escrituras: 0, choques: 0 };
  const pon = (clave, valor, hora = "2026-12-22T12:00:00+00:00") => filas.set(clave, { value: JSON.stringify(valor), updated_at: hora });
  const lee = (clave) => (filas.has(clave) ? JSON.parse(filas.get(clave).value) : null);
  const atiende = async (route) => {
    const q = route.request(), u = new URL(q.url());
    if (q.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CABECERAS });
    await espera(40 + Math.random() * 160);
    const responde = (cuerpo, status = 200) => route.fulfill({ status, headers: CABECERAS, body: JSON.stringify(cuerpo) }).catch(() => {});
    if (u.pathname !== "/rest/v1/collections") return responde({});
    const guarda = (k, f) => { pon(k, k === "gb_comm_v2" ? comoLaBase(lee(k) || [], f.value, quienPide(q)) : f.value, f.updated_at); cuenta.escrituras++; };
    if (q.method() === "POST") { const f = [].concat(q.postDataJSON())[0]; guarda(f.key, f); return responde(null, 201); }
    const filtro = u.searchParams.get("key") || "";
    if (q.method() === "PATCH") {   // guardar solo si nadie guardó desde que se leyó
      const k = filtro.slice(3), f = q.postDataJSON(), hora = (u.searchParams.get("updated_at") || "").slice(3);
      if (!filas.has(k) || filas.get(k).updated_at !== hora) { cuenta.choques++; return responde([]); }
      guarda(k, f); return responde([{ key: k }]);
    }
    const claves = filtro.startsWith("eq.") ? [filtro.slice(3)]
      : filtro.startsWith("like.") ? [...filas.keys()].filter((k) => k.startsWith(filtro.slice(5).replace(/%$/, "")))
        : (filtro.match(/"([^"]+)"|[\w:]+/g) || []).slice(1).map((k) => k.replace(/"/g, ""));
    return responde(claves.filter((k) => filas.has(k)).map((k) => ({ key: k, value: lee(k), updated_at: filas.get(k).updated_at })));
  };
  return { pon, lee, cuenta, atiende };
}

/* La sesión de una persona, como la da el servidor de cuentas. */
export function sesionDe(quien) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"), vence = Math.floor(Date.now() / 1000) + 86400;
  const user = { id: quien, aud: "authenticated", role: "authenticated", email: `${quien}@prueba.invalid`, user_metadata: {}, app_metadata: {} };
  return { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: quien, exp: vence, role: "authenticated" })}.${b64({ x: 1 })}`, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: vence, user };
}

/* Un celular con la sesión de `quien` ya iniciada (o sin entrar, con `sinSesion`). Nada sale
   de aquí: solo esta app y la nube de mentira. `cada` es cada cuánto se pone al día (en la
   app son 15 segundos), y `senal`, si se pasa, puede cortar o demorar un pedido: recibe el
   pedido y devuelve "corta", o los milisegundos que tarda de más. Con `reintentaPronto` los
   reintentos van seguidos: sin señal, la app tarda casi tres minutos en darse por vencida. */
export async function celular(browser, nube, base, quien, { cada = 1000, senal, sinSesion = false, reintentaPronto = false, ...opciones } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ...opciones });
  await ctx.route((u) => !u.href.startsWith(base), async (r) => {
    if (!r.request().url().startsWith(NUBE)) return r.abort();
    const como = senal && senal(r.request());
    if (como === "corta") return r.abort("internetdisconnected");
    if (como) await espera(como);
    return nube.atiende(r);
  });
  await ctx.addInitScript(([s, ms, pronto]) => {
    if (s) localStorage.setItem("sb-nube-de-prueba-auth-token", JSON.stringify(s));
    const real = window.setInterval; window.setInterval = (f, t, ...r) => real(f, t === 15000 ? ms : t, ...r);
    const espera = window.setTimeout; if (pronto) window.setTimeout = (f, t, ...r) => espera(f, [1000, 2000, 4000, 5000, 10000, 20000, 40000].includes(t) ? t / 40 : t, ...r);
  }, [sinSesion ? null : sesionDe(quien), cada, reintentaPronto]);
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  return page;
}
