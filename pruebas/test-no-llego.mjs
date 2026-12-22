// Alguien no llegó y ya hay golpes anotados en varios grupos: sacarlo, pasar a alguien
// a otro grupo, cambiarlo por otro o arrepentirse, mientras los demás celulares siguen
// anotando. Nadie reaparece ni queda en dos grupos, y no se pierde un solo golpe.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../frontend/src/App.jsx", import.meta.url), "utf8");
const fusion = src.slice(src.indexOf("function mergeEventPair"), src.indexOf("/* ---- GUARDIÁN DE VERSIÓN"));
const { mergeEvents, mergeByIdRev, marcarBorrado, vivos, cambiarDeGrupo, noLlego, siLlego } =
  new Function(`${fusion}; return { mergeEvents, mergeByIdRev, marcarBorrado, vivos, cambiarDeGrupo, noLlego, siLlego };`)();

let fallos = 0;
const check = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const J = (x) => JSON.stringify(x);
const igual = (a, b) => J(a) === J(b);
const copia = (x) => JSON.parse(J(x));

/* ---- la fecha: 4+4+3 en juego, con las tarjetas a medio llenar; Hugo (h) no llegó ---- */
const tarjeta = (n, v = 4) => Array.from({ length: 18 }, (_, i) => (i < n ? v : ""));
const fecha = (grupos = ["abcd", "efgh", "ijk"], ausente = "h") => ({ id: "ev", communityId: "c1", _rev: 50, status: "jugando", registered: grupos.join("").split(""), guests: [],
  groups: grupos.map((ids, i) => ({ id: i + 1, start: 1, playerIds: ids.split(""), hcps: Object.fromEntries(ids.split("").map((p, n) => [p, 10 + n])), scorerId: ids[0],
    loanPlayerId: null, dropPlayerId: null, drawnOrder: ids.split("").reverse(), drawnMode: "sorteo", scores: Object.fromEntries(ids.split("").filter((p) => p !== ausente).map((p) => [p, tarjeta(9)])) })) });
let reloj = 1000;
const con = (ev, parche) => ({ ...ev, ...parche, _rev: ev._rev + 1 });
const grupo = (ev, id) => ev.groups.find((g) => g.id === id);
const donde = (ev, pid) => ev.groups.filter((g) => g.playerIds.includes(pid)).map((g) => g.id).join("+") || "no juega";
const listas = (ev) => ev.groups.map((g) => g.playerIds.slice().sort().join("")).join(" | ");
const hoyos = (ev, pid) => (ev.groups.find((g) => g.playerIds.includes(pid)) || { scores: {} }).scores[pid]?.filter((v) => v !== "" && v != null).length || 0;
// El anotador de un grupo escribe un golpe en su celular (sube el _rev, como en la app).
const anota = (ev, gid, pid, hoyo, v = 5) => con(ev, { groups: ev.groups.map((g) => (g.id !== gid ? g : { ...g, scores: { ...g.scores, [pid]: (g.scores[pid] || tarjeta(0)).map((x, i) => (i === hoyo - 1 ? v : x)) } })) });
const op = () => ({ ahora: (reloj += 1000), hcpDe: () => 7, anotadorDe: (g) => g.playerIds[0] });

/* Un celular con la versión anterior de la app no entiende los sellos: junta las copias
   como si no estuvieran, y arrastra los de la que manda. */
const sinSellos = ({ lugarAt, ...ev }) => ({ ...ev, groups: ev.groups.map(({ scorerAt, ...g }) => g) });
const fusionDeAntes = ([mia], [nube]) => {
  const manda = (mia._rev || 0) >= (nube._rev || 0) ? mia : nube, otra = manda === mia ? nube : mia;
  const [x] = mergeEvents([sinSellos(mia)], [sinSellos(nube)]), lugarAt = manda.lugarAt || otra.lugarAt;
  const de = (id) => [manda, otra].map((e) => grupo(e, id)).find(Boolean) || {};
  return [{ ...x, ...(lugarAt ? { lugarAt } : {}), groups: x.groups.map((g) => (de(g.id).scorerAt ? { ...g, scorerAt: de(g.id).scorerAt } : g)) }];
};
/* Los celulares se ponen al día con la nube por turnos hasta que nadie trae nada nuevo.
   `anteriores`: cuántos (los últimos) siguen con la versión anterior. */
