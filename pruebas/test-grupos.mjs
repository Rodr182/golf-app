// Grupos vs. Grupos según cuántos grupos de 3 y de 4 hay, y el armado de
// grupos (sugerido y al azar).
//
// La regla de la comunidad: se sale de a 4 y, si no se llena, de a 3; de 5
// solo si son justo 5. En Grupos vs. Grupos cada grupo juega con cuatro scores
// y a los grupos de 3 se les presta uno (Regla 10)… salvo que haya MÁS grupos
// de 3 que de 4 (10 = 4+3+3): ahí cada grupo juega con tres y en cada grupo de
// 4 sale uno, por sorteo. Quien sale sigue jugando y cobrando todo lo demás.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../frontend/src/App.jsx", import.meta.url), "utf8");
const motor = src.slice(src.indexOf("const rnd = (x) =>"), src.indexOf("function SimpleResults"));
const { gvgConTres, computeEvent } = new Function(`${motor}; return { gvgConTres, computeEvent };`)();

let fallos = 0;
const check = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const cerca = (a, b) => Math.abs(a - b) < 1e-9;

const INKAS = { id: "losinkas", name: "Golf Los Inkas",
  pars:    [4, 4, 5, 3, 4, 3, 4, 5, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4],
  strokes: [9, 13, 5, 15, 1, 17, 11, 3, 7, 8, 10, 14, 18, 12, 2, 4, 16, 6] };
const REGLAS = { rulePct: 100, tokenValue: 10, currency: "S/.", bet: { front: 2, back: 2, match: 3, bye: 1 },
  medal: { tokens: 0, rulePct: 100 }, regla8: false, regla8Holes: [], multiStroke: false };
const par = INKAS.pars;
const birdies = par.map((p) => p - 1);
const bogeys = par.map((p) => p + 1);

// Un evento con grupos de los tamaños pedidos. Todos hándicap 0 (neto = gross)
// y todos hacen par, salvo los que se indiquen.
const armar = (tamanos, golpes = {}, extra = {}) => {
  let n = 0;
  const teams = tamanos.map((t, i) => ({
    id: i + 1, start: 1, pairs: [],
    players: Array.from({ length: t }, () => {
      const id = "J" + (++n);
      return { id, name: id, hcp: 0, gross: (golpes[id] || par).slice() };
    }),
    ...(extra[i + 1] || {}),
  }));
  teams.forEach((t) => { if (t.players.length === 4) t.pairs = [[t.players[0].id, t.players[1].id], [t.players[2].id, t.players[3].id]]; });
  return { id: "ev", courseId: INKAS.id, date: "2026-12-20", teams };
};
const calcular = (ev) => computeEvent(JSON.parse(JSON.stringify(ev)), INKAS, REGLAS);
const gvg = (res) => res.breakdown.find((b) => b.name === "Grupos vs. Grupos");
const plataGvG = (res, id) => res.rows.find((r) => r.id === id).contests.find((c) => c.name === "Grupos vs. Grupos");
const cuadra = (res) => cerca(res.rows.reduce((s, r) => s + r.totalMoney, 0), 0);
const sumaGvG = (res) => res.rows.reduce((s, r) => s + plataGvG(res, r.id).total, 0);

