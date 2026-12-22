// Guardar en la nube con varios celulares a la vez: que ninguno pise lo que otro acaba de
// guardar, que lo que no se pudo subir se suba cuando vuelve la señal, y que nadie se
// quede escribiendo sin parar.
//
// Corre el código de verdad de la app (juntar, subir y ponerse al día cada 15 segundos)
// en un mundo de mentira: una nube en memoria, demoras de red y un reloj propio, así una
// ronda de varios minutos se juega en milésimas.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../frontend/src/App.jsx", import.meta.url), "utf8");
const parte = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`No encuentro en App.jsx: ${i < 0 ? a : b}`); return src.slice(i, j); };
const abrirApp = new Function(`return function (sb, setTimeout, clearTimeout, window, localStorage, Date, cel, setEvents, setRounds) {
  const localesConPrefijo = () => ({}), canWrite = true, savedSnap = { current: {} };
  ${parte("/* ---- FUSIÓN DE DATOS COMPARTIDOS ----", "const store = CLOUD")} const store = cloudStore;
  ${parte("  const persist = (key, value) => {", '  useEffect(() => { persist("gb_players_v2"')}
  ${parte("  const persistSeparado = (raiz, lista) => {", "  useEffect(() => { persistSeparado(RAIZ_RONDAS")}
  const loMio = { get current() { return { rondas: cel.rondas, eventos: cel.eventos }; } }, repuestas = { current: {} };
  const stable = (prev, next) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
  const tick = async () => { try {
    const [rondas, eventos] = await Promise.all([RAIZ_RONDAS, RAIZ_EVENTOS].map((r) => sb.from("collections").select("key,value").like("key", r + ":%")));
    ${parte("        const juntar = (raiz, filas, fusionar) => (prev) => {", "      } catch {}")}
  } catch {} };
  dataEpoch = 0;
  const guarda = () => { persistSeparado(RAIZ_EVENTOS, cel.eventos); persistSeparado(RAIZ_RONDAS, cel.rondas); };
  return { tick, guarda, savedSnap, syncStatus, repartirEnFilas, mergeEvents, noLlego, siLlego, cambiarDeGrupo };
}`)();

let fallos = 0;
const check = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const J = JSON.stringify, CLAVE = "gb_events_v1:c1";
const GRUPOS = ["abcd", "efgh", "ijk"], TODOS = GRUPOS.join("").split("");
const vacia = () => Array(18).fill("");
const inicial = () => ({ id: "ev", communityId: "c1", _rev: 1, status: "jugando", registered: TODOS.slice(), guests: [],
  groups: GRUPOS.map((ids, i) => ({ id: i + 1, start: 1, playerIds: ids.split(""), hcps: Object.fromEntries(ids.split("").map((p, n) => [p, n])), scorerId: ids[0], drawnOrder: null, scores: {} })) });

