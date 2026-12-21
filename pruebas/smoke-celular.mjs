// Los resultados en un celular, sin girarlo: ningún número pegado a otro,
// nada cortado y nada que obligue a correr la pantalla de lado.
// Se juega una fecha de dos grupos con nombres largos y se recorre todo lo que
// muestra plata o posiciones: los resultados de la fecha, la Money List, el
// Ranking, el Cara a cara, el Pozo, la pestaña Resultados y el perfil.
import { chromium } from "playwright";
const BASE = "http://localhost:4173";
const shots = process.env.SHOTS_DIR || ".";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const page = await (await browser.newContext({ viewport: { width: 1000, height: 1300 } })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("dialog", (d) => d.accept());
let fallos = 0;
const T = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const navPc = async (l) => { await page.locator(`button:text-is("${l}")`).first().click(); await page.waitForTimeout(350); };
// En el celular el menú es la barra de abajo: cada botón lleva ícono y nombre.
const navCel = async (l) => { await page.locator(`button:has(span:text-is("${l}"))`).first().click(); await page.waitForTimeout(400); };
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

/* Revisa la pantalla entera y devuelve los problemas:
   - la página se puede correr de lado;
   - un texto se sale de su columna (es lo que deja dos números pegados);
   - un texto queda cortado por el borde de una tarjeta o de la pantalla.
   Lo que está dentro de algo que se desliza de lado a propósito (las tarjetas
   de 18 hoyos) solo tiene que caber en su casilla. Los nombres recortados con
   "…" son a propósito y no cuentan. */
const revisar = () => page.evaluate(() => {
  const out = [];
  const vw = document.documentElement.clientWidth;
  const sw = document.scrollingElement.scrollWidth;
  if (sw > vw + 1) out.push(`la página se corre de lado (${sw}px en una pantalla de ${vw}px)`);
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent.trim() ? 1 : 3) });
  const vistos = new Set();
  const enCeldas = [];
  while (w.nextNode()) {
    const t = w.currentNode, el = t.parentElement;
    if (!el || !el.getClientRects().length) continue;
    const cs0 = getComputedStyle(el);
    if (cs0.visibility === "hidden" || cs0.position === "fixed") continue;
    if (el.closest('[style*="position: fixed"]')) continue;
    const r = document.createRange(); r.selectNodeContents(t);
    const caja = [...r.getClientRects()].filter((x) => x.width > 0.5);
    if (!caja.length) continue;
    const izq = Math.min(...caja.map((x) => x.left)), der = Math.max(...caja.map((x) => x.right));
    const txt = t.textContent.trim().slice(0, 40);
    let a = el, celda = null, desliza = false, problema = null;
    while (a && a !== document.body) {
      const cs = getComputedStyle(a);
      if (cs.textOverflow === "ellipsis") { problema = "ok"; break; }
      const padre = a.parentElement;
      if (!celda && padre && getComputedStyle(padre).display === "grid") celda = a;
      if (cs.overflowX === "auto" || cs.overflowX === "scroll") { desliza = true; break; }
      if (cs.overflowX === "hidden" || cs.overflowX === "clip") {
        const ar = a.getBoundingClientRect();
        if (izq < ar.left - 1 || der > ar.right + 1) { problema = `«${txt}» queda cortado por el borde`; break; }
      }
      a = padre;
    }
    if (problema === "ok") continue;
    if (!problema && celda) {
      const cr = celda.getBoundingClientRect();
      if (izq < cr.left - 1 || der > cr.right + 1) problema = `«${txt}» se sale de su columna (${Math.round(der - izq)}px de texto en ${Math.round(cr.width)}px)`;
    }
    if (!problema && !desliza && (izq < -1 || der > vw + 1)) problema = `«${txt}» se sale de la pantalla`;
    if (problema && !vistos.has(problema)) { vistos.add(problema); out.push(problema); }
    if (!problema && celda) enCeldas.push({ grilla: celda.parentElement, celda, txt, caja });
  }
  // Lo que se desliza de lado tiene que ser una tarjeta de hoyos (10 columnas
  // o más); una tabla chica tiene que entrar en la pantalla tal cual.
  for (const el of document.querySelectorAll("body *")) {
    const cs = getComputedStyle(el);
    if (!(cs.overflowX === "auto" || cs.overflowX === "scroll") || el.scrollWidth <= el.clientWidth + 1 || !el.getClientRects().length) continue;
    const t = el.querySelector("table, [style*='grid-template-columns']");
    let cols = 0;
    if (t && t.tagName === "TABLE") cols = Math.max(0, ...[...t.rows].map((r) => r.cells.length));
    else if (t) cols = getComputedStyle(t).gridTemplateColumns.split(" ").filter(Boolean).length;
    // Un gráfico de barras hoyo por hoyo (una fila con una barra por hoyo).
    const barras = [...el.querySelectorAll("*")].find((x) => getComputedStyle(x).display === "flex" && x.children.length >= 10);
    if (barras) cols = Math.max(cols, barras.children.length);
    if (cols < 10) out.push(`una tabla de ${cols} columnas hay que deslizarla de lado («${(el.innerText || "").trim().slice(0, 30).replace(/\s+/g, " ")}»)`);
  }
  // Dos textos de columnas vecinas en la misma línea, sin aire entre ellos:
  // así se ve "PeorAcumulado" o "+S/.160.00+S/.160.00", aunque ninguno se
  // salga de su columna.
  for (let i = 0; i < enCeldas.length; i++) {
    for (let j = i + 1; j < enCeldas.length; j++) {
      const A = enCeldas[i], B = enCeldas[j];
      if (A.grilla !== B.grilla || A.celda === B.celda || A.celda.contains(B.celda) || B.celda.contains(A.celda)) continue;
      const pegados = A.caja.some((a) => B.caja.some((b) => {
        const alto = Math.min(a.height, b.height);
        const juntos = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > alto * 0.5;
        const aire = Math.max(a.left, b.left) - Math.min(a.right, b.right);
        return juntos && aire < 6;
      }));
      const problema = `«${A.txt}» y «${B.txt}» quedan pegados`;
      if (pegados && !vistos.has(problema)) { vistos.add(problema); out.push(problema); }
    }
  }
  return out;
});
const pantalla = async (nombre, ancho, archivo) => {
  await page.waitForTimeout(300);
  const p = await revisar();
  T(`${nombre} (${ancho}px)`, p.length === 0, p.slice(0, 4).join(" · ") + (p.length > 4 ? ` · y ${p.length - 4} más` : ""));
  if (archivo && ancho === 390) await page.screenshot({ path: `${shots}/${archivo}`, fullPage: true });
};

