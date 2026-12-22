// Reglas propias de un evento: un evento de la comunidad que se juega con otro
// porcentaje, otro token, otros caminos, Medal o Regla 8, sin tocar las reglas
// de la comunidad ni a los demás eventos.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../frontend/src/App.jsx", import.meta.url), "utf8");
const motor = src.slice(src.indexOf("const rnd = (x) =>"), src.indexOf("function SimpleResults"));
const whatsapp = src.slice(src.indexOf("const waMoney ="), src.indexOf("\n}\n", src.indexOf("function roundShareText")) + 3);
const { computeEvent, conReglasDelEvento, reglasParaCalcular, formDeReglas, reglasDeForm, soloNumero, fichasDeReglas, textoReglas, mismasReglas, roundShareText } =
  new Function(`${motor};${whatsapp}; return { computeEvent, conReglasDelEvento, reglasParaCalcular, formDeReglas, reglasDeForm, soloNumero, fichasDeReglas, textoReglas, mismasReglas, roundShareText };`)();
const fusion = src.slice(src.indexOf("function mergeEventPair"), src.indexOf("/* ---- GUARDIÁN DE VERSIÓN"));
const { mergeEvents } = new Function(`${fusion}; return { mergeEvents };`)();

let fallos = 0;
const check = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const cerca = (a, b) => Math.abs(a - b) < 1e-9;

const INKAS = { id: "losinkas", name: "Golf Los Inkas",
  pars:    [4, 4, 5, 3, 4, 3, 4, 5, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4],
  strokes: [9, 13, 5, 15, 1, 17, 11, 3, 7, 8, 10, 14, 18, 12, 2, 4, 16, 6] };
const KFB = { id: "k", name: "KFB", currency: "S/.", admin: "ana", admins: ["luis"], members: ["ana", "luis", "pepe", "juan"],
  armado: "4y3", rulePct: 75, tokenValue: 5, bet: { front: 2, back: 2, match: 3, bye: 1 }, medal: { tokens: 0, rulePct: 100 },
  regla8: true, regla8Map: { losinkas: [4, 13], asia: [5] }, multiStroke: false };
const foto = JSON.stringify(KFB);

console.log("=== 1. LAS REGLAS QUE VALEN EN CADA EVENTO ===");
{
  check("sin reglas propias, valen las de la comunidad (la misma, sin copiarla)", conReglasDelEvento(KFB, { id: "e" }) === KFB);
  check("ni cuando se volvió a las de la comunidad", conReglasDelEvento(KFB, { id: "e", reglasPropias: null }) === KFB);
  const propias = reglasDeForm({ ...formDeReglas(KFB), rulePct: "100", tokenValue: "20" }, KFB, "losinkas");
  const c = conReglasDelEvento(KFB, { id: "e", reglasPropias: propias });
  check("con reglas propias, valen las del evento", c.rulePct === 100 && c.tokenValue === 20, `${c.rulePct}% · token ${c.tokenValue}`);
  check("lo que no se cambió queda como en la comunidad", igual(c.bet, KFB.bet) && c.regla8 === true && igual(c.regla8Map.losinkas, [4, 13]));
  check("la moneda, los miembros, los administradores y el armado son los de la comunidad",
    c.currency === "S/." && igual(c.members, KFB.members) && c.admin === "ana" && igual(c.admins, ["luis"]) && c.armado === "4y3");
  // La fila de eventos la escribe cualquiera que anote: de ahí solo se toman reglas.
  const colado = conReglasDelEvento(KFB, { id: "e", reglasPropias: { ...propias, admin: "intruso", admins: ["intruso"], members: ["intruso"], currency: "$", armado: "4" } });
  check("y nada más que reglas: un evento no puede cambiar quién administra",
    colado.admin === "ana" && igual(colado.admins, ["luis"]) && igual(colado.members, KFB.members) && colado.currency === "S/." && colado.armado === "4y3");
  check("la comunidad no se toca", JSON.stringify(KFB) === foto);
  const r = reglasParaCalcular(c, "losinkas");
  check("el motor recibe las del evento, con los hoyos de la Regla 8 de esa cancha",
    r.rulePct === 100 && r.tokenValue === 20 && igual(r.regla8Holes, [4, 13]) && r.currency === "S/.", JSON.stringify(r.regla8Holes));
}