/* ---- un mundo con su reloj, su nube y sus celulares ---- */
function mundo(azar = () => 0.3) {
  let ahora = 1e12, orden = 0; const cola = [], T0 = ahora;
  const en = (ms, fn) => { const e = { t: ahora + Math.max(0, ms || 0), n: orden++, fn }; cola.push(e); return e; };
  const filas = new Map([[CLAVE, { value: J([inicial()]), updated_at: "inicio" }]]), m = { filas, guardados: 0, pedidos: 0, choques: 0, get t() { return (ahora - T0) / 1000; }, en };
  // Avanza el reloj hasta ese segundo, haciendo lo que toque en el camino.
  m.hasta = async (seg) => {
    for (const fin = T0 + seg * 1000; ;) {
      let i = -1; cola.forEach((e, k) => { if (e.t <= fin && (i < 0 || e.t < cola[i].t || (e.t === cola[i].t && e.n < cola[i].n))) i = k; });
      if (i < 0) { ahora = fin; return; }
      const [e] = cola.splice(i, 1); ahora = e.t; if (e.fn) { e.fn(); await new Promise(setImmediate); }
    }
  };
  m.nube = () => JSON.parse(filas.get(CLAVE).value)[0];
  m.golpes = (pid) => m.nube().groups.reduce((t, g) => t + (g.scores[pid] || []).filter(Boolean).length, 0);
  m.celular = ({ demora = () => 40 + azar() * 260, senal = () => true, base = () => null, primeraVuelta = azar() * 15000 } = {}) => {
    const cel = { eventos: [inicial()], rondas: [] };
    const responde = (q) => {
      m.pedidos++; const rechazo = base(q); if (rechazo) return { data: null, error: { message: rechazo } };
      const f = filas.get(q.f.key);
      if (q.op === "leer") return { error: null, data: q.raiz ? [...filas].filter(([k]) => k.startsWith(q.raiz)).map(([key, r]) => ({ key, value: JSON.parse(r.value) })) : f ? { value: JSON.parse(f.value), updated_at: f.updated_at } : null };
      if (q.op === "update" && (!f || f.updated_at !== q.f.updated_at)) { m.choques++; return { data: [], error: null }; }
      const k = q.f.key || q.fila.key; filas.set(k, { value: J(q.fila.value), updated_at: q.fila.updated_at }); m.guardados++; return { data: [{ key: k }], error: null };
    };
    const sb = { from: () => {
      const q = { op: "leer", f: {} };
      const pide = () => new Promise((ok) => {
        const foto = { ...q, fila: q.fila && JSON.parse(J(q.fila)) };
        if (!senal(m.t)) { en(2000, () => ok({ data: null, error: { message: "sin señal" } })); return; }
        en(demora(foto, m.t), () => { const r = responde(foto); en(demora({ op: "vuelta" }, m.t), () => ok(r)); });
      });
      const api = { select: () => api, eq: (c, v) => { q.f[c] = v; return api; }, like: (c, p) => { q.raiz = p.replace("%", ""); return pide(); }, maybeSingle: pide,
        update: (fila) => { q.op = "update"; q.fila = fila; return api; }, upsert: (fila) => { q.op = "upsert"; q.fila = fila; return pide(); }, then: (a, b) => pide().then(a, b) };
      return api;
    } };
    class Reloj extends Date { constructor(...a) { if (a.length) super(...a); else super(ahora); } static now() { return ahora; } }
    const cambia = (campo) => (fn) => { const v = typeof fn === "function" ? fn(cel[campo]) : fn; if (v !== cel[campo]) { cel[campo] = v; cel.app.guarda(); } };
    cel.app = abrirApp(sb, (fn, ms) => en(ms, fn), (e) => { if (e) e.fn = null; }, { location: { reload() {} } }, { setItem() {}, getItem: () => null }, Reloj, cel, cambia("eventos"), cambia("rondas"));
    Object.entries(cel.app.repartirEnFilas("gb_events_v1", cel.eventos)).forEach(([k, v]) => (cel.app.savedSnap.current[k] = J(v)));
    const vuelta = () => { cel.app.tick(); en(15000, vuelta); }; en(primeraVuelta, vuelta);
    cel.cambia = (parche) => cambia("eventos")((prev) => prev.map((ev) => ({ ...ev, ...parche(ev), _rev: ev._rev + 1 })));
    cel.anota = (gid, pid, hoyo, v = 5) => cel.cambia((ev) => ({ groups: ev.groups.map((g) => (g.id !== gid ? g : { ...g, scores: { ...g.scores, [pid]: (g.scores[pid] || vacia()).map((x, i) => (i === hoyo - 1 ? v : x)) } })) }));
    cel.ev = () => cel.eventos[0]; cel.fallidas = () => cel.app.syncStatus.fallidas.size;
    return cel;
  };
  return m;
}
const listas = (ev) => ev.groups.map((g) => g.playerIds.slice().sort().join("")).join(" | ");