await page.goto(BASE, { waitUntil: "networkidle" });
// Nombres largos a propósito: es lo que más aprieta una tabla en el celular.
await crearCuenta("Maximiliano", "Fernández Castañeda", "a@t.com", 12);
await navPc("Comunidades");
await page.click('button:has-text("+ Nueva comunidad")');
await page.locator("input").first().fill("Korn Ferry Boys");
await page.click('button:has-text("Crear comunidad")');
await page.waitForTimeout(300);
await salir();
await crearCuenta("Diego", "Guinea Larrabure", "b@t.com", 4);
await navPc("Comunidades");
{ const p = page.locator('button:has-text("Postular")'); if (await p.count()) await p.first().click(); await page.waitForTimeout(250); }
await salir();
await entrar("a@t.com");
await navPc("Comunidades");
await page.locator('button:has-text("Entrar")').first().click();
await page.waitForSelector("text=Money List");
{ const ac = page.locator('button:has-text("Aceptar")'); if (await ac.count()) { await ac.first().click(); await page.waitForTimeout(300); } }

await page.click('button:has-text("Eventos")');
await page.click('button:has-text("+ Crear evento")');
await page.fill('input[placeholder*="Fecha 5"]', "Fecha 12 · Clausura");
await page.click('button:has-text("Crear evento")');
await page.waitForSelector("text=Inscripción abierta");
await page.click('button:has-text("Inscribirme")');
await page.locator('button:text-is("Diego Guinea Larrabure")').first().click();
await page.waitForTimeout(150);
const invitados = ["Juan Pablo Benavides", "Sebastián Wiese Moreyra", "Rafael Ugarte del Solar", "Gonzalo Pardo"];
for (const nm of invitados) {
  await page.fill('input[placeholder="Nombre del invitado"]', nm);
  await page.locator('button:has-text("+ Agregar")').first().click();
  await page.waitForTimeout(110);
}
await page.click('button:has-text("Cerrar inscripción y armar grupos")');
await page.waitForSelector("text=Grupo 1");
for (const nm of ["Maximiliano Fernández Castañeda", "Diego Guinea Larrabure", invitados[0]]) {
  await page.locator(`button:text-is("${nm}"), button:text-is("🎟️ ${nm}")`).first().click();
  await page.waitForTimeout(90);
}
await page.click('button:has-text("+ Añadir grupo")');
await page.waitForTimeout(250);
for (const nm of invitados.slice(1)) {
  await page.locator(`button:text-is("🎟️ ${nm}"), button:text-is("${nm}")`).last().click();
  await page.waitForTimeout(90);
}
const sels = page.locator("select");
await sels.first().selectOption({ label: "Maximiliano Fernández Castañeda" });
await page.waitForTimeout(200);
{
  const ops = await sels.last().locator("option").allTextContents();
  const admin = ops.find((o) => /\(admin\)/.test(o)) || ops[ops.length - 1];
  await sels.last().selectOption({ label: admin });
}
await page.waitForTimeout(200);
await page.click('button:has-text("Confirmar grupos →")');
await page.waitForSelector("text=En juego");