console.log("=== 1. ¿CUÁNDO SE JUEGA CON 3? ===");
const casos = [
  [[4, 3, 3], true, "10 = 4+3+3: más grupos de 3 → con 3"],
  [[4, 3, 3, 3], true, "13 = 4+3+3+3 → con 3"],
  [[4, 4, 3, 3, 3], true, "17 = 4+4+3+3+3 → con 3"],
  [[3, 3, 3], true, "9 = 3+3+3 → con 3 (antes se prestaba de otro grupo de 3)"],
  [[3, 3], true, "6 = 3+3 → con 3"],
  [[4, 3], false, "7 = 4+3: empate → préstamo, como hoy"],
  [[4, 4, 3, 3], false, "14 = 4+4+3+3: empate → préstamo"],
  [[4, 4, 3], false, "11 = 4+4+3: más de 4 → préstamo"],
  [[4, 4, 4, 3], false, "15 = 4+4+4+3 → préstamo"],
  [[4, 4], false, "8 = 4+4: nadie presta ni sale"],
  [[3], false, "un solo grupo: no hay Grupos vs. Grupos"],
  [[5, 3], true, "5+3 (armado a mano): más de 3 que de 4 → con 3"],
  [[5, 4, 3], false, "5+4+3: empate → préstamo"],
];
for (const [t, esperado, txt] of casos) check(txt, gvgConTres(t) === esperado);

console.log("\n=== 2. 10 = 4+3+3: EN EL GRUPO DE 4 SALE UNO (SORTEO) ===");
{
  // J4 hace birdie en todos los hoyos; el resto, par. J4 es el sorteado.
  const ev = armar([4, 3, 3], { J4: birdies }, { 1: { fueraGvG: ["J4"] } });
  const r = calcular(ev);
  const b = gvg(r);
  const g1 = b.contestants.find((c) => c.key === "T1");
  check("Grupos vs. Grupos marca que cada grupo juega con 3", b.meta.conTres === true);
  check("el Grupo 1 juega sin J4, y lo dice: «sin J4 (sorteo)»", g1.nota === "sin J4 (sorteo)", g1.nota);
  check("los grupos de 3 no reciben a nadie prestado", b.contestants.filter((c) => c.key !== "T1").every((c) => !c.nota));
  check("sin los birdies de J4, los tres grupos empatan cada hoyo (punto para todos)", b.contestants.every((c) => c.points.every((v) => v === 1)));
  check("y Grupos vs. Grupos no mueve plata", r.rows.every((x) => cerca(plataGvG(r, x.id).total, 0)));
  check("J4 ve que su score no contó (sorteo)", plataGvG(r, "J4").nota === "su score no contó (sorteo)");
  check("el resto no tiene esa nota", r.rows.filter((x) => x.id !== "J4").every((x) => !plataGvG(r, x.id).nota));
  const ig = r.rows.find((x) => x.id === "J4").contests.find((c) => c.name === "Individual general");
  check("J4 sigue jugando lo demás: gana el Individual general", ig && ig.total > 0, String(ig?.total));
  check("la plata del día cuadra en 0", cuadra(r));
}
{
  // Si el sorteado es otro (J1), los birdies de J4 sí cuentan para su grupo.
  const r = calcular(armar([4, 3, 3], { J4: birdies }, { 1: { fueraGvG: ["J1"] } }));
  const g1 = gvg(r).contestants.find((c) => c.key === "T1");
  check("si sale J1, el Grupo 1 juega con J2, J3 y J4: «sin J1 (sorteo)»", g1.nota === "sin J1 (sorteo)");
  check("con los birdies de J4, el Grupo 1 gana todos los hoyos", g1.points.every((v) => v === 1));
  check("J4 no tiene nota: su score contó", !plataGvG(r, "J4").nota);
  const g1Plata = ["J1", "J2", "J3", "J4"].map((id) => plataGvG(r, id).total);
  check("los cuatro del Grupo 1 cobran lo mismo de Grupos vs. Grupos (también J1, que salió)", g1Plata.every((v) => cerca(v, g1Plata[0])) && g1Plata[0] > 0, g1Plata.join(" / "));
  check("los de los grupos de 3 pagan", ["J5", "J6", "J7", "J8", "J9", "J10"].every((id) => plataGvG(r, id).total < 0));
  check("Grupos vs. Grupos suma 0 entre todos", cerca(sumaGvG(r), 0), String(sumaGvG(r)));
  check("la plata del día cuadra en 0", cuadra(r));
}
{
  // Una fecha sin sorteo guardado (vieja): no revienta y sale el último del grupo.
  const r = calcular(armar([4, 3, 3], { J4: birdies }));
  const g1 = gvg(r).contestants.find((c) => c.key === "T1");
  check("sin sorteo guardado sale el último del grupo, y no dice «sorteo»", g1.nota === "sin J4", g1.nota);
  check("la plata del día cuadra en 0", cuadra(r));
}