console.log("=== 1. DOS CELULARES GUARDAN AL MISMO TIEMPO ===");
{
  // El segundo celular lee la nube y su guardado llega 3 segundos después: en el medio, el
  // primero ya guardó sus dos últimos golpes. Antes se los borraba, y ya nadie los subía.
  const m = mundo(), a = m.celular({ primeraVuelta: 14000 });
  const b = m.celular({ primeraVuelta: 14000, demora: (q) => (q.op === "update" || q.op === "upsert" ? 3000 : 60) });
  a.anota(2, "e", 16); b.anota(3, "i", 16); await m.hasta(1); a.anota(2, "e", 17); a.anota(2, "e", 18);
  await m.hasta(12);
  check("los últimos golpes del primero no se borran", m.golpes("e") === 3 && m.golpes("i") === 1, `${m.golpes("e")} de 3, y el del otro celular`);
  check("porque el segundo se dio cuenta y volvió a juntar", m.choques > 0, `${m.choques} cruce${m.choques === 1 ? "" : "s"}`);
  await m.hasta(60); const antes = m.guardados; await m.hasta(900);
  check("y después nadie sigue guardando", m.guardados === antes, `${m.guardados} guardados en total`);
}

console.log("\n=== 2. ALGUIEN CON LA VERSIÓN ANTERIOR GUARDA ENCIMA ===");
{
  const m = mundo(), a = m.celular(), b = m.celular();
  a.cambia((ev) => a.app.noLlego(ev, "h", { ahora: 1e12 })); a.anota(2, "e", 18); await m.hasta(40);
  check("quien no llegó ya salió en los dos celulares", listas(a.ev()) === "abcd | efg | ijk" && listas(b.ev()) === "abcd | efg | ijk", listas(b.ev()));
  m.filas.set(CLAVE, { value: J([inicial()]), updated_at: "otra" });   // su copia vieja, tal cual
  await m.hasta(75);
  check("en la siguiente puesta al día se repone lo que faltaba", listas(m.nube()) === "abcd | efg | ijk" && m.golpes("e") === 1, `${listas(m.nube())} · ${m.golpes("e")} golpe`);
  const antes = m.guardados; await m.hasta(900);
  check("y no se quedan contestándose", m.guardados === antes);
}

console.log("\n=== 3. SIN SEÑAL UN BUEN RATO ===");
{
  const m = mundo(), a = m.celular({ senal: (t) => t < 5 || t > 300 }), b = m.celular();
  await m.hasta(10); for (let h = 1; h <= 9; h++) { a.anota(2, "e", h); await m.hasta(10 + h * 5); }
  await m.hasta(290);
  check("mientras no hay señal, avisa que no se pudo guardar y no pierde nada", a.fallidas() === 1 && a.ev().groups[1].scores.e.filter(Boolean).length === 9 && m.golpes("e") === 0);
  await m.hasta(335);
  check("cuando vuelve se sube solo, sin tocar nada", m.golpes("e") === 9 && a.fallidas() === 0, `${m.golpes("e")} de 9 golpes`);
  await m.hasta(360); check("y el otro celular lo ve", b.ev().groups[1].scores.e.filter(Boolean).length === 9);
}

console.log("\n=== 4. SI LA BASE NO DEJA ===");
{
  const m = mundo(), a = m.celular({ base: (q) => (q.op === "update" ? "no admitido" : null) });
  a.anota(2, "e", 1); await m.hasta(10);
  check("si no admitiera el guardado con condición, se guarda como siempre", m.golpes("e") === 1 && a.fallidas() === 0);
  const n = mundo(), c = n.celular({ base: (q) => (q.op !== "leer" ? "sin permiso" : null) });
  c.anota(2, "e", 1); await n.hasta(1800); const media = n.pedidos; await n.hasta(3600); const otra = n.pedidos - media; await n.hasta(5400);
  // Solo la puesta al día: dos lecturas cada 15 segundos.
  check("sin permiso avisa, y deja de insistir", c.fallidas() === 1 && n.pedidos - media - otra <= 242, `${n.pedidos - media - otra} pedidos en media hora, los de siempre`);
}