function ponerAlDia(copias, anteriores = 0) {
  const cels = copias.map((ev, i) => ({ ev: [copia(ev)], une: i >= copias.length - anteriores ? fusionDeAntes : mergeEvents }));
  let nube = copia(cels[0].ev), vueltas = 0;
  for (; vueltas < 12; vueltas++) {
    const antes = J([nube, cels.map((c) => c.ev)]);
    cels.forEach((c) => { nube = copia(c.une(c.ev, nube)); c.ev = copia(c.une(c.ev, nube)); });
    if (J([nube, cels.map((c) => c.ev)]) === antes) break;
  }
  return { cels: cels.map((c) => c.ev[0]), nube: nube[0], abierto: mergeEvents([], nube)[0], vueltas };
}

console.log("=== 1. SACAR A QUIEN NO LLEGÓ ===");
{
  const ev = fecha(), foto = J(ev), d = con(ev, noLlego(ev, "h", op()));
  check("sale de su grupo y de los inscritos", listas(d) === "abcd | efg | ijk" && !d.registered.includes("h"), listas(d));
  check("las tarjetas de los demás quedan exactamente igual", [1, 2, 3].every((id) => igual(grupo(d, id).scores, grupo(ev, id).scores)));
  check("y también los hándicaps y quién anota", [1, 2, 3].every((id) => grupo(d, id).scorerId === grupo(ev, id).scorerId && grupo(d, id).playerIds.every((p) => grupo(d, id).hcps[p] === grupo(ev, id).hcps[p])));
  check("los otros grupos ni se tocan (el mismo sorteo de parejas)", igual(grupo(d, 1), grupo(ev, 1)) && igual(grupo(d, 3), grupo(ev, 3)));
  check("en el suyo, el sorteo de parejas de cuatro ya no vale", grupo(d, 2).drawnOrder === null);
  check("queda a la vista quién faltó y de qué grupo salió", d.lugarAt.h.falto === true && d.lugarAt.h.de === 2 && d.lugarAt.h.g === null);
  check("no cambia la fecha original (se puede cancelar)", J(ev) === foto);
  const anotaba = fecha(["abcd", "hefg", "ijk"]), s = con(anotaba, noLlego(anotaba, "h", op()));
  check("si era el que anotaba, anota otro de su grupo", grupo(s, 2).scorerId === "e" && grupo(s, 2).scorerAt > 0, grupo(s, 2).scorerId);
  const inv = { ...fecha(), guests: [{ id: "h", name: "Hugo", guest: true }] }, i = con(inv, noLlego(inv, "h", op()));
  check("si era invitado, sale de los invitados y se guarda por si vuelve", i.guests.length === 0 && i.lugarAt.h.invitado.name === "Hugo");
}

console.log("\n=== 2. MIENTRAS TANTO, OTRO CELULAR SEGUÍA ANOTANDO ===");
for (const [cuantos, n] of [["ningún golpe", 0], ["2 golpes", 2], ["4 golpes", 4], ["36 golpes", 36]]) {
  for (const anteriores of [0, 1]) {
    const ev = fecha(), organiza = con(ev, noLlego(ev, "h", op()));
    let otro = ev; for (let k = 0; k < n; k++) otro = anota(otro, 2, "efg"[k % 3], 10 + Math.floor(k / 3) % 9, 6);
    const r = ponerAlDia([organiza, fecha(), otro], anteriores), todos = [...r.cels, r.nube, r.abierto];
    const faltan = "efg".split("").reduce((t, p) => t + hoyos(otro, p), 0) - "efg".split("").reduce((t, p) => t + hoyos(r.abierto, p), 0);
    check(`el otro anotó ${cuantos}${anteriores ? " con la versión anterior de la app" : ""}: no reaparece y no se pierde nada`,
      todos.every((e) => donde(e, "h") === "no juega" && !e.registered.includes("h")) && faltan === 0 && new Set(todos.map(listas)).size === 1 && r.vueltas < 12, listas(r.abierto));
  }
}
{
  // Un celular con la versión anterior guarda su copia (con Hugo) por encima de la nube.
  const ev = fecha(), organiza = con(ev, noLlego(ev, "h", op()));
  const encima = { ...copia(ev), _rev: 80, lugarAt: organiza.lugarAt };
  check("quien abre la app después tampoco lo ve, aunque la nube lo tenga", donde(mergeEvents([], [encima])[0], "h") === "no juega", listas(mergeEvents([], [encima])[0]));
}

