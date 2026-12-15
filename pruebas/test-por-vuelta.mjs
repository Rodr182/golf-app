// Jugar una sola vuelta dos veces (la otra cerrada por mantenimiento).
// Los strokes se reparten como están en la tarjeta: la primera pasada con el
// stroke index exacto, la segunda con el "gemelo" (el 1 con el 2, el 3 con el
// 4…), así siempre caen en los hoyos más difíciles y el total da exacto.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../frontend/src/App.jsx", import.meta.url), "utf8");
const motor = src.slice(src.indexOf("const rnd = (x) =>"), src.indexOf("function SimpleResults"));
const { canchaDeLaFecha, canchaDe, casillasRegla8, salidaFija, hoyoDeSalida, nroHoyo, nombreHoyo, esSegundaPasada,
  strokesOnHole, effPh, netScores, computeEvent, computeSimpleRound, playOrder } =
  new Function(`${motor}; return { canchaDeLaFecha, canchaDe, casillasRegla8, salidaFija, hoyoDeSalida, nroHoyo, nombreHoyo, esSegundaPasada,
    strokesOnHole, effPh, netScores, computeEvent, computeSimpleRound, playOrder };`)();

let fallos = 0;
const check = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sum = (a) => a.reduce((s, x) => s + x, 0);

// Las canchas de verdad, tal como están en la app.
const INKAS = { id: "losinkas", name: "Golf Los Inkas",
  pars:    [4, 4, 5, 3, 4, 3, 4, 5, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4],
  strokes: [9, 13, 5, 15, 1, 17, 11, 3, 7, 8, 10, 14, 18, 12, 2, 4, 16, 6] };
const ASIA = { id: "asia", name: "Asia Golf",
  pars:    [5, 4, 4, 4, 3, 5, 4, 3, 4, 4, 4, 5, 3, 4, 4, 3, 4, 5],
  strokes: [15, 9, 5, 7, 13, 11, 3, 17, 1, 2, 8, 12, 14, 10, 6, 18, 4, 16] };
const esPermutacion = (si) => igual([...si].sort((a, b) => a - b), Array.from({ length: 18 }, (_, i) => i + 1));

console.log("=== 1. UNA FECHA NORMAL NO CAMBIA EN NADA ===");
check("con los 18 hoyos, la tarjeta es la misma (el mismo objeto)", canchaDeLaFecha(INKAS, "18") === INKAS);
check("sin decir nada, también", canchaDeLaFecha(INKAS, undefined) === INKAS);
check("y los números de hoyo son las casillas", nroHoyo(INKAS, 0) === 1 && nroHoyo(INKAS, 17) === 18);
check("una cancha que no existe no revienta", canchaDeLaFecha(undefined, "ida") === undefined);
check("una tarjeta incompleta se deja como está", canchaDeLaFecha({ pars: [4, 4], strokes: [1, 2] }, "ida").pars.length === 2);