await navPc("Iniciar Ronda");
await page.locator('button:has-text("Anotar scores →")').first().click();
await page.waitForTimeout(400);
const llenarGrupo = async (i, golpes) => {
  await page.locator('button:has-text("Llenar scores"), button:has-text("Editar"), button:has-text("Ver en vivo")').nth(i).click();
  await page.waitForSelector("text=Hándicaps de hoy");
  const casillas = () => page.locator('input[inputmode="numeric"]');
  for (let h = 0; h < 18; h++) {
    for (let j = 0; j < golpes.length; j++) await casillas().nth(j).fill(String(golpes[j][h % golpes[j].length]));
    if (h < 17) { await page.locator('button:has-text("Hoyo")').last().click(); await page.waitForTimeout(100); }
  }
  await page.waitForTimeout(400);
  await page.locator('button:has-text("← Grupos")').first().click();
  await page.waitForTimeout(350);
};
// Golpes variados, para que haya ganadores y perdedores en cada concurso.
await llenarGrupo(0, [[4, 5, 3], [5, 4, 6], [6, 6, 5]]);
await llenarGrupo(1, [[5, 4, 4], [7, 5, 6], [4, 4, 5]]);
await page.locator('button:has-text("Consolidar")').first().click();
await page.waitForTimeout(800);
{
  const selectores = page.locator("select");
  const n = await selectores.count();
  for (let i = 0; i < n; i++) {
    const ops = await selectores.nth(i).locator("option").allTextContents();
    if (ops.length > 1) await selectores.nth(i).selectOption({ index: 1 });
    await page.waitForTimeout(150);
  }
}
{ const c = page.locator('button:has-text("Confirmar y consolidar")'); if (await c.count()) { await c.first().click(); await page.waitForTimeout(1000); } }
T("la fecha quedó consolidada", /Auditoría de la fecha|Detalle por concurso/.test(await page.locator("body").innerText()));

for (const ancho of [360, 390]) {
  console.log(`\n=== CELULAR DE ${ancho}px ===`);
  await page.setViewportSize({ width: ancho, height: 800 });
  await page.waitForTimeout(500);
  await pantalla("resultados de la fecha, recién consolidada", ancho, "cel-1-fecha.png");

  // La comunidad, pestaña por pestaña.
  await navCel("Comunidades");
  await page.locator('button:has-text("Entrar")').first().click();
  await page.waitForSelector("text=Money List");
  const pestaña = async (l) => { await page.locator(`button:has-text("${l}")`).first().click(); await page.waitForTimeout(400); };
  await pestaña("Money List");
  await pantalla("Money List", ancho, "cel-2-moneylist.png");
  await pestaña("Ranking");
  await pantalla("Ranking", ancho, "cel-3-ranking.png");
  await pestaña("Cara a cara");
  {
    const s = page.locator("select");
    await s.last().selectOption({ index: 1 });
    await page.waitForTimeout(400);
    const abrir = page.locator('button:has-text("Hoyo a hoyo")');
    if (await abrir.count()) { await abrir.first().click(); await page.waitForTimeout(300); }
  }
  await pantalla("Cara a cara", ancho, "cel-4-caracara.png");
  await pestaña("Pozo");
  await pantalla("Pozo (administradores)", ancho, "cel-5-pozo.png");
  await pestaña("Resultados (");
  await page.locator('text=Ver resultados ▼').first().click();
  await page.waitForTimeout(400);
  await pantalla("pestaña Resultados, con la fecha abierta", ancho, "cel-6-resultados.png");

  // El perfil entero: "Mi plata" y, más abajo, "Mi juego" con sus gráficos.
  await navCel("Yo");
  await pantalla("perfil (Mi plata y Mi juego)", ancho, "cel-7-perfil.png");

  // Y de vuelta a la fecha, para la siguiente vuelta del ciclo.
  await navCel("Comunidades");
  await page.locator('button:has-text("Entrar")').first().click();
  await page.waitForSelector("text=Money List");
  await page.locator('button:has-text("Eventos")').first().click();
  await page.waitForTimeout(300);
  await page.locator('button:has-text("Ver resultados"), button:has-text("Gestionar")').first().click();
  await page.waitForTimeout(600);
}

console.log("\nerrores JS:", errors.length, errors.slice(0, 3));
console.log(fallos === 0 ? "RESULTADO: todo correcto" : `RESULTADO: ${fallos} fallo(s)`);
await browser.close();
process.exit(fallos || errors.length ? 1 : 0);