console.log("\n=== 2. LO QUE SE ESCRIBE EN EL FORMULARIO ===");
{
  const f = formDeReglas(KFB);
  const con = (cambios) => reglasDeForm({ ...f, ...cambios }, KFB, "losinkas");
  check("un campo en blanco vale lo de la comunidad, no 0", con({ rulePct: "" }).rulePct === 75 && con({ tokenValue: "" }).tokenValue === 5);
  check("lo mismo con algo que no es un número", con({ rulePct: "." }).rulePct === 75 && con({ front: "abc" }).bet.front === 2);
  check("un 0 escrito sí es un 0 (sin Bye, sin strokes)", con({ bye: "0" }).bet.bye === 0 && con({ rulePct: "0" }).rulePct === 0);
  check("la coma del celular vale como punto", con({ tokenValue: "2,5" }).tokenValue === 2.5);
  check("un negativo no pasa", con({ tokenValue: "-5" }).tokenValue === 5);
  check("la Regla 8 guarda solo los hoyos de la cancha del evento, en orden",
    igual(con({ regla8Map: { losinkas: [13, 4, 8], asia: [5] } }).regla8Map, { losinkas: [4, 8, 13] }));
  check("al teclear: solo números y un punto", soloNumero("1a2,5.0") === "12.50" && soloNumero("S/.20") === ".20" && soloNumero("-7") === "7" && soloNumero("") === "",
    [soloNumero("1a2,5.0"), soloNumero("-7")].join(" · "));
  const vieja = { id: "v", name: "Vieja", rulePct: 85, tokenValue: 5, bet: { front: 2, back: 2, match: 3, bye: 1 } };
  check("una comunidad vieja, sin Medal ni Regla 8 guardados, abre igual",
    formDeReglas(vieja).medalTokens === 0 && formDeReglas(vieja).medalPct === 100 && formDeReglas(vieja).regla8 === false);
  check("y si no se cambia nada, son las mismas", mismasReglas(reglasDeForm(formDeReglas(vieja), vieja, "losinkas"), vieja, "losinkas"));
}

console.log("\n=== 3. ¿SON DISTINTAS? QUÉ CAMBIA ===");
{
  const f = formDeReglas(KFB);
  const con = (cambios) => reglasDeForm({ ...f, ...cambios }, KFB, "losinkas");
  check("sin tocar nada, son las de la comunidad: el evento no guarda nada propio", mismasReglas(con({}), KFB, "losinkas"));
  check("tocar un campo y dejarlo igual, también", mismasReglas(con({ tokenValue: "5", rulePct: "75.0" }), KFB, "losinkas"));
  for (const [que, cambios] of [["el porcentaje", { rulePct: "100" }], ["el token", { tokenValue: "10" }], ["un camino", { match: "4" }],
    ["el Medal", { medalTokens: "2" }], ["los strokes por hoyo", { multiStroke: true }], ["apagar la Regla 8", { regla8: false }],
    ["los hoyos de la Regla 8", { regla8Map: { losinkas: [4] } }]]) {
    check(`cambiar ${que} se nota`, !mismasReglas(con(cambios), KFB, "losinkas"));
  }
  check("los hoyos de la Regla 8 de OTRA cancha no cuentan", mismasReglas(con({ regla8Map: { losinkas: [4, 13], asia: [16] } }), KFB, "losinkas"));
  const fichas = fichasDeReglas(con({ rulePct: "100", medalTokens: "2", regla8: false }), "losinkas", "S/.", KFB);
  const cambian = fichas.filter((x) => x.cambia);
  check("marca solo lo que cambia y cómo es en la comunidad", igual(cambian.map((x) => [x.txt, x.antes]),
    [["Hándicap 100%", "Hándicap 75%"], ["Medal 2 (100%)", "Sin Medal"], ["Sin Regla 8", "Regla 8: hoyos 4 y 13"]]), cambian.map((x) => `${x.txt} ← ${x.antes}`).join(" · "));
  check("lo apagado que también está apagado allá no se nombra", !fichas.some((x) => /Máximo/.test(x.txt)));
  const t = textoReglas(con({ rulePct: "100", tokenValue: "2.5", regla8Map: { losinkas: [4, 8, 13] } }), "losinkas", "S/.");
  check("en una frase, para los mensajes", t === "Hándicap 100% · Token S/.2.5 · Front 2, Back 2, Match 3, Bye 1 · Regla 8: hoyos 4, 8 y 13", t);
  check("con un solo hoyo, en singular", /Regla 8: hoyo 4$/.test(textoReglas(con({ regla8Map: { losinkas: [4] } }), "losinkas", "S/.")));
}