console.log("\n=== 3. 13 = 4+3+3+3 Y 9 = 3+3+3 ===");
{
  const r = calcular(armar([4, 3, 3, 3], { J2: birdies }, { 1: { fueraGvG: ["J3"] } }));
  const g1 = gvg(r).contestants.find((c) => c.key === "T1");
  check("13: el Grupo 1 juega sin el sorteado (J3)", g1.nota === "sin J3 (sorteo)");
  check("13: con J2 (que sí cuenta), el Grupo 1 gana todos los hoyos", g1.points.every((v) => v === 1));
  check("13: la plata cuadra en 0", cuadra(r));
}
{
  // Antes, con 3+3+3, cada grupo recibía prestado a uno de OTRO grupo de 3.
  const r = calcular(armar([3, 3, 3], { J1: birdies }));
  const b = gvg(r);
  check("9: nadie presta ni sale, cada grupo juega con sus 3", b.contestants.every((c) => !c.nota));
  check("9: el Grupo 1 (con los birdies de J1) gana todos los hoyos", b.contestants.find((c) => c.key === "T1").points.every((v) => v === 1));
  check("9: los otros dos no ganan nada (antes se les prestaba J1 y empataban)", b.contestants.filter((c) => c.key !== "T1").every((c) => c.points.every((v) => v === 0)));
  check("9: la plata cuadra en 0", cuadra(r));
}

console.log("\n=== 4. EMPATE Y MÁS GRUPOS DE 4: PRÉSTAMO, COMO HOY ===");
{
  // 7 = 4+3. El prestado (J4, con birdies) entra con su score al grupo de 3.
  const r = calcular(armar([4, 3], { J4: birdies }, { 2: { loanPlayerId: "J4" } }));
  const b = gvg(r);
  const g2 = b.contestants.find((c) => c.key === "T2");
  check("7: no se juega con 3", !b.meta.conTres);
  check("7: el Grupo 2 juega con J4 prestado, y lo dice", g2.nota === "con J4 (prestado)", g2.nota);
  check("7: con el mismo J4 en los dos grupos, empatan cada hoyo", b.contestants.every((c) => c.points.every((v) => v === 1)));
  check("7: J4 no ve «no contó» (cobra con su grupo, no presta para cobrar doble)", !plataGvG(r, "J4").nota);
  check("7: la plata cuadra en 0", cuadra(r));
}
{
  // 14 = 4+4+3+3: cada grupo de 3 recibe a uno de un grupo de 4.
  const r = calcular(armar([4, 4, 3, 3], {}, { 3: { loanPlayerId: "J1" }, 4: { loanPlayerId: "J5" } }));
  const b = gvg(r);
  check("14: no se juega con 3", !b.meta.conTres);
  check("14: los grupos de 3 juegan con su prestado", b.contestants.find((c) => c.key === "T3").nota === "con J1 (prestado)" && b.contestants.find((c) => c.key === "T4").nota === "con J5 (prestado)");
  check("14: la plata cuadra en 0", cuadra(r));
}
{
  // 11 = 4+4+3, y un grupo de 5 en otra fecha: igual que siempre.
  const r = calcular(armar([4, 4, 3]));
  check("11: el grupo de 3 recibe prestado al primero de un grupo de 4 si no se eligió", gvg(r).contestants.find((c) => c.key === "T3").nota === "con J1 (prestado)");
  const r5 = calcular(armar([5, 4], {}, { 1: { dropPlayerId: "J2" } }));
  check("5+4: en el grupo de 5 sale el elegido", gvg(r5).contestants.find((c) => c.key === "T1").nota === "sin J2");
  check("5+4: J2 ve que su score no contó (sin «sorteo»: lo eligieron)", plataGvG(r5, "J2").nota === "su score no contó");
  check("5+4: la plata cuadra en 0", cuadra(r5));
}