console.log("\n=== 3. PASAR A ALGUIEN A OTRO GRUPO, CON SUS GOLPES ===");
{
  const ev = fecha(), organiza = con(ev, cambiarDeGrupo(ev, { d: 3 }, op()));
  check("se va con lo que llevaba anotado y su hándicap", donde(organiza, "d") === "3" && hoyos(organiza, "d") === 9 && grupo(organiza, 3).hcps.d === grupo(ev, 1).hcps.d && !grupo(organiza, 1).scores.d);
  let otro = ev; for (let h = 10; h <= 14; h++) otro = anota(otro, 1, "d", h, 7);
  const r = ponerAlDia([organiza, otro]);
  check("los golpes que le anotaban en el grupo de antes también lo siguen", [...r.cels, r.abierto].every((e) => donde(e, "d") === "3" && hoyos(e, "d") === 14), `${hoyos(r.abierto, "d")} hoyos`);
  // 3+3+3: falta uno, quedan 2 y se reparten; ese grupo desaparece.
  const tres = fecha(["abc", "def", "ghi"], "f"); let o = con(tres, noLlego(tres, "f", op())); o = con(o, cambiarDeGrupo(o, { d: 1 }, op())); o = con(o, cambiarDeGrupo(o, { e: 3 }, op()));
  let sigue = tres; for (let h = 10; h <= 18; h++) sigue = anota(anota(sigue, 2, "d", h), 2, "e", h);
  const t = ponerAlDia([o, sigue]);
  check("un grupo que se quedó con 2 se reparte en los otros, y no vuelve a armarse solo", t.cels.concat(t.abierto).every((e) => donde(e, "d") === "1" && donde(e, "e") === "3" && donde(e, "f") === "no juega"), listas(t.abierto));
  check("con sus 18 hoyos cada uno", hoyos(t.abierto, "d") === 18 && hoyos(t.abierto, "e") === 18);
}

console.log("\n=== 4. JUGÓ OTRO EN SU LUGAR ===");
{
  const ev = fecha(), organiza = con(ev, { ...cambiarDeGrupo(ev, { h: null, z: 2 }, op()), registered: [...ev.registered.filter((x) => x !== "h"), "z"], regAt: { z: reloj }, unregAt: { h: reloj } });
  let otro = ev; for (let h = 10; h <= 13; h++) otro = anota(otro, 2, "e", h);
  const r = ponerAlDia([organiza, otro]);
  check("entra uno y sale el otro en todos los celulares", [...r.cels, r.abierto].every((e) => donde(e, "z") === "2" && donde(e, "h") === "no juega" && e.registered.includes("z") && !e.registered.includes("h")), listas(r.abierto));
  check("el que entra trae hándicap, y su grupo conserva lo anotado", grupo(r.abierto, 2).hcps.z === 7 && hoyos(r.abierto, "e") === 13);
}