// Cuatro jugadores con hándicaps distintos y tarjetas parejas.
const par = INKAS.pars;
const G = (dif) => par.map((p, i) => p + (dif[i % dif.length]));
const EVENTO = { id: "ev", courseId: "losinkas", date: "2026-12-20", teams: [{ id: 1, start: 1, pairs: [["ana", "luis"], ["pepe", "juan"]],
  players: [
    { id: "ana", name: "Ana", hcp: 4, gross: G([0, 1, 0, 1]) }, { id: "luis", name: "Luis", hcp: 12, gross: G([1, 1, 0]) },
    { id: "pepe", name: "Pepe", hcp: 18, gross: G([1, 2, 1, 1, 0]) }, { id: "juan", name: "Juan", hcp: 9, gross: G([1, 0, 1, 0, 2]) }] }] };
const jugar = (com) => computeEvent(JSON.parse(JSON.stringify(EVENTO)), INKAS, reglasParaCalcular(com, "losinkas"));
const plata = (res) => Object.fromEntries(res.rows.map((r) => [r.id, r.totalMoney]));
const suma = (res) => res.rows.reduce((s, r) => s + r.totalMoney, 0);
const conCambios = (cambios) => conReglasDelEvento(KFB, { reglasPropias: reglasDeForm({ ...formDeReglas(KFB), ...cambios }, KFB, "losinkas") });

console.log("\n=== 4. LA PLATA SALE CON LAS REGLAS DEL EVENTO ===");
{
  const base = jugar(KFB);
  check("con las de la comunidad, alguien gana y la plata cuadra en 0", Object.values(plata(base)).some((v) => v > 0) && cerca(suma(base), 0), JSON.stringify(plata(base)));
  const x4 = jugar(conCambios({ tokenValue: "20" }));
  check("token de 20 en vez de 5: la misma fecha paga exactamente 4 veces",
    base.rows.every((r) => cerca(plata(x4)[r.id], r.totalMoney * 4)), JSON.stringify(plata(x4)));
  check("y los resultados guardan ese token", x4.tokenValue === 20);
  const al100 = jugar(conCambios({ rulePct: "100" }));
  check("al 100% en vez de 75%, el que tiene más hándicap recibe más strokes y la plata cambia",
    !igual(plata(al100), plata(base)) && al100.rules.rulePct === 100, JSON.stringify(plata(al100)));
  check("y sigue cuadrando en 0", cerca(suma(al100), 0));
  const conMedal = jugar(conCambios({ medalTokens: "3" }));
  const hayMedal = (res) => res.rows.some((r) => r.contests.some((c) => c.medal));
  check("con Medal solo en este evento, aparece el Medal", hayMedal(conMedal) && !hayMedal(base));
  check("y sigue cuadrando en 0", cerca(suma(conMedal), 0));
  const sinCaminos = jugar(conCambios({ front: "0", back: "0", match: "1", bye: "0", regla8: false }));
  check("solo el Match, a un camino", sinCaminos.rules.regla8 === false && cerca(suma(sinCaminos), 0), JSON.stringify(plata(sinCaminos)));
  // Volver a las de la comunidad deja la fecha exactamente como si nunca las hubiera tenido.
  check("al volver a las de la comunidad, el resultado es el de siempre", igual(jugar(conReglasDelEvento(KFB, { reglasPropias: null })), base));
}

