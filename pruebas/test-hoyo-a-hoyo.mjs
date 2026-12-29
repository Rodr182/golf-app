// El hoyo a hoyo de los resultados: en cada casilla el score, y en verde quién anotó. Los
// scores no se guardan con la fecha: se rehacen con la tarjeta de ese día. Con cientos de
// fechas al azar se revisa que pedirlos no cambie ninguna cuenta, que el verde coincida
// siempre con el mejor neto que se muestra, y que una fecha vieja —de antes de un cambio
// de reglas, o de una cancha a la que le corrigieron los índices— nunca muestre un neto
// que contradiga lo que se pagó. Con el código de la app.
import { readFileSync } from "node:fs";
const src = readFileSync(process.env.APP_JSX || new URL("../frontend/src/App.jsx", import.meta.url), "utf8");
const motor = src.slice(src.indexOf("const rnd = (x) =>"), src.indexOf("function SimpleResults"));
const { computeEvent, canchaDeLaFecha, reglasParaCalcular, scoresPorConcurso } =
  new Function(`${motor}; return { computeEvent, canchaDeLaFecha, reglasParaCalcular, scoresPorConcurso };`)();

let fallos = 0;
const check = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const copia = (x) => JSON.parse(JSON.stringify(x));
let semilla = 20261229;
const azar = () => ((semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648);
const entre = (a, b) => a + Math.floor(azar() * (b - a + 1));
const uno = (l) => l[entre(0, l.length - 1)];
const mezclar = (l) => { const m = [...l]; for (let i = m.length - 1; i > 0; i--) { const j = entre(0, i); [m[i], m[j]] = [m[j], m[i]]; } return m; };

const INKAS = { id: "losinkas", name: "Golf Los Inkas",
  pars:    [4, 4, 5, 3, 4, 3, 4, 5, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4],
  strokes: [9, 13, 5, 15, 1, 17, 11, 3, 7, 8, 10, 14, 18, 12, 2, 4, 16, 6] };
const PAR3 = [4, 6, 13, 17];
const COM = { id: "c1", currency: "S/.", rulePct: 75, tokenValue: 5, bet: { front: 2, back: 2, match: 3, bye: 1 }, medal: { tokens: 0, rulePct: 100 }, regla8: false, regla8Map: {}, multiStroke: false };

// Una fecha consolidada tal como la guarda la app: pasa por JSON, como en la nube.
const consolidar = (ev, com, course) => copia({ ...ev, results: computeEvent(copia(ev), course, reglasParaCalcular(com, "losinkas")) });
function fechaAlAzar() {
  const com = { ...COM, rulePct: uno([75, 90, 100]), multiStroke: azar() < 0.4, regla8: azar() < 0.5, regla8Map: { losinkas: PAR3.filter(() => azar() < 0.6) }, medal: { tokens: uno([0, 2]), rulePct: 100 } };
  const recorrido = uno([undefined, undefined, undefined, "ida", "vuelta"]), course = canchaDeLaFecha(INKAS, recorrido);
  let n = 0;
  const teams = Array.from({ length: entre(1, 6) }, (_, i) => {
    const players = Array.from({ length: entre(3, 5) }, () => ({ id: `u${++n}`, name: `Jugador ${n}`, hcp: entre(-3, 36), gross: course.pars.map((p) => Math.max(1, p + uno([-2, -1, -1, 0, 0, 0, 0, 1, 1, 1, 2, 2, 3]))) }));
    const ids = players.map((p) => p.id), m = mezclar(ids);
    return { id: i + 1, start: recorrido ? 1 : uno([1, 10]), players, pairs: ids.length === 4 ? [[m[0], m[1]], [m[2], m[3]]] : [],
      loanPlayerId: null, dropPlayerId: ids.length === 5 ? uno(ids) : null, ...(azar() < 0.7 ? { fueraGvG: m.slice(0, Math.max(0, ids.length - 3)) } : {}) };
  });
  const todos = teams.flatMap((t) => t.players.map((p) => p.id));
  teams.forEach((t) => { if (azar() < 0.5) t.loanPlayerId = uno(todos); });
  const ev = { id: "r1", courseId: "losinkas", communityId: "c1", date: "2026-12-27", teams, eventName: "Al azar", ...(recorrido ? { recorrido } : {}) };
  return { ev, com, course };
}
const FECHAS = Array.from({ length: 400 }, fechaAlAzar).map((f) => ({ ...f, ronda: consolidar(f.ev, f.com, f.course) }));
const grossDe = (ronda, id) => ronda.teams.flatMap((t) => t.players).find((p) => p.id === id).gross;
/* Lo que se ve en pantalla, casilla por casilla: ¿el verde es siempre el mejor neto? */
const contradice = (b, scores) => Array.from({ length: 18 }, (_, h) => h).some((h) => {
  const netos = b.contestants.map((c) => scores[c.key][h].neto), mejor = Math.min(...netos);
  return b.contestants.some((c, i) => !!c.points[h] !== (netos[i] === mejor));
});
const conNetos = (s) => !!s && Object.values(s).every((l) => l.every((x) => x.neto != null));

console.log(`=== 1. PEDIR LOS SCORES NO CAMBIA NINGUNA CUENTA (${FECHAS.length} fechas al azar) ===`);
{
  const concursos = FECHAS.reduce((s, f) => s + f.ronda.results.breakdown.length, 0);
  const distintas = FECHAS.filter((f) => {
    const con = computeEvent(copia(f.ev), f.course, reglasParaCalcular(f.com, "losinkas"), { conScores: true });
    con.breakdown.forEach((b) => b.contestants.forEach((c) => { delete c.scores; }));
    return !igual(copia(con), f.ronda.results);
  });
  check("la plata, los puntos y el orden son idénticos con y sin scores", distintas.length === 0, `${concursos} concursos`);
  check("lo que se guarda al consolidar no lleva nada nuevo", FECHAS.every((f) => !/"scores"|"gross":\d|"neto"/.test(JSON.stringify(f.ronda.results))));
}

console.log("\n=== 2. LO QUE SE VE EN CADA CASILLA ===");
{
  let casillas = 0, mal = { verde: 0, golpes: 0, mejor: 0, stroke: 0 }, sin = 0;
  FECHAS.forEach(({ ronda, com, course }) => {
    const antes = JSON.stringify(ronda), scores = scoresPorConcurso(ronda, course, com);
    if (JSON.stringify(ronda) !== antes) mal.verde++;   // mostrar no puede tocar la fecha
    ronda.results.breakdown.forEach((b, i) => {
      if (!conNetos(scores[i])) { sin++; return; }
      if (contradice(b, scores[i])) mal.verde++;
      b.contestants.forEach((c) => scores[i][c.key].forEach((x, h) => {
        casillas++;
        if (x.gross < x.neto) mal.stroke++;
        if (!c.members.length) { if (x.gross !== grossDe(ronda, c.key)[h]) mal.golpes++; return; }
        // De parejas: el score tiene que ser de uno de los dos.
        if (b.scope === "equipo" && !c.members.some((id) => grossDe(ronda, id)[h] === x.gross)) mal.mejor++;
      }));
    });
  });
  check("todas las fechas nuevas se pueden mostrar con sus scores", sin === 0, sin ? `${sin} concursos sin scores` : `${casillas} casillas`);
  check("el verde es siempre el mejor neto del hoyo, y nadie más", mal.verde === 0, `${mal.verde} mal`);
  check("en los individuales, los golpes son los de la tarjeta", mal.golpes === 0, `${mal.golpes} mal`);
  check("en parejas, el score es de uno de los dos", mal.mejor === 0, `${mal.mejor} mal`);
  check("los strokes nunca son negativos", mal.stroke === 0, `${mal.stroke} mal`);
}

console.log("\n=== 3. GRUPOS: CUENTA EL SCORE DE QUIEN JUGÓ ESE CONCURSO ===");
{
  const plano = (id, hcp, dif = 0) => ({ id, name: id, hcp, gross: INKAS.pars.map((p) => p + dif) });
  const gvg = (teams, com = { ...COM, rulePct: 100 }) => {
    const r = consolidar({ id: "r", courseId: "losinkas", teams }, com, INKAS), i = r.results.breakdown.findIndex((b) => b.name === "Grupos vs. Grupos");
    return { b: r.results.breakdown[i], s: scoresPorConcurso(r, INKAS, com)[i] };
  };
  // 4+3+3: en el de 4 sale A4 por sorteo, aunque hizo dos bajo par en todos los hoyos.
  const conSorteo = gvg([{ id: 1, start: 1, players: [plano("A1", 0), plano("A2", 0, 1), plano("A3", 0, 1), plano("A4", 0, -2)], pairs: [["A1", "A2"], ["A3", "A4"]], fueraGvG: ["A4"] },
    { id: 2, start: 1, players: ["B1", "B2", "B3"].map((x) => plano(x, 0, 1)), pairs: [] }, { id: 3, start: 1, players: ["C1", "C2", "C3"].map((x) => plano(x, 0, 2)), pairs: [] }]);
  check("el que salió por sorteo no pone su score", igual(conSorteo.s.T1.map((x) => x.gross), INKAS.pars), conSorteo.s.T1.map((x) => x.gross).join(" "));
  check("y el grupo anota con el del que sí contó", conSorteo.b.contestants.find((c) => c.key === "T1").points.every((v) => v === 1));
  // 4+3: al de 3 se le presta A1, que hizo el par en todo.
  const conPrestado = gvg([{ id: 1, start: 1, players: [plano("A1", 0), plano("A2", 0, 1), plano("A3", 0, 1), plano("A4", 0, 1)], pairs: [["A1", "A2"], ["A3", "A4"]] },
    { id: 2, start: 1, loanPlayerId: "A1", players: ["B1", "B2", "B3"].map((x) => plano(x, 0, 2)), pairs: [] }]);
  check("el prestado pone su score en el grupo de 3", igual(conPrestado.s.T2.map((x) => x.gross), INKAS.pars));
  // Dos con el mismo neto, uno con stroke y otro sin: se ve el de menos golpes.
  const empate = gvg([{ id: 1, start: 1, players: [plano("A1", 18, 1), plano("A2", 0, 0), plano("A3", 0, 3)], pairs: [] }, { id: 2, start: 1, players: ["B1", "B2", "B3"].map((x) => plano(x, 0, 3)), pairs: [] }]);
  check("si dos del grupo empatan el mejor neto, se ve el de menos golpes", empate.s.T1.every((x, h) => x.gross === INKAS.pars[h] && x.neto === INKAS.pars[h]));
}

console.log("\n=== 4. STROKES Y REGLA 8 ===");
{
  // Ana juega de 0 y Beto de 18: recibe uno en cada hoyo. Regla 8 en los par 3 del 4 y el 13.
  const jugar = (golpesBeto, com) => {
    const teams = [{ id: 1, start: 1, pairs: [], players: [{ id: "a", name: "Ana", hcp: 0, gross: INKAS.pars.map((p) => p + 1) }, { id: "b", name: "Beto", hcp: 18, gross: golpesBeto }, { id: "c", name: "Carla", hcp: 0, gross: INKAS.pars.map((p) => p + 3) }] }];
    return scoresPorConcurso(consolidar({ id: "r", courseId: "losinkas", teams }, com, INKAS), INKAS, com)[0].b.map((x) => x.gross - x.neto);
  };
  const r8 = { ...COM, rulePct: 100, regla8: true, regla8Map: { losinkas: [4, 13] } };
  check("sin Regla 8, un stroke en cada hoyo", jugar(INKAS.pars, { ...r8, regla8: false }).every((s) => s === 1));
  const alPar = jugar(INKAS.pars, r8), arriba = jugar(INKAS.pars.map((p) => p + 1), r8);
  check("con Regla 8, quien ya hizo el par no lleva el punto en el 4 ni en el 13", alPar[3] === 0 && alPar[12] === 0 && alPar.filter((s) => s === 1).length === 16, alPar.join(" "));
  check("y quien hizo 4 en ese par 3 sí: le sirve para llegar al par", arriba[3] === 1 && arriba[12] === 1);
  const dobles = (multiStroke) => { const com = { ...COM, rulePct: 100, multiStroke };
    const teams = [{ id: 1, start: 1, pairs: [], players: [["a", 0], ["b", 27], ["c", 0]].map(([id, hcp]) => ({ id, name: id, hcp, gross: INKAS.pars.map((p) => p + 1) })) }];
    return scoresPorConcurso(consolidar({ id: "r", courseId: "losinkas", teams }, com, INKAS), INKAS, com)[0].b.map((x) => x.gross - x.neto); };
  check("con 27 de ventaja: uno por hoyo, o dos en los nueve más difíciles si la comunidad lo permite",
    dobles(false).every((s) => s === 1) && igual(dobles(true), INKAS.strokes.map((si) => (si <= 9 ? 2 : 1))), dobles(true).join(" "));
}

console.log("\n=== 5. FECHAS VIEJAS ===");
{
  const con = FECHAS.filter((f) => f.ev.teams.length > 1);
  const cambio = con.map((f) => ({ ...f, scores: scoresPorConcurso(f.ronda, f.course, { ...f.com, rulePct: f.com.rulePct === 100 ? 75 : 100, regla8: !f.com.regla8, multiStroke: !f.com.multiStroke }) }));
  check("si la comunidad cambió sus reglas después, la fecha sigue con las suyas", cambio.every((f) => f.scores.every(conNetos)));
  check("una fecha sin reglas guardadas usa las de la comunidad", con.every((f) => { const r = copia(f.ronda); delete r.results.rules; return scoresPorConcurso(r, f.course, f.com).every(conNetos); }));

  // A la cancha le corrigieron los índices después de jugar: hay concursos que ya no se pueden rehacer.
  let enteros = 0, soloGolpes = 0, conPuntos = 0, contradicen = 0, golpesMal = 0;
  con.forEach(({ ronda, com }) => {
    const nueva = canchaDeLaFecha({ ...INKAS, strokes: mezclar(INKAS.strokes) }, ronda.recorrido);
    scoresPorConcurso(ronda, nueva, com).forEach((s, i) => {
      const b = ronda.results.breakdown[i];
      if (!s) { conPuntos++; if (!b.contestants[0].members.length) golpesMal++; return; }
      if (conNetos(s)) { enteros++; if (contradice(b, s)) contradicen++; return; }
      soloGolpes++;
      if (b.contestants.some((c) => c.members.length || !igual(s[c.key], grossDe(ronda, c.key).map((gross) => ({ gross, neto: null }))))) golpesMal++;
    });
  });
  check("con otros índices, nunca se ve un neto que contradiga lo que se pagó", contradicen === 0 && enteros + soloGolpes + conPuntos > 0, `${enteros} enteros · ${soloGolpes} con los golpes sin strokes · ${conPuntos} con puntos`);
  check("los individuales muestran al menos los golpes; parejas y grupos quedan con los puntos", golpesMal === 0 && soloGolpes > 0 && conPuntos > 0);

  // Una regla que cambió para un solo concurso no se lleva a los demás.
  const f = con.find((x) => x.ronda.results.breakdown.length > 4), r = copia(f.ronda), i = r.results.breakdown.findIndex((b) => b.name === "Grupos vs. Grupos");
  r.results.breakdown[i].contestants[0].points = r.results.breakdown[i].contestants[0].points.map((v) => 1 - v);
  const s = scoresPorConcurso(r, f.course, f.com);
  check("si solo Grupos vs. Grupos se jugó con otra regla, los demás conservan sus scores", s[i] === null && s.every((x, k) => k === i || conNetos(x)));
}

console.log("\n=== 6. SIN DATOS PARA REHACERLA, NO SE CAE ===");
{
  const { ronda, com, course } = FECHAS.find((f) => f.ev.teams.length > 1);
  const sinCancha = scoresPorConcurso(ronda, undefined, com);
  check("sin la cancha: los golpes en los individuales y los puntos en los demás", sinCancha.every((s, i) => (ronda.results.breakdown[i].contestants[0].members.length ? s === null : Object.values(s).every((l) => l.length === 18 && l.every((x) => x.neto === null && x.gross > 0)))));
  const rota = copia(ronda); rota.teams[0].players[0].gross = null;
  check("con una tarjeta que falta tampoco se cae", Array.isArray(scoresPorConcurso(rota, course, com)));
  check("ni sin equipos, sin fecha o sin comunidad", scoresPorConcurso({ ...ronda, teams: undefined }, course, com).every((s) => s === null) && igual(scoresPorConcurso(null, course, com), []) && Array.isArray(scoresPorConcurso(ronda, course, null)));
}

console.log(`\nRESULTADO: ${fallos === 0 ? "todo correcto" : fallos + " fallo(s)"}`);
process.exit(fallos ? 1 : 0);