console.log("\n=== 5. ARMADOS A MANO CON UN GRUPO DE 5 ===");
{
  // 5+3+3: más grupos de 3 que de 4 → el de 5 juega con 3: salen dos.
  const r = calcular(armar([5, 3, 3], {}, { 1: { fueraGvG: ["J1", "J5"] } }));
  check("5+3+3: en el grupo de 5 salen los dos sorteados", gvg(r).contestants.find((c) => c.key === "T1").nota === "sin J1, J5 (sorteo)");
  check("5+3+3: la plata cuadra en 0", cuadra(r));
  const r2 = calcular(armar([5, 3, 3], {}, { 1: { dropPlayerId: "J2" } }));
  check("5+3+3 sin sorteo: sale el elegido para el grupo de 5 y el último", gvg(r2).contestants.find((c) => c.key === "T1").nota === "sin J2, J5");
}

console.log("\n=== 6. ARMADO DE GRUPOS: LA REGLA DE LA COMUNIDAD ===");
// Se toman de la app: el armado sugerido, el armado al azar y la regla de cada comunidad.
const ini = src.indexOf("const shuffleIds = (arr) => {");
const barajar = src.slice(ini, src.indexOf("};", ini) + 2);
const armadoSrc = src.slice(src.indexOf("function armadoSugerido"), src.indexOf("/* Miembros de la comunidad en orden alfabético"));
const { armadoSugerido, armarGruposAlAzar, modoArmado, textoArmado, MODOS_ARMADO } =
  new Function(`${barajar}\n${armadoSrc}; return { armadoSugerido, armarGruposAlAzar, modoArmado, textoArmado, MODOS_ARMADO };`)();
{
  // La tabla del usuario: juegan todos; de a 4 y, si no se llena, de a 3; de 5 solo con 5.
  const TABLA = {
    3: [3], 4: [4], 5: [5], 6: [3, 3], 7: [4, 3], 8: [4, 4], 9: [3, 3, 3], 10: [4, 3, 3], 11: [4, 4, 3],
    12: [4, 4, 4], 13: [4, 3, 3, 3], 14: [4, 4, 3, 3], 15: [4, 4, 4, 3], 16: [4, 4, 4, 4], 17: [4, 4, 3, 3, 3],
    18: [4, 4, 4, 3, 3], 19: [4, 4, 4, 4, 3], 20: [4, 4, 4, 4, 4], 21: [4, 4, 4, 3, 3, 3],
  };
  const malos = Object.entries(TABLA).filter(([n, esperado]) => !igual(armadoSugerido(+n, "4y3"), { grupos: esperado, espera: 0 }));
  check("4 y 3: de 3 a 21 jugadores, todos juegan con la tabla de la comunidad", malos.length === 0,
    malos.map(([n]) => `${n} → ${JSON.stringify(armadoSugerido(+n, "4y3"))}`).join("; "));
  check("4 y 3 es la regla por defecto", igual(armadoSugerido(10), armadoSugerido(10, "4y3")));
  let soloUnCinco = true, sinGruposChicos = true;
  for (let n = 3; n <= 40; n++) {
    const { grupos } = armadoSugerido(n, "4y3");
    if (grupos.includes(5) && n !== 5) soloUnCinco = false;
    if (grupos.some((t) => t < 3 || t > 5) || grupos.reduce((x, y) => x + y, 0) !== n) sinGruposChicos = false;
  }
  check("4 y 3: hasta 40 jugadores, nunca un grupo de 5 salvo con 5 justos", soloUnCinco);
  check("4 y 3: hasta 40 jugadores, todos los grupos de 3 a 5 y nadie fuera", sinGruposChicos);
  check("hay más grupos de 3 que de 4 → Grupos vs. Grupos con 3 (10, 13, 9)",
    [10, 13, 9].every((n) => gvgConTres(armadoSugerido(n, "4y3").grupos)) && ![7, 11, 14].some((n) => gvgConTres(armadoSugerido(n, "4y3").grupos)));

  // Las otras dos reglas que puede elegir la comunidad.
  check("4 y 3 o 5: con 13 → 4, 4 y 5", igual(armadoSugerido(13, "4y3o5"), { grupos: [4, 4, 5], espera: 0 }));
  check("4 y 3 o 5: con 9 → 4 y 5", igual(armadoSugerido(9, "4y3o5"), { grupos: [4, 5], espera: 0 }));
  check("4 y 3 o 5: con 10 → 4, 3 y 3", igual(armadoSugerido(10, "4y3o5"), { grupos: [4, 3, 3], espera: 0 }));
  check("solo de 4: con 13 → 3 grupos de 4 y 1 espera", igual(armadoSugerido(13, "solo4"), { grupos: [4, 4, 4], espera: 1 }));
  check("solo de 4: con 10 → 2 grupos de 4 y 2 esperan", igual(armadoSugerido(10, "solo4"), { grupos: [4, 4], espera: 2 }));
  check("solo de 4: con 11 → 4, 4 y 3 (sobran justo tres)", igual(armadoSugerido(11, "solo4"), { grupos: [4, 4, 3], espera: 0 }));
  check("con menos de 3 no se arma nada", armadoSugerido(2).grupos.length === 0 && armadoSugerido(2).espera === 2);
  check("el texto del armado: 10 → «1 grupo de 4 · 2 grupos de 3»", textoArmado(armadoSugerido(10).grupos) === "1 grupo de 4 · 2 grupos de 3", textoArmado(armadoSugerido(10).grupos));
  check("las tres reglas tienen su nombre para Reglas", igual(Object.keys(MODOS_ARMADO), ["4y3", "4y3o5", "solo4"]));

  // La regla de cada comunidad, incluidas las que solo tienen la casilla vieja.
  check("comunidad sin nada configurado → 4 y 3", modoArmado({}) === "4y3" && modoArmado(null) === "4y3");
  check("casilla vieja «Priorizar grupos de 4» marcada → 4 y 3 (juegan todos)", modoArmado({ prefer4: true }) === "4y3");
  check("casilla vieja desmarcada → completar con 3 o con 5", modoArmado({ prefer4: false }) === "4y3o5");
  check("la regla nueva manda sobre la casilla vieja", modoArmado({ armado: "solo4", prefer4: false }) === "solo4" && modoArmado({ armado: "4y3", prefer4: false }) === "4y3");
  check("una regla desconocida no rompe nada → 4 y 3", modoArmado({ armado: "de7" }) === "4y3");
}