console.log("\n=== 5. DOS CELULARES A LA VEZ ===");
{
  const golpes = (n) => ({ ana: Array(18).fill(n) });
  const inicial = { id: "e1", communityId: "k", _rev: 5, status: "jugando", registered: ["ana"], groups: [{ id: 1, playerIds: ["ana"], hcps: { ana: 4 }, scores: {} }] };
  const propias = reglasDeForm({ ...formDeReglas(KFB), tokenValue: "20" }, KFB, "losinkas");
  // El organizador cambia las reglas; el anotador, sin saberlo todavía, sigue anotando.
  const organiza = { ...inicial, _rev: 6, reglasPropias: propias, reglasAt: 2000, reglasPor: "ana" };
  const anota = { ...inicial, _rev: 24, groups: [{ ...inicial.groups[0], scores: golpes("4") }] };
  for (const [quien, a, b] of [["el del organizador", organiza, anota], ["el del anotador", anota, organiza]]) {
    const [m] = mergeEvents([a], [b]);
    check(`el cambio de reglas no se pierde aunque el otro anote más (guarda ${quien})`, m.reglasPropias && m.reglasPropias.tokenValue === 20 && m.reglasPor === "ana");
    check("ni se pierde un golpe", igual(m.groups[0].scores.ana, golpes("4").ana));
  }
  // Volver a las de la comunidad también es un cambio, y también manda si es el último.
  const conViejas = { ...anota, _rev: 40, reglasPropias: propias, reglasAt: 2000, reglasPor: "ana" };
  const vuelve = { ...organiza, _rev: 7, reglasPropias: null, reglasAt: 3000, reglasPor: "luis" };
  for (const [a, b] of [[conViejas, vuelve], [vuelve, conViejas]]) {
    const [m] = mergeEvents([a], [b]);
    check("si lo último fue volver a las de la comunidad, las propias no reviven", m.reglasPropias === null && conReglasDelEvento(KFB, m) === KFB);
  }
  const [normal] = mergeEvents([anota], [inicial]);
  check("a un evento normal no se le agrega nada", !("reglasPropias" in normal) && !("reglasAt" in normal));
}

console.log("\n=== 6. EL MENSAJE DE WHATSAPP ===");
{
  const fecha = (extra) => ({ ...EVENTO, eventName: "Clásico", results: jugar(conCambios({ tokenValue: "20" })), ...extra });
  const propias = reglasDeForm({ ...formDeReglas(KFB), tokenValue: "20" }, KFB, "losinkas");
  const con = roundShareText(fecha({ reglasPropias: propias }), { communityName: "KFB", courseName: "Los Inkas", currency: "S/." });
  const sin = roundShareText(fecha({}), { communityName: "KFB", courseName: "Los Inkas", currency: "S/." });
  check("si la fecha tuvo reglas propias, lo dice", /Reglas de esta fecha: Hándicap 75% · Token S\/\.20 ·/.test(con), (con.match(/⚙️[^\n]*/) || [])[0]);
  check("si no, no agrega nada", !/Reglas/.test(sin));
}

console.log(`\nRESULTADO: ${fallos === 0 ? "todo correcto" : fallos + " fallo(s)"}`);
process.exit(fallos ? 1 : 0);