console.log("\n=== 5. MUCHAS RONDAS AL AZAR ===");
{
  const RONDAS = 120; let cambios = 0, choques = 0, guardados = 0; const mal = {};
  for (let s = 1; s <= RONDAS; s++) {
    let x = s * 7919; const azar = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; }; for (let i = 0; i < 5; i++) azar();
    const uno = (l) => l[Math.floor(azar() * l.length)], falla = (que) => (mal[que] = mal[que] || new Set()).add(s);
    const m = mundo(azar), lenta = s % 5 === 0 ? 6 : 1, FIN = 240;
    const cels = Array.from({ length: 2 + (s % 3) }, () => { const corte = azar() < .35 ? azar() * FIN : 1e9, dura = 20 + azar() * 160; return m.celular({ demora: () => (30 + azar() * 250) * lenta, senal: (t) => t < corte || t > corte + dura }); });
    const escritos = {}, ultimo = {};
    const actua = (cel, i) => {
      if (m.t > FIN) return;
      const juegan = cel.ev().groups.filter((g) => g.playerIds.length), op = { ahora: 1e12 + m.t * 1000, hcpDe: () => 7, anotadorDe: (g) => g.playerIds[0] };
      if (i === 0 && azar() < .25) {   // quien organiza: saca, pasa de grupo o hace volver
        const g = uno(juegan), pid = uno(g.playerIds), que = azar();
        const otros = juegan.filter((y) => y !== g && y.playerIds.length < 5), fuera = Object.entries(cel.ev().lugarAt || {}).filter(([, l]) => l.falto && l.g == null && juegan.some((y) => y.id === l.de && y.playerIds.length < 5));
        if (que < .4 && juegan.flatMap((y) => y.playerIds).length > 6) { cel.cambia((ev) => cel.app.noLlego(ev, pid, op)); ultimo[pid] = null; cambios++; }
        else if (que < .75 && otros.length) { const a = uno(otros).id; cel.cambia((ev) => cel.app.cambiarDeGrupo(ev, { [pid]: a }, { ...op, sellar: true })); ultimo[pid] = a; cambios++; }
        else if (fuera.length) { const [p, l] = uno(fuera); cel.cambia((ev) => cel.app.siLlego(ev, p, op)); ultimo[p] = l.de; cambios++; }
      } else { const g = juegan[i % juegan.length], pid = uno(g.playerIds), h = 1 + Math.floor(azar() * 18); (escritos[pid] = escritos[pid] || new Set()).add(h); cel.anota(g.id, pid, h, 3 + Math.floor(azar() * 5)); }
      m.en(azar() < .5 ? 400 + azar() * 1500 : 4500 + azar() * 9000, () => actua(cel, i));
    };
    cels.forEach((c, i) => m.en(1000 + azar() * 9000, () => actua(c, i)));
    await m.hasta(FIN + 330); const antes = m.guardados; await m.hasta(FIN + 480);
    const E = m.nube(), donde = {};
    if (m.guardados !== antes) falla("siguen guardando sin parar");
    E.groups.forEach((g) => g.playerIds.forEach((p) => { if (donde[p]) falla("alguien en dos grupos"); donde[p] = g.id; }));
    cels.forEach((c) => { if (listas(c.ev()) !== listas(E)) falla("un celular distinto de la nube"); if (c.fallidas()) falla("un aviso que no se va"); });
    TODOS.forEach((p) => { if (p in ultimo ? (donde[p] || null) !== ultimo[p] : !donde[p]) falla("alguien no quedó donde lo pusieron"); });
    E.groups.forEach((g) => { if (g.playerIds.length && !g.scorerId) falla("un grupo sin anotador"); g.playerIds.forEach((p) => (escritos[p] || new Set()).forEach((h) => { if (!(g.scores[p] || [])[h - 1]) falla("un golpe perdido"); })); });
    choques += m.choques; guardados += m.guardados;
  }
  check(`${RONDAS} rondas con 2 a 4 celulares, señal lenta y cortes: nada perdido, nadie fuera de su lugar`, !Object.keys(mal).length,
    Object.entries(mal).map(([q, r]) => `${q} (${r.size}, ej. ronda ${[...r][0]})`).join(" · ") || `${cambios} cambios de jugadores y ${choques} cruces en ${guardados} guardados`);
}

console.log(fallos ? `\n${fallos} FALLA(S)` : "\nRESULTADO: todo correcto");
process.exit(fallos ? 1 : 0);