console.log("\n=== 5. AL FINAL SÍ LLEGÓ ===");
{
  const ev = anota(anota(fecha(), 2, "h", 1, 5), 2, "h", 2, 6), fuera = con(ev, noLlego(ev, "h", op())), vuelve = con(fuera, siLlego(fuera, "h", op()));
  check("vuelve a su grupo, con lo que tuviera anotado", donde(vuelve, "h") === "2" && hoyos(vuelve, "h") === 2 && vuelve.registered.includes("h"), `${hoyos(vuelve, "h")} hoyos`);
  let otro = mergeEvents([ev], [fuera])[0]; for (let h = 10; h <= 15; h++) otro = anota(otro, 2, "g", h);
  const r = ponerAlDia([vuelve, otro, ev]);
  check("y vuelve en todos los celulares, aunque otro siguiera anotando sin él", [...r.cels, r.abierto].every((e) => donde(e, "h") === "2" && e.registered.includes("h")) && hoyos(r.abierto, "g") === 15, listas(r.abierto));
  const inv = { ...fecha(), guests: [{ id: "h", name: "Hugo", guest: true }] }, f = con(inv, noLlego(inv, "h", op())), v = con(f, siLlego(f, "h", op()));
  check("un invitado vuelve con su nombre", v.guests.length === 1 && v.guests[0].name === "Hugo");
  const atrasado = con(fuera, siLlego(fuera, "h", { ...op(), ahora: 1 }));
  check("aunque el reloj de ese celular esté atrasado", donde(ponerAlDia([atrasado, fuera]).abierto, "h") === "2");
}

console.log("\n=== 6. LA FECHA YA ESTABA CERRADA: SE REABRE, SE CORRIGE Y SE VUELVE A CERRAR ===");
{
  // El _rev con que la app guarda la fecha al consolidar, sacado de la app.
  const cuenta = (src.match(/onSaveRound\(\{[^\n]*_rev: ([^}\n]+) \}\)/) || [])[1], rev = new Function("correcciones", `return ${cuenta};`);
  const ronda = (correcciones, nota) => ({ id: "ev", nota, correcciones, _rev: rev(correcciones) });
  let organiza = [ronda(0, "primera")], nube = copia(organiza), otro = copia(organiza), distraido = copia(organiza);
  for (let c = 1; c <= 3; c++) {
    organiza = organiza.map(marcarBorrado); nube = mergeByIdRev(organiza, nube); otro = mergeByIdRev(otro, nube);
    const abierta = vivos(otro).length === 0;
    organiza = organiza.map(() => ronda(c, `corregida ${c}`)); nube = mergeByIdRev(organiza, nube);
    otro = mergeByIdRev(otro, nube); distraido = mergeByIdRev(distraido, nube);
    check(`corrección ${c}: la ve quien vio la fecha reabierta, y quien no`, abierta && [otro, distraido].every((x) => vivos(x).length === 1 && vivos(x)[0].nota === `corregida ${c}`), `${vivos(otro)[0]?.nota || "nada"} · ${vivos(distraido)[0]?.nota || "nada"}`);
    nube = mergeByIdRev(otro, nube);
    check("  y si ese celular guarda después, no la borra", vivos(nube)[0]?.nota === `corregida ${c}`);
  }
}

console.log("\n=== 7. UNA FECHA NORMAL, SIN CAMBIOS DE JUGADORES ===");
{
  const ev = fecha(), a = anota(ev, 1, "a", 10), b = anota(anota(ev, 2, "e", 10), 2, "f", 11), [m] = mergeEvents([a], [b]);
  check("no lleva sellos ni cambia nada más: se juntan los golpes como siempre", m.lugarAt === undefined && m._rev === b._rev && hoyos(m, "a") === 10 && hoyos(m, "e") === 10 && hoyos(m, "f") === 10 && listas(m) === listas(ev));
  const armando = { ...fecha(), status: "grupos", groups: fecha().groups.map((g) => ({ ...g, scores: {} })) }, movido = cambiarDeGrupo(armando, { d: 3 }, op());
  check("armando los grupos, antes de jugar, tampoco", movido.lugarAt === undefined && donde(movido, "d") === "3");
}

console.log(fallos ? `\n${fallos} FALLA(S)` : "\nRESULTADO: todo correcto");
process.exit(fallos ? 1 : 0);