console.log("\n=== 7. GRUPOS AL AZAR ===");
{
  const inscritos = Array.from({ length: 13 }, (_, i) => "P" + (i + 1));
  const { grupos, espera } = armarGruposAlAzar(inscritos, "4y3");
  const todos = grupos.flat();
  check("13 al azar → 4, 3, 3 y 3", igual(grupos.map((g) => g.length), [4, 3, 3, 3]), JSON.stringify(grupos.map((g) => g.length)));
  check("13 al azar: juegan los 13, nadie repetido, nadie espera",
    todos.length === 13 && new Set(todos).size === 13 && inscritos.every((id) => todos.includes(id)) && espera.length === 0);

  // Solo de 4: esperan los ÚLTIMOS en inscribirse, como en el armado a mano.
  const r = armarGruposAlAzar(inscritos, "solo4");
  check("solo de 4 al azar: espera el último inscrito (P13)", igual(r.espera, ["P13"]) && !r.grupos.flat().includes("P13"));
  check("solo de 4 al azar: los otros 12 en 3 grupos de 4", igual(r.grupos.map((g) => g.length), [4, 4, 4]) && new Set(r.grupos.flat()).size === 12);

  // Con un barajado fijo se ve el reparto exacto: en orden, primero los grupos de 4.
  const fijo = armarGruposAlAzar(["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"], "4y3", (a) => a.slice().reverse());
  check("el reparto sigue el barajado: 10 → [J I H G] [F E D] [C B A]", igual(fijo.grupos, [["J", "I", "H", "G"], ["F", "E", "D"], ["C", "B", "A"]]), JSON.stringify(fijo.grupos));

  // Que de verdad sea al azar: en 400 sorteos, cada uno cae alguna vez en el
  // grupo de 4 y no siempre salen los mismos grupos.
  const enGrupoDe4 = new Map(inscritos.map((id) => [id, 0]));
  const distintos = new Set();
  for (let i = 0; i < 400; i++) {
    const { grupos: gs } = armarGruposAlAzar(inscritos, "4y3");
    gs[0].forEach((id) => enGrupoDe4.set(id, enGrupoDe4.get(id) + 1));
    distintos.add(JSON.stringify(gs.map((g) => g.slice().sort())));
  }
  check("al azar: los 13 caen alguna vez en el grupo de 4", [...enGrupoDe4.values()].every((v) => v > 0), JSON.stringify([...enGrupoDe4.values()]));
  check("al azar: casi nunca se repite el mismo armado", distintos.size > 350, `${distintos.size} armados distintos en 400`);
  // El sorteo no toca la lista de inscritos.
  check("la lista de inscritos queda igual", igual(inscritos, Array.from({ length: 13 }, (_, i) => "P" + (i + 1))));
}