console.log("\n=== 2. SOLO DEL 1 AL 9, DOS VECES (LOS INKAS) ===");
{
  const c = canchaDeLaFecha(INKAS, "ida");
  check("el par de cada pasada es el de los hoyos 1 al 9", igual(c.pars, [...INKAS.pars.slice(0, 9), ...INKAS.pars.slice(0, 9)]));
  check("par de la fecha: 36 + 36 = 72", sum(c.pars) === 72, String(sum(c.pars)));
  check("primera pasada: el stroke index EXACTO de la tarjeta", igual(c.strokes.slice(0, 9), [9, 13, 5, 15, 1, 17, 11, 3, 7]));
  check("segunda pasada: el gemelo (el de al lado)", igual(c.strokes.slice(9), [10, 14, 6, 16, 2, 18, 12, 4, 8]), c.strokes.slice(9).join(","));
  check("los 18 índices son distintos, del 1 al 18", esPermutacion(c.strokes));
  check("los hoyos que se muestran: 1 al 9, dos veces", igual(c.hoyoReal, [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
  check("la segunda pasada está marcada", c.segundaPasada.slice(9).every(Boolean) && !c.segundaPasada.slice(0, 9).some(Boolean));
  check("y se nombra así: «1 (2ª pasada)»", nombreHoyo(c, 9) === "1 (2ª pasada)" && nombreHoyo(c, 0) === "1");
  check("se sale por el 1", salidaFija("ida") === 1 && hoyoDeSalida("ida") === 1);
  check("no toca la tarjeta original", igual(INKAS.strokes, [9, 13, 5, 15, 1, 17, 11, 3, 7, 8, 10, 14, 18, 12, 2, 4, 16, 6]));
}

console.log("\n=== 3. SOLO DEL 10 AL 18, DOS VECES (LOS INKAS) ===");
{
  const c = canchaDeLaFecha(INKAS, "vuelta");
  // Igual que del 1 al 9: la primera pasada en las casillas 1–9 (el Front) y
  // la segunda en las 10–18 (el Back). Antes iba al revés y el Back se jugaba
  // primero, como un grupo que sale por el 10.
  check("primera pasada en las casillas 1–9 (el Front), con el índice exacto del 10 al 18", igual(c.strokes.slice(0, 9), [8, 10, 14, 18, 12, 2, 4, 16, 6]), c.strokes.slice(0, 9).join(","));
  check("segunda pasada en las casillas 10–18 (el Back), con el gemelo", igual(c.strokes.slice(9), [7, 9, 13, 17, 11, 1, 3, 15, 5]), c.strokes.slice(9).join(","));
  check("el par es el de los hoyos 10 al 18, dos veces", igual(c.pars, [...INKAS.pars.slice(9), ...INKAS.pars.slice(9)]));
  check("los 18 índices son distintos", esPermutacion(c.strokes));
  check("los hoyos que se muestran: 10 al 18, dos veces", igual(c.hoyoReal, [10, 11, 12, 13, 14, 15, 16, 17, 18, 10, 11, 12, 13, 14, 15, 16, 17, 18]));
  check("la segunda pasada son las casillas 10–18", c.segundaPasada.slice(9).every(Boolean) && !c.segundaPasada.slice(0, 9).some(Boolean));
  check("se sale por la casilla 1, que es el hoyo 10", salidaFija("vuelta") === 1 && hoyoDeSalida("vuelta") === 10 && nroHoyo(c, playOrder(salidaFija("vuelta"))[0]) === 10);
  check("y se juega primero la primera pasada entera", playOrder(salidaFija("vuelta")).slice(0, 9).every((h) => !c.segundaPasada[h]));
}

console.log("\n=== 3b. DEL 10 AL 18: QUIEN GANA LA PRIMERA PASADA GANA EL FRONT ===");
{
  const c = canchaDeLaFecha(INKAS, "vuelta");
  const conBirdie = (casilla) => c.pars.map((p, i) => (i === casilla ? p - 1 : p));
  const ev = { teams: [{ id: 1, start: salidaFija("vuelta"), players: [
    { id: "ana", name: "Ana", hcp: 0, gross: conBirdie(0) },    // birdie en el 10, primera pasada
    { id: "luis", name: "Luis", hcp: 0, gross: conBirdie(9) },  // birdie en el 10, segunda pasada
    { id: "pepe", name: "Pepe", hcp: 0, gross: [...c.pars] },
  ] }] };
  const rules = { rulePct: 100, tokenValue: 5, bet: { front: 2, back: 2, match: 3, bye: 1 }, medal: { tokens: 0 }, regla8: false, regla8Holes: [], multiStroke: false };
  const r = computeEvent(ev, c, rules);
  const b = r.breakdown.find((x) => x.name.startsWith("Individual interno"));
  check("los birdies son en el 10 de cada pasada", nombreHoyo(c, 0) === "10" && nombreHoyo(c, 9) === "10 (2ª pasada)");
  check("se juega primero el Front", b.meta.order[0] === "front", b.meta.order.join(","));
  check("Ana, birdie en la primera pasada, gana el Front", igual(b.meta.winners.front, ["ana"]), String(b.meta.winners.front));
  check("Luis, birdie en la segunda pasada, gana el Back", igual(b.meta.winners.back, ["luis"]), String(b.meta.winners.back));
  check("la plata suma cero", Math.abs(sum(r.rows.map((x) => x.totalMoney))) < 1e-9);
}

console.log("\n=== 4. LOS STROKES DAN EXACTOS, PARA CUALQUIER DIFERENCIA ===");
for (const [nombre, cancha] of [["Los Inkas", INKAS], ["Asia Golf", ASIA]]) {
  for (const rec of ["ida", "vuelta"]) {
    const c = canchaDeLaFecha(cancha, rec);
    const malos = [];
    for (let ph = 0; ph <= 36; ph++) {
      const total = sum(c.strokes.map((si) => strokesOnHole(ph, si)));
      if (total !== ph) malos.push(`${ph}→${total}`);
    }
    check(`${nombre}, ${rec}: de 0 a 36 strokes, cada uno recibe exactamente los suyos`, malos.length === 0, malos.join(" "));
  }
}

console.log("\n=== 5. EL EJEMPLO: QUIEN RECIBE 5 STROKES, DEL 1 AL 9 DOS VECES ===");
{
  const c = canchaDeLaFecha(INKAS, "ida");
  const st = c.strokes.map((si) => strokesOnHole(5, si));
  const primera = st.slice(0, 9).map((s, i) => (s ? i + 1 : 0)).filter(Boolean);
  const segunda = st.slice(9).map((s, i) => (s ? i + 1 : 0)).filter(Boolean);
  check("primera pasada: en el 5, el 8 y el 3 (SI 1, 3 y 5, como en la tarjeta)", igual(primera, [3, 5, 8]), primera.join(","));
  check("segunda pasada: en el 5 y el 8 (los dos más difíciles otra vez)", igual(segunda, [5, 8]), segunda.join(","));
  check("en total 5, ni uno más", sum(st) === 5);
  // Lo que pasaría repitiendo el mismo índice en las dos pasadas:
  const repetido = [...INKAS.strokes.slice(0, 9), ...INKAS.strokes.slice(0, 9)].map((si) => strokesOnHole(5, si));
  check("(repitiendo el mismo índice habría recibido 6: por eso el gemelo)", sum(repetido) === 6);
}

console.log("\n=== 6. UNA TARJETA RARA TAMBIÉN DA EXACTO ===");
{
  // Una vuelta con índices mezclados (no todos impares ni todos pares).
  const rara = { pars: new Array(18).fill(4), strokes: [1, 2, 5, 6, 9, 10, 13, 14, 17, 3, 4, 7, 8, 11, 12, 15, 16, 18] };
  const c = canchaDeLaFecha(rara, "ida");
  check("igual quedan los 18 índices distintos", esPermutacion(c.strokes), c.strokes.join(","));
  check("el hoyo más difícil se lleva el 1 y el 2", c.strokes[0] === 1 && c.strokes[9] === 2);
  check("y el más fácil el 17 y el 18", c.strokes[8] === 17 && c.strokes[17] === 18);
  const malos = [];
  for (let ph = 0; ph <= 18; ph++) { const t = sum(c.strokes.map((si) => strokesOnHole(ph, si))); if (t !== ph) malos.push(`${ph}→${t}`); }
  check("y los strokes dan exactos", malos.length === 0, malos.join(" "));
}

console.log("\n=== 7. LA REGLA 8 SE MARCA POR HOYO DE LA CANCHA ===");
{
  // Regla 8 en los par 3 del 1 al 9 de Los Inkas: el 4 y el 6.
  check("en una fecha normal, las casillas 4 y 6", igual([...casillasRegla8([4, 6], INKAS)].sort((a, b) => a - b), [3, 5]));
  const c = canchaDeLaFecha(INKAS, "ida");
  check("jugando del 1 al 9 dos veces, aplica en las dos pasadas", igual([...casillasRegla8([4, 6], c)].sort((a, b) => a - b), [3, 5, 12, 14]));
  const v = canchaDeLaFecha(INKAS, "vuelta");
  check("un hoyo de la vuelta cerrada no aplica en ninguna casilla", casillasRegla8([4, 6], v).size === 0);
  check("y los de la vuelta abierta, en sus dos pasadas", igual([...casillasRegla8([13, 17], v)].sort((a, b) => a - b), [3, 7, 12, 16]));
}

console.log("\n=== 8. EL CÁLCULO DE LA FECHA USA LA TARJETA DE ESA FECHA ===");
{
  // Un grupo de 3. Ana recibe strokes; todos hacen par en cada casilla.
  const c = canchaDeLaFecha(INKAS, "ida");
  const parGross = (cancha) => [...cancha.pars];
  const ev = { teams: [{ id: 1, start: 1, players: [
    { id: "ana", name: "Ana", hcp: 6, gross: parGross(c) },
    { id: "luis", name: "Luis", hcp: 0, gross: parGross(c) },
    { id: "pepe", name: "Pepe", hcp: 0, gross: parGross(c) },
  ] }] };
  const rules = { rulePct: 100, tokenValue: 5, bet: { front: 2, back: 2, match: 3, bye: 1 }, medal: { tokens: 0 }, regla8: false, regla8Holes: [], multiStroke: false };
  const r = computeEvent(JSON.parse(JSON.stringify(ev)), c, rules);
  check("la plata suma cero", Math.abs(sum(r.rows.map((x) => x.totalMoney))) < 1e-9);
  // Ana recibe 6: en la ida (SI 1,3,5 → hoyos 5,8,3) y en la vuelta (SI 2,4,6 → 5,8,3 otra vez).
  const net = netScores(parGross(c), 6, c.strokes, false, null);
  const conStroke = net.map((n, i) => (n < c.pars[i] ? i : -1)).filter((i) => i >= 0).map((i) => nroHoyo(c, i));
  check("Ana recibe sus 6 strokes en el 3, el 5 y el 8, en las dos pasadas", igual(conStroke, [3, 5, 8, 3, 5, 8]), conStroke.join(","));
  check("y gana: con par en todo, los strokes le dan los hoyos", r.rows.find((x) => x.id === "ana").totalMoney > 0);
  check("el resultado no es el de los 18 hoyos normales", JSON.stringify(r.rows) !== JSON.stringify(computeEvent(JSON.parse(JSON.stringify(ev)), INKAS, rules).rows));
}
{
  const c = canchaDeLaFecha(INKAS, "ida");
  const s = computeSimpleRound({ teams: [{ id: 1, start: 1, players: [{ id: "yo", name: "Yo", hcp: 10, gross: [...c.pars] }] }] }, c, { rulePct: 100 });
  check("una ronda simple suma el par de la fecha (72) y no el de la cancha", s.parTotal === 72 && s.rows[0].vsPar === 0);
}

console.log("\n=== 9. UNA FECHA GUARDADA RECUERDA CÓMO SE JUGÓ ===");
{
  const courses = [INKAS, ASIA];
  check("una fecha normal trae la tarjeta normal", canchaDe(courses, { courseId: "losinkas" }) === INKAS);
  const c = canchaDe(courses, { courseId: "losinkas", recorrido: "vuelta" });
  check("una fecha por vuelta trae su tarjeta de 18 casillas", c && c.recorrido === "vuelta" && !esSegundaPasada(c, 0) && esSegundaPasada(c, 9));
  check("sin cancha, nada", canchaDe(courses, { courseId: "no-existe", recorrido: "ida" }) === undefined);
}

console.log("\n=== 10. LO GUARDADO SE REHACE CON LA TARJETA DE ESA FECHA ===");
{
  const desde = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
  const extra = [
    desde("function playerHcpHistory", "// Persistencia local del navegador"),
    desde("function scoreCat", "/* Mi plata en UNA"),
    desde("function headToHead", "/* Movimiento del hándicap"),
  ].join("\n");
  const { playerScoreStats, playerHoleStats, matchHoyoAHoyo, auditarFecha, headToHead } =
    new Function(`${motor};${extra}; return { playerScoreStats, playerHoleStats, matchHoyoAHoyo, auditarFecha, headToHead };`)();
  const c = canchaDeLaFecha(INKAS, "ida");
  // Una fecha jugada del 1 al 9 dos veces: Ana hace par en todo, Luis bogey en todo.
  const ronda = {
    id: "r1", date: "2026-12-12", courseId: "losinkas", communityId: "k", recorrido: "ida", eventName: "Sábado",
    teams: [{ id: 1, start: 1, players: [
      { id: "ana", name: "Ana", hcp: 10, gross: [...c.pars] },
      { id: "luis", name: "Luis", hcp: 4, gross: c.pars.map((p) => p + 1) },
    ] }],
    results: { simple: false, eventStart: 1, tokenValue: 5, breakdown: [],
      rules: { rulePct: 100, regla8: true, regla8Holes: [4, 6, 13, 17], multiStroke: false },
      rows: [{ id: "ana", name: "Ana", totalMoney: 10, totalTok: 2 }, { id: "luis", name: "Luis", totalMoney: -10, totalTok: -2 }] },
  };
  const st = playerScoreStats("ana", [ronda], [INKAS]);
  check("las estadísticas comparan cada golpe con el par de SU hoyo: 18 pares", st.counts.par === 18 && st.holes === 18,
    JSON.stringify(st.counts));
  const hs = playerHoleStats("ana", [ronda], "losinkas", [INKAS]);
  check("hoyo por hoyo: el hoyo 1 tiene dos golpes de esa fecha", hs.hoyos[0].veces === 2);
  check("y el 10, que estaba cerrado, ninguno", hs.hoyos[9].veces === 0 && hs.hoyos.slice(9).every((h) => h.veces === 0));
  const hsLuis = playerHoleStats("luis", [ronda], "losinkas", [INKAS]);
  check("y el promedio contra el par sale bien (Luis: bogey en todos)", hsLuis.hoyos.slice(0, 9).every((h) => h.vsPar === 1));

  const m = matchHoyoAHoyo("ana", "luis", ronda, c, null);
  check("cara a cara: los hoyos se nombran como se jugaron (1–9, 1–9)", m.hoyos.map((h) => h.nro).join(",") === "1,2,3,4,5,6,7,8,9,1,2,3,4,5,6,7,8,9");
  check("y la segunda pasada está marcada", m.hoyos.slice(9).every((h) => h.segunda) && !m.hoyos.slice(0, 9).some((h) => h.segunda));
  check("Ana recibe 6 strokes, ni uno más", sum(m.hoyos.map((h) => h.aStr)) === 6, String(sum(m.hoyos.map((h) => h.aStr))));
  const h2h = headToHead("ana", "luis", [ronda], "k", [INKAS], null);
  check("el cara a cara arma solo la tarjeta de la fecha (sabe que fue del 1 al 9)", h2h.filas[0].match && h2h.filas[0].match.hoyos[9].nro === 1);

  const a = auditarFecha(ronda, c, []);
  const ana = a.tarjetas.find((t) => t.id === "ana");
  check("auditoría: los strokes de Ana son los de la tarjeta de la fecha", sum(ana.strokes) === 6);
  check("y caen en el 3, el 5 y el 8, en las dos pasadas",
    ana.strokes.map((s, i) => (s ? nroHoyo(c, i) : 0)).filter(Boolean).join(",") === "3,5,8,3,5,8");
  // Regla 8 en el 4 y el 6 (par 3): Ana no recibe stroke ahí, así que no cambia nada;
  // lo que importa es que la auditoría no reviente y que los avisos nombren hoyos reales.
  const conRaro = JSON.parse(JSON.stringify(ronda));
  conRaro.teams[0].players[1].gross[9] = 15;  // casilla 10 = hoyo 1 de la segunda pasada
  const aviso = auditarFecha(conRaro, c, []).avisos.map((x) => x.txt).find((t) => /poco creíbles/.test(t)) || "";
  check("un aviso de golpe raro nombra el hoyo real: «1 (2ª pasada)»", /hoyo 1 \(2ª pasada\)/.test(aviso), aviso);
}

console.log(fallos === 0 ? "\nRESULTADO: todo correcto" : `\nRESULTADO: ${fallos} fallo(s)`);
process.exit(fallos ? 1 : 0);