console.log("\n=== 8. EL SORTEO NO SE PIERDE ENTRE CELULARES ===");
{
  // Mientras quien organiza sortea en su celular, un anotador corrige un hoyo en
  // el suyo y guarda después (con un _rev más alto). Al juntar las dos versiones
  // tienen que quedar las dos cosas: la corrección y el sorteo.
  const fus = src.slice(src.indexOf("function mergeEventPair"), src.indexOf("/* ---- GUARDIÁN DE VERSIÓN"));
  const { mergeEvents } = new Function(`${fus}; return { mergeEvents };`)();
  const base = () => ({ id: "ev1", name: "Sábado", status: "jugando", registered: ["A", "B", "C", "D"], regAt: {}, unregAt: {},
    groups: [{ id: 1, start: 1, playerIds: ["A", "B", "C", "D"], hcps: {}, scores: { A: new Array(18).fill(4) } }] });
  const conSorteo = base(); conSorteo._rev = 7;
  conSorteo.groups[0] = { ...conSorteo.groups[0], fueraGvG: ["C"], fueraGvGEl: "2026-12-20T15:00:00Z", fueraGvGPor: "ORG" };
  const conCorreccion = base(); conCorreccion._rev = 8;
  conCorreccion.groups[0].scores = { A: [5, ...new Array(17).fill(4)] };
  for (const [nom, a, b] of [["el sorteo es local", [conSorteo], [conCorreccion]], ["la corrección es local", [conCorreccion], [conSorteo]]]) {
    const [ev] = mergeEvents(a, b);
    const g = ev.groups[0];
    check(`${nom}: queda el sorteo, con quién lo hizo`, JSON.stringify(g.fueraGvG) === '["C"]' && g.fueraGvGPor === "ORG", JSON.stringify(g.fueraGvG));
    check(`${nom}: y queda la corrección del hoyo 1`, g.scores.A[0] === 5, String(g.scores.A[0]));
  }
}

console.log(fallos ? `\nRESULTADO: ${fallos} cosa(s) fallaron` : "\nRESULTADO: todo correcto");
process.exit(fallos ? 1 : 0);
