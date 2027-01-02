import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

/* Cliente Supabase. Si config.js no tiene credenciales, la app corre en
   MODO LOCAL (datos en el navegador). Con credenciales, corre en MODO NUBE:
   cuentas seguras con Supabase Auth y datos compartidos entre todos.

   Para probar en local NUNCA se vacía config.js (si ese archivo vacío llega
   al repositorio, el despliegue publica una app sin base de datos y nadie
   puede entrar a su cuenta). Se usa: VITE_LOCAL=1 npm run build */
const FORZAR_LOCAL = import.meta.env.VITE_LOCAL === "1";
const sb = !FORZAR_LOCAL && SUPABASE_URL && SUPABASE_ANON_KEY ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
const CLOUD = !!sb;

/* ============================================================
   GolfBuddy — Modo de juego "MACHETERO"
   Motor de cálculo verificado contra el ejemplo del documento.
   ============================================================ */

/* ---------------- MOTOR DE CÁLCULO ---------------- */
const rnd = (x) => Math.sign(x) * Math.round(Math.abs(x));
/* Hándicap reducido al % de la comunidad. Un hándicap POSITIVO (el jugador le
   da strokes a la cancha) se escribe negativo —+2 es −2— y ahí la reducción se
   DIVIDE en vez de multiplicar: multiplicar acerca el hándicap a cero, o sea le
   recortaría lo que da mientras al resto le recorta lo que recibe. Dividiendo,
   la penalización cae en la misma proporción para todos. */
const adjustedHcp = (hcp, rulePct) => {
  const f = (rulePct || 0) / 100;
  if (f <= 0) return 0;
  return hcp < 0 ? rnd(hcp / f) : rnd(hcp * f);
};
const strokesOnHole = (ph, si) => (ph < si ? 0 : 1 + Math.floor((ph - si) / 18));
/* Hándicap de juego efectivo. Por defecto se limita a 18 → como máximo 1 stroke
   por hoyo (regla clásica del Machetero). Si la comunidad/ronda activa
   multiStroke, los gaps mayores a 18 reparten 2 o más strokes en los hoyos de
   menor stroke index. */
const effPh = (ph, multiStroke) => (multiStroke ? ph : Math.min(ph, 18));
/* Neto hoyo por hoyo. `r8` = Regla 8: en los hoyos marcados (solo par 3) el
   stroke sirve únicamente para llegar al par — no baja de ahí, y no se aplica
   si el hoyo ya se jugó en par o mejor. Es la fórmula de la planilla:
   IF(AND(par=3, regla8), IF(AND(strokes>=SI, gross>3), gross-1, gross), ...) */
const netScores = (gross, ph, si, multiStroke, r8) => {
  const h = effPh(ph, multiStroke);
  return gross.map((g, i) => {
    const s = strokesOnHole(h, si[i]);
    if (!s) return g;
    if (r8 && r8.holes.has(i) && r8.pars[i] === 3) return g > 3 ? Math.max(g - s, 3) : g;
    return g - s;
  });
};
const playOrder = (start) => Array.from({ length: 18 }, (_, i) => (start - 1 + i) % 18);

/* ---- CANCHA POR VUELTA (una vuelta cerrada por mantenimiento) ----
   Si la cancha tiene una vuelta cerrada, igual se juegan 18 hoyos: se pasa DOS
   VECES por la vuelta abierta. "ida" = del 1 al 9 dos veces; "vuelta" = del 10
   al 18 dos veces.

   La app arma la tarjeta de ESA fecha con 18 casillas, como siempre, y todo lo
   demás (cálculo, auditoría, estadísticas, cara a cara) usa esa tarjeta:
   - La primera pasada ocupa las casillas 1–9 (el Front), con el par y el
     stroke index EXACTAMENTE como están en la tarjeta.
   - La segunda pasada ocupa las casillas 10–18 (el Back): los mismos hoyos, el
     mismo par, y el stroke index "gemelo", el de al lado (el 1 con el 2, el 3
     con el 4…). En una cancha normal cada vuelta tiene los impares o los pares,
     así que el gemelo es exactamente el número que falta.
   Así los strokes caen siempre en los hoyos más difíciles —la primera vez como
   en la tarjeta— y el total da exacto. Repetir el mismo índice en las dos
   pasadas daría strokes de más: quien recibe 5 recibiría 6 (los hoyos de SI 1,
   3 y 5, dos veces).
   Todos salen por la casilla 1, así que el Front es siempre la primera pasada
   y el Back la segunda, sea cual sea la vuelta abierta. Las apuestas y el bye
   se calculan como siempre. Lo que se MUESTRA es el hoyo real (nroHoyo): con
   la "vuelta", la casilla 1 es el hoyo 10. */
const RECORRIDOS = {
  "18": { nombre: "Los 18 hoyos", corto: "18 hoyos" },
  ida: { nombre: "Solo del 1 al 9, dos veces", corto: "Del 1 al 9, dos veces" },
  vuelta: { nombre: "Solo del 10 al 18, dos veces", corto: "Del 10 al 18, dos veces" },
};
const esPorVuelta = (recorrido) => recorrido === "ida" || recorrido === "vuelta";
// Con una sola vuelta abierta, todos salen por ella: no hay salida que elegir.
// Se sale por la casilla 1 de la tarjeta de la fecha; el hoyo REAL por el que
// se sale, el que se muestra, es el 1 o el 10.
const salidaFija = (recorrido) => (esPorVuelta(recorrido) ? 1 : null);
const hoyoDeSalida = (recorrido) => (recorrido === "vuelta" ? 10 : 1);
function canchaDeLaFecha(course, recorrido) {
  if (!course || !esPorVuelta(recorrido) || (course.pars || []).length !== 18 || (course.strokes || []).length !== 18) return course;
  // Los nueve hoyos abiertos, como posiciones en la tarjeta de la cancha (0–8 o 9–17).
  const abiertos = Array.from({ length: 9 }, (_, i) => (recorrido === "ida" ? 0 : 9) + i);
  const si = course.strokes;
  // ¿La vuelta abierta tiene justo los impares (1,3…17) o justo los pares
  // (2,4…18)? Es lo normal, y ahí el gemelo es el número de al lado.
  const ordenados = abiertos.map((h) => si[h]).sort((a, b) => a - b);
  const limpia = ordenados.every((v, i) => v === ordenados[0] + 2 * i) && (ordenados[0] === 1 || ordenados[0] === 2);
  // Si no (una tarjeta rara), se ordenan los nueve por dificultad y cada hoyo
  // toma el par de índices 2r−1 y 2r: la primera pasada el impar, la segunda el
  // par. Igual quedan los 18 índices distintos y el total de strokes exacto.
  const rango = {};
  [...abiertos].sort((a, b) => si[a] - si[b]).forEach((h, i) => (rango[h] = i + 1));
  const primera = (h) => (limpia ? si[h] : 2 * rango[h] - 1);
  const gemelo = (h) => (limpia ? (si[h] % 2 ? si[h] + 1 : si[h] - 1) : 2 * rango[h]);
  const pars = new Array(18), strokes = new Array(18), hoyoReal = new Array(18), segundaPasada = new Array(18).fill(false);
  // Casilla i: el hoyo en la primera pasada. Casilla i + 9: el mismo hoyo en la segunda.
  abiertos.forEach((h, i) => {
    pars[i] = course.pars[h]; strokes[i] = primera(h); hoyoReal[i] = h + 1;
    pars[i + 9] = course.pars[h]; strokes[i + 9] = gemelo(h); hoyoReal[i + 9] = h + 1; segundaPasada[i + 9] = true;
  });
  return { ...course, pars, strokes, hoyoReal, segundaPasada, recorrido };
}
// La cancha de una fecha o evento guardado, ya armada según cómo se jugó.
const canchaDe = (courses, r) => canchaDeLaFecha((courses || []).find((c) => c.id === (r && r.courseId)), r && r.recorrido);
/* El número de hoyo que se muestra para una casilla. En una fecha normal es la
   casilla misma; jugando una vuelta dos veces es el hoyo REAL de la cancha, y
   la segunda pasada se avisa aparte. */
const nroHoyo = (course, h) => (course && course.hoyoReal ? course.hoyoReal[h] : h + 1);
const esSegundaPasada = (course, h) => !!(course && course.segundaPasada && course.segundaPasada[h]);
const nombreHoyo = (course, h) => `${nroHoyo(course, h)}${esSegundaPasada(course, h) ? " (2ª pasada)" : ""}`;
/* La Regla 8 se marca por hoyo REAL de la cancha. Jugando una vuelta dos
   veces, un hoyo marcado aparece en dos casillas, y aplica en las dos. */
const casillasRegla8 = (hoyos, course) => {
  const hs = (hoyos || []).map(Number);
  if (course && course.hoyoReal) return new Set(course.hoyoReal.map((n, s) => (hs.includes(n) ? s : -1)).filter((s) => s >= 0));
  return new Set(hs.map((h) => h - 1));
};
/* Todo lo que se LISTA por fecha va de la más reciente a la más antigua.
   Las evoluciones (gráficos de progreso) usan el orden inverso. */
const masRecientePrimero = (a, b) => String(b.date || "").localeCompare(String(a.date || ""));
/* "2026-08-08" → "8 Ago". Lleva el año solo si no es el de este año. */
const MESES_CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const fechaCorta = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ""));
  if (!m) return String(d || "—");
  const corta = `${+m[3]} ${MESES_CORTOS[+m[2] - 1] || m[2]}`;
  return m[1] === String(new Date().getFullYear()) ? corta : `${corta} ${m[1]}`;
};
/* Hoy, según el celular ("2026-12-26"). toISOString() da el día de Londres: en Perú,
   desde las 7 de la noche ya es mañana, y el evento nacía con el día equivocado. */
const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const sumRange = (a, i, j) => a.slice(i, j).reduce((s, x) => s + x, 0);

/* Se apunta el hoyo todo el que iguala el mejor neto (la Regla 8 ya viene
   aplicada dentro de los netos, igual que en la planilla). */
function pointsPerHole(nets) {
  const pts = {};
  nets.forEach((n) => (pts[n.key] = new Array(18).fill(0)));
  for (let h = 0; h < 18; h++) {
    let min = Infinity;
    nets.forEach((n) => { if (n.net[h] < min) min = n.net[h]; });
    nets.forEach((n) => { if (n.net[h] === min) pts[n.key][h] = 1; });
  }
  return pts;
}

function computeBye(pts, start, keys) {
  const order = playOrder(start);
  const run = {}; keys.forEach((k) => (run[k] = 0));
  let clinch = -1;
  for (let pos = 0; pos < 18; pos++) {
    const h = order[pos];
    keys.forEach((k) => (run[k] += pts[k][h]));
    const remaining = 17 - pos;
    const vals = keys.map((k) => run[k]).sort((a, b) => b - a);
    const lead = vals[0], second = vals[1] ?? -Infinity;
    if (remaining > 0 && lead - second > remaining) { clinch = pos; break; }
  }
  if (clinch === -1) return { active: false, holes: [], points: {} };
  const holes = order.slice(clinch + 1);
  const points = {};
  keys.forEach((k) => (points[k] = holes.reduce((s, h) => s + pts[k][h], 0)));
  return { active: true, holes, points };
}

/* Resuelve una apuesta (front, back, match o bye) de un concurso.
   El REPARTO va ponderado por `weight` —en Grupos vs. Grupos cada grupo pesa
   lo que jugadores tiene, porque cada jugador cobra o paga los caminos—, pero
   la MAYORÍA que anula se cuenta por participantes del concurso (hoja Reglas:
   "más del 50% del no. de GRUPOS" en Grupos vs. Grupos, "del no. de JUGADORES"
   en los individuales). Con grupos de distinto tamaño no es lo mismo. */
function resolveBet(seg, tokens, weight) {
  const keys = Object.keys(seg);
  const total = keys.reduce((s, k) => s + weight[k], 0);
  let max = -Infinity; keys.forEach((k) => { if (seg[k] > max) max = seg[k]; });
  const winners = keys.filter((k) => seg[k] === max);
  const wPlayers = winners.reduce((s, k) => s + weight[k], 0);
  const pot = (total - wPlayers) * tokens;
  const perWinner = wPlayers > 0 ? pot / wPlayers : 0;
  const res = {};
  keys.forEach((k) => (res[k] = winners.includes(k) ? perWinner : -tokens));
  // mayoría: ganadores contra participantes (grupos, parejas o jugadores)
  const mayoria = winners.length > keys.length / 2;
  return { res, winners, wPlayers, total, max, mayoria };
}

/* Resuelve concurso completo. Devuelve por contestant: {front,back,match,bye,total} + meta */
function resolveContest(nets, start, bet) {
  const keys = nets.map((n) => n.key);
  const weight = {}; nets.forEach((n) => (weight[n.key] = n.weight ?? 1));
  const pts = pointsPerHole(nets);
  const front = {}, back = {}, match = {};
  keys.forEach((k) => {
    front[k] = sumRange(pts[k], 0, 9);
    back[k] = sumRange(pts[k], 9, 18);
    match[k] = sumRange(pts[k], 0, 18);
  });
  const startsBack = start === 10;
  const firstSeg = startsBack ? back : front;
  const firstName = startsBack ? "back" : "front";
  const secondName = startsBack ? "front" : "back";
  const secondSeg = startsBack ? front : back;
  const out = {}; keys.forEach((k) => (out[k] = { front: 0, back: 0, match: 0, bye: 0 }));
  const meta = { order: [firstName, secondName, "match", "bye"], carryOver: false, secondVoid: false, matchVoid: false, byeVoid: false, byeActive: false, byeHoles: [], winners: {} };

  let matchTokens = bet.match;
  const f = resolveBet(firstSeg, bet[firstName], weight);
  meta.winners[firstName] = f.winners;
  if (f.mayoria) { meta.carryOver = true; matchTokens += bet[firstName]; }
  else keys.forEach((k) => (out[k][firstName] = f.res[k]));

  const s = resolveBet(secondSeg, bet[secondName], weight);
  meta.winners[secondName] = s.winners;
  meta.secondVoid = s.mayoria;
  if (!meta.secondVoid) keys.forEach((k) => (out[k][secondName] = s.res[k]));

  const m = resolveBet(match, matchTokens, weight);
  meta.winners.match = m.winners; meta.matchTokens = matchTokens;
  if (m.mayoria) { meta.matchVoid = true; }
  else keys.forEach((k) => (out[k].match = m.res[k]));

  if (!meta.matchVoid) {
    const bye = computeBye(pts, start, keys);
    if (bye.active) {
      meta.byeActive = true; meta.byeHoles = bye.holes.map((h) => h + 1);
      const b = resolveBet(bye.points, bet.bye, weight);
      meta.winners.bye = b.winners;
      if (b.mayoria) meta.byeVoid = true;
      else keys.forEach((k) => (out[k].bye = b.res[k]));
    }
  }
  keys.forEach((k) => (out[k].total = out[k].front + out[k].back + out[k].match + out[k].bye));
  return { perContestant: out, points: pts, segments: { front, back, match }, meta };
}

/* ¿Grupos vs. Grupos se juega con TRES scores por grupo? Sí cuando hay más
   grupos de 3 que de 4 (10 = 4+3+3, 13 = 4+3+3+3, 9 = 3+3+3): ahí no alcanza
   con prestar y en cada grupo de 4 sale uno, por sorteo. Con tantos de 3 como
   de 4, o más de 4, se presta un jugador a cada grupo de 3 (Regla 10). */
const gvgConTres = (tamanos) => {
  const de3 = tamanos.filter((n) => n === 3).length;
  const de4 = tamanos.filter((n) => n === 4).length;
  return tamanos.length > 1 && de3 > de4;
};

/* Calcula un evento completo (varios equipos). Devuelve breakdown por jugador.
   Con `conScores`, cada concurso trae además el score y el neto que contaron en cada
   hoyo (en parejas y grupos, los del jugador con el mejor neto). Es solo para mostrar:
   al consolidar no se pide, y no se guarda con la fecha. */
function computeEvent(event, course, rules, { conScores = false } = {}) {
  const { teams } = event;
  const si = course.strokes;
  const bet = rules.bet;
  // Regla 8 (opcional): hoyos donde el stroke solo empata. Aplica a concursos
  // individuales. Los hoyos los define la COMUNIDAD, CANCHA POR CANCHA: los
  // índices de dificultad cambian de una cancha a otra, así que unos hoyos
  // marcados para Los Inkas no significan nada en otra. Si la cancha del día no
  // tiene hoyos marcados, la Regla 8 simplemente no aplica — antes había un
  // respaldo que tomaba los de la propia cancha y podía cambiar las cuentas sin
  // que nadie lo hubiera pedido.
  const tieHoles = (rules.regla8Holes && rules.regla8Holes.length ? rules.regla8Holes : []) || [];
  const r8 = rules.regla8 && tieHoles.length
    ? { holes: casillasRegla8(tieHoles, course), pars: course.pars || [] }
    : null;
  const multiStroke = !!rules.multiStroke;
  // adjusted handicaps
  const adj = {}; const playerName = {};
  teams.forEach((t) => t.players.forEach((p) => { adj[p.id] = adjustedHcp(p.hcp, rules.rulePct); playerName[p.id] = p.name; }));

  const money = {}; const detail = {};
  const allIds = [];
  teams.forEach((t) => t.players.forEach((p) => { money[p.id] = { team: 0, group: 0 }; detail[p.id] = { contests: [] }; allIds.push(p.id); }));

  const golpes = {}; teams.forEach((t) => t.players.forEach((p) => (golpes[p.id] = p.gross)));
  const queConto = (ids, nets) => si.map((_, h) => ids.map((id) => ({ gross: golpes[id][h], neto: nets[id][h] }))
    .reduce((m, x) => (x.neto < m.neto || (x.neto === m.neto && x.gross < m.gross) ? x : m)));

  const breakdown = []; // "cómo se ganó": standings + puntos por hoyo de cada concurso
  const mkBreakdown = (scope, name, start, res, contestants, nets) => {
    const byeSet = new Set((res.meta.byeHoles || []).map((h) => h - 1));
    const cs = contestants.map((c) => {
      const pts = res.points[c.key];
      return {
        key: c.key, label: c.label, members: c.members || [],
        ...(c.nota ? { nota: c.nota } : {}),   // Grupos vs. Grupos: con quién jugó el grupo
        ...(conScores ? { scores: queConto(c.cuentan, nets) } : {}),
        points: pts,
        frontPts: res.segments.front[c.key],
        backPts: res.segments.back[c.key],
        matchPts: res.segments.match[c.key],
        byePts: pts.reduce((s, v, h) => s + (byeSet.has(h) ? v : 0), 0),
      };
    });
    breakdown.push({ scope, name, start, meta: res.meta, contestants: cs });
  };

  /* ----- CONCURSOS POR EQUIPO ----- */
  teams.forEach((t) => {
    const base = Math.min(...t.players.map((p) => adj[p.id]));
    const ph = {}; t.players.forEach((p) => (ph[p.id] = adj[p.id] - base));
    const net = {}; t.players.forEach((p) => (net[p.id] = netScores(p.gross, ph[p.id], si, multiStroke, r8)));
    t._teamBase = base; t._ph = ph; t._net = net;

    // Team Individual
    const iNets = t.players.map((p) => ({ key: "" + p.id, net: net[p.id], weight: 1 }));
    const ind = resolveContest(iNets, t.start, bet);
    t.players.forEach((p) => {
      money[p.id].team += ind.perContestant["" + p.id].total;
      detail[p.id].contests.push({ name: "Individual interno", scope: "equipo", ...ind.perContestant["" + p.id], meta: ind.meta });
    });
    mkBreakdown("equipo", `Individual interno · Grupo ${t.id}`, t.start, ind, t.players.map((p) => ({ key: "" + p.id, label: p.name, cuentan: [p.id] })), net);

    // Team Pairs. 4 jugadores: 1 match (2 parejas). 5 jugadores: 3 matches rotativos
    // (AB vs ZX, AC vs ZX, BC vs ZX) con pareja fija = los 2 primeros. Misma repartición de caminos.
    const ps = t.players.map((p) => p.id);
    let pairMatches = [];
    if (ps.length === 4) {
      const prs = t.pairs && t.pairs.length === 2 ? t.pairs : autoPairsIds(ps);
      if (prs.length === 2) pairMatches = [{ label: "Parejas", pairs: prs }];
    } else if (ps.length === 5) {
      const fixed = [ps[0], ps[1]];
      const rot = [ps[2], ps[3], ps[4]];
      pairMatches = [[rot[0], rot[1]], [rot[0], rot[2]], [rot[1], rot[2]]].map((c) => ({
        label: `${playerName[c[0]]}&${playerName[c[1]]} vs ${playerName[fixed[0]]}&${playerName[fixed[1]]}`,
        pairs: [c, fixed],
      }));
    }
    pairMatches.forEach((mt, mi) => {
      const pNets = mt.pairs.map((pr, i) => {
        const n = si.map((_, h) => Math.min(...pr.map((pid) => net[pid][h])));
        return { key: "PR" + mi + "_" + i, net: n, weight: 1, members: pr };
      });
      const pr = resolveContest(pNets, t.start, bet);
      const label = ps.length === 5 ? `Parejas ${mi + 1}` : "Parejas";
      pNets.forEach((pn) => pn.members.forEach((pid) => {
        money[pid].team += pr.perContestant[pn.key].total;
        detail[pid].contests.push({ name: label, scope: "equipo", ...pr.perContestant[pn.key], meta: pr.meta, pairWith: pn.members.filter((x) => x !== pid).map((x) => playerName[x]) });
      }));
      mkBreakdown("equipo", `${label} · Equipo ${t.id}`, t.start, pr, pNets.map((pn) => ({ key: pn.key, label: pn.members.map((x) => playerName[x]).join(" & "), members: pn.members, cuentan: pn.members })), net);
    });
  });

  /* ----- CONCURSOS POR EVENTO ----- */
  const eventBase = Math.min(...allIds.map((id) => adj[id]));
  const gph = {}; allIds.forEach((id) => (gph[id] = adj[id] - eventBase));
  const gnet = {}; teams.forEach((t) => t.players.forEach((p) => (gnet[p.id] = netScores(p.gross, gph[p.id], si, multiStroke, r8))));
  const votes = teams.reduce((s, t) => s + (t.start === 1 ? 1 : -1), 0);
  const eventStart = votes >= 0 ? 1 : 10;

  // Individual general: solo cuando hay MÁS de un grupo. Con un único grupo
  // sería idéntico al Individual interno y se duplicaría la apuesta.
  if (teams.length > 1) {
    const giNets = allIds.map((id) => ({ key: "" + id, net: gnet[id], weight: 1 }));
    const gi = resolveContest(giNets, eventStart, bet);
    allIds.forEach((id) => {
      money[id].group += gi.perContestant["" + id].total;
      detail[id].contests.push({ name: "Individual general", scope: "evento", ...gi.perContestant["" + id], meta: gi.meta });
    });
    mkBreakdown("evento", "Individual general", eventStart, gi, allIds.map((id) => ({ key: "" + id, label: playerName[id], cuentan: [id] })), gnet);
  }

  /* Grupos vs. Grupos: cada grupo juega con el mejor neto de cuatro scores.
     - Grupo de 3: se le presta un jugador de un grupo de cuatro (Regla 10,
       team.loanPlayerId). Solo presta el score: cobra y paga con su grupo.
     - Grupo de 5: uno no cuenta (team.dropPlayerId).
     - Si hay MÁS grupos de 3 que de 4 (10 = 4+3+3), no se presta: cada grupo
       juega con TRES scores y en cada grupo de 4 sale uno, por sorteo
       (team.fueraGvG, ver gvgConTres). Con tantos de 3 como de 4 (7 = 4+3,
       14 = 4+4+3+3) se presta como siempre. Quien sale sigue jugando todo lo
       demás y cobra o paga este concurso con su grupo, como cualquiera. */
  if (teams.length > 1) {
    const conTres = gvgConTres(teams.map((t) => t.players.length));
    const nombres = (ids) => ids.map((id) => playerName[id]).join(", ");
    const tvtNets = teams.map((t) => {
      let parts = t.players.map((p) => p.id);
      let nota = "";
      const fuera = [];
      if (conTres) {
        const sobran = parts.length - 3;
        if (sobran > 0) {
          // Los sorteados primero; si faltara alguno (una fecha sin sorteo
          // guardado), el elegido para un grupo de 5 y después los últimos del grupo.
          (t.fueraGvG || []).forEach((id) => { if (parts.includes(id) && !fuera.includes(id) && fuera.length < sobran) fuera.push(id); });
          const porSorteo = fuera.length === sobran;
          [t.dropPlayerId, ...[...parts].reverse()].forEach((id) => { if (id && parts.includes(id) && !fuera.includes(id) && fuera.length < sobran) fuera.push(id); });
          parts = parts.filter((id) => !fuera.includes(id));
          nota = `sin ${nombres(fuera)}${porSorteo ? " (sorteo)" : ""}`;
        }
      } else if (parts.length === 3) {
        // Regla 10: el prestado se sortea de un grupo de CUATRO. Si no hay
        // ninguno, se toma de cualquier otro grupo para no dejar el concurso sin resolver.
        const deCuatro = teams.filter((x) => x.id !== t.id && x.players.length === 4).flatMap((x) => x.players.map((p) => p.id));
        const others = deCuatro.length ? deCuatro : allIds.filter((id) => !parts.includes(id));
        const loan = (t.loanPlayerId && others.includes(t.loanPlayerId)) ? t.loanPlayerId : others[0];
        if (loan) { parts = [...parts, loan]; nota = `con ${playerName[loan]} (prestado)`; }
      } else if (parts.length === 5) {
        const drop = (t.dropPlayerId && parts.includes(t.dropPlayerId)) ? t.dropPlayerId : parts[parts.length - 1];
        fuera.push(drop);
        parts = parts.filter((id) => id !== drop);
        nota = `sin ${playerName[drop]}`;
      }
      const n = si.map((_, h) => Math.min(...parts.map((pid) => gnet[pid][h])));
      return { key: "T" + t.id, net: n, weight: t.players.length, members: t.players.map((p) => p.id), _parts: parts, nota, fuera };
    });
    const tvt = resolveContest(tvtNets, eventStart, bet);
    tvt.meta.conTres = conTres;
    teams.forEach((t, i) => t.players.forEach((p) => {
      money[p.id].group += tvt.perContestant["T" + t.id].total;
      const noConto = tvtNets[i].fuera.includes(p.id);
      detail[p.id].contests.push({ name: "Grupos vs. Grupos", scope: "evento", ...tvt.perContestant["T" + t.id], meta: tvt.meta,
        ...(noConto ? { nota: tvtNets[i].nota.endsWith("(sorteo)") ? "su score no contó (sorteo)" : "su score no contó" } : {}) });
    }));
    mkBreakdown("evento", "Grupos vs. Grupos", eventStart, tvt, tvtNets.map((tn) => ({ key: tn.key, label: "Grupo " + tn.key.slice(1), members: tn.members, nota: tn.nota, cuentan: tn._parts })), gnet);
  }

  // Medal: gana el menor score neto TOTAL (gross total − hcp ajustado al % del Medal). Configurable por comunidad.
  const medalTokens = rules.medal && rules.medal.tokens ? rules.medal.tokens : 0;
  if (medalTokens > 0 && allIds.length > 1) {
    const medalPct = rules.medal.rulePct ?? 100;
    const netTotal = {}; const playerMap = {};
    teams.forEach((t) => t.players.forEach((p) => {
      const gt = p.gross.reduce((s, g) => s + g, 0);
      netTotal[p.id] = gt - adjustedHcp(p.hcp, medalPct); playerMap[p.id] = p;
    }));
    let best = Infinity; allIds.forEach((id) => { if (netTotal[id] < best) best = netTotal[id]; });
    const winners = allIds.filter((id) => netTotal[id] === best);
    const majority = winners.length > allIds.length / 2;
    allIds.forEach((id) => {
      let tok = 0;
      if (!majority) tok = winners.includes(id) ? ((allIds.length - winners.length) * medalTokens) / winners.length : -medalTokens;
      money[id].group += tok;
      detail[id].contests.push({ name: "Medal", scope: "evento", medal: true, front: 0, back: 0, match: 0, bye: 0, total: tok, meta: { medalVoid: majority, netTotal: netTotal[id], rulePct: medalPct } });
    });
  }

  // money en soles
  const rows = allIds.map((id) => {
    const teamTok = money[id].team, groupTok = money[id].group, tot = teamTok + groupTok;
    return {
      id, name: playerName[id], adj: adj[id],
      teamTok, groupTok, totalTok: tot,
      teamMoney: teamTok * rules.tokenValue,
      groupMoney: groupTok * rules.tokenValue,
      totalMoney: tot * rules.tokenValue,
      contests: detail[id].contests,
    };
  });
  // Se guardan las reglas con las que se calculó: sirven para rehacer los netos
  // de esa fecha más adelante (cara a cara) aunque la comunidad cambie de reglas.
  const reglasUsadas = { rulePct: rules.rulePct, regla8: !!rules.regla8, regla8Holes: tieHoles, multiStroke };
  return { rows, eventStart, tokenValue: rules.tokenValue, breakdown, rules: reglasUsadas };
}

/* ---- REGLAS PROPIAS DE UN EVENTO ----
   Un evento se juega con las reglas de su comunidad. Quien lo organiza puede
   ponerle otras SOLO a ese evento: porcentaje de hándicap, token, caminos,
   Medal, strokes y Regla 8. Van en el evento (`reglasPropias`), así que las de
   la comunidad no cambian y los demás eventos siguen igual. La moneda, los
   miembros, los administradores y el armado de grupos son siempre los de la
   comunidad. */
const CAMPOS_REGLAS = ["rulePct", "tokenValue", "bet", "medal", "regla8", "regla8Map", "multiStroke"];
/* La comunidad vista desde un evento: la misma, con las reglas del evento si
   tiene propias. Todo lo que anota, muestra en vivo, consolida o audita un
   evento lee las reglas de aquí. */
const conReglasDelEvento = (community, ev) => {
  const r = ev && ev.reglasPropias;
  if (!community || !r) return community;
  const propias = {};
  CAMPOS_REGLAS.forEach((k) => { if (r[k] != null) propias[k] = r[k]; });
  return { ...community, ...propias, reglasPropias: true };
};
/* Las reglas como las espera el motor, para la cancha del día. */
const reglasParaCalcular = (c, courseId) => ({
  rulePct: c.rulePct, tokenValue: c.tokenValue, bet: c.bet, medal: c.medal, currency: c.currency,
  regla8: c.regla8, regla8Holes: ((c.regla8Map || {})[courseId]) || [], multiStroke: !!c.multiStroke,
});
/* ---- LOS SCORES DEL HOYO A HOYO ----
   Una fecha consolidada guarda quién anotó en cada hoyo (`points`) y la tarjeta de cada
   jugador, pero no qué score contó en cada concurso. Se rehace pasando esa tarjeta por
   el mismo cálculo, con las reglas de ese día: sirve también para las fechas ya jugadas
   y no hay que guardar nada nuevo.
   Lo pagado manda: quién anotó sale siempre de los puntos GUARDADOS. Si al rehacer un
   concurso no dan los mismos (una fecha de antes de un cambio de reglas, o una cancha a
   la que después le corrigieron los índices), esos netos ya no son los de ese día y no
   se usan: en un individual quedan los golpes, que son los de la tarjeta (`neto: null`),
   y en uno de parejas o de grupos no se sabe cuál contó (null).
   Devuelve, por cada concurso guardado, { participante: [18 × { gross, neto }] } o null. */
function scoresPorConcurso(ronda, course, community) {
  const res = (ronda && ronda.results) || {}, equipos = (ronda && ronda.teams) || [];
  const tarjeta = {}; equipos.forEach((t) => (t.players || []).forEach((p) => (tarjeta["" + p.id] = p.gross || [])));
  let rehechos = [];
  try {
    rehechos = computeEvent({ teams: JSON.parse(JSON.stringify(equipos)) }, course, { ...reglasParaCalcular(community, ronda.courseId), ...res.rules }, { conScores: true }).breakdown;
  } catch { /* sin la cancha o con una tarjeta a medias no se puede rehacer: quedan los golpes */ }
  return (res.breakdown || []).map((b) => {
    const r = rehechos.find((x) => x.scope === b.scope && x.name === b.name);
    const nuevo = (c) => (r ? r.contestants.find((x) => x.key === c.key) : null);
    const iguales = b.contestants.every((c) => nuevo(c) && String(nuevo(c).points) === String(c.points));
    if (iguales) return Object.fromEntries(b.contestants.map((c) => [c.key, nuevo(c).scores]));
    if (!b.contestants.every((c) => tarjeta[c.key])) return null;
    return Object.fromEntries(b.contestants.map((c) => [c.key, tarjeta[c.key].map((gross) => ({ gross, neto: null }))]));
  });
}
/* De las reglas al formulario y del formulario a las reglas. Un campo en blanco
   (o con algo que no es un número) vale lo de la comunidad: borrar un 75 para
   escribir otra cosa y olvidarse no puede dejar a todos jugando al 0%. */
const formDeReglas = (c) => {
  const n = (v, si = 0) => { const x = Number(v); return v == null || v === "" || !Number.isFinite(x) ? si : x; };
  const bet = c.bet || {}, medal = c.medal || {};
  return {
    rulePct: n(c.rulePct, 100), tokenValue: n(c.tokenValue),
    front: n(bet.front), back: n(bet.back), match: n(bet.match), bye: n(bet.bye),
    medalTokens: n(medal.tokens), medalPct: n(medal.rulePct, 100),
    multiStroke: !!c.multiStroke, regla8: !!c.regla8, regla8Map: { ...(c.regla8Map || {}) },
  };
};
const reglasDeForm = (f, base, courseId) => {
  const b = formDeReglas(base);
  const n = (k) => { const x = parseFloat(String(f[k] ?? "").replace(",", ".")); return Number.isFinite(x) && x >= 0 ? x : b[k]; };
  return {
    rulePct: n("rulePct"), tokenValue: n("tokenValue"),
    bet: { front: n("front"), back: n("back"), match: n("match"), bye: n("bye") },
    medal: { tokens: n("medalTokens"), rulePct: n("medalPct") },
    multiStroke: !!f.multiStroke, regla8: !!f.regla8,
    regla8Map: { [courseId]: ((f.regla8Map || {})[courseId] || []).map(Number).sort((x, y) => x - y) },
  };
};
/* Lo que se escribe en un campo de reglas: solo números, con un decimal si hace
   falta (un token de 2.50). La coma del teclado del celular vale como punto. */
const soloNumero = (texto) => {
  const v = String(texto ?? "").replace(/,/g, ".").replace(/[^0-9.]/g, "");
  const i = v.indexOf(".");
  return i < 0 ? v : v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, "");
};
// «4», «4 y 13», «4, 6 y 17»
const enLista = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} y ${l[l.length - 1]}`);
/* Las reglas en etiquetas cortas. Con `base` (las de la comunidad) marca cuáles
   cambian y cómo son allá (`antes`); lo que está apagado —sin Medal, sin Regla 8—
   solo se nombra si en la comunidad está prendido. */
function fichasDeReglas(r, courseId, cur = "S/.", base = null) {
  const cifra = (v) => String(Math.round(v * 100) / 100);
  const describir = (c) => {
    const x = formDeReglas(c);
    const hoyos = (x.regla8Map[courseId] || []).map(Number).sort((p, q) => p - q);
    const si = (txt) => ({ txt, prendida: true }), no = (txt) => ({ txt, prendida: false });
    return {
      rulePct: si(`Hándicap ${cifra(x.rulePct)}%`),
      tokenValue: si(`Token ${cur}${cifra(x.tokenValue)}`),
      bet: si(`F${cifra(x.front)} · B${cifra(x.back)} · M${cifra(x.match)} · Bye${cifra(x.bye)}`),
      medal: x.medalTokens > 0 ? si(`Medal ${cifra(x.medalTokens)} (${cifra(x.medalPct)}%)`) : no("Sin Medal"),
      regla8: !x.regla8 ? no("Sin Regla 8") : si(hoyos.length ? `Regla 8: hoyo${hoyos.length === 1 ? "" : "s"} ${enLista(hoyos)}` : "Regla 8 sin hoyos marcados"),
      multiStroke: x.multiStroke ? si("Más de 1 stroke por hoyo") : no("Máximo 1 stroke por hoyo"),
    };
  };
  const a = describir(r), b = base ? describir(base) : null;
  return Object.keys(a).map((k) => {
    const cambia = !!b && a[k].txt !== b[k].txt;
    return { k, txt: a[k].txt, cambia, antes: cambia ? b[k].txt : null, ver: a[k].prendida || cambia };
  }).filter((x) => x.ver).map(({ ver, ...x }) => x);
}
/* En una frase, para los mensajes: con los nombres completos de los caminos. */
const textoReglas = (r, courseId, cur) => fichasDeReglas(r, courseId, cur).map((x) => {
  if (x.k !== "bet") return x.txt;
  const b = formDeReglas(r);
  return `Front ${b.front}, Back ${b.back}, Match ${b.match}, Bye ${b.bye}`;
}).join(" · ");
/* ¿Son las mismas que las de la comunidad? Entonces el evento no guarda nada
   propio y sigue a la comunidad. */
const mismasReglas = (r, base, courseId) => !fichasDeReglas(r, courseId, "", base).some((x) => x.cambia);

/* Ronda simple (1 o 2 jugadores por grupo): solo tarjeta, sin apuestas.
   Calcula gross, neto (con el % de hándicap elegido) y diferencia vs par. */
function computeSimpleRound(event, course, rules) {
  const parTotal = course.pars.reduce((a, b) => a + b, 0);
  const rows = [];
  event.teams.forEach((t) => t.players.forEach((p) => {
    const grossTotal = p.gross.reduce((s, g) => s + (parseInt(g) || 0), 0);
    const adj = adjustedHcp(parseInt(p.hcp) || 0, rules.rulePct);
    rows.push({
      id: p.id, name: p.name, hcp: p.hcp, adj,
      grossTotal, netTotal: grossTotal - adj, vsPar: grossTotal - parTotal,
      teamTok: 0, groupTok: 0, totalTok: 0, teamMoney: 0, groupMoney: 0, totalMoney: 0, contests: [],
    });
  }));
  rows.sort((a, b) => a.netTotal - b.netTotal);
  return { simple: true, rows, parTotal, eventStart: event.teams[0]?.start || 1, tokenValue: 0, breakdown: [] };
}

function SimpleResults({ results }) {
  const cellR = { padding: "10px 12px", textAlign: "right" };
  return (
    <div>
      <div style={{ marginBottom: 12 }}><Chip tone="neutral">Ronda simple · sin apuestas · Par {results.parTotal}</Chip></div>
      <Card style={{ overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: "26px 1.5fr .8fr .8fr .8fr", background: C.greenDeep, color: C.lime, fontWeight: 700, fontSize: 12.5, padding: "10px 14px" }}>
          <div>#</div><div>Jugador</div><div style={{ textAlign: "right" }}>Gross</div><div style={{ textAlign: "right" }}>Neto</div><div style={{ textAlign: "right" }}>vs Par</div>
        </div>
        {results.rows.map((r, i) => (
          <div key={r.id} style={{ display: "grid", gridTemplateColumns: "26px 1.5fr .8fr .8fr .8fr", padding: "11px 14px", alignItems: "center", borderTop: `1px solid ${C.line}`, background: i % 2 ? C.cream : C.paper }}>
            <div style={{ fontWeight: 800, color: i === 0 ? C.gold : "#9aa69e", fontFamily: "'Fraunces'" }}>{i + 1}</div>
            <div style={{ fontWeight: 600 }}>{r.name} <span style={{ color: "#9aa69e", fontSize: 12 }}>· hcp {r.hcp} (aj. {r.adj})</span></div>
            <div style={{ textAlign: "right", fontWeight: 700 }}>{r.grossTotal}</div>
            <div style={{ textAlign: "right", fontWeight: 800, fontFamily: "'Fraunces'", fontSize: 16, color: C.green }}>{r.netTotal}</div>
            <div style={{ textAlign: "right", fontWeight: 700, color: r.vsPar < 0 ? "#3fa46a" : r.vsPar > 0 ? C.red : "#9aa69e" }}>{r.vsPar > 0 ? "+" + r.vsPar : r.vsPar}</div>
          </div>
        ))}
      </Card>
      <div style={{ fontSize: 12.5, color: "#7a8780", marginTop: 10 }}>Los scores de esta ronda cuentan para tus estadísticas y tu historial de tarjetas.</div>
    </div>
  );
}

/* ---- COMPARTIR RESULTADOS POR WHATSAPP ----
   Arma un mensaje de texto plano (WhatsApp no entiende tablas): título,
   cancha y fecha, la tabla del día en una línea por jugador y, al final,
   quién ganó. Sirve igual para una fecha de comunidad y para una ronda libre. */
const waMoney = (v, cur) => (v >= 0 ? "+" : "-") + cur + Math.abs(v).toFixed(2);
const POS_ICON = ["🥇", "🥈", "🥉"];
function roundShareText(round, { communityName, courseName, currency = "S/." } = {}) {
  const res = round.results || {};
  const rows = res.rows || [];
  const L = [];
  L.push(`⛳ *${round.eventName || "Ronda"}*`);
  L.push(`${round.date}${courseName ? " · " + courseName : ""}${esPorVuelta(round.recorrido) ? ` (${RECORRIDOS[round.recorrido].corto.toLowerCase()})` : ""}`);
  if (communityName) L.push(communityName);
  // Si el evento tuvo sus propias reglas, el mensaje lo dice: el pozo no se
  // compara con el de otra fecha si el token valía otra cosa.
  if (round.reglasPropias && !res.simple) L.push(`⚙️ Reglas de esta fecha: ${textoReglas(round.reglasPropias, round.courseId, currency)}`);
  L.push("");
  if (res.simple) {
    L.push(`*Tarjetas* (par ${res.parTotal})`);
    [...rows].sort((a, b) => a.netTotal - b.netTotal).forEach((r, i) => {
      const vs = r.vsPar > 0 ? "+" + r.vsPar : r.vsPar;
      L.push(`${POS_ICON[i] || i + 1 + "."} ${r.name}${r.guest ? " 🎟️" : ""} — ${r.grossTotal} gross · ${r.netTotal} neto (${vs})`);
    });
  } else {
    L.push("*Resultados del día*");
    const sorted = [...rows].sort((a, b) => b.totalMoney - a.totalMoney);
    sorted.forEach((r, i) => {
      L.push(`${POS_ICON[i] || i + 1 + "."} ${r.name}${r.guest ? " 🎟️" : ""} — ${waMoney(r.totalMoney, currency)}`);
    });
    const ganadores = sorted.filter((r) => r.totalMoney > 0);
    if (ganadores.length) {
      L.push("");
      L.push(`💰 Pozo del día: ${currency}${ganadores.reduce((s, r) => s + r.totalMoney, 0).toFixed(2)}`);
    }
    if (rows.some((r) => r.guest)) L.push("🎟️ = invitado (no suma a la money list)");
  }
  L.push("");
  L.push("Anotado con GolfBuddy ⛳");
  return L.join("\n");
}
const openWhatsApp = (texto) => window.open("https://wa.me/?text=" + encodeURIComponent(texto), "_blank");
/* Botón reutilizable para compartir una ronda ya consolidada */
function ShareRoundBtn({ round, communityName, courseName, currency, style }) {
  if (!round || !round.results) return null;
  return (
    <Btn variant="gold" style={style}
      onClick={() => openWhatsApp(roundShareText(round, { communityName, courseName, currency }))}>
      📲 Compartir por WhatsApp
    </Btn>
  );
}
/* ---- COMPARTIR LOS GRUPOS POR WHATSAPP ----
   Con los grupos ya confirmados, para avisar antes de jugar: quién juega con quién, por qué
   hoyo sale cada grupo y quién anota. Si las parejas ya están, van las mismas que se ven en
   la pantalla. Se arma con los grupos de ese momento: si alguien cambia, se manda otra vez y
   sale corregido. No lleva hándicaps a propósito: el de hoy se confirma recién al anotar. */
const DIAS_SEMANA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
function gruposShareText(event, { community, course, players, anotador, enlace }) {
  const grupos = conGente(event), invitados = new Set((event.guests || []).map((g) => g.id));
  const [a, m, d] = String(event.date || "").split("-").map(Number);
  const dia = DIAS_SEMANA[new Date(a, m - 1, d).getDay()];
  const L = [`⛳ *${community.name}* — ${grupos.length === 1 ? "grupo confirmado" : "grupos confirmados"}:`];
  if (community.id !== "libre") L.push(`*${event.name}*`);   // una ronda libre ya lleva su nombre arriba
  L.push(`📅 ${dia ? dia + " " : ""}${fechaCorta(event.date)}${course ? " · " + course.name : ""}${esPorVuelta(event.recorrido) ? ` (${RECORRIDOS[event.recorrido].corto.toLowerCase()})` : ""}`);
  if (event.reglasPropias) L.push(`⚙️ Reglas solo de este evento: ${textoReglas(event.reglasPropias, event.courseId, community.currency)}`);
  const nombre = (id) => `${resolveName(id, players)}${invitados.has(id) ? " 🎟️" : ""}`;
  const llevaParejas = (g) => g.playerIds.length > 3, hayParejas = grupos.some((g) => llevaParejas(g) && ordenDeParejas(g));
  grupos.forEach((g) => {
    L.push("", `*Grupo ${g.id}* · salida hoyo ${nroHoyo(course, (salidaFija(event.recorrido) ?? g.start) - 1)}`);
    const orden = llevaParejas(g) && ordenDeParejas(g);
    if (orden) {
      const [a, b, ...otros] = orden.map(nombre), rotan = otros.length > 2;   // con 5, los otros 3 se turnan
      L.push(`• ${a} & ${b}${rotan ? " (pareja fija)" : ""}`, "   vs", `• ${rotan ? `${otros.join(", ")} (rotan)` : otros.join(" & ")}`);
    } else {
      g.playerIds.forEach((id) => L.push(`• ${nombre(id)}`));
      if (hayParejas && llevaParejas(g)) L.push("🎲 Parejas por definir");   // si no, parecería un olvido
    }
    if (anotador(g)) L.push(`✍️ Anota ${anotador(g)}`);
  });
  L.push("");
  if (grupos.some((g) => g.playerIds.some((id) => invitados.has(id)))) L.push("🎟️ = invitado");
  L.push(`Síguelo en vivo en la app: ${enlace}`);
  return L.join("\n");
}

/* ---------------- CATÁLOGO DE CANCHAS ----------------
   Base de datos oficial que mantiene el administrador de la app.
   Los usuarios solo la consultan; las reglas de juego viven en las
   comunidades o en cada ronda. */
const SEED_COURSES = [
  {
    id: "losinkas",
    name: "Golf Los Inkas",
    location: "Monterrico, Lima · Perú",
    pars:    [4, 4, 5, 3, 4, 3, 4, 5, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4],
    strokes: [9, 13, 5, 15, 1, 17, 11, 3, 7, 8, 10, 14, 18, 12, 2, 4, 16, 6],
  },
  {
    id: "asia",
    name: "Asia Golf",
    location: "Asia, Lima · Perú",
    pars:    [5, 4, 4, 4, 3, 5, 4, 3, 4, 4, 4, 5, 3, 4, 4, 3, 4, 5],
    strokes: [15, 9, 5, 7, 13, 11, 3, 17, 1, 2, 8, 12, 14, 10, 6, 18, 4, 16],
  },
];

/* Resuelve el nombre legible de un id de miembro/participante */
/* Nombre para mostrar. Dos personas distintas se pueden llamar igual —un padre
   y un hijo, sin ir más lejos—, y verlos idénticos en una lista lleva a
   confundirlos o a borrar al que no era. Cuando el nombre y el primer apellido
   coinciden con los de otro, se suma el segundo apellido. Si alguno no lo tiene
   cargado, se marca con la parte de su correo: feo, pero mejor que dos filas
   iguales, y se nota que falta completar el dato. */
const nombreYApellido = (p) => (p.name + (p.last ? " " + p.last : "")).trim();
function resolveName(id, players) {
  const lista = players || [];
  const u = lista.find((p) => p.id === id);
  if (u) {
    const base = nombreYApellido(u);
    const mismo = (p) => nombreYApellido(p).toLowerCase() === base.toLowerCase();
    if (!lista.some((p) => p.id !== id && mismo(p))) return base;
    if (u.last2 && String(u.last2).trim()) return `${base} ${String(u.last2).trim()}`;
    // Sin segundo apellido no queda nada humano con qué separarlos: se usa un
    // trocito de su identificador. Feo a propósito, para que alguien complete
    // el segundo apellido y desaparezca.
    return `${base} (${String(id).slice(0, 4)})`;
  }
  const m = /^P(\d+)$/.exec(id);
  if (m) return "Player " + m[1];
  return id;
}
/* Nombre corto dentro de un grupo: el nombre de pila, y si dos lo comparten
   —el día que juegan dos Rodrigos— se le suma el apellido para poder
   distinguirlos. Devuelve una función id → etiqueta. */
function nombresCortos(ids, players) {
  const completo = {}, pila = {}, apellido = {};
  (ids || []).forEach((id) => {
    completo[id] = resolveName(id, players);
    const u = (players || []).find((p) => p.id === id);
    // Un invitado ("Inv A") no tiene apellido aparte: su nombre es todo lo que
    // hay, y cortarlo por el espacio lo dejaría en "Inv" para todos.
    pila[id] = u && u.name ? String(u.name).trim() : completo[id];
    apellido[id] = u && u.last ? String(u.last).trim() : "";
  });
  const cuantos = {};
  Object.values(pila).forEach((n) => (cuantos[n] = (cuantos[n] || 0) + 1));
  const etiqueta = {};
  (ids || []).forEach((id) => {
    etiqueta[id] = cuantos[pila[id]] <= 1 ? pila[id]
      : (apellido[id] ? `${pila[id]} ${apellido[id].split(" ")[0]}` : completo[id]);
  });
  // Si dos siguen chocando (mismo nombre y primer apellido) se usa el completo,
  // que ya trae el segundo apellido justamente para estos casos.
  const rep = {};
  Object.values(etiqueta).forEach((n) => (rep[n] = (rep[n] || 0) + 1));
  (ids || []).forEach((id) => { if (rep[etiqueta[id]] > 1) etiqueta[id] = completo[id]; });
  return (id) => etiqueta[id] || resolveName(id, players);
}

/* ---- BUSCAR A UN JUGADOR ----
   Sin tildes ni mayúsculas y con cualquier parte del nombre: "muñoz", "MUNOZ" y
   "ro mu" encuentran a Rodrigo Muñoz. Primero salen aquellos cuyo nombre empieza
   así, después los que tienen un apellido que empieza así, y al final los que
   solo lo contienen ("berto" → Alberto; con una o dos letras sería puro ruido).
   También sirve el segundo apellido, que en las listas no se muestra: si fue eso
   lo que coincidió, `conSegundo` lo trae, para que se entienda por qué salió. */
const palabrasDe = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f'’`´]/g, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const mismoTexto = (a, b) => palabrasDe(a).join(" ") === palabrasDe(b).join(" ");
function buscarJugadores(texto, lista) {
  const partes = palabrasDe(texto);
  if (!partes.length) return [];
  const empieza = (palabras, p) => palabras.some((w) => w.startsWith(p));
  const esta = (palabras, p) => empieza(palabras, p) || (p.length > 2 && palabras.some((w) => w.includes(p)));
  return (lista || []).map((j) => {
    const nombre = palabrasDe(j.name), todas = [...nombre, ...palabrasDe(j.segundo)];
    if (!partes.every((p) => esta(todas, p))) return null;
    const orden = !partes.every((p) => empieza(todas, p)) ? 2 : (nombre[0] || "").startsWith(partes[0]) ? 0 : 1;
    return { orden, j: partes.every((p) => esta(nombre, p)) ? j : { ...j, conSegundo: `${j.name} ${j.segundo}` } };
  }).filter(Boolean)
    .sort((a, b) => a.orden - b.orden || a.j.name.localeCompare(b.j.name, "es", { sensitivity: "base" }))
    .map((x) => x.j);
}
/* Todos los que tienen cuenta, listos para buscar. Cuántos se llaman igual se
   cuenta una sola vez: `resolveName` repasa la lista entera por cada persona, y
   con miles de cuentas la pantalla se trabaría. */
const cuentasParaBuscar = (players) => {
  const lista = players || [], veces = new Map();
  const clave = (p) => nombreYApellido(p).toLowerCase();
  lista.forEach((p) => veces.set(clave(p), (veces.get(clave(p)) || 0) + 1));
  return lista.filter((p) => (p.cuenta || p.email)).map((p) => ({ id: p.id,
    name: veces.get(clave(p)) > 1 ? resolveName(p.id, lista) : nombreYApellido(p),
    segundo: String(p.last2 || "").trim() }));
};

const isAdmin = (community, meId) => community.admin === meId || (community.admins || []).includes(meId);
const autoPairsIds = (ids) => (ids.length === 4 ? [[ids[0], ids[1]], [ids[2], ids[3]]] : []);
// Barajado justo (Fisher-Yates) para el sorteo de parejas en el tee
const shuffleIds = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
// Las parejas ya definidas (sorteadas o elegidas), mientras jueguen los mismos; null si faltan.
const ordenDeParejas = (g) => (g.drawnOrder && g.drawnOrder.length === g.playerIds.length && g.drawnOrder.every((id) => g.playerIds.includes(id)) ? g.drawnOrder : null);
// Orden efectivo de un grupo: el sorteado si existe y sigue vigente
const groupOrder = (g) => ordenDeParejas(g) || g.playerIds;

/* ---- TEMPORADAS ----
   Una temporada es un AÑO: la del 2026 son las fechas con date 2026-… Todo lo
   acumulado —money list, ranking, pozo, resultados— se mira por temporada. */
const temporadaDe = (r) => String(r.date || "").slice(0, 4) || "—";
const temporadaActual = () => String(new Date().getFullYear());
/* Temporadas con datos en una comunidad: las de sus rondas más las del histórico */
function temporadasDe(communityId, rounds, community) {
  const set = new Set(rounds.filter((r) => r.communityId === communityId && !r.results.simple).map(temporadaDe));
  Object.keys((community && community.historico) || {}).forEach((t) => set.add(t));
  set.add(temporadaActual());
  return [...set].sort((a, b) => (a < b ? 1 : -1));
}
const rondasTemporada = (communityId, rounds, temporada) =>
  rounds.filter((r) => r.communityId === communityId && !r.results.simple && !r.soloTarjeta
                    && (!temporada || temporadaDe(r) === temporada));

/* ---- HISTÓRICO ----
   Fechas de la temporada jugadas ANTES de usar la app: no tienen tarjeta ni
   scores, solo lo que cada uno ganó o perdió y en cuántas fechas jugó. Se suman
   a la money list, al ranking y al pozo sin tocar las rondas ya guardadas.
   Viven en `community.historico[temporada]`. */
const HIST_VACIO = { fechas: 0, jugadores: {}, pozo: [] };
const historicoDe = (community, temporada) => {
  const h = ((community && community.historico) || {})[temporada];
  if (!h) return HIST_VACIO;
  return { fechas: +h.fechas || 0, jugadores: h.jugadores || {}, pozo: h.pozo || [],
           desde: h.desde, hasta: h.hasta, nota: h.nota };
};

/* ---- TARJETAS DE LAS FECHAS PREVIAS A LA APP ----
   De esas fechas la planilla sí guarda la tarjeta hoyo por hoyo y el hándicap
   del día. Se cargan aparte (colección gb_histcards_v1) y se convierten en
   rondas "solo tarjeta": alimentan estadísticas, hándicap, tarjetas del perfil
   y el cara a cara, pero NUNCA la plata — esa vive en `community.historico` y
   ya está cuadrada. Por eso llevan `soloTarjeta` y las vistas de dinero las
   excluyen explícitamente. */
function rondasDeTarjetas(histCards, communities, players) {
  const out = [];
  // Mientras las tarjetas viejas estén a la vez en la fila única y en la de
  // cada comunidad, el mismo paquete puede llegar dos veces. Una fecha repetida
  // contaría doble en las estadísticas, así que se descarta por su id.
  const yaEsta = new Set();
  (histCards || []).forEach((paq) => {
    if (!paq || !Array.isArray(paq.tarjetas)) return;
    const porFecha = {};
    paq.tarjetas.forEach((t) => (porFecha[t.d] || (porFecha[t.d] = [])).push(t));
    Object.entries(porFecha).forEach(([date, ts]) => {
      const jugadores = ts.map((t) => ({
        id: t.p, name: resolveName(t.p, players), hcp: t.h, gross: t.g,
      }));
      const id = `hist-${paq.communityId}-${date}`;
      if (yaEsta.has(id)) return;
      yaEsta.add(id);
      out.push({
        id, communityId: paq.communityId, courseId: paq.courseId,
        date, eventName: "Fecha anterior a la app", soloTarjeta: true,
        teams: [{ id: 1, start: 1, players: jugadores, pairs: [] }],
        results: { simple: false, eventStart: 1, tokenValue: 0, breakdown: [],
          rows: jugadores.map((p) => ({ id: p.id, name: p.name, totalMoney: 0, contests: [] })) },
      });
    });
  });
  return out;
}
/* Las rondas que sirven para estadísticas: las de la app más las solo-tarjeta */
const conTarjetas = (rounds, histRounds) => [...(rounds || []), ...(histRounds || [])];

/* Money list de una comunidad en una temporada (incluye el histórico) */
function communityMoneyList(communityId, rounds, temporada, community) {
  const agg = {};
  const fila = (id, name) => agg[id] || (agg[id] = { id, name, total: 0, rounds: 0, best: -Infinity, worst: Infinity, hist: 0, histFechas: 0 });
  const hist = historicoDe(community, temporada);
  Object.entries(hist.jugadores).forEach(([id, v]) => {
    const a = fila(id, null);
    a.total += +v.money || 0; a.rounds += +v.fechas || 0;
    a.hist += +v.money || 0; a.histFechas += +v.fechas || 0;
  });
  rondasTemporada(communityId, rounds, temporada).forEach((r) => {
    r.results.rows.forEach((row) => {
      if (row.guest) return; // invitados no cuentan para la money list acumulada
      const a = fila(row.id, row.name);
      if (!a.name) a.name = row.name;
      a.total += row.totalMoney; a.rounds++;
      a.best = Math.max(a.best, row.totalMoney); a.worst = Math.min(a.worst, row.totalMoney);
    });
  });
  return Object.values(agg).sort((x, y) => y.total - x.total);
}

/* Money list del jugador agrupada por comunidad */
function playerMoneyByCommunity(meId, rounds, communities = []) {
  const byComm = {};
  const fila = (cid) => byComm[cid] || (byComm[cid] = {
    communityId: cid, total: 0, rounds: 0, best: -Infinity, worst: Infinity,
    hist: 0, histFechas: 0, temporadas: {},
  });
  const temp = (b, t) => b.temporadas[t] || (b.temporadas[t] = { temporada: t, total: 0, rounds: 0, hist: 0, histFechas: 0 });
  // Lo jugado dentro de la app
  rounds.filter((r) => !r.results.simple && !r.soloTarjeta).forEach((r) => {
    const row = r.results.rows.find((x) => x.id === meId);
    if (!row || row.guest) return;
    const b = fila(r.communityId), t = temp(b, temporadaDe(r));
    b.total += row.totalMoney; b.rounds++;
    t.total += row.totalMoney; t.rounds++;
    b.best = Math.max(b.best, row.totalMoney); b.worst = Math.min(b.worst, row.totalMoney);
  });
  // Y las fechas de cada temporada jugadas antes de usar la app
  (communities || []).forEach((c) => {
    Object.entries((c && c.historico) || {}).forEach(([temporada, h]) => {
      const v = ((h && h.jugadores) || {})[meId];
      if (!v) return;
      const b = fila(c.id), t = temp(b, temporada);
      const m = +v.money || 0, f = +v.fechas || 0;
      b.total += m; b.rounds += f; b.hist += m; b.histFechas += f;
      t.total += m; t.rounds += f; t.hist += m; t.histFechas += f;
    });
  });
  return Object.values(byComm).map((b) => ({
    ...b, temporadas: Object.values(b.temporadas).sort((x, y) => (x.temporada < y.temporada ? 1 : -1)),
  }));
}

/* ---- RANKING DE LA COMUNIDAD ----
   Réplica del cálculo que el grupo llevaba en Excel (hoja "Normalizacion"):
     NormML   = (ML   - mín) / (máx - mín)
     NormPart = (%Part - mín) / (máx - mín)      %Part = fechas jugadas / fechas válidas
     Ranking  = NormML * pesoML + NormPart * pesoPart      (50/50 por defecto)
   Reglas acordadas: solo miembros (los invitados no acumulan) y solo fechas de
   2 grupos o más — una fecha de un solo grupo no entra al ranking. */
const RANK_DEFAULT = { wMoney: 50, wPart: 50 };
const rankWeights = (community) => {
  const r = community.rank || RANK_DEFAULT;
  const a = Number.isFinite(+r.wMoney) ? +r.wMoney : 50;
  const b = Number.isFinite(+r.wPart) ? +r.wPart : 50;
  const s = a + b;
  return s > 0 ? { wMoney: a / s, wPart: b / s, pctMoney: Math.round((a / s) * 100), pctPart: Math.round((b / s) * 100) }
               : { wMoney: .5, wPart: .5, pctMoney: 50, pctPart: 50 };
};
/* Fechas que cuentan para el ranking: de la comunidad, de esa temporada, no
   libres y con 2+ grupos */
const rankingRounds = (communityId, rounds, temporada) =>
  rondasTemporada(communityId, rounds, temporada).filter((r) => (r.teams || []).length >= 2);

// Normalización min–max. Si todos empatan no hay rango: vale 1 para todos (no altera el orden).
const minMax = (v, min, max) => (max === min ? 1 : (v - min) / (max - min));

function communityRanking(community, rounds, temporada) {
  const rds = rankingRounds(community.id, rounds, temporada);
  const hist = historicoDe(community, temporada);
  const fechas = new Set(rds.map((r) => r.date)).size + hist.fechas;
  const members = new Set(community.members || []);
  const agg = {};
  const fila = (id, name) => agg[id] || (agg[id] = { id, name, ml: 0, fechas: 0, hist: 0, histFechas: 0 });
  // En la TABLA solo salen los miembros con al menos una fecha: quien todavía
  // no juega no aparece hasta tener su primer registro. Pero para NORMALIZAR sí
  // se cuenta su 0, igual que la hoja Normalizacion, que corre el cálculo sobre
  // el padrón completo. Sacarlos también de la cuenta subiría el mínimo de
  // participación y movería el orden de toda la tabla.
  // Los invitados no acumulan nunca, ni aquí ni en la money list.
  members.forEach((id) => fila(id, null));
  Object.entries(hist.jugadores).forEach(([id, v]) => {
    if (!members.has(id)) return;
    const a = fila(id, null);
    a.ml += +v.money || 0; a.fechas += +v.fechas || 0;
    a.hist += +v.money || 0; a.histFechas += +v.fechas || 0;
  });
  rds.forEach((r) => {
    r.results.rows.forEach((row) => {
      if (row.guest || !members.has(row.id)) return; // invitados y ex-miembros fuera
      const a = fila(row.id, row.name);
      if (!a.name) a.name = row.name;
      a.ml += row.totalMoney; a.fechas++;
    });
  });
  const todos = Object.values(agg);                 // el padrón: normaliza sobre esto
  const list = todos.filter((p) => p.fechas > 0);   // la tabla: solo quienes ya jugaron
  const sinFechas = todos.length - list.length;
  if (!list.length) return { rows: [], fechas, sinFechas, weights: rankWeights(community), hist };

  todos.forEach((p) => (p.pctPart = fechas ? p.fechas / fechas : 0));
  const mls = todos.map((p) => p.ml), parts = todos.map((p) => p.pctPart);
  const minMl = Math.min(...mls), maxMl = Math.max(...mls);
  const minPt = Math.min(...parts), maxPt = Math.max(...parts);
  const w = rankWeights(community);
  list.forEach((p) => {
    p.normMl = minMax(p.ml, minMl, maxMl);
    p.normPart = minMax(p.pctPart, minPt, maxPt);
    p.score = p.normMl * w.wMoney + p.normPart * w.wPart;
  });
  // Las tres posiciones del tablero: ranking, money list y participación.
  // Los empates comparten posición (1º, 1º, 3º), como en cualquier tabla.
  const posBy = (key) => {
    const ord = [...list].sort((a, b) => b[key] - a[key]);
    const pos = {}; let last = null, lastPos = 0;
    ord.forEach((p, i) => { if (last === null || p[key] !== last) { lastPos = i + 1; last = p[key]; } pos[p.id] = lastPos; });
    return pos;
  };
  const pR = posBy("score"), pM = posBy("ml"), pP = posBy("fechas");
  list.forEach((p) => { p.posRank = pR[p.id]; p.posMl = pM[p.id]; p.posPart = pP[p.id]; });
  return { rows: list.sort((a, b) => b.score - a.score), fechas, sinFechas, weights: w, hist };
}

/* ---- POZO DE LA COMUNIDAD (hoja "POZO" del Excel) ----
   Base de cada fecha = lo que ganaron los ganadores ese día (suma de los positivos).
   Sobre esa base se aplican los conceptos configurados (Mesa 35% / Prop 5% / Caja 10%).
   A diferencia del ranking, aquí sí entran todas las fechas: hubo plata real. */
const POZO_DEFAULT = [{ name: "Mesa", pct: 35 }, { name: "Prop", pct: 5 }, { name: "Caja", pct: 10 }];
const pozoConcepts = (community) => {
  const p = community.pozo;
  return Array.isArray(p) && p.length ? p.map((c) => ({ name: c.name || "—", pct: +c.pct || 0 })) : POZO_DEFAULT;
};
function communityPozo(community, rounds, temporada) {
  const concepts = pozoConcepts(community);
  const hist = historicoDe(community, temporada);
  const histRows = (hist.pozo || []).map((h, i) => {
    const base = +h.base || 0;
    return { id: "hist" + i, date: h.date, name: "Fecha anterior a la app", historico: true, grupos: null, base, amounts: concepts.map((c) => base * c.pct / 100) };
  });
  const rows = [...histRows, ...rondasTemporada(community.id, rounds, temporada)
    .map((r) => {
      const base = r.results.rows.reduce((s, x) => s + (x.totalMoney > 0 ? x.totalMoney : 0), 0);
      return { id: r.id, date: r.date, name: r.eventName || "Fecha", grupos: (r.teams || []).length, base, amounts: concepts.map((c) => base * c.pct / 100) };
    })]
    .sort(masRecientePrimero);
  const totals = concepts.map((_, i) => rows.reduce((s, r) => s + r.amounts[i], 0));
  return { concepts, rows, totals, baseTotal: rows.reduce((s, r) => s + r.base, 0), hist };
}

/* Estadísticas de scoring del jugador (vs par) sobre todas sus rondas */
const SCORE_CATS = [
  ["ace", "Hoyo en uno", "#7b5ea7"], ["albatros", "Albatros", "#14683f"],
  ["eagle", "Eagle", "#1f7a4d"], ["birdie", "Birdie", "#3fa46a"],
  ["par", "Par", "#0f3d2e"], ["bogey", "Bogey", "#d4a843"],
  ["double", "Doble bogey", "#ca8a3a"], ["triple", "Más de doble", "#b4452f"],
];
function scoreCat(gross, par) {
  const d = gross - par;
  if (gross === 1) return "ace";
  if (d <= -3) return "albatros";
  if (d === -2) return "eagle";
  if (d === -1) return "birdie";
  if (d === 0) return "par";
  if (d === 1) return "bogey";
  if (d === 2) return "double";
  return "triple";
}
/* ---- AUDITORÍA DE UNA FECHA ----
   Rehace, desde la tarjeta guardada, todo lo que hace falta para revisar una
   fecha ya consolidada: el cuadre de la plata, los golpes hoyo por hoyo con los
   strokes que recibió cada uno, y una lista de cosas que conviene mirar.
   No calcula plata ni modifica nada: solo lee lo que quedó guardado. */
function auditarFecha(round, course, rondasPrevias = []) {
  const res = (round && round.results) || {};
  const rows = res.rows || [];
  const rg = res.rules || {};
  const pct = rg.rulePct ?? 100;
  const multi = !!rg.multiStroke;
  const si = (course && course.strokes) || [];
  const pars = (course && course.pars) || [];
  const r8 = rg.regla8 && (rg.regla8Holes || []).length
    ? { holes: casillasRegla8(rg.regla8Holes, course), pars } : null;

  const jugadores = [];
  (round.teams || []).forEach((t) => (t.players || []).forEach((p) => jugadores.push({ ...p, grupo: t.id, start: t.start })));
  const adj = {}; jugadores.forEach((p) => (adj[p.id] = adjustedHcp(parseInt(p.hcp) || 0, pct)));
  // La base del evento: el hándicap ajustado más bajo de toda la fecha. Es la
  // misma que usa el Individual general, el concurso que juegan todos.
  const base = jugadores.length ? Math.min(...jugadores.map((p) => adj[p.id])) : 0;

  const tarjetas = jugadores.map((p) => {
    const ph = adj[p.id] - base;
    const gross = (p.gross || []).map((g) => (g === "" || g == null ? null : parseInt(g)));
    const completa = gross.length === 18 && gross.every((g) => g != null && !Number.isNaN(g));
    const net = completa && si.length ? netScores(gross, ph, si, multi, r8) : gross;
    const strokes = si.length ? si.map((s) => strokesOnHole(effPh(ph, multi), s)) : gross.map(() => 0);
    const fila = rows.find((r) => r.id === p.id) || {};
    const suma = (arr, a, b) => arr.slice(a, b).reduce((s, g) => s + (g || 0), 0);
    return {
      id: p.id, name: p.name, grupo: p.grupo, hcp: parseInt(p.hcp) || 0, adj: adj[p.id], ph,
      gross, net, strokes, completa, guest: !!fila.guest,
      grossOut: suma(gross, 0, 9), grossIn: suma(gross, 9, 18), grossTotal: suma(gross, 0, 18),
      netOut: suma(net, 0, 9), netIn: suma(net, 9, 18), netTotal: suma(net, 0, 18),
      money: fila.totalMoney || 0, tok: fila.totalTok || 0,
      enResultados: !!rows.find((r) => r.id === p.id),
    };
  });

  const sumaMoney = rows.reduce((s, r) => s + (r.totalMoney || 0), 0);
  const sumaTok = rows.reduce((s, r) => s + (r.totalTok || 0), 0);
  // El Machetero es de suma cero: lo que pierde uno lo gana otro. Si no da cero,
  // algo se calculó mal o la fecha quedó a medio guardar.
  const cuadre = { money: sumaMoney, tok: sumaTok, ok: Math.abs(sumaMoney) < 0.005 && Math.abs(sumaTok) < 0.005 };

  const avisos = [];
  if (!cuadre.ok) avisos.push({ tono: "error", txt: `La plata no cuadra: suma ${sumaMoney.toFixed(2)} en vez de 0. Revísala con quien anotó.` });
  if (!si.length) avisos.push({ tono: "error", txt: "No se encontró la cancha de esta fecha: los netos y los strokes no se pueden rehacer." });
  tarjetas.forEach((t) => {
    if (!t.completa) avisos.push({ tono: "error", txt: `${t.name}: la tarjeta no tiene los 18 hoyos completos.` });
    const raros = t.gross.map((g, i) => ({ g, i })).filter((x) => x.g != null && (x.g < 1 || x.g > 12));
    if (raros.length) avisos.push({ tono: "revisar", txt: `${t.name}: golpes poco creíbles en el hoyo ${raros.map((x) => nombreHoyo(course, x.i)).join(", ")} (${raros.map((x) => x.g).join(", ")}).` });
    if (!t.enResultados) avisos.push({ tono: "error", txt: `${t.name} está en la tarjeta pero no en los resultados.` });
  });
  /* Grupos vs. Grupos (solo con más de un grupo). Con más grupos de 3 que de 4,
     cada grupo jugó con 3 scores y en los de 4 (o 5) salió uno (o dos) por
     sorteo; si no, a cada grupo de 3 se le prestó uno de un grupo de cuatro. */
  const equipos = round.teams || [];
  const tamanos = equipos.map((t) => (t.players || []).length);
  const conTres = tamanos.length > 1 && gvgConTres(tamanos);
  if (conTres) avisos.push({ tono: "info", txt: `Hubo más grupos de 3 que de 4: en Grupos vs. Grupos cada grupo jugó con 3 scores, sin préstamo.` });
  equipos.forEach((t) => {
    const n = (t.players || []).length;
    if (n < 3 || n > 5) avisos.push({ tono: "error", txt: `El grupo ${t.id} quedó con ${n} jugador${n === 1 ? "" : "es"}: el Machetero se juega de 3 a 5.` });
    else if (tamanos.length < 2) return;
    else if (conTres && n > 3) {
      const fuera = (t.fueraGvG || []).map((id) => (t.players.find((p) => p.id === id) || {}).name).filter(Boolean);
      avisos.push({ tono: "info", txt: fuera.length
        ? `El grupo ${t.id} jugó de ${n}: en Grupos vs. Grupos no contó ${fuera.join(" ni ")} (sorteo).`
        : `El grupo ${t.id} jugó de ${n}: en Grupos vs. Grupos ${n - 3 > 1 ? "no contaron los dos últimos" : "no contó el último"} (no había sorteo guardado).` });
    }
    else if (!conTres && n === 3) avisos.push({ tono: "info", txt: `El grupo ${t.id} jugó de 3: se le prestó un jugador de un grupo de cuatro (regla 10).` });
  });
  // Un hándicap que se movió mucho de una fecha a la otra suele ser un tipeo.
  tarjetas.forEach((t) => {
    const previas = (rondasPrevias || []).filter((r) => String(r.date || "") < String(round.date || ""));
    const ant = ultimoHcpJugado(t.id, previas);
    if (ant && Math.abs(ant.hcp - t.hcp) >= 4) {
      avisos.push({ tono: "revisar", txt: `${t.name} jugó con ${t.hcp} y en su fecha anterior (${fechaCorta(ant.date)}) con ${ant.hcp}.` });
    }
  });
  const invitados = tarjetas.filter((t) => t.guest);
  if (invitados.length) avisos.push({ tono: "info", txt: `${invitados.length} invitado${invitados.length === 1 ? "" : "s"} (${invitados.map((t) => t.name).join(", ")}): juegan las cuentas del día pero no entran a la money list.` });

  return { cuadre, tarjetas, avisos, base, pct, multi, pars, si,
    regla8: r8 ? (rg.regla8Holes || []) : [], eventStart: res.eventStart || 1 };
}

function playerScoreStats(meId, rounds, courses) {
  const counts = { ace: 0, albatros: 0, eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0, triple: 0 };
  let holes = 0;
  rounds.forEach((r) => {
    // La tarjeta de ESA fecha: jugando una vuelta dos veces, la casilla 10 es
    // el hoyo 1 otra vez, con su par (no el par del hoyo 10).
    const course = canchaDe(courses, r);
    if (!course) return;
    r.teams.forEach((t) => t.players.forEach((p) => {
      if (p.id !== meId) return;
      p.gross.forEach((g, h) => { if (g != null && g !== "") { counts[scoreCat(g, course.pars[h])]++; holes++; } });
    }));
  });
  return { counts, holes };
}
/* Rendimiento hoyo por hoyo en una cancha: promedio vs par de cada hoyo.
   Responde "¿qué hoyos me cuestan el año?", como en la hoja Calculos Stats. */
function playerHoleStats(meId, rounds, courseId, courses) {
  const course = courses.find((c) => c.id === courseId);
  if (!course) return null;
  const suma = new Array(18).fill(0), veces = new Array(18).fill(0);
  let vueltas = 0;
  rounds.filter((r) => r.courseId === courseId).forEach((r) => {
    let mp = null; r.teams.forEach((t) => t.players.forEach((p) => { if (p.id === meId) mp = p; }));
    if (!mp) return;
    // Cada golpe va al hoyo REAL de la cancha. Jugando del 1 al 9 dos veces,
    // la casilla 10 es el hoyo 1: suma al 1, no al 10 (que ese día estaba cerrado).
    const tarjeta = canchaDeLaFecha(course, r.recorrido);
    let contó = false;
    mp.gross.forEach((g, h) => {
      const v = parseInt(g);
      if (!v) return;
      const real = nroHoyo(tarjeta, h) - 1;
      suma[real] += v - tarjeta.pars[h]; veces[real]++; contó = true;
    });
    if (contó) vueltas++;
  });
  if (!vueltas) return null;
  const hoyos = suma.map((s, h) => ({ hoyo: h + 1, par: course.pars[h], si: course.strokes[h], vsPar: veces[h] ? s / veces[h] : null, veces: veces[h] }));
  return { course, vueltas, hoyos };
}

/* Mi plata en UNA comunidad y UNA temporada: lo que muestra el perfil.
   Sale de las mismas cuentas que el money list de la comunidad (incluido lo
   jugado antes de usar la app), así el perfil y la comunidad dicen siempre
   exactamente el mismo número. */
function miPlataEn(meId, rounds, communities, cid, temporada) {
  const community = (communities || []).find((c) => c.id === cid) || null;
  const lista = communityMoneyList(cid, rounds, temporada, community);
  const i = lista.findIndex((x) => x.id === meId);
  const yo = i >= 0 ? lista[i] : null;
  // El puesto solo tiene sentido dentro de una comunidad. Las rondas casuales
  // son cada una de otro grupo de amigos: ordenarlas juntas no dice nada.
  const casual = cid === "libre";
  return {
    total: yo ? yo.total : 0,
    fechas: yo ? yo.rounds : 0,
    hist: yo ? yo.hist : 0,
    histFechas: yo ? yo.histFechas : 0,
    mejor: yo && Number.isFinite(yo.best) ? yo.best : null,
    peor: yo && Number.isFinite(yo.worst) ? yo.worst : null,
    puesto: !casual && yo ? i + 1 : null,
    de: casual ? null : lista.length,
    // Mis fechas de esa comunidad y temporada, también las "rondas simples"
    // (sin plata, pero con tarjeta): si no, desaparecerían del perfil.
    rondas: (rounds || [])
      .filter((r) => r.communityId === cid && !r.soloTarjeta && temporadaDe(r) === temporada
                  && r.results.rows.some((x) => x.id === meId))
      .sort(masRecientePrimero),
  };
}

/* Historial del Medal: en qué fechas se jugó y con qué neto quedó el jugador */
function playerMedalHistory(meId, rounds) {
  const out = [];
  [...rounds].sort(masRecientePrimero).filter((r) => !r.results.simple).forEach((r) => {
    const row = r.results.rows.find((x) => x.id === meId);
    const medal = row && (row.contests || []).find((c) => c.medal);
    if (!medal) return;
    const netos = r.results.rows.map((x) => ((x.contests || []).find((c) => c.medal) || {}).meta?.netTotal).filter((n) => n != null);
    const mejor = netos.length ? Math.min(...netos) : null;
    out.push({
      date: r.date, name: r.eventName || "Fecha", neto: medal.meta?.netTotal ?? null,
      tokens: medal.total, anulado: !!medal.meta?.medalVoid, ganó: mejor != null && medal.meta?.netTotal === mejor && !medal.meta?.medalVoid,
    });
  });
  return out;
}

/* Cara a cara: cómo jugaron dos jugadores en las fechas que compartieron.
   Se compara por SCORE, no por plata. Gana la fecha el neto más bajo —el mismo
   neto del Medal si esa fecha lo jugó, y si no, gross menos el hándicap del
   día—, porque es lo que pone a dos hándicaps distintos en la misma vara. */
/* Armado de grupos a partir de cuántos se inscribieron. Los grupos válidos son
   de 3, 4 o 5: nunca de 1 ni de 2. Cada comunidad elige su regla (⚙️ Reglas):
   - "4y3" (la de siempre, por defecto): juegan todos. Se sale de a 4 y, si no
     se llena, de a 3; de 5 solo si son justo 5. Con 10 -> 4, 3 y 3; con 13 ->
     4, 3, 3 y 3; con 9 -> 3, 3 y 3.
   - "4y3o5": juegan todos, completando con grupos de 3 o de 5. Con 13 -> 4, 4
     y 5; con 14 -> 4, 4, 3 y 3.
   - "solo4": solo grupos de 4 (y uno de 3 si sobran justo tres); si sobran 1 o
     2, esos esperan. Con 13 -> 3 grupos de 4 y 1 esperando. */
function armadoSugerido(n, modo = "4y3") {
  if (n < 3) return { grupos: [], espera: n, motivo: "Se necesitan al menos 3 jugadores." };
  const k = Math.floor(n / 4), r = n % 4;
  const cuatros = (m) => new Array(Math.max(0, m)).fill(4);
  if (r === 0) return { grupos: cuatros(k), espera: 0 };
  if (r === 3) return { grupos: [...cuatros(k), 3], espera: 0 };
  if (modo === "solo4") return { grupos: cuatros(k), espera: r };
  if (r === 2) return { grupos: [...cuatros(k - 1), 3, 3], espera: 0 };
  // Sobra uno: un grupo de 5, o tres de 3 (con 5 justos, uno de 5 igual).
  if (modo === "4y3o5" || n === 5) return { grupos: [...cuatros(k - 1), 5], espera: 0 };
  return { grupos: [...cuatros(k - 2), 3, 3, 3], espera: 0 };
}
// La regla de armado de una comunidad. Las que solo tienen la casilla vieja
// "Priorizar grupos de 4": marcada (o nunca tocada) es la regla de siempre;
// desmarcada, completar con 3 o con 5.
const modoArmado = (c) => (c && ["4y3", "4y3o5", "solo4"].includes(c.armado) ? c.armado : c && c.prefer4 === false ? "4y3o5" : "4y3");
const MODOS_ARMADO = {
  "4y3": "De 4, y si no se llena, de 3 (de 5 solo si son justo 5)",
  "4y3o5": "De 4, completando con grupos de 3 o de 5",
  "solo4": "Solo de 4: si sobran uno o dos, esperan",
};

/* Grupos al azar: baraja a los inscritos y los reparte con la regla de la
   comunidad. Si la regla deja a alguien esperando, esperan los ÚLTIMOS en
   inscribirse (como en el armado a mano). Devuelve listas de ids. */
function armarGruposAlAzar(inscritos, modo, barajar = shuffleIds) {
  const { grupos: tamanos, espera } = armadoSugerido(inscritos.length, modo);
  const juegan = espera ? inscritos.slice(0, inscritos.length - espera) : inscritos.slice();
  const mezcla = barajar(juegan);
  let i = 0;
  const grupos = tamanos.map((t) => { const g = mezcla.slice(i, i + t); i += t; return g; });
  return { grupos, espera: espera ? inscritos.slice(inscritos.length - espera) : [] };
}
/* Texto corto del armado: "3 grupos de 4 · 1 grupo de 3" */
const textoArmado = (grupos) => {
  const cuenta = {}; grupos.forEach((g) => (cuenta[g] = (cuenta[g] || 0) + 1));
  return Object.keys(cuenta).sort((a, b) => b - a)
    .map((t) => `${cuenta[t]} ${cuenta[t] === 1 ? "grupo" : "grupos"} de ${t}`).join(" · ") || "—";
};

/* Miembros de la comunidad en orden alfabético (para todas las listas). */
const miembrosAlfabetico = (community, players) =>
  [...(community.members || [])].sort((a, b) =>
    resolveName(a, players).localeCompare(resolveName(b, players), "es", { sensitivity: "base" }));

function headToHead(aId, bId, rounds, communityId, courses = [], reglasComunidad = null) {
  const filas = rounds.filter((r) => (!communityId || r.communityId === communityId) && !r.results.simple)
    .sort(masRecientePrimero)
    .map((r) => {
      const ra = r.results.rows.find((x) => x.id === aId), rb = r.results.rows.find((x) => x.id === bId);
      if (!ra || !rb) return null;
      const dato = { [aId]: {}, [bId]: {} };
      r.teams.forEach((t) => t.players.forEach((p) => {
        if (p.id !== aId && p.id !== bId) return;
        dato[p.id].gross = p.gross.reduce((s, g) => s + (parseInt(g) || 0), 0);
        dato[p.id].hcp = parseInt(p.hcp) || 0;
      }));
      // La tarjeta de ESA fecha (si se jugó una vuelta dos veces, la de esa forma).
      const curso = canchaDe(courses, r);
      const match = matchHoyoAHoyo(aId, bId, r, curso, reglasComunidad);
      // El neto de la fecha es el del match: los golpes menos los strokes que
      // recibió en ese cara a cara. Así el total es exactamente la suma de los
      // 18 hoyos de la tira. Sin la cancha se cae al neto simple.
      const netoTotal = (id, lado) => {
        if (match) return match.hoyos.reduce((s, h) => s + (lado === "a" ? h.aNet : h.bNet), 0);
        const d = dato[id];
        return d.gross == null ? null : d.gross - d.hcp;
      };
      return { date: r.date, name: r.eventName || "Fecha", courseName: curso?.name || "", reglasPropias: !!r.reglasPropias,
        aGross: dato[aId].gross ?? null, bGross: dato[bId].gross ?? null,
        aHcp: match ? match.aHcp : (dato[aId].hcp ?? null), bHcp: match ? match.bHcp : (dato[bId].hcp ?? null),
        aStrokes: match ? match.aStrokes : null, bStrokes: match ? match.bStrokes : null,
        aNet: netoTotal(aId, "a"), bNet: netoTotal(bId, "b"), match };
    }).filter(Boolean);
  const res = { fechas: filas.length, aGanó: 0, bGanó: 0, empates: 0, filas,
    aGrossProm: null, bGrossProm: null, aNetProm: null, bNetProm: null, aMejor: null, bMejor: null,
    aHoyos: 0, bHoyos: 0, hoyosEmpatados: 0 };
  const prom = (k) => { const v = filas.map((f) => f[k]).filter((x) => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const mejor = (k) => { const v = filas.map((f) => f[k]).filter((x) => x != null); return v.length ? Math.min(...v) : null; };
  // La fecha la gana quien ganó el MATCH: más hoyos. Si no hay tarjeta de esa
  // fecha (falta la cancha) se decide por el neto total, que es lo único que hay.
  filas.forEach((f) => {
    if (f.match) {
      if (f.match.aHoyos > f.match.bHoyos) res.aGanó++;
      else if (f.match.bHoyos > f.match.aHoyos) res.bGanó++;
      else res.empates++;
      return;
    }
    if (f.aNet == null || f.bNet == null) { res.empates++; return; }
    if (f.aNet < f.bNet) res.aGanó++; else if (f.bNet < f.aNet) res.bGanó++; else res.empates++;
  });
  res.aGrossProm = prom("aGross"); res.bGrossProm = prom("bGross");
  res.aNetProm = prom("aNet"); res.bNetProm = prom("bNet");
  res.aMejor = mejor("aNet"); res.bMejor = mejor("bNet");
  filas.forEach((f) => { if (f.match) { res.aHoyos += f.match.aHoyos; res.bHoyos += f.match.bHoyos; res.hoyosEmpatados += f.match.empatados; } });
  return res;
}

/* Match hoyo a hoyo entre dos jugadores en una fecha: es el extracto del
   concurso Individual general mirando solo a esos dos. Se rehacen los netos con
   las reglas de esa fecha (guardadas en results.rules; para fechas antiguas se
   usan las de la comunidad) y la base del evento, que es la que se jugó ese día. */
function matchHoyoAHoyo(aId, bId, round, course, reglasComunidad) {
  if (!course || !course.strokes) return null;
  const rg = round.results.rules || reglasComunidad || {};
  const pct = rg.rulePct ?? 100;
  const multi = !!rg.multiStroke;
  const r8 = rg.regla8 && (rg.regla8Holes || []).length
    ? { holes: casillasRegla8(rg.regla8Holes, course), pars: course.pars || [] } : null;
  const todos = [];
  (round.teams || []).forEach((t) => (t.players || []).forEach((p) => todos.push(p)));
  const pa = todos.find((p) => p.id === aId), pb = todos.find((p) => p.id === bId);
  if (!pa || !pb) return null;
  // Match play entre los dos: la base son ELLOS DOS, no el resto de la fecha.
  // El de hándicap más bajo juega scratch y el otro recibe la diferencia, así
  // el cara a cara no depende de quién más haya jugado ese día.
  const aj = (p) => adjustedHcp(parseInt(p.hcp) || 0, pct);
  const base = Math.min(aj(pa), aj(pb));
  const phDe = (p) => aj(p) - base;
  const netDe = (p) => netScores(p.gross.map((g) => parseInt(g) || 0), phDe(p), course.strokes, multi, r8);
  const na = netDe(pa), nb = netDe(pb);
  const strDe = (p) => course.strokes.map((si1) => strokesOnHole(effPh(phDe(p), multi), si1));
  const sa = strDe(pa), sb = strDe(pb);
  const start = round.results.eventStart || 1;
  const hoyos = playOrder(start).map((h) => ({
    hoyo: h + 1, nro: nroHoyo(course, h), segunda: esSegundaPasada(course, h),
    par: (course.pars || [])[h] ?? null, si: course.strokes[h],
    aGross: parseInt(pa.gross[h]) || null, bGross: parseInt(pb.gross[h]) || null,
    aNet: na[h], bNet: nb[h], aStr: sa[h], bStr: sb[h],
    gana: na[h] < nb[h] ? "a" : nb[h] < na[h] ? "b" : null,
  }));
  const aHoyos = hoyos.filter((x) => x.gana === "a").length;
  const bHoyos = hoyos.filter((x) => x.gana === "b").length;
  return { hoyos, aHoyos, bHoyos, empatados: 18 - aHoyos - bHoyos, start, salida: nroHoyo(course, start - 1), pct,
    aHcp: parseInt(pa.hcp) || 0, bHcp: parseInt(pb.hcp) || 0,
    aStrokes: Math.min(phDe(pa), multi ? 999 : 18),
    bStrokes: Math.min(phDe(pb), multi ? 999 : 18) };
}

/* Movimiento del hándicap del jugador a lo largo de las rondas (más antiguo primero) */
/* Movimiento del hándicap: de la fecha más ANTIGUA a la más reciente, que es
   como se lee un gráfico de progreso. Se ordena por fecha y no por el orden en
   que vengan las rondas, porque se mezclan las de la app con las previas. */
function playerHcpHistory(meId, rounds) {
  const hist = [];
  (rounds || []).forEach((r) => {
    (r.teams || []).forEach((t) => (t.players || []).forEach((p) => {
      if (p.id === meId && p.hcp != null && p.hcp !== "") hist.push({ date: r.date, hcp: parseInt(p.hcp) || 0, communityId: r.communityId });
    }));
  });
  return hist.sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
}
/* El hándicap con el que jugó la última vez. Es mejor punto de partida que el
   del perfil: sale de la tarjeta de la fecha más reciente —incluidas las
   anteriores a la app—, y el perfil muchos no lo llenan nunca. */
function ultimoHcpJugado(meId, rounds) {
  const hist = playerHcpHistory(meId, rounds);
  if (!hist.length) return null;
  const u = hist[hist.length - 1];          // playerHcpHistory va de la más antigua a la más reciente
  return { hcp: u.hcp, date: u.date };
}
/* De dónde sale el hándicap con el que entra un jugador a un grupo:
   1) el de su última fecha jugada, 2) el de su perfil, 3) cero. */
function hcpInicial(pid, players, rounds) {
  const u = ultimoHcpJugado(pid, rounds);
  if (u) return { hcp: u.hcp, origen: "jugado", date: u.date };
  const rec = (players || []).find((p) => p.id === pid);
  if (rec && typeof rec.hcp === "number") return { hcp: rec.hcp, origen: "perfil" };
  return { hcp: 0, origen: "sin dato" };
}
/* Con quiénes juega seguido: los de su mismo grupo en sus últimas fechas, del que
   más se repite al que menos (y a igualdad, el más reciente). Sirve para tenerlos
   a la mano al armar una ronda libre sin buscarlos uno por uno. Las fechas
   anteriores a la app no cuentan: de esas no se sabe quién jugó con quién. */
function companerosFrecuentes(meId, rounds, max = 6, ultimas = 12) {
  const veces = new Map();
  [...(rounds || [])].filter((r) => r && !r.soloTarjeta).sort(masRecientePrimero)
    .map((r) => (r.teams || []).find((t) => (t.players || []).some((p) => p.id === meId)))
    .filter(Boolean).slice(0, ultimas)
    .forEach((t) => t.players.forEach((p) => { if (p.id !== meId) veces.set(p.id, (veces.get(p.id) || 0) + 1); }));
  // El orden del Map ya es del más reciente al más viejo, y sort no lo altera en los empates.
  return [...veces.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([id]) => id);
}
/* Todas las entradas del navegador que empiezan con un prefijo, como
   { "gb_rounds_v2:c123": [...] }. Se usa para leer "una fila por comunidad". */
function localesConPrefijo(prefijo, quitar = "") {
  const out = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefijo)) continue;
      const v = JSON.parse(localStorage.getItem(k));
      if (Array.isArray(v)) out[k.slice(quitar.length)] = v;
    }
  } catch {}
  return out;
}
// Persistencia local del navegador (localStorage).
const localStore = {
  async get(k, def) { try { const r = localStorage.getItem(k); return r != null ? JSON.parse(r) : def; } catch { return def; } },
  async set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  async getPrefijo(raiz) { return localesConPrefijo(raiz + ":"); },
};

/* ---- FUSIÓN DE DATOS COMPARTIDOS ----
   Varios celulares escriben a la vez (un anotador por grupo). Antes de subir,
   se lee lo último de la nube y se COMBINA en vez de sobrescribir:
   - scores: hoyo por hoyo, un valor anotado nunca se pisa con uno vacío
   - listas (jugadores, rondas): unión por id
   Así el anotador del grupo 1 no borra lo del grupo 3. */
function mergeEventPair(pref, other) {
  const merged = { ...other, ...pref };
  /* En qué grupo va cada uno, según el último cambio (ver EN QUÉ GRUPO JUEGA
     CADA UNO, más abajo): jugador por jugador, vale el sello más nuevo. Si a la
     copia que manda le faltaba alguno, o lo traía sin haber movido al jugador (o
     a la otra, estando empatadas), la que sale de aquí vale más que las dos: así
     el cambio también le llega al celular que no lo tenía, aunque siga con la
     versión anterior de la app. */
  const lugarAt = { ...(pref.lugarAt || {}) };
  const masNuevos = (de, que) => Object.keys(de || {}).filter((pid) => !(que || {})[pid] || que[pid].t < de[pid].t);
  const leFaltan = masNuevos(other.lugarAt, pref.lugarAt);
  leFaltan.forEach((pid) => (lugarAt[pid] = other.lugarAt[pid]));
  const empate = (pref._rev || 0) === (other._rev || 0);
  const haySellos = Object.keys(lugarAt).length > 0;
  // ¿Quedó alguien en la lista de un grupo que no es el suyo? (Solo las listas: los
  // golpes de más que arrastre la versión anterior no molestan, y si contaran, esos
  // celulares y los nuevos se estarían corrigiendo sin parar.)
  const sinMover = (ev) => Object.entries(lugarAt).some(([pid, l]) => {
    const esta = (ev.groups || []).filter((g) => (g.playerIds || []).includes(pid)).map((g) => g.id);
    if (l.g == null) return esta.length > 0;
    return (esta.length !== 1 || esta[0] !== l.g) && [pref, other].some((e) => (e.groups || []).some((g) => g.id === l.g));
  });
  if (leFaltan.length || sinMover(pref) || (empate && (masNuevos(pref.lugarAt, other.lugarAt).length || sinMover(other)))) merged._rev = (pref._rev || 0) + 1;
  if (haySellos) merged.lugarAt = lugarAt;
  // Inscritos: se unen los dos celulares en vez de que gane el último que
  // escribió, para no perder a quien se inscribió desde otro teléfono. Cada
  // alta y cada baja lleva su hora; sobrevive la más reciente de las dos, así
  // una baja tampoco "revive" al fusionar. El orden es el de inscripción.
  const maxPorClave = (a, b) => {
    const out = { ...(a || {}) };
    Object.entries(b || {}).forEach(([k, v]) => { if (out[k] == null || v > out[k]) out[k] = v; });
    return out;
  };
  merged.regAt = maxPorClave(other.regAt, pref.regAt);
  merged.unregAt = maxPorClave(other.unregAt, pref.unregAt);
  const orden = [];
  [...(pref.registered || []), ...(other.registered || [])].forEach((id) => { if (!orden.includes(id)) orden.push(id); });
  const pos = {}; orden.forEach((id, i) => (pos[id] = i));
  const inscrito = (id) => {
    const baja = merged.unregAt[id], enGrupo = lugarAt[id] && lugarAt[id].g != null ? lugarAt[id].t : null;
    // Si después de la baja alguien lo puso en un grupo, está jugando: vale eso.
    if (baja != null && enGrupo != null && enGrupo > baja) return true;
    const alta = merged.regAt[id];
    if (alta == null) return baja == null;      // evento viejo, sin sellos: se respeta la lista
    return baja == null || baja < alta;         // se volvió a inscribir después de la baja
  };
  merged.registered = orden.filter(inscrito)
    .sort((x, y) => ((merged.regAt[x] ?? pos[x]) - (merged.regAt[y] ?? pos[y])) || (pos[x] - pos[y]));
  const gIds = new Set();
  merged.guests = [...(pref.guests || []), ...(other.guests || [])]
    .filter((g) => g && !gIds.has(g.id) && inscrito(g.id) && gIds.add(g.id));
  /* Las reglas propias del evento viajan con su hora: si uno las cambió y otro
     siguió anotando con las de antes (y por eso tiene el _rev más alto), valen
     las más nuevas. También cuando lo más nuevo es haber vuelto a las de la
     comunidad (null): sin esto, las viejas reaparecían solas. */
  if ((other.reglasAt || 0) > (pref.reglasAt || 0)) {
    merged.reglasPropias = other.reglasPropias || null;
    merged.reglasAt = other.reglasAt;
    merged.reglasPor = other.reglasPor || null;
  }
  const oGroups = {}; (other.groups || []).forEach((g) => (oGroups[g.id] = g));
  merged.groups = (pref.groups || []).map((g) => {
    const og = oGroups[g.id];
    if (!og) return g;
    const scores = { ...(og.scores || {}), ...(g.scores || {}) };
    Object.keys(og.scores || {}).forEach((pid) => {
      const mine = (g.scores || {})[pid]; const theirs = og.scores[pid];
      if (mine && theirs) scores[pid] = mine.map((v, h) => ((v === "" || v == null) ? (theirs[h] ?? "") : v));
    });
    /* Los hándicaps del día se salvaban enteros del celular con el _rev más
       alto: si dos personas anotan la misma fecha, la corrección de una se
       deshacía sola. Ahora cada hándicap lleva su hora y gana el último puesto,
       jugador por jugador. Sin hora (fechas viejas) manda el _rev, como antes. */
    const hcps = { ...(og.hcps || {}), ...(g.hcps || {}) };
    const hcpsAt = { ...(og.hcpsAt || {}) };
    Object.entries(g.hcpsAt || {}).forEach(([pid, t]) => { if (hcpsAt[pid] == null || t > hcpsAt[pid]) hcpsAt[pid] = t; });
    Object.keys(og.hcps || {}).forEach((pid) => {
      const mio = (g.hcpsAt || {})[pid], suyo = (og.hcpsAt || {})[pid];
      if (suyo != null && (mio == null || suyo > mio)) hcps[pid] = og.hcps[pid];
    });
    /* El sorteo de quién no cuenta en Grupos vs. Grupos tampoco se pierde
       porque el otro celular guardó después sin él (un anotador corrigiendo un
       hoyo mientras se sorteaba): se trae con su hora y quién lo hizo. */
    const sorteoGvG = (g.fueraGvG && g.fueraGvG.length) || !(og.fueraGvG && og.fueraGvG.length) ? {}
      : { fueraGvG: og.fueraGvG, fueraGvGEl: og.fueraGvGEl, fueraGvGPor: og.fueraGvGPor };
    // Y el anotador: si se designó a otro mientras alguien más anotaba, vale el último.
    const anota = (og.scorerAt || 0) > (g.scorerAt || 0) ? { scorerId: og.scorerId, scorerAt: og.scorerAt } : {};
    return { ...g, scores, hcps, ...(Object.keys(hcpsAt).length ? { hcpsAt } : {}),
      drawnOrder: g.drawnOrder || og.drawnOrder || null, drawnMode: g.drawnMode || og.drawnMode || null, ...sorteoGvG, ...anota };
  });
  /* Un grupo que existe solo en el OTRO celular se perdía: la lista de grupos
     salía entera del que tenía el _rev más alto. Si ese grupo ya tiene golpes
     anotados se trae, porque es trabajo que no se puede volver a hacer. Si está
     vacío no se arrastra, para que borrar un grupo siga funcionando. */
  const conScores = (g) => Object.values((g && g.scores) || {}).some((a) => (a || []).some((v) => v !== "" && v != null));
  const yaEstan = new Set(merged.groups.map((g) => g.id));
  // Con sellos: tampoco se arrastra un grupo del que ya se fueron todos, y sí se
  // trae uno recién armado al que alguien pasó (aunque todavía no tenga golpes).
  const seFueron = (og) => haySellos && (og.playerIds || []).every((p) => lugarAt[p] && lugarAt[p].g !== og.id);
  const loEsperan = (og) => Object.values(lugarAt).some((l) => l.g === og.id);
  (other.groups || []).forEach((og) => { if (!yaEstan.has(og.id) && ((conScores(og) && !seFueron(og)) || loEsperan(og))) merged.groups.push(og); });
  if (haySellos) {
    merged.groups = ubicarEnGrupos(merged.groups, lugarAt).sort((a, b) => a.id - b.id).map((g) => {
      // Si cambió quiénes juegan, vale el sorteo (de parejas o de Grupos vs.
      // Grupos) que se hizo con los que quedaron, esté en el celular que esté.
      const og = oGroups[g.id]; if (!og) return g;
      const son = (l, n) => !!l && l.length > 0 && l.length === n && l.every((id) => g.playerIds.includes(id));
      const n = g.playerIds.length;
      return { ...g,
        ...(!son(g.drawnOrder, n) && son(og.drawnOrder, n) ? { drawnOrder: og.drawnOrder, drawnMode: og.drawnMode } : {}),
        ...(!son(g.fueraGvG, n - 3) && son(og.fueraGvG, n - 3) ? { fueraGvG: og.fueraGvG, fueraGvGEl: og.fueraGvGEl, fueraGvGPor: og.fueraGvGPor } : {}) };
    });
  }
  return merged;
}
function mergeEvents(localList, remoteList) {
  const rIdx = {}; (remoteList || []).forEach((e) => { if (e && e.id != null) rIdx[e.id] = e; });
  const seen = new Set();
  const out = (localList || []).map((le) => {
    seen.add(le.id);
    const re = rIdx[le.id];
    if (!re) return alDia(le);
    return (le._rev || 0) >= (re._rev || 0) ? mergeEventPair(le, re) : mergeEventPair(re, le);
  });
  (remoteList || []).forEach((re) => { if (re && !seen.has(re.id)) out.push(alDia(re)); });
  return out;
}
/* Un evento que llega de un solo lado (al abrir la app) también se acomoda según
   sus sellos: lo pudo haber guardado un celular con la versión anterior, que no
   los entiende y volvía a poner en el grupo a quien ya no juega. */
function alDia(ev) {
  if (!ev.lugarAt) return ev;
  const groups = ubicarEnGrupos(ev.groups || [], ev.lugarAt);
  return groups === ev.groups ? ev : { ...ev, groups };
}
/* ---- EN QUÉ GRUPO JUEGA CADA UNO ----
   Con la fecha ya en juego se puede sacar a quien no llegó, pasar a alguien a
   otro grupo o cambiarlo por otro, mientras los demás celulares siguen anotando.
   Cada golpe anotado sube el _rev del evento, así que la lista de jugadores de un
   grupo salía casi siempre del celular que estaba anotando —el que todavía no se
   había enterado del cambio— y el que no llegó volvía a aparecer.
   Ahora cada cambio queda sellado en el evento, jugador por jugador:
     lugarAt: { id: { g: su grupo (null si no juega), t: la hora, de: de cuál salió } }
   Los sellos aparecen recién cuando se cambia a alguien con golpes ya anotados (o
   con la fecha en juego). Una fecha sin sellos se fusiona igual que siempre. */
const hayGolpes = (tarjeta) => (tarjeta || []).some((v) => v !== "" && v != null);
const conGente = (ev) => (ev.groups || []).filter((g) => (g.playerIds || []).length > 0);
/* Deja a cada jugador en el grupo que dice su sello, con todo lo suyo: sus golpes
   y su hándicap de hoy, estén en el grupo que estén. Quien no juega sale de la
   lista, pero lo que tuviera anotado se queda guardado por si vuelve. No toca a
   nadie más, y si ya está todo en su sitio devuelve los mismos grupos. */
function ubicarEnGrupos(groups, lugarAt) {
  const sellos = Object.entries(lugarAt || {}).sort((a, b) => a[1].t - b[1].t || (a[0] < b[0] ? -1 : 1));
  return sellos.reduce((lista, [pid, sello]) => {
    const suyo = sello.g == null ? null : lista.find((g) => g.id === sello.g);
    if (sello.g != null && !suyo) return lista;               // ese grupo ya no está: se queda donde estaba
    const juegaEn = (g) => (g.playerIds || []).includes(pid);
    const loSuyo = (g) => !!(g.scores || {})[pid] || (g.hcps || {})[pid] != null;
    const otros = lista.filter((g) => g !== suyo && (juegaEn(g) || (suyo && loSuyo(g))));
    // Si anotaba el grupo del que salió, ya no (salvo que lo designaran después de salir).
    const dejaDeAnotar = (g) => g !== suyo && g.scorerId === pid && (juegaEn(g) || sello.de === g.id) && !((g.scorerAt || 0) > sello.t);
    if (!otros.length && (!suyo || juegaEn(suyo)) && !lista.some(dejaDeAnotar)) return lista;   // ya está todo en su sitio
    let entra = null;
    if (suyo) {
      const tarjetas = [suyo, ...otros].map((g) => (g.scores || {})[pid]).filter(hayGolpes);
      // Hoyo por hoyo: vale lo anotado en su grupo de ahora, y lo que falte sale del anterior.
      const golpes = Array.from({ length: 18 }, (_, h) => { const t = tarjetas.find((x) => x[h] !== "" && x[h] != null); return t ? t[h] : ""; });
      const conHcp = [suyo, ...otros].filter((g) => (g.hcps || {})[pid] != null)
        .sort((a, b) => ((b.hcpsAt || {})[pid] || 0) - ((a.hcpsAt || {})[pid] || 0))[0];
      const hora = conHcp && (conHcp.hcpsAt || {})[pid];
      entra = { ...suyo, playerIds: juegaEn(suyo) ? suyo.playerIds : [...(suyo.playerIds || []), pid],
        ...(tarjetas.length ? { scores: { ...(suyo.scores || {}), [pid]: golpes } } : {}),
        ...(conHcp ? { hcps: { ...(suyo.hcps || {}), [pid]: conHcp.hcps[pid] } } : {}),
        ...(hora != null ? { hcpsAt: { ...(suyo.hcpsAt || {}), [pid]: hora } } : {}) };
    }
    const sinEl = (o) => { const x = { ...(o || {}) }; delete x[pid]; return x; };
    return lista.map((g) => {
      if (g === suyo) return entra;
      const anotador = dejaDeAnotar(g) ? { scorerId: null } : {};
      if (!otros.includes(g)) return dejaDeAnotar(g) ? { ...g, ...anotador } : g;
      return { ...g, playerIds: (g.playerIds || []).filter((x) => x !== pid), ...anotador,
        ...(suyo ? { scores: sinEl(g.scores), hcps: sinEl(g.hcps), ...(g.hcpsAt ? { hcpsAt: sinEl(g.hcpsAt) } : {}) } : {}) };
    });
  }, groups || []);
}
/* Cambia de grupo a uno o varios jugadores: `cambios` = { id: grupo }, o null para
   quien no juega. Devuelve lo que hay que guardar en el evento.
   - hcpDe(id): hándicap de quien entra por primera vez
   - anotadorDe(grupo): quién anota si salió el que anotaba (sin esto, queda por elegir)
   - sellar: guardar el sello aunque todavía no haya golpes (la fecha ya se juega) */
function cambiarDeGrupo(ev, cambios, { ahora = Date.now(), hcpDe = null, anotadorDe = null, sellar = false } = {}) {
  const antes = ev.groups || [];
  const lugarAt = { ...(ev.lugarAt || {}) };
  const conSellos = sellar || Object.keys(lugarAt).length > 0 || antes.some((g) => Object.values(g.scores || {}).some(hayGolpes));
  Object.entries(cambios).forEach(([pid, gid]) => {
    const estaba = antes.find((g) => (g.playerIds || []).includes(pid));
    // La hora nunca retrocede: el reloj de otro celular puede ir adelantado.
    lugarAt[pid] = { g: gid, t: Math.max(ahora, ((lugarAt[pid] || {}).t || 0) + 1), ...(estaba && estaba.id !== gid ? { de: estaba.id } : {}) };
  });
  const groups = ubicarEnGrupos(antes, lugarAt).map((g) => {
    const previo = antes.find((x) => x.id === g.id);
    if (g === previo || JSON.stringify(previo.playerIds) === JSON.stringify(g.playerIds)) return g;
    const hcps = { ...(g.hcps || {}) }, hcpsAt = { ...(g.hcpsAt || {}) };
    g.playerIds.forEach((pid) => { if (hcpDe && (hcps[pid] == null || hcps[pid] === "")) { hcps[pid] = hcpDe(pid); hcpsAt[pid] = ahora; } });
    // Cambió quiénes juegan: el sorteo de parejas (y el de Grupos vs. Grupos) queda sin efecto.
    return { ...g, hcps, hcpsAt, drawnOrder: null, drawnMode: null, fueraGvG: null,
      ...(!g.scorerId && (previo.scorerId || anotadorDe) ? { scorerId: anotadorDe && g.playerIds.length ? anotadorDe(g) : null, scorerAt: ahora } : {}) };
  });
  return conSellos ? { groups, lugarAt } : { groups };
}
/* No llegó: sale de su grupo y de los inscritos. Nada de lo que anotaron los demás
   se toca. `falto` lo deja a la vista en la fecha, con cómo volver a ponerlo. */
function noLlego(ev, pid, opciones = {}) {
  const ahora = opciones.ahora || Date.now();
  const invitado = (ev.guests || []).find((g) => g.id === pid);
  const { groups, lugarAt } = cambiarDeGrupo(ev, { [pid]: null }, { ...opciones, ahora, sellar: true });
  return { groups, lugarAt: { ...lugarAt, [pid]: { ...lugarAt[pid], falto: true, ...(invitado ? { invitado } : {}) } },
    registered: (ev.registered || []).filter((x) => x !== pid),
    unregAt: { ...(ev.unregAt || {}), [pid]: Math.max(ahora, ((ev.regAt || {})[pid] || 0) + 1) },
    guests: (ev.guests || []).filter((g) => g.id !== pid) };
}
/* Al final sí llegó (o se sacó al que no era): vuelve al grupo de donde salió. */
function siLlego(ev, pid, opciones = {}) {
  const ahora = opciones.ahora || Date.now();
  const sello = (ev.lugarAt || {})[pid] || {};
  return { ...cambiarDeGrupo(ev, { [pid]: sello.de }, { ...opciones, ahora, sellar: true }),
    registered: [...(ev.registered || []).filter((x) => x !== pid), pid],
    regAt: { ...(ev.regAt || {}), [pid]: Math.max(ahora, ((ev.unregAt || {})[pid] || 0) + 1) },
    guests: [...(ev.guests || []).filter((g) => g.id !== pid), ...(sello.invitado ? [sello.invitado] : [])] };
}
/* ---- BORRADO QUE SÍ SE PROPAGA ----
   La fusión solo une: si se quitara un elemento de la lista, un celular con la
   lista vieja lo volvería a subir y reaparecería. Por eso borrar no elimina:
   marca el elemento como borrado (con _rev mayor) y esa marca sí gana en la
   fusión y llega a todos. La app oculta lo marcado. */
const marcarBorrado = (x) => ({ ...x, _deleted: true, _rev: (x._rev || 0) + 1 });
const vivos = (lista) => (lista || []).filter((x) => x && !x._deleted);
/* ---- CREAR EVENTOS ----
   Cualquier miembro puede crear uno, y lo organiza. Una comunidad puede dejarlo solo a
   sus administradores en ⚙️ Reglas. Al principio era al revés: venía cerrado, y como el
   «no» se guardaba al tocar cualquier otra regla, quedó escrito en comunidades donde nadie
   lo había decidido. Por eso la restricción va en un dato nuevo (`soloAdminsCrean`); el de
   antes (`miembrosOrganizan`) solo se escribe, para los celulares con la versión anterior. */
const miembrosCreanEventos = (c) => !(c && c.soloAdminsCrean);
/* Con todos creando, dos personas podrían armar el mismo evento sin saberlo y los
   inscritos quedarían repartidos. En una comunidad no puede haber dos el mismo día en la
   misma cancha, esté como esté el que ya existe. En otra cancha sí (a veces unos juegan en
   Lima y otros en Asia), pero se avisa. Las rondas rápidas no cuentan: son de un grupo
   suelto y puede haber varias el mismo día. */
function eventosDeEseDia(events, cid, fecha, courseId) {
  const delDia = vivos(events).filter((e) => e.communityId === cid && !e.quick && !!fecha && e.date === fecha);
  return { igual: delDia.find((e) => e.courseId === courseId) || null, otros: delDia.filter((e) => e.courseId !== courseId) };
}
/* ---- LO QUE UN ADMINISTRADOR DECIDE SOBRE ALGUIEN ----
   Aceptar, rechazar, sacar, bloquear, desbloquear, hacer admin. Se anota la hora
   (`decididoAt`), y al juntar dos celulares vale la última decisión sobre esa persona. Sin
   eso no había cómo quitar a nadie: postulantes y bloqueados siempre se suman, para que una
   postulación no se pierda, así que al rechazado (y al desbloqueado) lo devolvía la lista
   vieja de cualquier otro celular. Postular no lleva hora: con la misma decisión se suman,
   y por eso el rechazado puede volver a postular. La base solo le acepta esto a un
   administrador (supabase/reglas/proteger_listas.sql). */
const cuandoSeDecidio = (c, pid) => (c.decididoAt || {})[pid] || 0;
const decidir = (c, pid, cambios) => ({ ...c, ...cambios,
  // La hora nunca retrocede: el reloj de otro celular puede ir adelantado.
  decididoAt: { ...(c.decididoAt || {}), [pid]: Math.max(Date.now(), cuandoSeDecidio(c, pid) + 1) } });
/* Comunidades: gana la versión con _rev mayor (las reglas, el nombre…), y las
   postulaciones y los bloqueados SIEMPRE se suman — así una postulación no se pierde si un
   admin edita las reglas al mismo tiempo. Menos la gente sobre la que un lado tiene una
   decisión posterior a la del otro: de ella vale lo que diga ese lado. */
function mergeCommunities(localList, remoteList) {
  const rIdx = {}; (remoteList || []).forEach((c) => { if (c && c.id != null) rIdx[c.id] = c; });
  const seen = new Set();
  const out = (localList || []).map((lc) => {
    seen.add(lc.id);
    const rc = rIdx[lc.id];
    if (!rc) return lc;
    const [base, otra] = (lc._rev || 0) >= (rc._rev || 0) ? [lc, rc] : [rc, lc];
    const vigentes = (c, contra, campo) => (c[campo] || []).filter((id) => cuandoSeDecidio(c, id) >= cuandoSeDecidio(contra, id));
    const sumar = (campo) => [...new Set([...vigentes(lc, rc, campo), ...vigentes(rc, lc, campo)])];
    const unida = { ...base, applicants: sumar("applicants"), blocked: sumar("blocked") };
    const posteriores = Object.entries(otra.decididoAt || {}).filter(([id, t]) => t > cuandoSeDecidio(base, id));
    if (posteriores.length) unida.decididoAt = { ...(base.decididoAt || {}), ...Object.fromEntries(posteriores) };
    // Quién es miembro, y quién administra, lo dice la versión… o la decisión posterior.
    posteriores.forEach(([id]) => ["members", "admins"].forEach((campo) => {
      const esta = (base[campo] || []).includes(id), va = (otra[campo] || []).includes(id);
      if (esta !== va) unida[campo] = va ? [...(unida[campo] || []), id] : unida[campo].filter((x) => x !== id);
    }));
    unida.applicants = unida.applicants.filter((id) => !(unida.members || []).includes(id) && !unida.blocked.includes(id));
    return unida;
  });
  (remoteList || []).forEach((rc) => { if (rc && !seen.has(rc.id)) out.push(rc); });
  return out;
}
// Listas con id: unión, y si un elemento cambió (perfil editado, cancha
// corregida) gana la versión con _rev mayor, para que llegue a todos.
function mergeByIdRev(localList, remoteList) {
  const rIdx = {};
  (remoteList || []).forEach((p) => { if (p && p.id != null) rIdx[p.id] = p; });
  const seen = new Set();
  const out = (localList || []).map((lp) => {
    if (!lp || lp.id == null) return lp;
    seen.add(lp.id);
    const rp = rIdx[lp.id];
    return rp && (rp._rev || 0) > (lp._rev || 0) ? rp : lp;
  });
  (remoteList || []).forEach((rp) => { if (rp && rp.id != null && !seen.has(rp.id)) out.push(rp); });
  return out;
}
// Las rondas también usan la fusión con _rev para que una corrección (o un
// borrado marcado) llegue a todos, no solo la unión por id.
const CLOUD_MERGERS = { gb_events_v1: mergeEvents, gb_rounds_v2: mergeByIdRev, gb_players_v2: mergeByIdRev, gb_comm_v2: mergeCommunities, gb_courses_v2: mergeByIdRev };

/* ---- UNA FILA POR COMUNIDAD ----
   Hasta ahora las fechas y los eventos de TODAS las comunidades vivían en una
   sola fila de la base. Eso obliga a que cualquiera que entre pueda leer esa
   fila entera: el filtro por comunidad lo hacía la app en el celular, no el
   servidor. Quien supiera mirar podía ver la plata de una comunidad ajena.

   Ahora cada comunidad guarda lo suyo en su propia fila
   ("gb_rounds_v2:c123"), así el servidor puede entregar solo las filas de las
   comunidades a las que uno pertenece. La app sigue trabajando con UNA sola
   lista en memoria: lo único que cambia es cómo se guarda y cómo se lee.

   Las rondas casuales no son de ninguna comunidad, así que no hay a quién
   preguntarle si uno puede verlas. Por eso cada una va en su PROPIA fila
   ("gb_rounds_v2:libre:ev123") y el servidor decide mirando quién jugó: si
   jugaste la ves, y si no, no te llega. */
const RAIZ_RONDAS = "gb_rounds_v2";
const RAIZ_EVENTOS = "gb_events_v1";
// Las tarjetas de las fechas previas a la app también son de una comunidad.
// La app solo las lee (las carga el flujo de importación), así que acá basta
// con saber leerlas repartidas; repartirlas es un paso de base de datos.
const RAIZ_HIST = "gb_histcards_v1";
const SEPARADAS = { [RAIZ_RONDAS]: mergeByIdRev, [RAIZ_EVENTOS]: mergeEvents };
const ES_LIBRE = (cid) => !cid || cid === "libre";
/* En qué fila va cada cosa: la de su comunidad, o una fila propia si es casual. */
const claveDe = (raiz, x) => (ES_LIBRE(x && x.communityId) ? `${raiz}:libre:${x.id}` : `${raiz}:${x.communityId}`);
// La fila única de cuando TODAS las casuales iban juntas. Quedó congelada: ya
// no se escribe, y solo se lee si todavía no existe ninguna fila propia.
const CLAVE_LIBRE_VIEJA = (raiz) => `${raiz}:libre`;
// Qué fusión le toca a una clave, sea la fila única de antes o una repartida.
const mergerDe = (k) => CLOUD_MERGERS[k] || SEPARADAS[String(k).split(":")[0]] || null;
/* Reparte una lista plana en filas: una por comunidad, y una por cada ronda
   casual. Cada fila se ordena por id: así dos celulares con las mismas fechas
   generan exactamente el mismo texto. Sin eso, cada uno creería que el otro
   cambió algo y se estarían reescribiendo sin parar. El orden en pantalla no
   depende de esto — todas las vistas ordenan por fecha. */
function repartirEnFilas(raiz, lista) {
  const out = {};
  (lista || []).forEach((x) => {
    if (!x || x.id == null) return;
    const k = claveDe(raiz, x);
    (out[k] = out[k] || []).push(x);
  });
  Object.values(out).forEach((l) => l.sort((a, b) => String(a.id).localeCompare(String(b.id))));
  return out;
}

/* ---- EL HISTÓRICO, EN SU FILA PRIVADA ----
   La plata de las fechas jugadas antes de usar la app (temporada por temporada)
   vivía DENTRO de cada comunidad, en los datos que cualquiera con cuenta puede
   leer —hacen falta abiertos para buscar comunidades y postular—. O sea: alguien
   de afuera podía ver cuánto ganó o perdió cada miembro. Ahora vive en una fila
   privada por comunidad ("gb_historico_v1:c123"), que solo leen sus miembros.

   En memoria la app se lo vuelve a pegar a cada comunidad, igual que antes, así
   nada del resto del código cambia. Y al guardar las comunidades se lo quita
   SIEMPRE: que nunca vuelva a los datos compartidos. La app no escribe el
   histórico; lo carga el flujo "Cargar temporada anterior a la app". */
const RAIZ_HISTORICO = "gb_historico_v1";
const sinHistorico = (lista) => (lista || []).map((c) => {
  if (!c || !Object.prototype.hasOwnProperty.call(c, "historico")) return c;
  const { historico, ...resto } = c;   // eslint-disable-line no-unused-vars
  return resto;
});
// La fila privada manda; si todavía no existe, vale lo que venga dentro de la comunidad.
const conHistorico = (lista, historicos) => (lista || []).map((c) =>
  (c && historicos && historicos[c.id] ? { ...c, historico: historicos[c.id] } : c));
// Cada fila es [{ communityId, historico: { "2026": {...} } }]
const leerHistoricos = (filas) => {
  const out = {};
  Object.values(filas || {}).forEach((v) => (Array.isArray(v) ? v : []).forEach((x) => {
    if (x && x.communityId && x.historico && typeof x.historico === "object") out[x.communityId] = x.historico;
  }));
  return out;
};

/* ---- GUARDIÁN DE VERSIÓN DE DATOS ----
   Si desde el servidor se reinician los datos, una pestaña que quedó abierta
   con el estado anterior los volvería a subir al guardar. Para evitarlo, el
   servidor guarda un número de "época": la pestaña recuerda con cuál cargó y,
   si la de la nube cambió, no escribe nada y se recarga sola. */
let dataEpoch = null;
async function readEpoch() {
  try {
    const { data, error } = await sb.from("collections").select("value").eq("key", "gb_epoch").maybeSingle();
    if (error) throw error;
    return data ? data.value : 0;
  } catch { return null; } // no se pudo leer: no bloqueamos el guardado
}
async function epochChanged() {
  const remote = await readEpoch();
  return remote !== null && dataEpoch !== null && remote !== dataEpoch;
}

/* ---- ESTADO DE GUARDADO ----
   En una cancha la señal se cae. Antes, si la subida fallaba, la app se
   quedaba callada y el anotador seguía escribiendo creyendo que todo estaba
   guardado. Ahora cada colección tiene un estado (ok / subiendo / falló),
   se reintenta sola con esperas crecientes y la pantalla lo muestra. */
const syncStatus = { pendientes: new Set(), fallidas: new Set(), ultimoError: null, listeners: new Set() };
const notifySync = () => syncStatus.listeners.forEach((fn) => fn());
const subscribeSync = (fn) => { syncStatus.listeners.add(fn); return () => syncStatus.listeners.delete(fn); };
const REINTENTOS = [2000, 5000, 10000, 20000, 40000]; // esperas antes de cada reintento

/* Copia local de respaldo: aunque la nube falle, lo anotado no se pierde
   del celular y se recupera al volver a entrar. */
const MIRROR = "gb_mirror_";
const writeMirror = (k, v) => { try { localStorage.setItem(MIRROR + k, JSON.stringify(v)); } catch {} };
const readMirror = (k) => { try { const r = localStorage.getItem(MIRROR + k); return r != null ? JSON.parse(r) : undefined; } catch { return undefined; } };

// Persistencia en Supabase: tabla "collections" (key → value jsonb).
// Las escrituras se agrupan (debounce) y se fusionan con lo último de la nube.
const cloudTimers = {};
const cloudRetry = {};
const cloudStore = {
  async get(k, def) {
    try {
      const { data, error } = await sb.from("collections").select("value").eq("key", k).maybeSingle();
      if (error) throw error;
      if (data) { writeMirror(k, data.value); return data.value; }
      return def;
    } catch {
      // Sin conexión al cargar: se usa la copia local para no arrancar en blanco
      const local = readMirror(k);
      return local !== undefined ? local : def;
    }
  },
  // Todas las filas de una colección repartida: una por comunidad.
  async getPrefijo(raiz) {
    try {
      const { data, error } = await sb.from("collections").select("key,value").like("key", raiz + ":%");
      if (error) throw error;
      const out = {};
      (data || []).forEach((r) => { if (Array.isArray(r.value)) { writeMirror(r.key, r.value); out[r.key] = r.value; } });
      return out;
    } catch {
      // Sin conexión al cargar: la copia local de cada comunidad
      return localesConPrefijo(MIRROR + raiz + ":", MIRROR);
    }
  },
  async set(k, v) {
    writeMirror(k, v);                       // primero la copia local, siempre
    clearTimeout(cloudTimers[k]);
    cloudTimers[k] = setTimeout(() => subirColeccion(k, v, 0), 600);
  },
};

async function subirColeccion(k, v, intento) {
  syncStatus.pendientes.add(k); syncStatus.fallidas.delete(k); notifySync();
  try {
    // Los datos se reiniciaron desde el servidor: no subir el estado viejo.
    if (await epochChanged()) { window.location.reload(); return; }
    /* Leer lo último, juntarlo con lo propio y guardar. Entre leer y guardar pasa un
       instante, y si justo ahí guardaba otro celular se le borraba lo suyo (él creía
       que ya estaba). Por eso solo se guarda si la fila sigue como se leyó; si no, se
       vuelve a leer y a juntar. Si tampoco a la quinta —o si la base no lo admitiera—
       se guarda como siempre: por cuidar esto no se deja de guardar.
       OJO: supabase-js NO lanza excepción en un error de base de datos, lo devuelve
       en `error`. Si no se revisa, un rechazo pasa inadvertido. */
    const merger = mergerDe(k);
    for (let vez = 1; ; vez++) {
      let out = v, leidaEl = null;
      if (merger) {
        const { data, error } = await sb.from("collections").select("value,updated_at").eq("key", k).maybeSingle();
        if (error) throw error;
        if (data && data.value) { out = merger(v, data.value); leidaEl = data.updated_at; }
      }
      const guardada = new Date().toISOString();
      if (leidaEl && vez <= 5) {
        const { data, error } = await sb.from("collections").update({ value: out, updated_at: guardada }).eq("key", k).eq("updated_at", leidaEl).select("key");
        if (!error && data && data.length) break;
        if (error) vez = 5;
        continue;
      }
      const { error: errUp } = await sb.from("collections").upsert({ key: k, value: out, updated_at: guardada });
      if (errUp) throw errUp;
      break;
    }
    syncStatus.pendientes.delete(k); syncStatus.fallidas.delete(k); notifySync();
  } catch (e) {
    if (intento < REINTENTOS.length) {
      clearTimeout(cloudRetry[k]);
      cloudRetry[k] = setTimeout(() => subirColeccion(k, v, intento + 1), REINTENTOS[intento]);
    } else {
      syncStatus.pendientes.delete(k);
      syncStatus.fallidas.add(k);
      syncStatus.ultimoError = (e && e.message) || "No se pudo guardar";
      notifySync();
    }
  }
}
/* ¿A la nube le falta algo de lo que tiene este celular? Pasa si alguien con la
   versión anterior de la app guardó encima, o si la subida falló y después volvió la
   señal: aquí se ve completo y los demás no lo tienen. Solo cuenta lo que la fusión
   siempre conserva (una versión más nueva, un cambio de grupo, un golpe, lo que un
   administrador decidió sobre alguien): una vez subido no hay motivo para insistir, y dos
   celulares no se contestan sin parar. */
function faltaEnLaNube(mias, nube) {
  const alla = {}; (nube || []).forEach((x) => { if (x && x.id != null) alla[x.id] = x; });
  return (mias || []).some((m) => {
    if (!m || m.id == null) return false;
    const n = alla[m.id];
    if (!n || (m._rev || 0) > (n._rev || 0)) return true;
    if (Object.entries(m.lugarAt || {}).some(([pid, l]) => !(n.lugarAt || {})[pid] || n.lugarAt[pid].t < l.t)) return true;
    if (Object.entries(m.decididoAt || {}).some(([pid, t]) => t > cuandoSeDecidio(n, pid))) return true;
    return (m.groups || []).some((g) => {
      const suyos = ((n.groups || []).find((x) => x.id === g.id) || {}).scores || {};
      return Object.entries(g.scores || {}).some(([pid, t]) => (t || []).some((v, h) => v !== "" && v != null && !hayGolpes([(suyos[pid] || [])[h]])));
    });
  });
}
/* Reintento manual desde el aviso de la pantalla */
function reintentarGuardado() {
  const claves = [...syncStatus.fallidas];
  syncStatus.fallidas.clear(); notifySync();
  claves.forEach((k) => { const v = readMirror(k); if (v !== undefined) subirColeccion(k, v, 0); });
}

const store = CLOUD ? cloudStore : localStore;

/* Los eventos de una comunidad como están AHORA en la nube. Lo que hay en pantalla se
   refresca cada 15 segundos: alcanza para mirar, pero no para saber si otro miembro acaba
   de crear el mismo evento. Sin señal, o si demora, no trae nada y se decide con lo que hay. */
async function eventosAhora(cid) {
  if (!CLOUD || navigator.onLine === false) return [];
  try {
    const leer = sb.from("collections").select("value").eq("key", claveDe(RAIZ_EVENTOS, { communityId: cid })).maybeSingle();
    const { data } = await Promise.race([leer, new Promise((listo) => setTimeout(() => listo({}), 3000))]);
    return data && Array.isArray(data.value) ? data.value : [];
  } catch { return []; }
}

/* Lo que de la sesión NO viaja en la lista compartida de jugadores: esa
   lista la lee cualquier cuenta. El correo, la contraseña y la fecha de
   nacimiento solo los usa el perfil de cada uno. (La base, además, los saca si
   llegaran: ver supabase/reglas/proteger_listas.sql.) */
const fichaCompartida = (u) => {
  const f = { ...u };
  delete f.email; delete f.pass;
  // Sin nube (modo de prueba) no hay cuenta de dónde tomar la fecha: se queda en la ficha.
  if (CLOUD) delete f.birth;
  return f;
};
/* Lo que el perfil propio toma de la cuenta (solo lo ve su dueño). */
const conDatosDeLaCuenta = (ficha, user) => ({
  ...ficha,
  email: (user && user.email) || ficha.email,
  birth: ((user && user.user_metadata) || {}).birth || ficha.birth || "",
});
/* Lo que el perfil guarda en la cuenta. La fecha de nacimiento va siempre que
   haya una (así pasa a la cuenta la que estaba solo en la lista), o si la
   persona la borró a propósito. Vacía y sin tocar NO se manda: un perfil abierto
   con una sesión de antes (que todavía no la traía) no borra la de la cuenta. */
const datosParaLaCuenta = (antes, despues) => {
  const d = { name: despues.name, last: despues.last, last2: despues.last2 };
  if (despues.birth || antes.birth) d.birth = despues.birth || "";
  return d;
};

/* En modo nube: asegura que el usuario autenticado tenga su registro de jugador. */
function ensureCloudPlayer(user, players, setPlayers) {
  const found = players.find((p) => p.id === user.id);
  // Si la ficha está marcada como borrada pero la persona logró entrar, su
  // cuenta sigue viva: se la revive en vez de dejarla como fantasma.
  if (found && found._deleted) {
    const revivido = { ...found, _deleted: false, _rev: (found._rev || 0) + 1 };
    setPlayers((prev) => prev.map((p) => (p.id === user.id ? revivido : p)));
    return revivido;
  }
  if (found) return found;
  const meta = user.user_metadata || {};
  const rec = {
    id: user.id,
    name: meta.name || (user.email || "").split("@")[0],
    last: meta.last || "",
    last2: meta.last2 || "",
    // El correo NO se guarda en la ficha compartida: esa lista la descarga
    // entera cada celular, y nadie necesita el correo ajeno. La app solo
    // necesita saber si la persona tiene cuenta (para poder ser anotador).
    // El correo propio se toma de la sesión, que solo ve su dueño.
    cuenta: true,
    // La fecha de nacimiento tampoco: solo la usa el perfil de cada uno, que la
    // toma de su propia cuenta (ver conDatosDeLaCuenta).
    ...(meta.hcp == null ? {} : { hcp: meta.hcp }),
    plan: "free",
    communities: [],
  };
  setPlayers((prev) => (prev.some((p) => p.id === user.id) ? prev : [...prev, rec]));
  return rec;
}

/* ---------------- ESTILOS ---------------- */
const FONT_LINK = "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,600;0,9..144,900;1,9..144,500&family=Spline+Sans:wght@400;500;600;700&display=swap";

/* Detecta pantallas chicas para mostrar la navegación tipo app móvil */
function useMedia(query) {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const fn = (e) => setMatches(e.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, [query]);
  return matches;
}

/* ---- INSTALAR LA APP (un ícono en el celular) ----
   Chrome y Edge (Android y computador) avisan con "beforeinstallprompt" que
   la app se puede instalar. Ese aviso llega una sola vez, apenas carga la
   página, así que se guarda acá; lo usa el botón "Instalar" de la tarjeta del
   inicio. El iPhone no avisa nada: ahí la tarjeta explica los pasos. */
let avisoInstalar = null;
const escuchasInstalar = new Set();
const avisarInstalar = () => escuchasInstalar.forEach((f) => f());
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); avisoInstalar = e; avisarInstalar(); });
  window.addEventListener("appinstalled", () => {
    avisoInstalar = null;
    try { localStorage.setItem("gb_app_instalada", "1"); } catch {}
    avisarInstalar();
  });
}
// ¿Se abrió desde el ícono (como app) y no desde el navegador?
const abiertaComoApp = () => {
  try { return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true; }
  catch { return false; }
};
// El iPad nuevo se presenta como Mac: se lo reconoce porque tiene pantalla táctil.
const tipoCelular = () => {
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "iphone";
  if (/Android/i.test(ua)) return "android";
  return "";
};

/* ---- SELLO DE VERSIÓN ----
   El celular puede quedarse con una versión vieja guardada en caché durante
   días. Cada compilación deja su sello en el código y en version.json; la app
   compara cada cierto tiempo y avisa (o se actualiza sola si no estás
   anotando) cuando hay una más nueva publicada. */
const BUILD_ACTUAL = typeof __BUILD__ === "string" ? __BUILD__ : "dev";
function useVersionNueva(intervaloMs = 10 * 60 * 1000) {
  const [hayNueva, setHayNueva] = useState(false);
  useEffect(() => {
    if (BUILD_ACTUAL === "dev") return; // en desarrollo no aplica
    let vivo = true;
    const revisar = async () => {
      try {
        const url = new URL("version.json", document.baseURI).href + "?t=" + Date.now();
        const r = await fetch(url, { cache: "no-store" });
        if (!r.ok) return;
        const { build } = await r.json();
        if (vivo && build && build !== BUILD_ACTUAL) setHayNueva(true);
      } catch {}
    };
    revisar();
    const t = setInterval(revisar, intervaloMs);
    // La app instalada pasa días abierta en segundo plano: al volver a
    // mirarla también se revisa (en el iPhone "focus" no siempre llega).
    const alVolver = () => { if (document.visibilityState === "visible") revisar(); };
    window.addEventListener("focus", revisar);
    document.addEventListener("visibilitychange", alVolver);
    return () => { vivo = false; clearInterval(t); window.removeEventListener("focus", revisar); document.removeEventListener("visibilitychange", alVolver); };
  }, [intervaloMs]);
  return hayNueva;
}

/* Estado del guardado en la nube, para poder avisarlo en pantalla.
   `subiendoLento` se enciende recién cuando la subida se demora: un guardado
   normal termina en menos de un segundo y no tiene por qué avisar nada. Avisar
   en cada tecla hacía que el anotador viera la pantalla saltar todo el tiempo. */
function useSyncStatus(demoraMs = 1500) {
  const [, forzar] = useState(0);
  const [lento, setLento] = useState(false);
  useEffect(() => subscribeSync(() => forzar((n) => n + 1)), []);
  const ocupado = syncStatus.pendientes.size > 0;
  useEffect(() => {
    if (!ocupado) { setLento(false); return; }
    const t = setTimeout(() => setLento(true), demoraMs);
    return () => clearTimeout(t);
  }, [ocupado, demoraMs]);
  return { subiendo: syncStatus.pendientes.size, subiendoLento: ocupado && lento, fallidas: syncStatus.fallidas.size, error: syncStatus.ultimoError };
}

function useFonts() {
  useEffect(() => {
    if (!document.getElementById("gb-fonts")) {
      const l = document.createElement("link"); l.id = "gb-fonts"; l.rel = "stylesheet"; l.href = FONT_LINK; document.head.appendChild(l);
    }
  }, []);
}

const C = {
  green: "#0f3d2e", greenDeep: "#0a2a20", lime: "#c8e6a0", gold: "#d4a843",
  cream: "#f6f1e3", creamDk: "#ece3cd", ink: "#13241c", paper: "#fffdf6",
  red: "#b4452f", redSoft: "#d98a73", line: "#dcd2b8",
};

/* ---------------- COMPONENTES UI ---------------- */
const money = (v, cur = "S/.") => (v >= 0 ? "+" : "−") + cur + Math.abs(v).toFixed(2);
// Caminos: muestra entero si es exacto; si tiene decimales, máximo 2 (sin ceros sobrantes)
const fmtTok = (v) => { const r = Math.round(v * 100) / 100; return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/\.?0+$/, ""); };
const fmtTokSigned = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + fmtTok(Math.abs(v));

function Chip({ children, tone = "green" }) {
  const m = { green: [C.green, C.lime], gold: [C.gold, "#3a2c0a"], red: [C.red, "#fff"], neutral: [C.creamDk, C.ink] };
  const [bg, fg] = m[tone];
  return <span style={{ background: bg, color: fg, borderRadius: 999, padding: "2px 10px", fontSize: 12, fontWeight: 700, letterSpacing: .3 }}>{children}</span>;
}

function Btn({ children, onClick, variant = "primary", disabled, style }) {
  const base = { fontFamily: "'Spline Sans',sans-serif", fontWeight: 600, fontSize: 15, padding: "11px 22px", borderRadius: 12, cursor: disabled ? "not-allowed" : "pointer", border: "none", transition: "transform .12s, box-shadow .12s, opacity .12s", opacity: disabled ? .45 : 1 };
  const v = {
    primary: { background: C.green, color: C.cream, boxShadow: "0 6px 18px rgba(15,61,46,.28)" },
    gold: { background: C.gold, color: "#2c2003", boxShadow: "0 6px 18px rgba(212,168,67,.32)" },
    ghost: { background: "transparent", color: C.green, border: `1.5px solid ${C.green}` },
    danger: { background: "transparent", color: C.red, border: `1.5px solid ${C.redSoft}` },
  };
  return <button disabled={disabled} onClick={onClick} style={{ ...base, ...v[variant], ...style }}
    onMouseDown={(e)=>!disabled&&(e.currentTarget.style.transform="scale(.97)")}
    onMouseUp={(e)=>(e.currentTarget.style.transform="scale(1)")}
    onMouseLeave={(e)=>(e.currentTarget.style.transform="scale(1)")}>{children}</button>;
}

// Los atributos data-* pasan al <div>: las pruebas encuentran la tarjeta por ahí.
function Card({ children, style, ...datos }) {
  const data = Object.fromEntries(Object.entries(datos).filter(([k]) => k.startsWith("data-")));
  return <div {...data} style={{ background: C.paper, borderRadius: 18, border: `1px solid ${C.line}`, boxShadow: "0 2px 0 rgba(0,0,0,.02)", ...style }}>{children}</div>;
}

function Field({ label, children, hint }) {
  return <label style={{ display: "block", marginBottom: 14 }}>
    <span style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: C.green, letterSpacing: .4, textTransform: "uppercase", marginBottom: 6 }}>{label}</span>
    {children}
    {hint && <span style={{ display: "block", fontSize: 12, color: "#7a8780", marginTop: 5 }}>{hint}</span>}
  </label>;
}
/* Letra de 16 px en todos los campos: con una más chica, el iPhone se acerca
   (zoom) cada vez que se toca uno y después hay que alejar con los dedos. */
const inputStyle = { width: "100%", boxSizing: "border-box", padding: "11px 13px", borderRadius: 10, border: `1.5px solid ${C.line}`, background: "#fff", fontFamily: "'Spline Sans',sans-serif", fontSize: 16, color: C.ink, outline: "none" };
/* Los campos de fecha en el iPhone traen el estilo nativo de Safari: se hacen
   más anchos que el resto (se salen del recuadro), más altos y con el texto
   centrado. Se les apaga esa apariencia para que midan igual que los demás. */
const dateStyle = { ...inputStyle, WebkitAppearance: "none", appearance: "none", minWidth: 0, maxWidth: "100%", height: 45, display: "block", textAlign: "left" };

/* ---------------- AUTH ---------------- */
/* Quita el token de la barra de direcciones para que no quede a la vista
   ni se reutilice si alguien vuelve atrás en el navegador. */
const limpiarHash = () => {
  try { window.history.replaceState(null, "", window.location.pathname + window.location.search.replace(/[?&]type=recovery[^&]*/, "")); } catch {}
};

/* El enlace del correo vuelve a la app con lo suyo en la dirección: la sesión para elegir
   otra contraseña ("sirve") o el error, si ya se usó, venció o se pidió otro después. */
const enlaceDelCorreo = () => {
  try {
    const h = CLOUD ? window.location.hash : "";
    return /[#&]error(_code)?=/.test(h) ? "no sirve" : /[#&]access_token=/.test(h) ? "sirve" : "";
  } catch { return ""; }
};

/* Cargar la página de nuevo sin perder nada: primero termina de subir lo que se esté
   guardando (un cambio recién sale a los 600 ms). Sin sesión no hay qué esperar: lo que
   quedó sin subir al salir de la cuenta ya no se puede guardar. */
const cargarDeNuevo = () => setTimeout(async function probar() {
  const guardando = syncStatus.pendientes.size || syncStatus.fallidas.size;
  if (guardando && (await sb.auth.getSession()).data.session) setTimeout(probar, 400);
  else window.location.reload();
}, 700);

/* Largo mínimo de las contraseñas NUEVAS (crear cuenta, recuperar, cambiar).
   Entrar no lo pide: quien ya tiene una más corta sigue entrando igual. */
const MIN_PASS = 8;

/* No es por lo que escribió: no hubo señal, o el servidor no contestó. Se mira el nombre del
   error porque el texto cambia con el teléfono (en el iPhone es «Load failed»). */
const sinSenal = (error) => error.name === "AuthRetryableFetchError" || /fetch|network/i.test(error.message);
const noSePudo = (que, error) => `No se pudo ${que}. ` + (sinSenal(error) ? "Revisa tu conexión y vuelve a intentar."
  : error.status === 429 ? "Hubo muchos intentos seguidos: espera unos minutos y vuelve a intentar." : error.message);
/* Con mala señal un pedido puede quedar colgado varios minutos, y el botón esperando. A los
   15 segundos se da por no contestado, para que pueda volver a intentar. */
const aTiempo = (pedido) => Promise.race([pedido, new Promise((r) => setTimeout(r, 15000, { error: { name: "AuthRetryableFetchError" } }))]);

/* Pantalla para elegir la contraseña nueva tras abrir el enlace del correo */
function NuevaPassword({ onListo }) {
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [err, setErr] = useState("");
  const [ok, setOk] = useState(null);   // lo que se le dice al terminar: [título, texto]
  const [guardando, setGuardando] = useState(false);
  /* El enlace también se puede abrir en el navegador, con la app instalada abierta detrás:
     las dos ventanas piden la contraseña. Elegida en una, la otra se entera y entra sola. */
  const AVISO = "gb_contrasena_lista";
  const listo = (...dice) => { setOk(dice); try { localStorage.setItem(AVISO, Date.now()); } catch {} };
  useEffect(() => {
    const enLaOtra = (e) => { if (e.key === AVISO) cargarDeNuevo(); };
    window.addEventListener("storage", enLaOtra);
    return () => window.removeEventListener("storage", enLaOtra);
  }, []);

  const guardar = async () => {
    setErr("");
    if (pass.length < MIN_PASS) { setErr(`La contraseña debe tener al menos ${MIN_PASS} caracteres.`); return; }
    if (pass !== pass2) { setErr("Las contraseñas no coinciden."); return; }
    setGuardando(true);
    let { error } = await sb.auth.updateUser({ password: pass });
    // Si se cortó la señal justo al abrir el enlace, la sesión sigue en la dirección: se abre ahora.
    if (error && /session missing/i.test(error.message) && enlaceDelCorreo() === "sirve") {
      const trae = new URLSearchParams(window.location.hash.slice(1));
      const abierta = await sb.auth.setSession({ access_token: trae.get("access_token"), refresh_token: trae.get("refresh_token") });
      error = abierta.error || (await sb.auth.updateUser({ password: pass })).error;
    }
    setGuardando(false);
    // Escribió la que ya tenía: entonces la sabe, y sirve.
    if (error && (error.code === "same_password" || /different from the old/i.test(error.message))) {
      listo("Esa ya es tu contraseña", "Puedes seguir entrando con ella.");
      return;
    }
    if (error) {
      setErr(/expired|invalid|missing/i.test(error.message)
        ? "El enlace ya venció. Pide uno nuevo desde «¿Olvidaste tu contraseña?»."
        : noSePudo("guardar", error));
      return;
    }
    listo("Contraseña actualizada", "Ya puedes usar la app con tu contraseña nueva.");
  };

  return (
    <div style={{ minHeight: "100%", flex: "1 0 auto", display: "grid", placeItems: "center", padding: "40px 16px",
      background: `radial-gradient(120% 90% at 80% -10%, ${C.green} 0%, ${C.greenDeep} 55%, #061812 100%)` }}>
      <div style={{ width: "100%", maxWidth: 420 }}>
        <div style={{ textAlign: "center", marginBottom: 26 }}>
          <div style={{ fontFamily: "'Fraunces',serif", fontWeight: 900, fontSize: 46, color: C.cream, lineHeight: 1, letterSpacing: -1 }}>
            Golf<span style={{ color: C.gold }}>Buddy</span>
          </div>
        </div>
        <Card style={{ padding: 26 }}>
          {ok ? (
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 34 }}>✓</div>
              <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 20, color: C.green, margin: "6px 0 8px" }}>{ok[0]}</div>
              <div style={{ fontSize: 13.5, color: "#6b7a72", marginBottom: 18 }}>{ok[1]}</div>
              <Btn onClick={onListo} style={{ width: "100%" }}>Continuar</Btn>
            </div>
          ) : (
            <>
              <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 20, color: C.green, marginBottom: 6 }}>Elige tu contraseña nueva</div>
              <div style={{ fontSize: 13, color: "#6b7a72", marginBottom: 16 }}>Mínimo {MIN_PASS} caracteres.</div>
              <Field label="Contraseña nueva*"><input style={inputStyle} type="password" value={pass} onChange={(e) => setPass(e.target.value)} /></Field>
              <Field label="Repetir contraseña*"><input style={inputStyle} type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} /></Field>
              {err && <div style={{ color: C.red, fontSize: 13.5, fontWeight: 600, marginBottom: 12 }}>{err}</div>}
              <Btn onClick={guardar} disabled={guardando} style={{ width: "100%" }}>{guardando ? "Guardando…" : "Guardar contraseña"}</Btn>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

const NO_COINCIDEN = "Email o contraseña incorrectos.", YA_TIENE = "Ese email ya está registrado.",
  MAL_ESCRITO = "Ese email no parece bien escrito. Revísalo.";

/* `verVideos`: los videos de «Cómo se usa», que se pueden ver antes de tener
   cuenta. Lo maneja la app (es su vista "ayuda"), para que al volver y entrar
   se llegue al inicio y no otra vez a los videos. */
function Auth({ onAuth, players, setPlayers, verVideos = false, setVerVideos = () => {} }) {
  // Con un enlace que ya no sirve se llega directo a pedir otro, y dice por qué.
  const [mode, setMode] = useState(() => (enlaceDelCorreo() === "no sirve" ? "recuperar" : "login"));   // login | signup | recuperar
  const [f, setF] = useState({ name: "", last: "", last2: "", email: "", birth: "", pass: "", pass2: "", hcp: "" });
  const [err, setErr] = useState(() => (enlaceDelCorreo() === "no sirve" ? "Ese enlace ya no sirve: se usó antes, venció o pediste otro después. Abre el último correo que te llegó, o pide uno nuevo aquí." : ""));
  useEffect(() => { if (enlaceDelCorreo() === "no sirve") limpiarHash(); }, []);
  const [aviso, setAviso] = useState("");      // mensaje verde (recuperación enviada)
  const [enviando, setEnviando] = useState(false);
  const [conCuenta, setConCuenta] = useState("");   // el email que, al querer crearla, resultó tener cuenta
  const upd = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const casillaEmail = useRef(null), casillaPass = useRef(null);

  /* La contraseña no pasa de una pantalla a otra: llegaba escrita (solo se ven puntos) y al
     escribirla otra vez encima ya no coincidía con la repetida. */
  const visita = useRef(0);
  const irA = (m) => {
    if (m === mode) return;   // la pestaña «Crear cuenta» se llama igual que el botón: tocarla no borra nada
    visita.current++; setMode(m); setErr(""); setAviso(""); setEnviando(false); setF({ ...f, pass: "", pass2: "" });
    window.scrollTo(0, 0);
  };
  /* Lo que se le contesta: un problema, o un aviso bueno. Si mientras tanto pasó a otra
     pantalla, ya no va. Lo que se le había dicho antes sigue a la vista hasta que hay
     respuesta: al quitarlo, los botones se corrían justo cuando los estaba tocando. */
  const responder = () => {
    const esta = visita.current;
    return (problema, bueno = "") => { if (esta === visita.current) { setErr(problema); setAviso(bueno); setEnviando(false); } };
  };

  /* Adónde ir cuando volver a intentar no sirve. Quien todavía no tenía cuenta daba vueltas
     entre «incorrectos» y esperar un correo que nunca iba a llegar. Se le ofrece a cualquiera,
     tenga cuenta o no: decir quién tiene permitiría averiguarlo. */
  const camino = err === YA_TIENE ? { va: "login", titulo: "Entonces ya tienes cuenta", texto: "Entra con tu contraseña. Si no la recuerdas, ahí mismo puedes poner otra.", boton: "Ir a iniciar sesión" }
    : f.email === conCuenta ? null
      : err === NO_COINCIDEN ? { va: "signup", titulo: "¿Todavía no tienes cuenta?", texto: "Créala con este mismo email: es una sola vez y entras de inmediato.", boton: "Crear mi cuenta" }
        : aviso ? { va: "signup", titulo: "¿No te llega?", texto: "Puede que todavía no tengas cuenta, o que la hicieras con otro email.", boton: "Crear mi cuenta" } : null;

  /* Recuperar contraseña: Supabase manda un correo con un enlace de vuelta a
     la app; al abrirlo se muestra la pantalla para elegir la nueva clave. */
  const recuperar = async () => {
    const dice = responder(), email = f.email.trim();
    if (!email) return dice("Escribe tu email para enviarte el enlace.");
    if (!CLOUD) return dice("En modo local no hay recuperación por correo: las cuentas viven solo en este navegador.");
    setEnviando(true);
    try {
      const volverA = window.location.origin + window.location.pathname;
      const { error } = await aTiempo(sb.auth.resetPasswordForEmail(email, { redirectTo: volverA }));
      // No se distingue si el email existe o no: decirlo permitiría averiguar
      // quién tiene cuenta. El mensaje es el mismo en ambos casos. Pero si el
      // correo no salió, se dice: antes figuraba como enviado y se quedaban esperándolo.
      const por = error ? `${error.message}` : "";
      if (!error) {
        dice("", `Si ${email} tiene una cuenta, le llegó un correo con el enlace para cambiar la contraseña. Revisa también la carpeta de spam.`);
      } else if (/seconds/i.test(por)) {
        dice("Ya se envió un correo hace poco. Espera un minuto y vuelve a intentar.");
      } else if (error.status === 429 || /rate limit/i.test(por)) {
        dice("En la última hora ya salieron todos los correos que se pueden mandar. Vuelve a intentar en una hora.");
      } else if (/validate|invalid/i.test(por)) {
        dice(MAL_ESCRITO);
      } else {
        dice("No se pudo enviar el correo. Revisa tu conexión y vuelve a intentar en un rato.");
      }
    } catch { dice("No se pudo enviar el correo. Revisa tu conexión."); }
  };

  const submit = async () => {
    /* Lo que se ve en las casillas: hay navegadores que rellenan solos la contraseña guardada
       sin avisarle a la app, y se mandaba en blanco. */
    const dice = responder(), email = casillaEmail.current.value, pass = casillaPass.current.value;
    setF({ ...f, email, pass });
    // MODO NUBE: cuentas seguras con Supabase Auth (la contraseña nunca se guarda en la app)
    if (CLOUD) {
      try {
        if (mode === "login") {
          if (!email || !pass) return dice("Escribe tu email y tu contraseña.");
          setEnviando(true);
          const { data, error } = await aTiempo(sb.auth.signInWithPassword({ email, password: pass }));
          // Sin señal también decía «incorrectos», y se ponían a buscar otra contraseña.
          if (error) return dice(error.code !== "invalid_credentials" && !/invalid login/i.test(error.message) ? noSePudo("entrar", error)
            : email === conCuenta ? "Esa no es la contraseña de tu cuenta. Si no la recuerdas, toca «¿Olvidaste tu contraseña?»." : NO_COINCIDEN);
          onAuth({ cloudUser: data.user });
        } else {
          if (!f.name || !email || !pass) return dice("Completa los campos obligatorios.");
          if (!/@.+\../.test(email)) return dice(MAL_ESCRITO);   // sin el «.com» la cuenta se creaba, y después no podía entrar
          if (pass !== f.pass2) return dice("Las contraseñas no coinciden.");
          if (pass.length < MIN_PASS) return dice(`La contraseña debe tener al menos ${MIN_PASS} caracteres.`);
          setEnviando(true);
          const { data, error } = await aTiempo(sb.auth.signUp({ email, password: pass, options: { data: { name: f.name, last: f.last, last2: f.last2, birth: f.birth, hcp: f.hcp === "" ? null : parseInt(f.hcp) } } }));
          if (error && /already|registered/i.test(error.message)) { setConCuenta(email); return dice(YA_TIENE); }
          if (error) return dice(/validate|invalid/i.test(error.message) ? MAL_ESCRITO : noSePudo("crear la cuenta", error));
          if (!data.session) return dice("Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión.");
          onAuth({ cloudUser: data.user });
        }
      } catch { dice("Error de conexión. Intenta de nuevo."); }
      return;
    }
    // MODO LOCAL: cuentas guardadas en este navegador
    if (mode === "login") {
      const u = players.find((p) => p.email.toLowerCase() === email.toLowerCase() && p.pass === pass);
      if (!u) return dice(NO_COINCIDEN);
      onAuth(u);
    } else {
      if (!f.name || !email || !pass) return dice("Completa los campos obligatorios.");
      if (pass !== f.pass2) return dice("Las contraseñas no coinciden.");
      if (players.some((p) => p.email && p.email.toLowerCase() === email.toLowerCase())) return dice(YA_TIENE);
      const u = { id: "U" + Date.now(), name: f.name, last: f.last, last2: f.last2, email, birth: f.birth, pass, communities: [], ...(f.hcp === "" ? {} : { hcp: parseInt(f.hcp) }) };
      const next = [...players, u]; setPlayers(next); onAuth(u);
    }
  };

  if (verVideos) return (
    <div style={{ minHeight: "100%", flex: "1 0 auto", background: C.cream, padding: "22px 14px 48px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <div style={{ fontFamily: "'Fraunces',serif", fontWeight: 900, fontSize: 28, color: C.green, letterSpacing: -.5, marginBottom: 16 }}>
          Golf<span style={{ color: C.gold }}>Buddy</span>
        </div>
        <ComoSeUsa volverTexto="← Entrar o crear cuenta" onVolver={() => setVerVideos(false)} />
      </div>
    </div>
  );

  return (
    <div style={{ minHeight: "100%", flex: "1 0 auto", display: "grid", justifyItems: "center", padding: "40px 16px",
      background: `radial-gradient(120% 90% at 80% -10%, ${C.green} 0%, ${C.greenDeep} 55%, #061812 100%)` }}>
      {/* La tarjeta va al centro, y lo que sale debajo ocupa el lugar libre sin moverla. Con
          todo centrado junto, el botón se corría y bajo el dedo quedaba otro. */}
      <div style={{ width: "100%", maxWidth: 420, display: "flex", flexDirection: "column" }}>
        <div style={{ textAlign: "center", marginBottom: 26, flex: "1 1 0", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
          <div style={{ fontFamily: "'Fraunces',serif", fontWeight: 900, fontSize: 46, color: C.cream, lineHeight: 1, letterSpacing: -1 }}>
            Golf<span style={{ color: C.gold }}>Buddy</span>
          </div>
          <div style={{ color: C.lime, fontWeight: 600, letterSpacing: 3, fontSize: 12, marginTop: 8, textTransform: "uppercase" }}>Modo · Machetero</div>
        </div>
        <Card style={{ padding: 26 }}>
          <div style={{ display: "flex", gap: 8, marginBottom: 20, background: C.creamDk, borderRadius: 12, padding: 4 }}>
            {["login", "signup"].map((m) => (
              <button key={m} onClick={() => irA(m)} style={{
                flex: 1, border: "none", cursor: "pointer", padding: "9px", borderRadius: 9, fontWeight: 700, fontSize: 14,
                fontFamily: "'Spline Sans',sans-serif", background: mode === m || (m === "login" && mode === "recuperar") ? C.green : "transparent",
                color: mode === m || (m === "login" && mode === "recuperar") ? C.cream : C.green }}>
                {m === "login" ? "Iniciar sesión" : "Crear cuenta"}
              </button>
            ))}
          </div>
          {/* RECUPERAR CONTRASEÑA */}
          {mode === "recuperar" && (
            <div>
              <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 19, color: C.green, marginBottom: 6 }}>Recuperar contraseña</div>
              <div style={{ fontSize: 13, color: "#6b7a72", marginBottom: 14, lineHeight: 1.6 }}>
                Escribe el email con el que creaste tu cuenta y te mandamos un enlace para poner una nueva contraseña.
              </div>
              <Field label="Email*"><input style={inputStyle} type="email" value={f.email} onChange={upd("email")} placeholder="tu@correo.com" /></Field>
              {err && <div style={{ color: C.red, fontSize: 13.5, fontWeight: 600, marginBottom: 12 }}>{err}</div>}
              {aviso && <div style={{ color: C.green, fontSize: 13.5, fontWeight: 600, marginBottom: 12, lineHeight: 1.5, overflowWrap: "anywhere" }}>✉️ {aviso}</div>}
              <Btn onClick={recuperar} disabled={enviando} style={{ width: "100%", marginTop: 4 }}>
                {enviando ? "Enviando…" : "Enviarme el enlace"}
              </Btn>
              <button onClick={() => irA("login")} style={{
                width: "100%", marginTop: 14, border: "none", background: "transparent", color: C.green,
                fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "'Spline Sans',sans-serif" }}>
                ← Volver a iniciar sesión
              </button>
            </div>
          )}
          {mode === "signup" && (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <Field label="Nombre*"><input style={inputStyle} value={f.name} onChange={upd("name")} /></Field>
                <Field label="Apellido"><input style={inputStyle} value={f.last} onChange={upd("last")} /></Field>
              </div>
              {/* En un grupo de amigos es normal que haya dos con el mismo nombre
                  y apellido (un padre y un hijo). El segundo apellido es lo que
                  permite distinguirlos en las listas. */}
              <Field label="Segundo apellido" hint="Ayuda a no confundirte con otro que se llame igual">
                <input style={inputStyle} value={f.last2} onChange={upd("last2")} />
              </Field>
            </>
          )}
          {mode !== "recuperar" && (
          <>
          <Field label="Email*"><input ref={casillaEmail} style={inputStyle} type="email" value={f.email} onChange={upd("email")} placeholder="tu@correo.com" /></Field>
          {mode === "signup" && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <Field label="Fecha de nacimiento"><input style={dateStyle} type="date" value={f.birth} onChange={upd("birth")} /></Field>
              <Field label="Hándicap" hint="Si eres hándicap positivo (+2), escríbelo como −2"><input style={inputStyle} type="number" step="1" value={f.hcp} onChange={upd("hcp")} placeholder="ej. 12 · +2 se escribe -2" /></Field>
            </div>
          )}
          <Field label="Contraseña*"><input ref={casillaPass} style={inputStyle} type="password" value={f.pass} onChange={upd("pass")} /></Field>
          {mode === "signup" && <Field label="Repetir contraseña*"><input style={inputStyle} type="password" value={f.pass2} onChange={upd("pass2")} /></Field>}
          {err && <div style={{ color: C.red, fontSize: 13.5, fontWeight: 600, marginBottom: 12 }}>{err}</div>}
          <Btn onClick={submit} disabled={enviando} style={{ width: "100%", marginTop: 4 }}>
            {mode === "login" ? (enviando ? "Entrando…" : "Entrar") : enviando ? "Creando tu cuenta…" : "Crear cuenta"}
          </Btn>
          {mode === "login" && (
            <>
              <button onClick={() => irA("recuperar")} style={{
                width: "100%", marginTop: 14, border: "none", background: "transparent", color: C.green,
                fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "'Spline Sans',sans-serif" }}>
                ¿Olvidaste tu contraseña?
              </button>
              {!camino && <div style={{ textAlign: "center", marginTop: 10, fontSize: 13, color: "#6b7a72" }}>
                ¿Primera vez? <button onClick={() => irA("signup")} style={{ border: "none", background: "transparent", padding: "4px 0", color: C.green,
                  fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "'Spline Sans',sans-serif", textDecoration: "underline", textUnderlineOffset: 3 }}>Crea tu cuenta</button>
              </div>}
            </>
          )}
          </>
          )}
        </Card>
        <div style={{ flex: "1 1 0" }}>
          {camino && (
            <Card data-otro-camino style={{ marginTop: 12, padding: "14px 26px 16px", textAlign: "center" }}>
              <div style={{ fontWeight: 700, fontSize: 15, color: C.green }}>{camino.titulo}</div>
              <div style={{ fontSize: 13.5, color: "#6b7a72", lineHeight: 1.5, margin: "3px 0 11px" }}>{camino.texto}</div>
              <Btn variant="gold" onClick={() => irA(camino.va)} style={{ width: "100%" }}>{camino.boton}</Btn>
            </Card>
          )}
          <button data-ver-videos onClick={() => setVerVideos(true)} style={{ display: "block", margin: "18px auto 0", border: "none", background: "transparent",
            color: C.lime, fontWeight: 700, fontSize: 14.5, cursor: "pointer", fontFamily: "'Spline Sans',sans-serif", textDecoration: "underline", textUnderlineOffset: 3 }}>
            ▶ ¿Primera vez? Mira cómo se usa GolfBuddy
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- SCORECARD (encabezado de hoyos) ---------------- */
function HoleHeader({ course }) {
  return (
    <>
      <div style={{ ...cellHead, textAlign: "left", paddingLeft: 10 }}>Hoyo</div>
      {course.pars.map((_, i) => <div key={i} style={cabeceraHoyo(course, i)} title={nombreHoyo(course, i)}>{nroHoyo(course, i)}</div>)}
    </>
  );
}
const cellHead = { background: C.greenDeep, color: C.lime, fontWeight: 700, fontSize: 12, textAlign: "center", padding: "7px 0", minWidth: 30 };
// Cabecera de un hoyo en las grillas. Jugando una vuelta dos veces, la segunda
// pasada va en dorado: los números se repiten y así se distinguen de un vistazo.
const cabeceraHoyo = (course, i) => (esSegundaPasada(course, i) ? { ...cellHead, background: "#5c4a12", color: "#f3d58a" } : cellHead);

/* ---------------- PASO: ENTRADA DE SCORES ---------------- */
function ScoreMatrix({ event, course, onChange }) {
  return (
    <div style={{ overflowX: "auto", border: `1px solid ${C.line}`, borderRadius: 14 }}>
      {event.teams.map((t) => (
        <div key={t.id} style={{ minWidth: 30 * 19 + 130 }}>
          <div style={{ background: C.green, color: C.cream, fontWeight: 700, padding: "8px 12px", display: "flex", justifyContent: "space-between" }}>
            <span>Equipo {t.id} · salida hoyo {t.start}</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: `130px repeat(18, minmax(30px,1fr))` }}>
            <HoleHeader course={course} />
            <div style={{ ...cellHead, background: "#143b2c", textAlign: "left", paddingLeft: 10 }}>Par</div>
            {course.pars.map((p, i) => <div key={i} style={{ ...cellHead, background: "#143b2c", color: C.cream }}>{p}</div>)}
            {t.players.map((p) => (
              <React.Fragment key={p.id}>
                <div style={{ padding: "6px 10px", fontWeight: 600, fontSize: 13.5, background: C.cream, borderTop: `1px solid ${C.line}`, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</div>
                {p.gross.map((g, h) => (
                  <input key={h} value={g} inputMode="numeric" pattern="[0-9]*" onChange={(e) => { const v = e.target.value.replace(/[^0-9]/g, ""); onChange(t.id, p.id, h, v === "" ? "" : parseInt(v)); }}
                    style={{ border: `1px solid ${C.line}`, borderTop: `1px solid ${C.line}`, textAlign: "center", fontFamily: "'Spline Sans'", fontSize: 14, padding: "6px 0", outline: "none", background: "#fff", minWidth: 30 }} />
                ))}
              </React.Fragment>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------------- ENTRADA HOYO POR HOYO + RESUMEN INTERNO ---------------- */
/* Resumen parcial del grupo: puntos por hoyo (neto) solo sobre los hoyos que
   TODOS los jugadores ya llenaron. Es informativo; el cálculo oficial (caminos,
   carry over, bye) se hace al consolidar el evento. */
function partialGroupSummary(course, playerList, scores, rulePct, start = 1, multiStroke = false) {
  const si = course.strokes;
  const nums = playerList.map((p) => ({ ...p, adj: adjustedHcp(parseInt(p.hcp) || 0, rulePct) }));
  if (!nums.length) return null;
  const base = Math.min(...nums.map((p) => p.adj));
  const ph = {}; nums.forEach((p) => (ph[p.id] = effPh(p.adj - base, multiStroke)));
  const filledSet = new Set();
  for (let h = 0; h < 18; h++) {
    if (nums.every((p) => { const v = (scores[p.id] || [])[h]; return v !== "" && v != null; })) filledSet.add(h);
  }
  // golpes brutos parciales (front / back / total) por jugador
  const gross = {};
  nums.forEach((p) => {
    const g = { front: 0, back: 0, total: 0 };
    for (let h = 0; h < 18; h++) {
      const v = (scores[p.id] || [])[h];
      if (v !== "" && v != null) { const n = parseInt(v) || 0; g.total += n; if (h < 9) g.front += n; else g.back += n; }
    }
    gross[p.id] = g;
  });
  const net = {}; nums.forEach((p) => (net[p.id] = si.map((s, h) => ((scores[p.id] || [])[h] ?? 0) - strokesOnHole(ph[p.id], s))));
  // puntos por hoyo (1 al ganador o empatados por neto), y acumulados F/B/T
  const ptsHole = {}; nums.forEach((p) => (ptsHole[p.id] = new Array(18).fill(0)));
  const pts = {}; nums.forEach((p) => (pts[p.id] = { front: 0, back: 0, total: 0, bye: 0 }));
  filledSet.forEach((h) => {
    let min = Infinity; nums.forEach((p) => { if (net[p.id][h] < min) min = net[p.id][h]; });
    nums.forEach((p) => { if (net[p.id][h] === min) { ptsHole[p.id][h] = 1; pts[p.id].total++; if (h < 9) pts[p.id].front++; else pts[p.id].back++; } });
  });
  // BYE en vivo: se recorre el orden de juego con los hoyos consecutivos ya
  // llenos; si alguien asegura el match (ventaja > hoyos restantes), los hoyos
  // siguientes cuentan para el Bye.
  const order = playOrder(start);
  const detectBye = (holePts, keys) => {
    const run = {}; keys.forEach((k) => (run[k] = 0));
    for (let pos = 0; pos < 18; pos++) {
      const h = order[pos];
      if (!filledSet.has(h)) break; // solo prefijo consecutivo en orden de juego
      keys.forEach((k) => (run[k] += holePts[k][h]));
      const remaining = 17 - pos;
      const vals = keys.map((k) => run[k]).sort((a, b) => b - a);
      if (remaining > 0 && vals[0] - (vals[1] ?? 0) > remaining) return order.slice(pos + 1);
    }
    return null;
  };
  const byeHoles = nums.length > 1 ? detectBye(ptsHole, nums.map((p) => p.id)) : null;
  if (byeHoles) {
    byeHoles.forEach((h) => { if (filledSet.has(h)) nums.forEach((p) => { if (ptsHole[p.id][h]) pts[p.id].bye++; }); });
  }
  // Parejas (best ball) solo con 4 jugadores: los 2 primeros vs los 2 últimos
  let pairs = null, pairByeHoles = null;
  if (nums.length === 4) {
    const prs = [[nums[0], nums[1]], [nums[2], nums[3]]];
    const pNet = prs.map((pr) => si.map((_, h) => Math.min(net[pr[0].id][h], net[pr[1].id][h])));
    const pHole = { 0: new Array(18).fill(0), 1: new Array(18).fill(0) };
    const pPts = [{ front: 0, back: 0, total: 0, bye: 0 }, { front: 0, back: 0, total: 0, bye: 0 }];
    filledSet.forEach((h) => {
      const m = Math.min(pNet[0][h], pNet[1][h]);
      pNet.forEach((n, i) => { if (n[h] === m) { pHole[i][h] = 1; pPts[i].total++; if (h < 9) pPts[i].front++; else pPts[i].back++; } });
    });
    pairByeHoles = detectBye(pHole, [0, 1]);
    if (pairByeHoles) pairByeHoles.forEach((h) => { if (filledSet.has(h)) [0, 1].forEach((i) => { if (pHole[i][h]) pPts[i].bye++; }); });
    const cortoP = nombresCortos(nums.map((p) => p.id), nums.map((p) => ({ id: p.id, name: p.name })));
    pairs = prs.map((pr, i) => ({ label: cortoP(pr[0].id) + " & " + cortoP(pr[1].id), ...pPts[i] }));
  }
  // "desde el hoyo X" con el número real (jugando una vuelta dos veces, la
  // casilla 12 es el hoyo 3 de la segunda pasada).
  return { holes: filledSet.size, ph, players: nums, pts, gross, pairs,
    byeFrom: byeHoles ? nombreHoyo(course, byeHoles[0]) : null, pairByeFrom: pairByeHoles ? nombreHoyo(course, pairByeHoles[0]) : null };
}

function GroupLiveSummary({ course, playerList, scores, rulePct, start = 1, multiStroke = false }) {
  const s = partialGroupSummary(course, playerList, scores, rulePct, start, multiStroke);
  if (!s || s.holes === 0) return null;
  const sorted = [...s.players].sort((a, b) => s.pts[b.id].total - s.pts[a.id].total);
  const cellR = { padding: "5px 8px", textAlign: "right" };
  const showBye = !!s.byeFrom;
  const showPairBye = !!s.pairByeFrom;
  return (
    <Card style={{ padding: 14, marginTop: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 6 }}>
        <div style={{ fontWeight: 700, fontSize: 15, color: C.green }}>Resumen interno del grupo</div>
        <Chip tone="neutral">{s.holes} de 18 hoyos contados</Chip>
      </div>

      {/* GOLPES (tarjeta): totales parciales Front / Back / 18 */}
      <div style={{ overflowX: "auto", marginTop: 8 }}>
        <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
          <thead><tr style={{ color: "#7a8780", textAlign: "right" }}>
            <th style={{ textAlign: "left", padding: "4px 8px" }}>Golpes</th>
            <th style={cellR}>Front</th><th style={cellR}>Back</th><th style={cellR}>Total 18</th>
          </tr></thead>
          <tbody>
            {s.players.map((p) => (
              <tr key={p.id} style={{ borderTop: `1px solid ${C.line}`, textAlign: "right" }}>
                <td style={{ textAlign: "left", padding: "5px 8px", fontWeight: 600 }}>{p.name}</td>
                <td style={cellR}>{s.gross[p.id].front || "·"}</td>
                <td style={cellR}>{s.gross[p.id].back || "·"}</td>
                <td style={{ ...cellR, fontWeight: 800 }}>{s.gross[p.id].total || "·"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{ overflowX: "auto", marginTop: 10 }}>
        <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
          <thead><tr style={{ color: "#7a8780", textAlign: "right" }}>
            <th style={{ textAlign: "left", padding: "4px 8px" }}>Individual (puntos)</th>
            <th style={cellR}>Front</th><th style={cellR}>Back</th>{showBye && <th style={cellR}>Bye</th>}<th style={cellR}>Total</th>
          </tr></thead>
          <tbody>
            {sorted.map((p, i) => (
              <tr key={p.id} style={{ borderTop: `1px solid ${C.line}`, textAlign: "right", background: i === 0 ? "rgba(212,168,67,.10)" : "transparent" }}>
                <td style={{ textAlign: "left", padding: "5px 8px", fontWeight: 600 }}>{p.name} {i === 0 && <span style={{ color: C.gold }}>★</span>}</td>
                <td style={cellR}>{s.pts[p.id].front}</td>
                <td style={cellR}>{s.pts[p.id].back}</td>
                {showBye && <td style={cellR}>{s.pts[p.id].bye}</td>}
                <td style={{ ...cellR, fontWeight: 800 }}>{s.pts[p.id].total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {showBye && <div style={{ marginTop: 6 }}><Chip tone="gold">🔥 Bye individual activo desde el hoyo {s.byeFrom}</Chip></div>}

      {s.pairs && (
        <div style={{ overflowX: "auto", marginTop: 10 }}>
          <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
            <thead><tr style={{ color: "#7a8780", textAlign: "right" }}>
              <th style={{ textAlign: "left", padding: "4px 8px" }}>Parejas (best ball)</th>
              <th style={cellR}>Front</th><th style={cellR}>Back</th>{showPairBye && <th style={cellR}>Bye</th>}<th style={cellR}>Total</th>
            </tr></thead>
            <tbody>
              {s.pairs.map((pr, i) => (
                <tr key={i} style={{ borderTop: `1px solid ${C.line}`, textAlign: "right" }}>
                  <td style={{ textAlign: "left", padding: "5px 8px", fontWeight: 600 }}>{pr.label}</td>
                  <td style={cellR}>{pr.front}</td><td style={cellR}>{pr.back}</td>
                  {showPairBye && <td style={cellR}>{pr.bye}</td>}
                  <td style={{ ...cellR, fontWeight: 800 }}>{pr.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {showPairBye && <div style={{ marginTop: 6 }}><Chip tone="gold">🔥 Bye de parejas activo desde el hoyo {s.pairByeFrom}</Chip></div>}
        </div>
      )}
      <div style={{ fontSize: 12, color: "#7a8780", marginTop: 8 }}>
        Puntos por hoyo ganado o empatado (score neto). Es un avance con los hoyos completos; el resultado oficial con caminos, carry over y bye se calcula al consolidar el evento.
      </div>
    </Card>
  );
}

/* Parejas del grupo: se pueden SORTEAR en el tee (animación) o ELEGIR
   manualmente si ya las armaron antes. Con 4: pareja 1 vs pareja 2.
   Con 5: pareja fija + 3 que rotan. */
function TeeDraw({ g, players, onDraw, canDraw }) {
  const [spinning, setSpinning] = useState(false);
  const [preview, setPreview] = useState(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState([]);
  const n = g.playerIds.length;
  if (n < 4) return n < 3 ? null : <div style={{ fontSize: 12.5, color: "#7a8780", marginTop: 6 }}>Grupo de 3: se juega individual, sin parejas.</div>;

  const order = ordenDeParejas(g);
  const show = spinning ? preview : order;
  const nm = nombresCortos(g.playerIds, players);
  const manual = g.drawnMode === "manual";

  const start = () => {
    if (spinning) return;
    if (order && !window.confirm("¿Volver a sortear las parejas?")) return;
    setPicking(false); setPicked([]);
    setSpinning(true);
    let count = 0;
    const iv = setInterval(() => {
      setPreview(shuffleIds(g.playerIds));
      if (++count >= 14) { clearInterval(iv); const final = shuffleIds(g.playerIds); setSpinning(false); setPreview(null); onDraw(final, "sorteo"); }
    }, 110);
  };

  const togglePick = (pid) => {
    const next = picked.includes(pid) ? picked.filter((x) => x !== pid) : [...picked, pid];
    if (next.length === 2) {
      const rest = g.playerIds.filter((id) => !next.includes(id));
      onDraw([...next, ...rest], "manual");
      setPicking(false); setPicked([]);
    } else setPicked(next);
  };

  const linkBtn = { border: "none", background: "transparent", color: C.green, fontWeight: 700, cursor: "pointer", fontSize: 12.5, fontFamily: "'Spline Sans',sans-serif", padding: 0 };

  return (
    <div style={{ marginTop: 10, padding: "10px 12px", background: order || spinning ? "rgba(212,168,67,.10)" : C.cream, borderRadius: 12, border: `1.5px ${order || spinning ? "solid" : "dashed"} ${order || spinning ? C.gold : C.line}` }}>
      {picking ? (
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: C.green, marginBottom: 8 }}>
            {n === 4 ? "Toca a los 2 jugadores de la primera pareja:" : "Toca a los 2 jugadores de la pareja FIJA:"}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {g.playerIds.map((pid) => {
              const sel = picked.includes(pid);
              return (
                <button key={pid} onClick={() => togglePick(pid)} style={{ border: `1.5px solid ${sel ? C.green : C.line}`, cursor: "pointer", borderRadius: 999, padding: "7px 14px", fontWeight: 600, fontSize: 13, background: sel ? C.green : "#fff", color: sel ? C.cream : C.ink }}>{nm(pid)}</button>
              );
            })}
          </div>
          <button onClick={() => { setPicking(false); setPicked([]); }} style={{ ...linkBtn, color: C.red, marginTop: 8 }}>Cancelar</button>
        </div>
      ) : !show ? (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div style={{ fontSize: 13, color: "#7a8780" }}>
            {canDraw ? "Parejas por definir: sortéenlas en el tee, o elíjanlas si ya las armaron."
              : "Parejas por definir: las sortea el anotador del grupo o un administrador."}
          </div>
          {canDraw && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Btn variant="gold" onClick={start}>🎲 Sortear</Btn>
              <Btn variant="ghost" onClick={() => { setPicking(true); setPicked([]); }}>✍️ Elegir parejas</Btn>
            </div>
          )}
        </div>
      ) : (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>
              {n === 4 ? (
                <>{spinning ? "🎲" : manual ? "✍️" : "🎲"} <span style={{ color: C.green }}>{nm(show[0])} & {nm(show[1])}</span> <span style={{ color: "#9aa69e" }}>vs</span> <span style={{ color: C.green }}>{nm(show[2])} & {nm(show[3])}</span></>
              ) : (
                <>{spinning ? "🎲" : manual ? "✍️" : "🎲"} Pareja fija: <span style={{ color: C.green }}>{nm(show[0])} & {nm(show[1])}</span> <span style={{ color: "#9aa69e" }}>· rotan:</span> {nm(show[2])}, {nm(show[3])}, {nm(show[4])}</>
              )}
            </div>
            {!spinning && canDraw && (
              <div style={{ display: "flex", gap: 12 }}>
                <button onClick={start} style={linkBtn}>🎲 sortear</button>
                <button onClick={() => { setPicking(true); setPicked([]); }} style={linkBtn}>✍️ cambiar</button>
              </div>
            )}
          </div>
          {spinning && <div style={{ fontSize: 12, color: C.gold, fontWeight: 700, marginTop: 4 }}>Sorteando…</div>}
        </div>
      )}
    </div>
  );
}

/* Lo que quedó escrito en una casilla de golpes → el score (1 a 15), "" si
   quedó vacía, o null si hay que ignorar la tecla.
   Escribir ENCIMA de un número lo reemplaza: si la casilla tenía 4 y se toca
   el 5, el texto queda "45" (o "54"), y antes eso se convertía en 15. Ahora
   vale el número nuevo. Un 10 sigue saliendo de "1" y "0", porque 10 es un
   score posible. Un 0 no es un score: se ignora. */
function leerGolpes(texto, anterior) {
  let d = String(texto ?? "").replace(/[^0-9]/g, "");
  const prev = anterior === "" || anterior == null ? "" : String(anterior);
  if (d.length > 2 || (d !== "" && parseInt(d, 10) > 15)) {
    if (prev && d.startsWith(prev)) d = d.slice(prev.length);
    else if (prev && d.endsWith(prev)) d = d.slice(0, d.length - prev.length);
    d = d.slice(-2);
    if (parseInt(d, 10) > 15) d = d.slice(-1);
  }
  if (d === "") return "";
  const n = parseInt(d, 10);
  if (!n) return null;
  return Math.min(15, n);
}
/* Al tocar una casilla con un número, queda marcado entero: lo que se escribe
   lo reemplaza. El retraso es para el iPhone, que si no pone el cursor
   después de marcar. */
const marcarAlTocar = (e) => {
  const el = e.target;
  if (el.readOnly) return;
  setTimeout(() => { try { el.setSelectionRange(0, el.value.length); } catch {} }, 0);
};

/* Entrada de scores hoyo por hoyo, en el orden de salida del grupo. */
function HoleByHole({ course, start, playerList, scores, rulePct, onSet, multiStroke = false, readOnly = false }) {
  const order = playOrder(start);
  const isFilled = (pid, h) => { const v = (scores[pid] || [])[h]; return v !== "" && v != null; };
  const holeDone = (h) => playerList.every((p) => isFilled(p.id, h));
  const firstPending = order.findIndex((h) => !holeDone(h));
  const [pos, setPos] = useState(firstPending === -1 ? 0 : firstPending);
  const h = order[Math.min(Math.max(pos, 0), 17)];
  const done = order.filter(holeDone).length;

  // strokes que recibe cada jugador en este hoyo (para mostrar los puntos)
  const adj = {}; playerList.forEach((p) => (adj[p.id] = adjustedHcp(parseInt(p.hcp) || 0, rulePct)));
  const base = Math.min(...playerList.map((p) => adj[p.id]));
  const strokesHere = (pid) => strokesOnHole(effPh(adj[pid] - base, multiStroke), course.strokes[h]);

  const setVal = (pid, v) => onSet(pid, h, v);
  const bump = (pid, d) => {
    const cur = (scores[pid] || [])[h];
    if (cur === "" || cur == null) { setVal(pid, course.pars[h]); return; }
    const next = Math.min(15, Math.max(1, cur + d));
    setVal(pid, next);
  };
  const typed = (pid) => (e) => {
    const v = leerGolpes(e.target.value, (scores[pid] || [])[h]);
    if (v !== null) setVal(pid, v);
  };

  // touchAction: dos toques rápidos al + no hacen zoom en el iPhone.
  const stepBtn = { border: `1.5px solid ${C.line}`, background: "#fff", color: C.green, cursor: "pointer", borderRadius: 12, width: 46, height: 46, fontSize: 22, fontWeight: 800, lineHeight: 1, touchAction: "manipulation" };

  return (
    <div>
      {/* progreso: un punto por hoyo en orden de juego. Jugando una vuelta dos
          veces, los números son los hoyos reales y cada pasada va en su propia
          fila (en el celular, si no, la segunda se partía en dos líneas). */}
      {(() => {
        const punto = (oh, i) => {
          const cur = i === pos;
          const filled = holeDone(oh);
          return (
            <button key={oh} onClick={() => setPos(i)} title={`Hoyo ${nombreHoyo(course, oh)}`} style={{
              border: "none", cursor: "pointer", width: 26, height: 26, borderRadius: 8, fontSize: 11, fontWeight: 700,
              background: cur ? C.gold : filled ? C.green : C.creamDk,
              color: cur ? "#2c2003" : filled ? C.cream : "#9aa69e" }}>{nroHoyo(course, oh)}</button>
          );
        };
        if (!course.hoyoReal) return <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 12 }}>{order.map(punto)}</div>;
        return (
          <div style={{ display: "grid", gap: 4, marginBottom: 12 }}>
            {[0, 9].map((desde) => (
              <div key={desde} data-pasada={desde === 0 ? 1 : 2} style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
                <span style={{ width: 22, fontSize: 11, fontWeight: 700, color: C.gold }}>{esSegundaPasada(course, order[desde]) ? "2ª" : "1ª"}</span>
                {order.slice(desde, desde + 9).map((oh, j) => punto(oh, desde + j))}
              </div>
            ))}
          </div>
        );
      })()}

      <Card style={{ padding: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
          <div style={{ fontFamily: "'Fraunces'", fontWeight: 900, fontSize: 30, color: C.green }}>
            Hoyo {nroHoyo(course, h)}
            {/* El espacio va de verdad, no solo el margen: si no, el texto queda
                "Hoyo 11ª pasada" y un lector de pantalla dice "hoyo once". */}
            {course.hoyoReal && <>{" "}<span style={{ fontFamily: "'Spline Sans',sans-serif", fontSize: 13, fontWeight: 700, color: C.gold, marginLeft: 4 }}>{esSegundaPasada(course, h) ? "2ª pasada" : "1ª pasada"}</span></>}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <Chip tone="green">Par {course.pars[h]}</Chip>
            <Chip tone="neutral">SI {course.strokes[h]}</Chip>
            <Chip tone={done === 18 ? "gold" : "neutral"}>{done}/18 completos</Chip>
          </div>
        </div>

        <div style={{ display: "grid", gap: 10 }}>
          {playerList.map((p) => {
            const v = (scores[p.id] || [])[h];
            const st = strokesHere(p.id);
            return (
              <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, background: C.cream, borderRadius: 14, padding: "10px 12px" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</div>
                  <div style={{ fontSize: 12, color: st > 0 ? C.gold : "#9aa69e", fontWeight: 700 }}>
                    {st > 0 ? "●".repeat(Math.min(st, 3)) + ` recibe ${st} stroke${st > 1 ? "s" : ""}` : "sin stroke aquí"}
                  </div>
                </div>
                {!readOnly && <button style={stepBtn} onClick={() => bump(p.id, -1)} aria-label="menos">−</button>}
                <input value={v ?? ""} onChange={typed(p.id)} onFocus={marcarAlTocar} readOnly={readOnly} inputMode="numeric" pattern="[0-9]*" placeholder="·" style={{
                  width: 56, height: 46, textAlign: "center", fontSize: 22, fontWeight: 800, fontFamily: "'Spline Sans'", touchAction: "manipulation",
                  border: `1.5px solid ${v === "" || v == null ? C.line : C.green}`, borderRadius: 12, outline: "none",
                  background: readOnly ? "transparent" : "#fff", color: v != null && v !== "" && v < course.pars[h] ? "#3fa46a" : v != null && v !== "" && v > course.pars[h] ? C.red : C.ink }} />
                {!readOnly && <button style={stepBtn} onClick={() => bump(p.id, 1)} aria-label="más">+</button>}
              </div>
            );
          })}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 14 }}>
          <Btn variant="ghost" disabled={pos === 0} onClick={() => setPos(Math.max(0, pos - 1))}>← Hoyo {pos > 0 ? nroHoyo(course, order[pos - 1]) : ""}</Btn>
          <Btn disabled={pos === 17} onClick={() => setPos(Math.min(17, pos + 1))}>Hoyo {pos < 17 ? nroHoyo(course, order[pos + 1]) : ""} →</Btn>
        </div>
      </Card>
    </div>
  );
}

/* ---- TABLAS DE PLATA EN EL CELULAR ----
   Una tabla de seis columnas no entra en un celular: los números se pegaban
   ("−S/.80.00+S/.0.00") y el resultado quedaba cortado por el borde. En el
   celular cada fila lleva el puesto, el nombre y el número que importa, grande
   a la derecha y sin partirse; las demás cifras van debajo del nombre, en
   letra chica y cada una con su nombre, acomodándose solas en una o dos líneas. */
const COLS_CEL = "22px minmax(0,1fr) auto";
const filaCel = (i) => ({ display: "grid", gridTemplateColumns: COLS_CEL, columnGap: 10, padding: "11px 14px", alignItems: "start",
  borderTop: `1px solid ${C.line}`, background: i % 2 ? C.cream : C.paper });
const cabeceraCel = { display: "grid", gridTemplateColumns: COLS_CEL, columnGap: 10, background: C.greenDeep, color: C.lime, fontWeight: 700, fontSize: 12.5, padding: "10px 14px" };
const colorPlata = (v) => (v >= 0 ? C.green : C.red);
function Cifras({ items, tam = 12 }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 12px", fontSize: tam, color: "#7a8780", marginTop: 3, lineHeight: 1.45 }}>
      {items.filter(Boolean).map(([nombre, valor, color], i) => (
        <span key={i} style={{ whiteSpace: "nowrap" }}>{nombre} <b style={{ color: color || C.ink, fontWeight: 700 }}>{valor}</b></span>
      ))}
    </div>
  );
}
const puestoCel = (destacado) => ({ fontWeight: 800, color: destacado ? C.gold : "#9aa69e", fontFamily: "'Fraunces'", lineHeight: 1.4 });
const montoCel = (v) => ({ textAlign: "right", fontWeight: 800, color: colorPlata(v), fontFamily: "'Fraunces'", fontSize: 17, whiteSpace: "nowrap", lineHeight: 1.3 });

/* ---------------- VISTA DE RESULTADOS ---------------- */
function Results({ results, community, course = null, ronda = null }) {
  const cur = community.currency;
  // El token de ESA fecha (quedó guardado con los resultados), no el que tenga
  // hoy la comunidad: puede haber cambiado, o la fecha haber tenido el suyo.
  const token = typeof results.tokenValue === "number" ? results.tokenValue : community.tokenValue;
  const propias = ronda && ronda.reglasPropias;
  const enCelular = useMedia("(max-width: 680px)");
  const sorted = [...results.rows].sort((a, b) => b.totalMoney - a.totalMoney);
  // En el celular las columnas de la tabla de concursos van más juntas, para
  // dejarle lugar al nombre del concurso.
  const pad = enCelular ? "6px 4px" : "6px 8px", padCab = enCelular ? "4px 4px" : "4px 8px";
  return (
    <div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 18 }}>
        <Chip tone="gold">Salida del evento: hoyo {nroHoyo(course, (results.eventStart || 1) - 1)}</Chip>
        {course && course.recorrido && <Chip tone="gold">⛳ {RECORRIDOS[course.recorrido].corto}</Chip>}
        <Chip tone="neutral">Token = {cur}{(token || 0).toFixed(2)}</Chip>
        <Chip tone="green">{results.rows.length} jugadores</Chip>
      </div>
      {propias && (
        <div data-reglas-ronda style={{ fontSize: 12.5, lineHeight: 1.5, color: "#5c4a12", background: "rgba(212,168,67,.14)", borderRadius: 10, padding: "8px 11px", margin: "-6px 0 18px" }}>
          <b>⚙️ Se jugó con reglas propias:</b> {textoReglas(propias, ronda.courseId, cur)}
        </div>
      )}
      <Card style={{ overflow: "hidden", marginBottom: 20 }}>
        {enCelular ? (
          <>
            <div style={cabeceraCel}><div>#</div><div>Jugador</div><div style={{ textAlign: "right" }}>Resultado</div></div>
            {sorted.map((r, i) => (
              <div key={r.id} style={filaCel(i)}>
                <div style={puestoCel(i === 0)}>{i + 1}</div>
                <div>
                  <div style={{ fontWeight: 600, lineHeight: 1.35 }}>{r.name} {r.guest && <Chip tone="gold">Invitado</Chip>}</div>
                  <Cifras items={[
                    ["hcp", r.adj],
                    ["Equipo", money(r.teamMoney, cur), colorPlata(r.teamMoney)],
                    ["Evento", money(r.groupMoney, cur), colorPlata(r.groupMoney)],
                    ["Tokens", fmtTokSigned(r.totalTok)],
                  ]} />
                </div>
                <div style={montoCel(r.totalMoney)}>{money(r.totalMoney, cur)}</div>
              </div>
            ))}
          </>
        ) : (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "26px 1.4fr .8fr .9fr .9fr 1fr", background: C.greenDeep, color: C.lime, fontWeight: 700, fontSize: 12.5, padding: "10px 14px" }}>
              <div>#</div><div>Jugador</div><div style={{ textAlign: "right" }}>Equipo</div><div style={{ textAlign: "right" }}>Evento</div><div style={{ textAlign: "right" }}>Tokens</div><div style={{ textAlign: "right" }}>Resultado</div>
            </div>
            {sorted.map((r, i) => (
              <div key={r.id} style={{ display: "grid", gridTemplateColumns: "26px 1.4fr .8fr .9fr .9fr 1fr", padding: "11px 14px", alignItems: "center",
                borderTop: `1px solid ${C.line}`, background: i % 2 ? C.cream : C.paper }}>
                <div style={{ fontWeight: 800, color: i === 0 ? C.gold : "#9aa69e", fontFamily: "'Fraunces'" }}>{i + 1}</div>
                <div style={{ fontWeight: 600 }}>{r.name} {r.guest && <Chip tone="gold">Invitado</Chip>} <span style={{ color: "#9aa69e", fontSize: 12 }}>· hcp {r.adj}</span></div>
                <div style={{ textAlign: "right", color: r.teamMoney >= 0 ? C.green : C.red, fontSize: 13 }}>{money(r.teamMoney, cur)}</div>
                <div style={{ textAlign: "right", color: r.groupMoney >= 0 ? C.green : C.red, fontSize: 13 }}>{money(r.groupMoney, cur)}</div>
                <div style={{ textAlign: "right", fontWeight: 600, fontSize: 13 }}>{fmtTokSigned(r.totalTok)}</div>
                <div style={{ textAlign: "right", fontWeight: 800, color: r.totalMoney >= 0 ? C.green : C.red, fontFamily: "'Fraunces'", fontSize: 16 }}>{money(r.totalMoney, cur)}</div>
              </div>
            ))}
          </>
        )}
      </Card>

      <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 18, color: C.green, margin: enCelular ? "8px 0 2px" : "8px 0 12px" }}>Detalle por concurso</div>
      {enCelular && <div style={{ fontSize: 12, color: "#7a8780", marginBottom: 10 }}>En caminos (tokens) · F: Front · B: Back · M: Match</div>}
      {/* minmax(0,1fr): cada tarjeta mide lo que mide la pantalla, aunque la
          tabla de adentro sea más ancha (en ese caso se desliza ella sola). */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 12 }}>
        {sorted.map((r) => (
          <Card key={r.id} style={{ padding: enCelular ? "14px 12px" : 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, marginBottom: 10 }}>
              <div style={{ fontWeight: 700, fontSize: 16, minWidth: 0 }}>{r.name}</div>
              <div style={{ fontWeight: 800, color: r.totalMoney >= 0 ? C.green : C.red, fontFamily: "'Fraunces'", fontSize: 18, whiteSpace: "nowrap" }}>{money(r.totalMoney, cur)}</div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
                <thead><tr style={{ color: "#7a8780", textAlign: "right" }}>
                  <th style={{ textAlign: "left", padding: padCab }}>Concurso</th>
                  {(enCelular ? ["F", "B", "M", "Bye", "Total"] : ["Front", "Back", "Match", "Bye", "Total"]).map((t) => (
                    <th key={t} style={{ padding: padCab }}>{t}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {r.contests.map((c, i) => {
                    // Las marcas (Carry Over, anulado…): en la computadora van
                    // como etiquetas al lado del nombre; en el celular, como texto
                    // chico debajo, que se acomoda solo en la columna angosta.
                    const marcas = [
                      c.meta.carryOver && ["gold", "Carry Over"],
                      c.meta.secondVoid && ["neutral", "2da vuelta anulada"],
                      c.meta.matchVoid && ["neutral", "Match anulado"],
                      c.medal && ["green", `Neto ${c.meta.netTotal}`],
                      c.meta.medalVoid && ["neutral", "Medal anulado"],
                      c.nota && ["neutral", c.nota],
                    ].filter(Boolean);
                    const colorMarca = { gold: "#9a7a1c", green: C.green, neutral: "#7a8780" };
                    return (
                      <tr key={i} style={{ borderTop: `1px solid ${C.line}`, textAlign: "right" }}>
                        <td style={{ textAlign: "left", padding: pad, fontWeight: 600 }}>
                          {c.name}{c.pairWith ? ` (con ${c.pairWith.join(", ")})` : ""}
                          {enCelular ? (
                            marcas.length > 0 && (
                              <div style={{ fontSize: 11.5, fontWeight: 700, lineHeight: 1.35, marginTop: 2 }}>
                                {marcas.map(([tono, texto], j) => <React.Fragment key={j}>{j > 0 && <span style={{ color: "#9aa69e" }}> · </span>}<span style={{ color: colorMarca[tono] }}>{texto}</span></React.Fragment>)}
                              </div>
                            )
                          ) : marcas.map(([tono, texto], j) => <span key={j} style={{ marginLeft: 6 }}><Chip tone={tono}>{texto}</Chip></span>)}
                        </td>
                        {["front","back","match","bye"].map((k)=> (
                          <td key={k} style={{ padding: pad, color: c[k] > 0 ? C.green : c[k] < 0 ? C.red : "#9aa69e" }}>{c[k] === 0 ? "·" : fmtTokSigned(c[k])}</td>
                        ))}
                        <td style={{ padding: pad, fontWeight: 700 }}>{fmtTokSigned(c.total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        ))}
      </div>

      <PointsBreakdown breakdown={results.breakdown} course={course} ronda={ronda} community={community} />
    </div>
  );
}

/* ---------------- CÓMO SE GANÓ (PUNTOS) ---------------- */
/* Auditoría de una fecha consolidada: es para el administrador, así que muestra
   lo que hace falta para CONTROLAR, no para lucir. Primero si la plata cuadra,
   después lo que conviene mirar, y al final la tarjeta de cada grupo tal como
   quedó guardada, con los strokes de cada uno. */
function AuditoriaFecha({ round, event, community, course, rondasPrevias }) {
  const [abierto, setAbierto] = useState(false);
  const a = useMemo(() => auditarFecha(round, course, rondasPrevias), [round, course, rondasPrevias]);
  const cur = community.currency || "S/.";
  const grupos = [...new Set(a.tarjetas.map((t) => t.grupo))];
  const TONOS = { error: ["#b4452f", "rgba(180,69,47,.08)", "⚠️"], revisar: [C.gold, "rgba(212,168,67,.14)", "👀"], info: ["#5c6b63", C.cream, "ℹ️"] };
  const problemas = a.avisos.filter((x) => x.tono !== "info").length;

  const celda = { textAlign: "center", padding: "4px 0", fontSize: 12 };
  const cabecera = { ...celda, fontWeight: 700, color: "#7a8780", fontSize: 11 };

  return (
    <Card style={{ padding: 16, marginBottom: 14, border: `1.5px solid ${a.cuadre.ok && !problemas ? C.line : C.gold}` }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 15, color: C.green }}>🔍 Auditoría de la fecha</div>
          <div style={{ fontSize: 12.5, color: "#7a8780", marginTop: 2 }}>
            {a.cuadre.ok ? "La plata cuadra en 0." : `⚠️ La plata NO cuadra: ${money(a.cuadre.money, cur)}.`}
            {problemas > 0 && ` · ${problemas} cosa${problemas === 1 ? "" : "s"} para revisar.`}
            {problemas === 0 && a.cuadre.ok && " Sin nada raro."}
          </div>
        </div>
        <Btn variant="ghost" onClick={() => setAbierto(!abierto)}>{abierto ? "Ocultar ▲" : "Ver el detalle ▼"}</Btn>
      </div>

      {abierto && (
        <div style={{ marginTop: 14 }}>
          {/* con qué reglas se calculó y quién la cerró */}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
            <Chip tone="green">Hándicap al {a.pct}%</Chip>
            <Chip tone="neutral">Base de la fecha: {a.base}</Chip>
            <Chip tone="neutral">Salida hoyo {nroHoyo(course, (a.eventStart || 1) - 1)}</Chip>
            {course && course.recorrido && <Chip tone="gold">{RECORRIDOS[course.recorrido].corto}</Chip>}
            {a.multi && <Chip tone="neutral">Más de 1 stroke por hoyo</Chip>}
            {a.regla8.length > 0 && <Chip tone="gold">Regla 8 en {a.regla8.join(", ")}</Chip>}
            <Chip tone="neutral">Token {cur}{(round.results.tokenValue || 0).toFixed(2)}</Chip>
            {round.reglasPropias && <Chip tone="gold">Reglas propias del evento</Chip>}
            {round.reglasPropias && fichasDeReglas(round.reglasPropias, round.courseId, cur).filter((x) => ["bet", "medal"].includes(x.k)).map((x) => <Chip key={x.k} tone="neutral">{x.txt}</Chip>)}
            {event && event.correcciones > 0 && <Chip tone="gold">Corregida {event.correcciones} {event.correcciones === 1 ? "vez" : "veces"}</Chip>}
          </div>

          {a.avisos.length > 0 && (
            <div style={{ display: "grid", gap: 6, marginBottom: 14 }}>
              {a.avisos.map((v, i) => {
                const [color, fondo, icono] = TONOS[v.tono] || TONOS.info;
                return (
                  <div key={i} style={{ background: fondo, color, borderRadius: 10, padding: "8px 11px", fontSize: 12.5, fontWeight: v.tono === "info" ? 500 : 700, lineHeight: 1.45 }}>
                    {icono} {v.txt}
                  </div>
                );
              })}
            </div>
          )}

          {grupos.map((gid) => {
            const dentro = a.tarjetas.filter((t) => t.grupo === gid);
            return (
              <div key={gid} style={{ marginBottom: 16 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, color: C.green, marginBottom: 6 }}>Grupo {gid}</div>
                <div style={{ overflowX: "auto", border: `1px solid ${C.line}`, borderRadius: 12 }}>
                  <div style={{ minWidth: 640, display: "grid", gridTemplateColumns: `130px repeat(9, 26px) 34px repeat(9, 26px) 34px 40px` }}>
                    <div style={{ ...cabecera, textAlign: "left", paddingLeft: 9 }}>Hoyo</div>
                    {/* Jugando una vuelta dos veces, los hoyos son los reales y las
                        mitades se llaman por pasada (la 2ª en dorado). */}
                    {Array.from({ length: 9 }, (_, i) => <div key={i} title={nombreHoyo(course, i)} style={{ ...cabecera, color: esSegundaPasada(course, i) ? C.gold : cabecera.color }}>{nroHoyo(course, i)}</div>)}
                    <div style={{ ...cabecera, color: C.green }}>{course && course.hoyoReal ? (esSegundaPasada(course, 0) ? "2ª" : "1ª") : "Out"}</div>
                    {Array.from({ length: 9 }, (_, i) => <div key={i + 9} title={nombreHoyo(course, i + 9)} style={{ ...cabecera, color: esSegundaPasada(course, i + 9) ? C.gold : cabecera.color }}>{nroHoyo(course, i + 9)}</div>)}
                    <div style={{ ...cabecera, color: C.green }}>{course && course.hoyoReal ? (esSegundaPasada(course, 9) ? "2ª" : "1ª") : "In"}</div>
                    <div style={{ ...cabecera, color: C.green }}>Tot</div>

                    <div style={{ ...cabecera, textAlign: "left", paddingLeft: 9, background: C.cream }}>Par</div>
                    {a.pars.slice(0, 9).map((p, i) => <div key={i} style={{ ...celda, background: C.cream, color: "#7a8780" }}>{p}</div>)}
                    <div style={{ ...celda, background: C.cream, color: "#7a8780", fontWeight: 700 }}>{a.pars.slice(0, 9).reduce((s, p) => s + p, 0)}</div>
                    {a.pars.slice(9).map((p, i) => <div key={i + 9} style={{ ...celda, background: C.cream, color: "#7a8780" }}>{p}</div>)}
                    <div style={{ ...celda, background: C.cream, color: "#7a8780", fontWeight: 700 }}>{a.pars.slice(9).reduce((s, p) => s + p, 0)}</div>
                    <div style={{ ...celda, background: C.cream, color: "#7a8780", fontWeight: 700 }}>{a.pars.reduce((s, p) => s + p, 0)}</div>

                    {dentro.map((t) => (
                      <React.Fragment key={t.id}>
                        {/* golpes: el punto marca los strokes que recibe en ese hoyo */}
                        <div style={{ padding: "6px 9px", borderTop: `1px solid ${C.line}` }}>
                          <div style={{ fontWeight: 700, fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {t.name} {t.guest && <span style={{ color: C.gold, fontSize: 10 }}>inv.</span>}
                          </div>
                          <div style={{ fontSize: 10.5, color: "#7a8780" }}>
                            hcp {t.hcp} · aj. {t.adj} · {t.ph} str · <b style={{ color: t.money >= 0 ? C.green : C.red }}>{money(t.money, cur)}</b>
                          </div>
                        </div>
                        {t.gross.map((g, h) => (
                          <React.Fragment key={h}>
                            <div style={{ ...celda, borderTop: `1px solid ${C.line}`, fontWeight: 700, position: "relative",
                              color: g == null ? C.red : g < a.pars[h] ? "#3fa46a" : g > a.pars[h] ? C.red : C.ink }}>
                              {g == null ? "·" : g}
                              {t.strokes[h] > 0 && <span style={{ color: C.gold, fontSize: 9 }}>{"•".repeat(Math.min(t.strokes[h], 2))}</span>}
                            </div>
                            {h === 8 && <div style={{ ...celda, borderTop: `1px solid ${C.line}`, fontWeight: 800, background: C.cream }}>{t.grossOut}</div>}
                            {h === 17 && <>
                              <div style={{ ...celda, borderTop: `1px solid ${C.line}`, fontWeight: 800, background: C.cream }}>{t.grossIn}</div>
                              <div style={{ ...celda, borderTop: `1px solid ${C.line}`, fontWeight: 800, background: C.cream, fontFamily: "'Fraunces'" }}>{t.grossTotal}</div>
                            </>}
                          </React.Fragment>
                        ))}
                        {/* netos: los mismos golpes menos los strokes */}
                        <div style={{ padding: "2px 9px 7px", fontSize: 10.5, color: "#7a8780" }}>neto de la fecha</div>
                        {t.net.map((n, h) => (
                          <React.Fragment key={"n" + h}>
                            <div style={{ ...celda, fontSize: 10.5, color: "#9aa69e", paddingBottom: 7 }}>{n == null ? "·" : n}</div>
                            {h === 8 && <div style={{ ...celda, fontSize: 10.5, color: C.green, fontWeight: 700, background: C.cream, paddingBottom: 7 }}>{t.netOut}</div>}
                            {h === 17 && <>
                              <div style={{ ...celda, fontSize: 10.5, color: C.green, fontWeight: 700, background: C.cream, paddingBottom: 7 }}>{t.netIn}</div>
                              <div style={{ ...celda, fontSize: 11, color: C.green, fontWeight: 800, background: C.cream, paddingBottom: 7 }}>{t.netTotal}</div>
                            </>}
                          </React.Fragment>
                        ))}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
          <div style={{ fontSize: 11.5, color: "#7a8780", lineHeight: 1.5 }}>
            Los golpes son los que quedaron guardados. El punto dorado marca los strokes que recibe ese jugador en el hoyo,
            y la línea gris de abajo es el neto con el que se jugaron los concursos de toda la fecha (base {a.base}).
            Los concursos internos de cada grupo usan la base del grupo, así que ahí los netos pueden ser otros.
          </div>
        </div>
      )}
    </Card>
  );
}

const PuntoStroke = () => <span style={{ display: "inline-block", width: 5, height: 5, borderRadius: 5, background: C.gold }} />;
/* Un concurso hoyo a hoyo: el score de cada uno y, pintado de verde, quién anotó. En el
   celular el Front va arriba y el Back abajo, así entra entero sin correrlo de lado. */
function HoyoAHoyo({ b, filas, scores, course, regla8, enCelular }) {
  const vueltas = [["Front", "frontPts", 0], ["Back", "backPts", 9]];
  const pars = (course && course.pars) || [];
  const deVarios = b.contestants.some((c) => (c.members || []).length > 0);
  const hayStrokes = !!scores && Object.values(scores).some((l) => l.some((x) => x.neto != null && x.gross > x.neto));
  const gris = { color: "#7a8780", fontWeight: 700, fontSize: 11, textAlign: "center", padding: "4px 0" };
  const nombre = { fontWeight: 600, fontSize: 12, lineHeight: 1.2, padding: "4px 6px 4px 0", alignSelf: "center", overflowWrap: "anywhere" };
  const tabla = (lasVueltas) => (
    <div key={lasVueltas[0][0]} style={{ display: "grid", gap: 1, marginBottom: 12,
      gridTemplateColumns: `${enCelular ? "minmax(0,94px)" : "minmax(0,170px)"} ${lasVueltas.map(() => `repeat(9, minmax(0,1fr)) ${enCelular ? 30 : 44}px`).join(" ")}` }}>
      <div style={{ ...gris, textAlign: "left" }}>Hoyo</div>
      {lasVueltas.map(([vuelta, , desde]) => (
        <React.Fragment key={vuelta}>
          {Array.from({ length: 9 }, (_, i) => desde + i).map((h) => (
            <div key={h} title={nombreHoyo(course, h)} style={{ ...gris, color: esSegundaPasada(course, h) ? C.gold : gris.color }}>{nroHoyo(course, h)}</div>
          ))}
          <div style={{ ...gris, color: C.green }}>{vuelta}</div>
        </React.Fragment>
      ))}
      {pars.length === 18 && <>
        <div style={{ ...gris, textAlign: "left", fontWeight: 500 }}>Par</div>
        {lasVueltas.map(([vuelta, , desde]) => (
          <React.Fragment key={vuelta}>
            {pars.slice(desde, desde + 9).map((par, i) => <div key={i} style={{ ...gris, fontWeight: 500 }}>{par}</div>)}
            <div />
          </React.Fragment>
        ))}
      </>}
      {filas.map((c) => (
        <React.Fragment key={c.key}>
          <div style={nombre}>{c.label}</div>
          {lasVueltas.map(([vuelta, puntos, desde]) => (
            <React.Fragment key={vuelta}>
              {c.points.slice(desde, desde + 9).map((anota, i) => {
                const h = desde + i, x = scores && scores[c.key] ? scores[c.key][h] : null;
                const strokes = x && x.neto != null ? x.gross - x.neto : 0;
                return (
                  <div key={h} data-casilla={`${c.key}·${h + 1}`} data-anota={anota ? "si" : "no"} data-strokes={strokes}
                    title={`Hoyo ${nombreHoyo(course, h)}${x ? ` · ${x.gross}${strokes ? ` con ${strokes} stroke${strokes > 1 ? "s" : ""}: neto ${x.neto}` : ""}` : ""}${anota ? " · anota" : ""}`}
                    style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", alignSelf: "center", height: 29, paddingTop: 2, boxSizing: "border-box", borderRadius: 5, fontSize: 13,
                      background: anota ? "#2d6a4f" : "rgba(15,61,46,.035)", color: anota ? "#fff" : "#5c6b63", fontWeight: anota ? 800 : 500 }}>
                    {x ? (x.gross ?? "·") : anota ? "●" : "·"}
                    {strokes > 0 && <span style={{ position: "absolute", top: 2, right: 2, display: "flex", gap: 1 }}>{Array.from({ length: strokes }, (_, k) => <PuntoStroke key={k} />)}</span>}
                  </div>
                );
              })}
              <div style={{ ...gris, color: C.green, fontWeight: 800, fontSize: 13, alignSelf: "center" }}>{c[puntos]}</div>
            </React.Fragment>
          ))}
        </React.Fragment>
      ))}
    </div>
  );
  return (
    <div data-hoyo-a-hoyo={b.name} style={{ marginTop: 10, borderTop: `1px solid ${C.line}`, paddingTop: 10 }}>
      {enCelular ? vueltas.map((v) => tabla([v])) : tabla(vueltas)}
      <div style={{ fontSize: 11.5, color: "#7a8780", lineHeight: 1.5 }}>
        <b style={{ color: "#2d6a4f" }}>En verde, quien anota el hoyo</b>: el mejor neto; si empatan, anotan todos.
        {deVarios && scores && ` Se ve el score que contó, el del mejor neto ${b.scope === "evento" ? "del grupo" : "de la pareja"}.`}
        {hayStrokes && <> El punto dorado <PuntoStroke /> es un stroke que recibe en ese hoyo.</>}
        {hayStrokes && regla8.length > 0 && ` Regla 8: en ${regla8.length === 1 ? "el hoyo" : "los hoyos"} ${enLista(regla8)} el stroke solo sirve para llegar al par.`}
      </div>
    </div>
  );
}

function PointsBreakdown({ breakdown, course = null, ronda = null, community = null }) {
  const [open, setOpen] = useState({});
  const enCelular = useMedia("(max-width: 680px)");
  const lado = enCelular ? 5 : 8;   // con 8, en un celular angosto no entraba el Bye
  const scores = useMemo(() => scoresPorConcurso(ronda, course, community), [ronda, course, community]);
  if (!breakdown || !breakdown.length) return null;
  const events = breakdown.filter((b) => b.scope === "evento");
  const teamC = breakdown.filter((b) => b.scope === "equipo");
  const segLabel = (b, seg) => {
    // marca cuál es la 1ra/2da vuelta según el hoyo de salida
    if (seg === "front") return b.start === 10 ? "Front (2da)" : "Front (1ra)";
    if (seg === "back") return b.start === 10 ? "Back (1ra)" : "Back (2da)";
    return seg;
  };
  // Los par 3 donde el stroke solo llega al par (Regla 8), si ese día se jugó con ella.
  const rg = (ronda && ronda.results && ronda.results.rules) || {};
  const regla8 = !rg.regla8 || !course ? [] : [...new Set([...casillasRegla8(rg.regla8Holes, course)].filter((h) => (course.pars || [])[h] === 3).map((h) => nroHoyo(course, h)))];
  const Section = ({ title, items }) => (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: "#7a8780", textTransform: "uppercase", letterSpacing: .5, margin: "4px 0 8px" }}>{title}</div>
      {/* minmax(0,1fr): la tarjeta mide lo que mide la pantalla, tenga lo que tenga adentro.
          Sin eso se ensanchaba y lo de la derecha quedaba cortado, sin poder correrlo. */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 10 }}>
        {items.map((b, idx) => {
          const id = title + idx;
          const isOpen = open[id];
          const sorted = [...b.contestants].sort((x, y) => y.matchPts - x.matchPts);
          const winners = new Set(b.meta.winners?.match || []);
          return (
            <Card key={id} style={{ padding: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{b.name} <span style={{ display: enCelular ? "block" : "inline", color: "#9aa69e", fontSize: 12.5, fontWeight: 500 }}>{enCelular ? "" : "· "}salida hoyo {nroHoyo(course, (b.start || 1) - 1)}</span></div>
                <button onClick={() => setOpen({ ...open, [id]: !isOpen })} style={{ border: "none", background: "transparent", color: C.green, fontWeight: 700, cursor: "pointer", fontSize: 13, whiteSpace: "nowrap" }}>{isOpen ? "Ocultar hoyos ▲" : "Ver hoyo a hoyo ▼"}</button>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
                  <thead><tr style={{ color: "#7a8780", textAlign: "right", fontSize: enCelular ? 12 : 13 }}>
                    <th style={{ textAlign: "left", padding: `4px ${lado}px` }}>Participante</th>
                    <th style={{ padding: `4px ${lado}px` }}>{segLabel(b, "front")}</th>
                    <th style={{ padding: `4px ${lado}px` }}>{segLabel(b, "back")}</th>
                    <th style={{ padding: `4px ${lado}px` }}>Match</th>
                    <th style={{ padding: `4px ${lado}px` }}>Bye</th>
                  </tr></thead>
                  <tbody>
                    {sorted.map((c) => (
                      <tr key={c.key} style={{ borderTop: `1px solid ${C.line}`, textAlign: "right", background: winners.has(c.key) ? "rgba(212,168,67,.12)" : "transparent" }}>
                        <td style={{ textAlign: "left", padding: `6px ${lado}px`, fontWeight: 600 }}>
                          {c.label} {winners.has(c.key) && <span style={{ color: C.gold }}>★</span>}
                          {c.nota && <div style={{ fontSize: 11.5, fontWeight: 500, color: "#7a8780" }}>{c.nota}</div>}
                        </td>
                        <td style={{ padding: `6px ${lado}px` }}>{c.frontPts}</td>
                        <td style={{ padding: `6px ${lado}px` }}>{c.backPts}</td>
                        <td style={{ padding: `6px ${lado}px`, fontWeight: 700 }}>{c.matchPts}</td>
                        <td style={{ padding: `6px ${lado}px` }}>{b.meta.byeActive ? c.byePts : "·"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                {b.meta.conTres && <Chip tone="neutral">Cada grupo con 3 scores</Chip>}
                {b.meta.carryOver && <Chip tone="gold">Carry Over</Chip>}
                {b.meta.secondVoid && <Chip tone="neutral">2da vuelta anulada</Chip>}
                {b.meta.matchVoid && <Chip tone="neutral">Match anulado</Chip>}
                {b.meta.byeActive && <Chip tone="green">Bye en hoyos {b.meta.byeHoles.map((h) => nombreHoyo(course, h - 1)).join(", ")}</Chip>}
              </div>
              {isOpen && <HoyoAHoyo b={b} filas={sorted} scores={scores[breakdown.indexOf(b)]} course={course} regla8={regla8} enCelular={enCelular} />}
            </Card>
          );
        })}
      </div>
    </div>
  );
  return (
    <div style={{ marginTop: 26 }}>
      <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 18, color: C.green, marginBottom: 12 }}>Cómo se ganó · puntos por concurso</div>
      {events.length > 0 && <Section title="Concursos del evento" items={events} />}
      {teamC.length > 0 && <Section title="Concursos por equipo" items={teamC} />}
    </div>
  );
}
/* ---------------- REGLAS DE UN EVENTO O DE UNA RONDA ---------------- */
const enlaceStyle = { border: "none", background: "transparent", color: C.green, fontWeight: 700, cursor: "pointer", padding: 0, fontSize: 12.5, fontFamily: "'Spline Sans',sans-serif", textAlign: "left" };

/* Los campos de las reglas que puede tener propias un evento. Es el mismo
   formulario al crear el evento, al cambiarlas después y en «Personalizar
   reglas» de una ronda rápida. `base` son las reglas de la comunidad: se ven en
   gris si se deja un campo en blanco, que es lo que vale en ese caso.
   La Regla 8 se marca hoyo por hoyo en la cancha del día. */
function CamposReglas({ f, setF, base, cancha, moneda = "S/." }) {
  const b = formDeReglas(base);
  const deComunidad = base.id !== "libre";
  const campo = (k, label) => (
    <Field label={label}>
      <input data-regla={k} style={inputStyle} type="text" inputMode="decimal" autoComplete="off" value={f[k] ?? ""} placeholder={String(b[k])}
        onFocus={marcarAlTocar} onChange={(e) => setF({ ...f, [k]: soloNumero(e.target.value) })} />
    </Field>
  );
  const casilla = (k, titulo, texto) => (
    <label style={{ display: "flex", alignItems: "flex-start", gap: 10, cursor: "pointer", marginBottom: 10 }}>
      <input data-regla={k} type="checkbox" checked={!!f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} style={{ width: 18, height: 18, marginTop: 1, flex: "none" }} />
      <span style={{ fontSize: 13, lineHeight: 1.45 }}><b>{titulo}</b>: {texto}</span>
    </label>
  );
  const titulo = { fontSize: 12.5, fontWeight: 700, color: C.green, letterSpacing: .4, textTransform: "uppercase", marginBottom: 8 };
  const marcados = cancha ? (f.regla8Map || {})[cancha.id] || [] : [];
  const alternar = (h) => setF({ ...f, regla8Map: { ...f.regla8Map, [cancha.id]: marcados.includes(h) ? marcados.filter((x) => x !== h) : [...marcados, h].sort((x, y) => x - y) } });
  const cambios = deComunidad && cancha ? fichasDeReglas(reglasDeForm(f, base, cancha.id), cancha.id, moneda, base).filter((x) => x.cambia) : [];
  return (
    <div data-campos-reglas style={{ padding: 12, background: C.cream, border: `1px solid ${C.line}`, borderRadius: 12, marginBottom: 12 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, alignItems: "end" }}>
        {campo("rulePct", "% Hándicap a jugar")}
        {campo("tokenValue", `Valor del token (${moneda})`)}
      </div>
      <div style={titulo}>Caminos por apuesta</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 10 }}>
        {campo("front", "Front")}{campo("back", "Back")}{campo("match", "Match")}{campo("bye", "Bye")}
      </div>
      <div style={titulo}>Medal (opcional)</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, alignItems: "end" }}>
        {campo("medalTokens", "Caminos (0 = sin Medal)")}
        {campo("medalPct", "% hándicap del Medal")}
      </div>
      {casilla("multiStroke", "Más de 1 stroke por hoyo", "con diferencias de más de 18 se dan 2 strokes en los hoyos de menor índice.")}
      {casilla("regla8", "Regla 8", "en los hoyos marcados (par 3), el stroke solo sirve para llegar al par.")}
      {f.regla8 && cancha && (
        <div style={{ margin: "0 0 10px 28px" }}>
          <div style={{ fontSize: 12.5, color: "#7a8780", marginBottom: 6 }}>Hoyos donde aplica en <b>{cancha.name}</b> (los par 3 van sombreados):</div>
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
            {cancha.pars.map((par, i) => {
              const h = i + 1, si = marcados.includes(h);
              return (
                <button key={h} type="button" data-hoyo-regla8={h} aria-pressed={si} title={`Hoyo ${h} · Par ${par}`} onClick={() => alternar(h)} style={{
                  border: "none", cursor: "pointer", width: 34, height: 34, borderRadius: 9, fontSize: 12.5, fontWeight: 700, fontFamily: "'Spline Sans',sans-serif",
                  background: si ? C.gold : par === 3 ? "rgba(212,168,67,.28)" : C.creamDk, color: si ? "#2c2003" : "#7a8780" }}>{h}</button>
              );
            })}
          </div>
          {marcados.length === 0 && <div style={{ fontSize: 12.5, color: C.red, fontWeight: 600, marginTop: 6 }}>Marca al menos un hoyo: sin hoyos marcados, la Regla 8 no aplica.</div>}
        </div>
      )}
      {deComunidad && (
        <div data-cambios-reglas style={{ fontSize: 12.5, lineHeight: 1.5, color: "#5c6b63", borderTop: `1px solid ${C.line}`, paddingTop: 9 }}>
          {cambios.length === 0
            ? <>Por ahora es igual a las reglas de {base.name}: cambia lo que quieras. Un campo en blanco vale lo de la comunidad.</>
            : <><b style={{ color: "#8a6a12" }}>Cambia:</b> {cambios.map((x) => x.txt).join("; ")}. En {base.name}: {cambios.map((x) => x.antes).join("; ")}.</>}
        </div>
      )}
    </div>
  );
}

/* Con qué reglas se juega un evento de la comunidad. Las ve todo el mundo si son
   distintas; quien lo organiza (o un administrador) las puede cambiar, o volver a
   las de la comunidad, mientras no esté cerrado. Es un componente aparte —y no
   parte del encabezado del evento, que se vuelve a armar con cada golpe— para que
   no se pierda lo que se está escribiendo. */
function ReglasDelEvento({ event, comunidad, cancha, players, puedeCambiar, hayScores, compacta = false, onGuardar }) {
  const [f, setF] = useState(null);       // lo que se está editando; null = cerrado
  const propias = event.reglasPropias || null;
  const cur = comunidad.currency || "S/.";
  const esta = event.quick ? "esta ronda" : "este evento";
  if (compacta) {
    return !propias ? null : (
      <div data-reglas-evento="compacta" style={{ fontSize: 12.5, lineHeight: 1.5, color: "#5c4a12", background: "rgba(212,168,67,.14)", borderRadius: 10, padding: "8px 11px", marginBottom: 12 }}>
        <b>⚙️ Reglas solo de {esta}:</b> {textoReglas(propias, event.courseId, cur)}
      </div>
    );
  }
  if (!propias && !puedeCambiar) return null;

  const guardar = () => {
    const nuevas = reglasDeForm(f, comunidad, event.courseId);
    onGuardar(mismasReglas(nuevas, comunidad, event.courseId) ? null : nuevas);
    setF(null);
  };
  const volver = () => {
    if (!window.confirm(`¿Volver a las reglas de ${comunidad.name}?\n\n${textoReglas(comunidad, event.courseId, cur)}${hayScores ? "\n\nLos golpes anotados no se borran, pero los strokes y los resultados se calculan con ellas." : ""}`)) return;
    onGuardar(null);
  };
  if (f) {
    return (
      <Card data-reglas-evento="editar" style={{ padding: 16, marginBottom: 14, border: `1.5px solid ${C.gold}` }}>
        <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 18, color: C.green }}>Reglas solo para {esta}</div>
        <div style={{ fontSize: 13, color: "#7a8780", margin: "3px 0 12px", lineHeight: 1.5 }}>Las de {comunidad.name} no cambian.</div>
        <CamposReglas f={f} setF={setF} base={comunidad} cancha={cancha} moneda={cur} />
        {hayScores && <div style={{ fontSize: 12.5, color: C.red, fontWeight: 600, marginBottom: 12, lineHeight: 1.5 }}>Ya hay golpes anotados. No se borran, pero los strokes y los resultados se calculan de nuevo con estas reglas.</div>}
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <Btn variant="ghost" onClick={() => setF(null)}>Cancelar</Btn>
          <Btn variant="gold" onClick={guardar}>Guardar reglas</Btn>
        </div>
      </Card>
    );
  }
  if (!propias) {
    return (
      <Card data-reglas-evento="comunidad" style={{ padding: "11px 14px", marginBottom: 14 }}>
        <div style={{ fontSize: 12.5, color: "#5c6b63", lineHeight: 1.5 }}>Se juega con las reglas de <b style={{ color: C.green }}>{comunidad.name}</b>: {textoReglas(comunidad, event.courseId, cur)}.</div>
        <button type="button" onClick={() => setF(formDeReglas(comunidad))} style={{ ...enlaceStyle, padding: "6px 0 2px" }}>Usar otras reglas solo en {esta}</button>
      </Card>
    );
  }
  const fichas = fichasDeReglas(conReglasDelEvento(comunidad, event), event.courseId, cur, comunidad);
  const cambia = fichas.some((x) => x.cambia);
  const autor = event.reglasPor ? resolveName(event.reglasPor, players) : "";
  return (
    <Card data-reglas-evento="propias" style={{ padding: 14, marginBottom: 14, border: `1.5px solid ${C.gold}` }}>
      <div style={{ fontWeight: 700, fontSize: 14.5, color: C.green, marginBottom: 8 }}>⚙️ {event.quick ? "Esta ronda" : "Este evento"} tiene sus propias reglas</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {fichas.map((x) => <Chip key={x.k} tone={x.cambia ? "gold" : "neutral"}>{x.txt}</Chip>)}
      </div>
      <div style={{ fontSize: 12.5, color: "#7a8780", marginTop: 8, lineHeight: 1.5 }}>
        {cambia
          ? <>En dorado, lo que cambia. En {comunidad.name}: {fichas.filter((x) => x.cambia).map((x) => x.antes).join("; ")}.</>
          : <>Hoy son iguales a las de {comunidad.name}.</>}
        {autor && ` Las puso ${autor}.`}
      </div>
      {puedeCambiar && (
        <div style={{ display: "flex", gap: "4px 18px", flexWrap: "wrap", marginTop: 4 }}>
          <button type="button" onClick={() => setF(formDeReglas(conReglasDelEvento(comunidad, event)))} style={{ ...enlaceStyle, padding: "6px 0 2px" }}>✏️ Cambiar</button>
          <button type="button" onClick={volver} style={{ ...enlaceStyle, padding: "6px 0 2px", color: "#7a8780" }}>↩︎ Volver a las de {comunidad.name}</button>
        </div>
      )}
    </Card>
  );
}

/* ---------------- CAMBIAR A UN JUGADOR CON LA FECHA EN JUEGO ----------------
   Tres casos: entra otro en su lugar, no llegó y nadie lo reemplaza, o pasa a otro
   grupo (el suyo se quedó con uno o dos). En ninguno se toca lo que ya anotaron los
   demás, y el panel dice cómo queda todo antes de confirmar. */
const NADIE = "nadie", AL_GRUPO = "grupo:";
/* Un grupo que quedó con uno o dos se arregla de dos maneras, según el sitio que
   haya: pasando a los que quedan a otros grupos (hasta 5 en cada uno) o trayendo a
   alguien de un grupo de 4 o de 5. */
const arreglosDe = (g, quedan, grupos) => {
  const otros = grupos.filter((x) => x.id !== g.id);
  return { caben: otros.reduce((s, x) => s + 5 - x.playerIds.length, 0) >= quedan, dan: otros.filter((x) => x.playerIds.length > 3) };
};
function CambiarJugador({ g, grupos, libre, rapida, miembros, players, meId, inicial, puedeMover, quienAnotaria, onCancelar, onConfirmar }) {
  const [sale, setSale] = useState(inicial.sale || "");
  const [entra, setEntra] = useState(inicial.entra || "");
  const [invitado, setInvitado] = useState(null);  // en una ronda libre también puede entrar alguien sin cuenta
  const caja = useRef(null);
  // Si se abrió desde otro lado («¿No llegó? Sacarlo»), que quede a la vista.
  useEffect(() => { if ((inicial.sale || inicial.entra) && caja.current) caja.current.scrollIntoView({ block: "center" }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const corto = nombresCortos(g.playerIds, players);
  const destinos = puedeMover ? grupos.filter((x) => x.id !== g.id && x.playerIds.length < 5) : [];
  const destino = destinos.find((x) => AL_GRUPO + x.id === entra) || null;
  const nadie = entra === NADIE;
  const puedeFaltar = grupos.length > 1 || g.playerIds.length > 1;   // el único jugador de la única tarjeta no se saca: se elimina la ronda
  const hoyos = sale ? (g.scores[sale] || []).filter((v) => v !== "" && v != null).length : 0;
  const seFue = hoyos > 0 ? "se retira" : "no llegó";
  const deHoyos = `${hoyos} hoyo${hoyos === 1 ? "" : "s"} anotado${hoyos === 1 ? "" : "s"}`;
  const quedan = g.playerIds.filter((id) => id !== sale);
  // Cómo queda el grupo si nadie entra en su lugar, y qué hay que hacer después.
  const comoQueda = () => {
    const n = quedan.length, nombres = enLista(quedan.map(corto));
    if (n === 0) return `El Grupo ${g.id} se queda sin nadie y desaparece.`;
    if (n >= 3) return `El Grupo ${g.id} sigue con ${nombres}${n === 3 ? ": con 3 se juega individual, sin parejas." : "; hay que volver a definir sus parejas."}`;
    const { caben, dan } = arreglosDe(g, n, grupos);
    const arreglo = [caben && `pasar a ${nombres} a otro grupo`, dan.length > 0 && `traer a alguien del Grupo ${dan.map((x) => x.id).join(" o del ")}`].filter(Boolean).join(", o ");
    if (rapida) return grupos.some((x) => x.playerIds.length < 3) ? "La ronda sigue sin apuestas, solo tarjeta."
      : `Ojo: con un grupo de ${n}, toda la ronda queda sin apuestas, solo tarjeta.${grupos.length > 1 ? ` Para seguir apostando hay que ${arreglo}.` : ""}`;
    return `El Grupo ${g.id} queda con ${n} y el mínimo es 3: después ${grupos.length === 1 ? "tendrá que entrar alguien más" : `${puedeMover ? "hay" : "quien organiza tiene"} que ${arreglo}`}.`;
  };
  const anotaria = g.scorerId === sale && quedan.length > 0 && entra ? quienAnotaria(nadie || destino ? quedan : [entra, ...quedan], nadie || destino ? null : entra) : null;
  const pastilla = { border: `1.5px solid ${C.line}`, cursor: "pointer", borderRadius: 999, padding: "8px 13px", fontWeight: 600, fontSize: 13, background: "#fff", color: C.ink, fontFamily: "'Spline Sans',sans-serif" };
  return (
    <div ref={caja} data-cambio={g.id} style={{ marginTop: 10, padding: "10px 12px", background: C.cream, borderRadius: 12, border: `1.5px dashed ${C.redSoft}` }}>
      <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>↔ Cambiar jugador del Grupo {g.id}</div>
      <div style={{ display: "grid", gridTemplateColumns: libre ? "minmax(0,1fr)" : "repeat(auto-fit, minmax(200px, 1fr))", columnGap: 10 }}>
        <Field label="Sale">
          <select data-sale style={{ ...inputStyle, padding: "8px 10px" }} value={sale} onChange={(e) => setSale(e.target.value)}>
            <option value="">Elegir…</option>
            {g.playerIds.map((pid) => <option key={pid} value={pid}>{resolveName(pid, players)}</option>)}
          </select>
        </Field>
        {/* En una comunidad entra otro miembro. En una ronda libre no hay miembros:
            se busca a cualquiera con cuenta, o se pone un invitado. */}
        {!libre ? (
          <Field label="Entra">
            <select data-quien-entra style={{ ...inputStyle, padding: "8px 10px" }} value={entra} onChange={(e) => setEntra(e.target.value)}>
              <option value="">Elegir…</option>
              {puedeFaltar && <option value={NADIE}>Nadie: {seFue}</option>}
              {destinos.map((x) => <option key={x.id} value={AL_GRUPO + x.id}>Nadie: pasa al Grupo {x.id}</option>)}
              {miembros.length > 0 && <optgroup label="Otro miembro">{miembros.map((pid) => <option key={pid} value={pid}>{resolveName(pid, players)}</option>)}</optgroup>}
            </select>
          </Field>
        ) : entra ? (
          <div data-entra style={{ fontSize: 14, marginBottom: 14 }}>
            Entra <b>{nadie ? `nadie: ${seFue}` : destino ? `nadie: pasa al Grupo ${destino.id}` : invitado ? `🎟️ ${invitado.name}` : resolveName(entra, players)}</b>{" "}
            <button type="button" onClick={() => { setEntra(""); setInvitado(null); }} style={{ ...enlaceStyle, marginLeft: 6 }}>Elegir a otro</button>
          </div>
        ) : (
          <div style={{ marginBottom: 14 }}>
            <BuscadorJugador etiqueta="Entra" lista={cuentasParaBuscar(players)} meId={meId}
              ocupado={(id) => (grupos.some((x) => x.playerIds.includes(id)) ? "ya está jugando" : "")}
              onElegir={(j) => setEntra(j.id)}
              onInvitado={(nombre) => { const inv = { id: "eguest" + Date.now(), name: nombre, guest: true }; setInvitado(inv); setEntra(inv.id); }} />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
              {puedeFaltar && <button type="button" data-nadie style={pastilla} onClick={() => setEntra(NADIE)}>Nadie: {seFue}</button>}
              {destinos.map((x) => <button key={x.id} type="button" data-al-grupo={x.id} style={pastilla} onClick={() => setEntra(AL_GRUPO + x.id)}>Nadie: pasa al Grupo {x.id}</button>)}
            </div>
          </div>
        )}
      </div>
      {sale && (nadie || destino) && (
        <div data-como-queda style={{ fontSize: 12.5, lineHeight: 1.5, color: "#5c6b63", marginBottom: 10 }}>
          {destino && <>{corto(sale)} pasa al Grupo {destino.id} con {hoyos === 18 ? "su tarjeta completa y " : hoyos ? `${hoyos === 1 ? "su" : "sus"} ${deHoyos} y ` : ""}su hándicap de hoy; ahí serán {destino.playerIds.length + 1}{destino.playerIds.length >= 3 ? ", con parejas por definir" : ""}. </>}
          {comoQueda()} <b style={{ color: C.green }}>Lo que ya anotaron los demás no se toca.</b>
        </div>
      )}
      {sale && entra && !destino && hoyos > 0 && (
        <div style={{ fontSize: 12.5, color: C.red, fontWeight: 600, marginBottom: 8 }}>Ojo: {resolveName(sale, players)} ya tiene {deHoyos}, que dejará{hoyos === 1 ? "" : "n"} de contar.</div>
      )}
      {anotaria && <div data-anotaria style={{ fontSize: 12.5, color: "#5c6b63", marginBottom: 8 }}>{corto(sale)} era quien anotaba: ahora anota <b>{resolveName(anotaria, players)}</b>{anotaria === meId ? " (tú)" : ""}.</div>}
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <Btn variant="ghost" onClick={onCancelar}>Cancelar</Btn>
        <Btn variant="gold" disabled={!sale || !entra} onClick={() => onConfirmar({ sale, entra, destino: destino ? destino.id : null, invitado })}>
          {sale && nadie ? `Sacar a ${corto(sale)}` : sale && destino ? `Pasar al Grupo ${destino.id}` : "Confirmar cambio"}
        </Btn>
      </div>
    </div>
  );
}

/* ---------------- BUSCADOR DE JUGADORES ----------------
   En una ronda libre puede jugar cualquiera que tenga cuenta. Antes salían los
   nombres de TODOS en botones, y con decenas de cuentas no había cómo encontrar a
   nadie. Ahora se escribe el nombre (o una parte) y salen solo los que coinciden.
   Sin escribir nada quedan a la mano los `rapidos`: uno mismo y con quienes juega
   seguido. Quien no tiene cuenta se agrega como invitado desde la misma casilla.
   `ocupado(id)` dice por qué no se puede elegir a alguien ("ya está en el Equipo 2"). */
const MAX_HALLADOS = 8;
function BuscadorJugador({ lista, rapidos = [], ocupado = () => "", meId, onElegir, onInvitado, etiqueta = "Agregar jugadores" }) {
  const [texto, setTexto] = useState("");
  const casilla = useRef(null);
  const hallados = buscarJugadores(texto, lista);
  const libres = hallados.filter((j) => !ocupado(j.id));
  const nombre = texto.trim().replace(/\s+/g, " ");
  const invitable = !!onInvitado && nombre.length >= 2 && palabrasDe(nombre).length > 0 && !lista.some((j) => j.guest && mismoTexto(j.name, nombre));
  const aLaMano = rapidos.filter((j) => !ocupado(j.id));
  const rotulo = (j) => `${j.guest ? "🎟️ " : ""}${j.conSegundo || j.name}${j.id === meId ? " (tú)" : ""}`;
  const listo = () => { setTexto(""); if (casilla.current) casilla.current.focus(); };
  const elegir = (j) => { onElegir(j); listo(); };
  const invitar = () => { onInvitado(nombre); listo(); };
  // Al tocar un resultado, el teclado del celular se queda abierto para el siguiente.
  const sinPerderFoco = (e) => e.preventDefault();
  const fila = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, width: "100%", minHeight: 46, padding: "9px 13px", border: "none", textAlign: "left", fontFamily: "'Spline Sans',sans-serif", fontSize: 15, background: "#fff" };
  return (
    <div data-buscador>
      <label style={{ display: "block" }}>
        <span style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: C.green, letterSpacing: .4, textTransform: "uppercase", marginBottom: 6 }}>{etiqueta}</span>
        <input ref={casilla} style={inputStyle} type="text" value={texto} placeholder="🔎 Nombre o apellido"
          autoComplete="off" autoCorrect="off" autoCapitalize="words" spellCheck={false} maxLength={40}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || (e.nativeEvent && e.nativeEvent.isComposing)) return;
            e.preventDefault();
            // «Intro» elige solo si no hay duda: hay uno, o no hay nadie y es un invitado.
            if (libres.length === 1) elegir(libres[0]);
            else if (!hallados.length && invitable) invitar();
          }} />
      </label>
      {nombre ? (
        <div data-hallados style={{ border: `1.5px solid ${C.line}`, borderRadius: 12, marginTop: 8, overflow: "hidden", background: "#fff" }}>
          {hallados.slice(0, MAX_HALLADOS).map((j, i) => {
            const motivo = ocupado(j.id);
            return (
              <button key={j.id} type="button" disabled={!!motivo} onMouseDown={sinPerderFoco} onClick={() => elegir(j)}
                style={{ ...fila, cursor: motivo ? "default" : "pointer", borderTop: i ? `1px solid ${C.line}` : "none", color: motivo ? "#9aa69e" : C.ink, fontWeight: 600 }}>
                <span style={{ minWidth: 0 }}>{rotulo(j)}</span>
                <span style={{ flex: "none", fontSize: 12.5, fontWeight: 700, color: motivo ? "#9aa69e" : C.green }}>{motivo || "+ Agregar"}</span>
              </button>
            );
          })}
          {hallados.length > MAX_HALLADOS && (
            <div style={{ padding: "9px 13px", fontSize: 12.5, color: "#7a8780", borderTop: `1px solid ${C.line}` }}>Hay {hallados.length - MAX_HALLADOS} más: escribe nombre y apellido.</div>
          )}
          {!hallados.length && <div style={{ padding: "11px 13px", fontSize: 13, color: "#7a8780" }}>Nadie con cuenta coincide con «{nombre}».</div>}
          {invitable && (
            <button type="button" data-invitar onMouseDown={sinPerderFoco} onClick={invitar}
              style={{ ...fila, cursor: "pointer", borderTop: `1px solid ${C.line}`, background: C.cream, color: C.green, fontWeight: 700, fontSize: 14 }}>
              <span style={{ minWidth: 0 }}>🎟️ Agregar «{nombre}» como invitado</span>
              <span style={{ flex: "none", fontSize: 12, fontWeight: 600, color: "#7a8780" }}>sin cuenta</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {aLaMano.length > 0 && (
            <div data-rapidos style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
              {aLaMano.map((j) => (
                <button key={j.id} type="button" onClick={() => onElegir(j)} style={{ border: `1.5px solid ${j.guest ? C.gold : C.line}`, cursor: "pointer", borderRadius: 999, padding: "8px 13px", fontWeight: 600, fontSize: 13, background: "#fff", color: C.ink, fontFamily: "'Spline Sans',sans-serif" }}>+ {rotulo(j)}</button>
              ))}
            </div>
          )}
          {onInvitado && <div style={{ fontSize: 12, color: "#7a8780", marginTop: 8, lineHeight: 1.45 }}>¿No tiene cuenta? Escribe su nombre y agrégalo como invitado.</div>}
        </>
      )}
    </div>
  );
}

/* "Comunidad" virtual para jugar sin comunidad: 100% de hándicap por defecto */
const LIBRE_COMMUNITY = {
  id: "libre", name: "Ronda libre", gameMode: "Machetero",
  rulePct: 100, tokenValue: 1, currency: "S/.",
  bet: { front: 2, back: 2, match: 3, bye: 1 },
  medal: { tokens: 0, rulePct: 100 }, regla8: false,
  admin: null, admins: [], members: [],
};
/* Una ronda libre es un evento de verdad (se guarda y se sincroniza), pero no
   pertenece a ninguna comunidad: se le arma una "comunidad" al vuelo con las
   reglas que eligió quien la creó, y esa persona es su administradora. */
const libreCommunityFor = (ev) => ({
  ...LIBRE_COMMUNITY,
  ...(ev.rules || {}),
  name: ev.name || "Ronda libre",
  admin: ev.createdBy || null,
  admins: [],
  members: ev.registered || [],
});
/* La comunidad que corresponde a un evento, sea de comunidad o libre */
const communityForEvent = (ev, communities) =>
  ev.communityId === "libre" ? libreCommunityFor(ev) : communities.find((c) => c.id === ev.communityId);

const COLS_EQUIPO = "minmax(0,1.4fr) minmax(58px,.7fr) minmax(58px,.7fr) 32px";
function StartRound({ courses, communities, players, me, onStart, onCancel, initialEvent, roundsStats = [] }) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [date, setDate] = useState(initialEvent?.date || hoyISO());
  const [courseId, setCourseId] = useState(initialEvent?.courseId || courses[0]?.id);
  // Si no perteneces a ninguna comunidad, la ronda libre es la opción por defecto
  const memberAnywhere = communities.some((c) => c.members.includes(me.id) || c.admin === me.id);
  const [communityId, setCommunityId] = useState(initialEvent?.communityId || (memberAnywhere ? communities[0]?.id : "libre"));
  const [guests, setGuests] = useState([]);      // invitados sin cuenta (solo ronda libre)
  const [teams, setTeams] = useState(initialEvent?.teams || [{ id: 1, start: 1, players: [], pairs: [] }]);
  const [custom, setCustom] = useState(null);             // reglas personalizadas de esta ronda, como formulario (null = las de la comunidad)
  const [recorrido, setRecorrido] = useState(initialEvent?.recorrido || "18"); // hoyos habilitados hoy
  const fija = salidaFija(recorrido);                     // con una sola vuelta, todos salen por ella

  const course = courses.find((c) => c.id === courseId) || courses[0];
  const comunidadDe = (id) => (id === "libre" ? LIBRE_COMMUNITY : (communities.find((c) => c.id === id) || communities[0] || LIBRE_COMMUNITY));
  const community = comunidadDe(communityId);
  // Lo personalizado parte de las reglas de la comunidad elegida: al cambiar de
  // comunidad vuelve a partir de las nuevas, y no arrastra las de la anterior.
  const elegirComunidad = (id) => { setCommunityId(id); if (custom) setCustom(formDeReglas(comunidadDe(id))); };

  /* De dónde salen los jugadores: en una comunidad, sus miembros (en botones);
     en una ronda libre, cualquiera que tenga cuenta más los invitados, que son
     demasiados para mostrarlos juntos: se buscan por el nombre. */
  const libre = community.id === "libre";
  const memberPool = useMemo(() => {
    if (libre) {
      const cuentas = cuentasParaBuscar(players);
      if (!cuentas.some((c) => c.id === me.id)) cuentas.unshift({ id: me.id, name: resolveName(me.id, players) });
      return [...cuentas, ...guests];
    }
    const ids = miembrosAlfabetico(community, players);
    if (!ids.includes(me.id)) ids.unshift(me.id);
    return ids.map((id) => ({ id, name: resolveName(id, players) }));
  }, [libre, community, players, me, guests]);
  // A la mano sin buscar: uno mismo, con quienes juega seguido y los invitados ya escritos.
  const rapidos = useMemo(() => {
    if (!libre) return [];
    const deSiempre = companerosFrecuentes(me.id, roundsStats, 30).map((id) => memberPool.find((m) => m.id === id)).filter(Boolean).slice(0, 6);
    return [memberPool.find((m) => m.id === me.id), ...deSiempre, ...guests].filter(Boolean);
  }, [libre, memberPool, guests, me, roundsStats]);

  // Solo quien tiene cuenta puede anotar; los invitados no entran a la app.
  const hasAccount = (pid) => players.some((p) => p.id === pid && (p.cuenta || p.email));
  // Anotador por defecto de un equipo: el primero con cuenta; si son todos
  // invitados, anota quien creó la ronda.
  const defaultScorer = (list) => (list.find((p) => hasAccount(p.id)) || {}).id || me.id;

  const addTeam = () => setTeams([...teams, { id: teams.length + 1, start: 1, players: [], pairs: [] }]);
  const setTeam = (id, patch) => setTeams(teams.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const ponerJugadores = (t, lista) => {
    // el anotador sigue siendo válido si continúa en el equipo; si no, se recalcula
    const keep = t.scorerId && (lista.some((p) => p.id === t.scorerId) || t.scorerId === me.id);
    setTeam(t.id, { players: lista, pairs: autoPairs(lista), scorerId: keep ? t.scorerId : defaultScorer(lista) });
  };
  const agregarJugador = (tid, { id, name }) => {
    const t = teams.find((x) => x.id === tid);
    if (t.players.length >= 5 || teams.some((x) => x.players.some((p) => p.id === id))) return;
    ponerJugadores(t, [...t.players, { id, name, hcp: hcpInicial(id, players, roundsStats).hcp, gross: new Array(18).fill("") }]);
  };
  const quitarJugador = (tid, pid) => {
    const t = teams.find((x) => x.id === tid);
    ponerJugadores(t, t.players.filter((p) => p.id !== pid));
  };
  const togglePlayer = (tid, m) => (teams.find((x) => x.id === tid).players.some((p) => p.id === m.id) ? quitarJugador(tid, m.id) : agregarJugador(tid, m));
  // Un invitado nuevo entra derecho al equipo donde se lo escribió.
  const agregarInvitado = (tid, nombre) => {
    const g = { id: "guest" + Date.now(), name: nombre, guest: true };
    setGuests([...guests, g]);
    agregarJugador(tid, g);
  };
  // Un equipo de más no dejaba empezar la ronda (se quedaba vacío) y no había cómo quitarlo.
  const quitarEquipo = (t) => {
    if (t.players.length && !window.confirm(`¿Quitar el Equipo ${t.id}?\n\nSus jugadores quedan libres para otro equipo.`)) return;
    setTeams(teams.filter((x) => x.id !== t.id).map((x, i) => ({ ...x, id: i + 1 })));
  };
  const setHcp = (tid, pid, v) => {
    const t = teams.find((x) => x.id === tid);
    setTeam(tid, { players: t.players.map((p) => (p.id === pid ? { ...p, hcp: v } : p)) });
  };
  // B1: un jugador no puede estar en más de un grupo del evento
  const takenElsewhere = (tid, pid) => teams.some((t) => t.id !== tid && t.players.some((p) => p.id === pid));
  // Regla 10: el prestado sale de un grupo de cuatro; si no hay, de cualquier otro.
  const playersInOtherTeams = (tid) => {
    const otros = teams.filter((t) => t.id !== tid);
    const deCuatro = otros.filter((t) => t.players.length === 4);
    return (deCuatro.length ? deCuatro : otros).flatMap((t) => t.players.map((p) => p.id));
  };
  const autoPairs = (players) => {
    if (players.length === 4) return [[players[0].id, players[1].id], [players[2].id, players[3].id]];
    return []; // 3 jugadores: sin parejas. 5: parejas rotativas (pendiente), se omite el concurso de parejas.
  };
  const propias = custom && course ? reglasDeForm(custom, community, course.id) : null;
  const conReglas = { ...community, ...(propias || {}) };
  const rules = reglasParaCalcular(conReglas, course?.id);
  // Con algún grupo de 1 o 2 jugadores, la ronda es SIMPLE: solo tarjeta, sin apuestas.
  const simpleMode = teams.some((t) => t.players.length < 3);

  const canStep2 = teams.every((t) => t.players.length >= 1 && t.players.length <= 5) && teams.length >= 1;

  // Al empezar, la ronda se convierte en un EVENTO guardado: así no se pierde
  // si cierras la app, se sincroniza entre celulares y los demás participantes
  // con cuenta la ven y pueden anotar su equipo.
  const startRound = () => {
    const nombre = name.trim() || (libre ? "Ronda libre" : "Ronda rápida") + " · " + date;
    const cuentas = [...new Set(teams.flatMap((t) => t.players.map((p) => p.id)).filter(hasAccount))];
    const invitados = guests.filter((g) => teams.some((t) => t.players.some((p) => p.id === g.id))).map((g) => ({ ...g, guest: true }));
    const ev = {
      id: "ev" + Date.now(), communityId: community.id, courseId: course.id, date,
      name: nombre, status: "jugando", quick: true, createdBy: me.id,
      ...(esPorVuelta(recorrido) ? { recorrido } : {}),
      registered: [...cuentas, ...invitados.map((g) => g.id)],
      guests: invitados,
      /* Las reglas de una ronda libre van en `rules`: no hay comunidad de dónde
         tomarlas. En una comunidad, la ronda guarda algo solo si se le cambiaron
         las reglas (`reglasPropias`, igual que un evento). Antes se guardaban
         en `rules` y nadie las leía: «Personalizar reglas» no hacía nada. */
      ...(libre ? { rules: { ...rules, regla8Map: conReglas.regla8Map || {} } }
        : propias && !mismasReglas(propias, community, course.id) ? { reglasPropias: propias, reglasAt: Date.now(), reglasPor: me.id } : {}),
      groups: teams.map((t, i) => ({
        id: i + 1, start: fija ?? t.start,
        playerIds: t.players.map((p) => p.id),
        hcps: Object.fromEntries(t.players.map((p) => [p.id, p.hcp])),
        scorerId: t.scorerId || defaultScorer(t.players),
        loanPlayerId: t.loanPlayerId || null, dropPlayerId: t.dropPlayerId || null,
        drawnOrder: t.players.map((p) => p.id), drawnMode: "manual",
        scores: {},
      })),
      _rev: 1,
    };
    onStart(ev);
  };

  const Stepper = () => (
    <div style={{ display: "flex", gap: 6, marginBottom: 22, flexWrap: "wrap" }}>
      {["Evento", "Jugadores"].map((s, i) => (
        <div key={s} style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <div style={{ width: 24, height: 24, borderRadius: 999, display: "grid", placeItems: "center", fontWeight: 800, fontSize: 12,
            background: step >= i + 1 ? C.gold : C.creamDk, color: step >= i + 1 ? "#2c2003" : "#9aa69e" }}>{i + 1}</div>
          <span style={{ fontSize: 13.5, fontWeight: 600, color: step >= i + 1 ? C.green : "#9aa69e" }}>{s}</span>
          {i < 1 && <span style={{ color: C.line }}>—</span>}
        </div>
      ))}
    </div>
  );

  return (
    <div>
      <Stepper />
      {step === 1 && (
        <Card style={{ padding: 22, maxWidth: 520 }}>
          <Field label="Campo de golf">
            <select style={inputStyle} value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.name}{c.location ? " — " + c.location : ""}</option>)}
            </select>
          </Field>
          <Field label="Comunidad">
            <select style={inputStyle} value={communityId} onChange={(e) => elegirComunidad(e.target.value)}>
              <option value="libre">🕊️ Ronda libre — sin comunidad (100% hcp)</option>
              {communities.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.rulePct}% · {c.currency}{c.tokenValue}/token)</option>)}
            </select>
          </Field>
          {communityId === "libre" && (
            <div style={{ fontSize: 12.5, color: "#7a8780", margin: "-6px 0 12px" }}>
              Juegas por fuera de las comunidades: hándicap al 100% (personalizable abajo). En el siguiente paso buscas a cada jugador por su nombre; quien no tiene cuenta entra como invitado.
            </div>
          )}
          <Field label="Fecha"><input style={dateStyle} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Hoyos habilitados" hint="Si una vuelta está cerrada por mantenimiento, se juega la otra dos veces.">
            <select style={inputStyle} value={recorrido} onChange={(e) => setRecorrido(e.target.value)}>
              {Object.entries(RECORRIDOS).map(([k, v]) => <option key={k} value={k}>{v.nombre}</option>)}
            </select>
          </Field>
          {esPorVuelta(recorrido) && <ExplicaRecorrido recorrido={recorrido} cancha={course} />}
          <Field label="Nombre de la ronda (opcional)">
            <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder={communityId === "libre" ? "Ej: Sábado en Los Inkas" : "Ej: Ronda rápida"} />
          </Field>

          {/* REGLAS DE LA RONDA: por defecto las de la comunidad, personalizables */}
          <label style={{ display: "flex", alignItems: "center", gap: 10, margin: "2px 0 10px", cursor: "pointer" }}>
            <input data-personalizar-reglas type="checkbox" checked={!!custom} style={{ width: 18, height: 18, flex: "none" }}
              onChange={(e) => setCustom(e.target.checked ? formDeReglas(community) : null)} />
            <span style={{ fontSize: 13.5 }}><b>Personalizar reglas</b> de esta ronda (si no, se usan las de {community.name}: {community.rulePct}% hcp)</span>
          </label>
          {custom && <CamposReglas f={custom} setF={setCustom} base={community} cancha={course} moneda={community.currency} />}

          <div style={{ fontSize: 13, color: "#7a8780", marginTop: 4 }}>Par {canchaDeLaFecha(course, recorrido).pars.reduce((a, b) => a + b, 0)} · {fija ? `Todos salen por el hoyo ${hoyoDeSalida(recorrido)}.` : "El hoyo de salida se elige por grupo en el siguiente paso."} Con grupos de 3 a 5 se juega Machetero; con 1 o 2 jugadores es una <b>ronda simple</b> (solo tarjeta, sin apuestas).</div>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 20 }}>
            <Btn variant="ghost" onClick={onCancel}>Cancelar</Btn>
            <Btn disabled={!course || !community} onClick={() => setStep(2)}>Siguiente →</Btn>
          </div>
        </Card>
      )}

      {step === 2 && (
        <div>
          {teams.map((t) => (
            <Card key={t.id} data-equipo={t.id} style={{ padding: 18, marginBottom: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                <div style={{ fontWeight: 700, fontFamily: "'Fraunces'", fontSize: 18, color: C.green, whiteSpace: "nowrap" }}>Equipo {t.id}
                  {teams.length > 1 && <button type="button" onClick={() => quitarEquipo(t)} style={{ border: "none", background: "transparent", color: C.red, cursor: "pointer", fontSize: 12.5, fontWeight: 700, fontFamily: "'Spline Sans',sans-serif", marginLeft: 10, padding: "4px 0" }}>Quitar</button>}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: C.green }}>SALIDA</span>
                  {fija ? <Chip tone="neutral">Hoyo {hoyoDeSalida(recorrido)}</Chip> : [1, 10].map((h) => (
                    <button key={h} onClick={() => setTeam(t.id, { start: h })} style={{ border: "none", cursor: "pointer", borderRadius: 8, padding: "6px 14px", fontWeight: 700,
                      background: t.start === h ? C.green : C.creamDk, color: t.start === h ? C.cream : C.green }}>Hoyo {h}</button>
                  ))}
                </div>
              </div>
              {libre ? (
                <div style={{ marginBottom: 14 }}>
                  {t.players.length >= 5
                    ? <div style={{ fontSize: 13, color: "#7a8780" }}>El equipo ya tiene 5 jugadores, que es el máximo.</div>
                    : <BuscadorJugador lista={memberPool} rapidos={rapidos} meId={me.id}
                        ocupado={(id) => { const en = teams.find((x) => x.players.some((p) => p.id === id)); return !en ? "" : en.id === t.id ? "ya está" : `en el Equipo ${en.id}`; }}
                        onElegir={(j) => agregarJugador(t.id, j)} onInvitado={(nombre) => agregarInvitado(t.id, nombre)} />}
                </div>
              ) : (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
                  {memberPool.map((m) => {
                    const sel = t.players.find((p) => p.id === m.id);
                    const taken = !sel && takenElsewhere(t.id, m.id);
                    return <button key={m.id} disabled={taken} title={taken ? "Ya está en otro grupo" : ""} onClick={() => togglePlayer(t.id, m)} style={{
                      border: `1.5px solid ${sel ? C.green : C.line}`, cursor: taken ? "not-allowed" : "pointer", borderRadius: 999, padding: "6px 13px", fontWeight: 600, fontSize: 13,
                      background: sel ? C.green : "#fff", color: sel ? C.cream : taken ? "#c2c9c0" : C.ink, textDecoration: taken ? "line-through" : "none", opacity: taken ? .6 : 1 }}>{m.name}</button>;
                  })}
                </div>
              )}
              {t.players.length > 0 && (
                <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 12 }}>
                  <div style={{ display: "grid", gridTemplateColumns: COLS_EQUIPO, gap: 8, fontSize: 12, color: "#7a8780", fontWeight: 700, marginBottom: 6, alignItems: "end" }}>
                    <div>{t.players.length === 1 ? "1 jugador" : `${t.players.length} jugadores`}</div><div>Hándicap</div><div>Ajustado ({rules.rulePct}%)</div><div />
                  </div>
                  {t.players.map((p) => (
                    <div key={p.id} data-en-equipo={p.id} style={{ display: "grid", gridTemplateColumns: COLS_EQUIPO, gap: 8, alignItems: "center", marginBottom: 6 }}>
                      <div style={{ fontWeight: 600, minWidth: 0 }}>{guests.some((g) => g.id === p.id) ? "🎟️ " : ""}{p.name}{p.id === me.id ? " (tú)" : ""}</div>
                      <input style={{ ...inputStyle, padding: "8px 10px" }} type="number" value={p.hcp} onChange={(e) => setHcp(t.id, p.id, e.target.value === "" ? "" : parseInt(e.target.value))} />
                      <div style={{ fontWeight: 700, color: C.green }}>{p.hcp === "" || p.hcp == null ? "—" : adjustedHcp(p.hcp, rules.rulePct)}</div>
                      <button type="button" onClick={() => quitarJugador(t.id, p.id)} title={`Quitar a ${p.name}`} aria-label={`Quitar a ${p.name}`}
                        style={{ border: "none", background: C.creamDk, color: C.red, cursor: "pointer", borderRadius: 999, width: 32, height: 32, lineHeight: 1, fontSize: 14, fontWeight: 800, padding: 0 }}>✕</button>
                    </div>
                  ))}
                  {/* ANOTADOR DEL EQUIPO: solo quien tiene cuenta puede anotar */}
                  <div style={{ marginTop: 10, padding: 10, background: C.cream, borderRadius: 10 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green, marginBottom: 6 }}>¿Quién anota este equipo?</div>
                    {(() => {
                      const conCuenta = t.players.filter((p) => hasAccount(p.id));
                      const opciones = conCuenta.length ? conCuenta : [{ id: me.id, name: resolveName(me.id, players) }];
                      const val = t.scorerId && opciones.some((o) => o.id === t.scorerId) ? t.scorerId : opciones[0].id;
                      return (
                        <>
                          <select style={{ ...inputStyle, padding: "8px 10px", marginBottom: 4 }} value={val} onChange={(e) => setTeam(t.id, { scorerId: e.target.value })}>
                            {opciones.map((o) => <option key={o.id} value={o.id}>{o.name}{o.id === me.id ? " (tú)" : ""}</option>)}
                          </select>
                          <div style={{ fontSize: 11.5, color: "#7a8780" }}>
                            {conCuenta.length === 0
                              ? "Todos son invitados, así que anotas tú desde tu cuenta."
                              : "Los demás del equipo ven la tarjeta en vivo aunque no anoten."}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                  {t.players.length === 3 && teams.length > 1 && !gvgConTres(teams.map((x) => x.players.length)) && (
                    <div style={{ marginTop: 10, padding: 10, background: C.cream, borderRadius: 10 }}>
                      <div style={{ fontSize: 12.5, color: "#7a8780", marginBottom: 6 }}>3 jugadores → sin parejas. Para <b>Grupos vs. Grupos</b> se presta un jugador de otro grupo:</div>
                      <select style={{ ...inputStyle, padding: "8px 10px" }} value={t.loanPlayerId || ""} onChange={(e) => setTeam(t.id, { loanPlayerId: e.target.value || null })}>
                        <option value="">Automático (primer disponible)</option>
                        {playersInOtherTeams(t.id).map((pid) => {
                          const pl = teams.flatMap((x) => x.players).find((p) => p.id === pid);
                          return <option key={pid} value={pid}>{pl?.name || pid}</option>;
                        })}
                      </select>
                    </div>
                  )}
                  {/* Con más grupos de 3 que de 4, en Grupos vs. Grupos cada grupo
                      juega con 3 scores: no se presta, y en los de 4 sale uno por sorteo. */}
                  {t.players.length >= 3 && teams.length > 1 && gvgConTres(teams.map((x) => x.players.length)) && (
                    <div style={{ marginTop: 10, padding: 10, background: C.cream, borderRadius: 10, fontSize: 12.5, color: "#7a8780" }}>
                      {t.players.length === 3
                        ? <>3 jugadores → sin parejas. Hay más grupos de 3 que de 4: en <b>Grupos vs. Grupos</b> cada grupo juega con 3 scores, así que aquí no se presta a nadie.</>
                        : <>Hay más grupos de 3 que de 4: en <b>Grupos vs. Grupos</b> cada grupo juega con 3 scores. Aquí <b>sale{t.players.length - 3 > 1 ? `n ${t.players.length - 3}` : " uno"} por sorteo</b>, al terminar la ronda.</>}
                    </div>
                  )}
                  {t.players.length === 4 && (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
                      <div style={{ fontSize: 12.5, color: "#7a8780" }}>Parejas: <b>{t.players[0].name} & {t.players[1].name}</b> · <b>{t.players[2].name} & {t.players[3].name}</b></div>
                      <button onClick={() => { const sh = shuffleIds(t.players); setTeam(t.id, { players: sh, pairs: autoPairs(sh) }); }}
                        style={{ border: `1.5px solid ${C.gold}`, background: "rgba(212,168,67,.10)", color: C.green, cursor: "pointer", borderRadius: 9, padding: "5px 12px", fontWeight: 700, fontSize: 12.5, fontFamily: "'Spline Sans',sans-serif" }}>🎲 Sortear parejas</button>
                    </div>
                  )}
                  {t.players.length === 5 && (
                    <div style={{ marginTop: 10, padding: 10, background: C.cream, borderRadius: 10 }}>
                      <div style={{ fontSize: 12.5, color: "#7a8780", marginBottom: 6 }}>
                        Pareja fija: <b>{t.players[0].name} & {t.players[1].name}</b>. Parejas rotativas (3 matches): los otros 3 forman <b>{t.players[2].name}&{t.players[3].name}</b>, <b>{t.players[2].name}&{t.players[4].name}</b> y <b>{t.players[3].name}&{t.players[4].name}</b>, cada una vs la pareja fija.{!gvgConTres(teams.map((x) => x.players.length)) && teams.length > 1 && <> Para <b>Grupos vs. Grupos</b> se elimina un jugador:</>}
                      </div>
                      <button onClick={() => { const sh = shuffleIds(t.players); setTeam(t.id, { players: sh, pairs: autoPairs(sh) }); }}
                        style={{ border: `1.5px solid ${C.gold}`, background: "rgba(212,168,67,.10)", color: C.green, cursor: "pointer", borderRadius: 9, padding: "5px 12px", fontWeight: 700, fontSize: 12.5, fontFamily: "'Spline Sans',sans-serif", marginBottom: 8 }}>🎲 Sortear pareja fija</button>
                      {!gvgConTres(teams.map((x) => x.players.length)) && teams.length > 1 && (
                        <select style={{ ...inputStyle, padding: "8px 10px" }} value={t.dropPlayerId || ""} onChange={(e) => setTeam(t.id, { dropPlayerId: e.target.value || null })}>
                          <option value="">Automático (el último)</option>
                          {t.players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                      )}
                    </div>
                  )}
                </div>
              )}
            </Card>
          ))}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginTop: 6 }}>
            <Btn variant="ghost" onClick={addTeam}>+ Añadir equipo</Btn>
            <div style={{ display: "flex", gap: 10, marginLeft: "auto" }}>
              <Btn variant="ghost" onClick={() => setStep(1)}>← Atrás</Btn>
              <Btn variant="gold" disabled={!canStep2} onClick={startRound}>Empezar ronda →</Btn>
            </div>
          </div>
          {!canStep2 && <div style={{ color: C.red, fontSize: 13, marginTop: 8, textAlign: "right" }}>Cada grupo necesita entre 1 y 5 jugadores.</div>}
          {canStep2 && simpleMode && <div style={{ color: "#7a8780", fontSize: 13, marginTop: 8, textAlign: "right" }}>Ronda simple: solo tarjeta y estadísticas, sin apuestas (los grupos de 3 a 5 activan el Machetero).</div>}
          {canStep2 && <div style={{ color: "#7a8780", fontSize: 13, marginTop: 8, textAlign: "right" }}>La ronda queda guardada al empezar: puedes salir y volver, y los demás con cuenta la verán.</div>}
        </div>
      )}

    </div>
  );
}

/* ---------------- COMUNIDADES ---------------- */
function Communities({ communities, me, onOpen, onCreate }) {
  const [creating, setCreating] = useState(false);
  const [f, setF] = useState({ name: "", rulePct: 85, tokenValue: 5, currency: "S/.", front: 2, back: 2, match: 3, bye: 1, medalTokens: 0, medalPct: 100, regla8: false });
  const [err, setErr] = useState("");
  const upd = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const mine = communities.filter((c) => c.members.includes(me.id) || c.admin === me.id);
  const others = communities.filter((c) => !mine.includes(c));
  const applied = (c) => (c.applicants || []).includes(me.id);
  const blocked = (c) => (c.blocked || []).includes(me.id);

  if (creating) {
    return (
      <Card style={{ padding: 22, maxWidth: 560 }}>
        <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 22, color: C.green, marginBottom: 16 }}>Nueva comunidad</div>
        <Field label="Nombre de la comunidad"><input style={inputStyle} value={f.name} onChange={upd("name")} /></Field>
        <Field label="Modo de juego"><input style={{ ...inputStyle, background: C.cream }} value="Machetero" disabled /></Field>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
          <Field label="Regla % hándicap"><input style={inputStyle} type="number" value={f.rulePct} onChange={upd("rulePct")} /></Field>
          <Field label="Valor del token"><input style={inputStyle} type="number" value={f.tokenValue} onChange={upd("tokenValue")} /></Field>
          <Field label="Moneda">
            <select style={inputStyle} value={f.currency} onChange={upd("currency")}><option>S/.</option><option>$</option></select>
          </Field>
        </div>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green, letterSpacing: .4, textTransform: "uppercase", marginBottom: 8 }}>Tokens por apuesta</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12 }}>
          {[["front","Front"],["back","Back"],["match","Match"],["bye","Bye"]].map(([k,l])=>(
            <Field key={k} label={l}><input style={inputStyle} type="number" value={f[k]} onChange={upd(k)} /></Field>
          ))}
        </div>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green, letterSpacing: .4, textTransform: "uppercase", marginBottom: 8 }}>Medal (opcional)</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Caminos Medal (0 = sin Medal)"><input style={inputStyle} type="number" value={f.medalTokens} onChange={upd("medalTokens")} /></Field>
          <Field label="% hándicap del Medal"><input style={inputStyle} type="number" value={f.medalPct} onChange={upd("medalPct")} /></Field>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14, cursor: "pointer" }}>
          <input type="checkbox" checked={f.regla8} onChange={(e) => setF({ ...f, regla8: e.target.checked })} style={{ width: 18, height: 18 }} />
          <span style={{ fontSize: 13.5 }}><b>Regla 8</b>: en par 3 marcados de la cancha, el stroke solo sirve para empatar (no para ganar el hoyo).</span>
        </label>
        {err && <div style={{ color: C.red, fontSize: 13.5, fontWeight: 600, marginBottom: 10 }}>{err}</div>}
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
          <Btn variant="ghost" onClick={() => setCreating(false)}>Cancelar</Btn>
          <Btn onClick={() => {
            if (!f.name.trim()) { setErr("Pon un nombre."); return; }
            if (communities.some((c) => c.name.toLowerCase() === f.name.trim().toLowerCase())) { setErr("Ese nombre ya existe."); return; }
            onCreate({
              id: "c" + Date.now(), name: f.name.trim(), gameMode: "Machetero",
              rulePct: +f.rulePct, tokenValue: +f.tokenValue, currency: f.currency,
              bet: { front: +f.front, back: +f.back, match: +f.match, bye: +f.bye },
              medal: { tokens: +f.medalTokens, rulePct: +f.medalPct }, regla8: !!f.regla8,
              admin: me.id, admins: [], members: [me.id],
            });
            setCreating(false);
          }}>Crear comunidad</Btn>
        </div>
      </Card>
    );
  }

  const Row = ({ c }) => {
    const isMember = c.members.includes(me.id) || c.admin === me.id;
    return (
      <Card style={{ padding: 16, marginBottom: 10, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 17 }}>{c.name} {c.admin === me.id && <Chip tone="gold">Admin</Chip>}</div>
          <div style={{ color: "#7a8780", fontSize: 13, marginTop: 3 }}>{c.gameMode} · {c.rulePct}% hcp · {c.currency}{c.tokenValue} / token · {c.members.length} miembros</div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {!isMember && blocked(c) ? (
            <Chip tone="red">Bloqueado</Chip>
          ) : !isMember && applied(c) ? (
            <Chip tone="gold">Postulación enviada</Chip>
          ) : !isMember ? (
            <Btn variant="ghost" onClick={() => onCreate({ ...c, applicants: [...(c.applicants || []), me.id] }, true)}>Postular</Btn>
          ) : null}
          {isMember && <Btn onClick={() => onOpen(c)}>Entrar</Btn>}
        </div>
      </Card>
    );
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
        <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 24, color: C.green }}>Comunidades</div>
        <Btn variant="gold" onClick={() => setCreating(true)}>+ Nueva comunidad</Btn>
      </div>
      {communities.length === 0 && (
        <Card style={{ padding: 22 }}>
          <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6 }}>Todavía no hay comunidades</div>
          <div style={{ color: "#7a8780", fontSize: 13.5, lineHeight: 1.6 }}>
            Crea la tuya con <b>+ Nueva comunidad</b>: defines las reglas (% de hándicap, caminos por apuesta, Regla 8) y desde ahí convocas eventos.
            Tus amigos crean su cuenta, postulan y tú los aceptas. También puedes jugar sin comunidad desde <b>Iniciar Ronda → Ronda libre</b>.
          </div>
        </Card>
      )}
      {mine.length > 0 && <div style={{ fontSize: 13, fontWeight: 700, color: "#7a8780", margin: "6px 0", textTransform: "uppercase", letterSpacing: .5 }}>Mis comunidades</div>}
      {mine.map((c) => <Row key={c.id} c={c} />)}
      {others.length > 0 && <div style={{ fontSize: 13, fontWeight: 700, color: "#7a8780", margin: "18px 0 6px", textTransform: "uppercase", letterSpacing: .5 }}>Otras comunidades</div>}
      {others.map((c) => <Row key={c.id} c={c} />)}
    </div>
  );
}

/* Formulario de sugerencias: una cancha que falta o una modalidad nueva. */
function SugerenciaForm({ onEnviar }) {
  const [tipo, setTipo] = useState("cancha");
  const [texto, setTexto] = useState("");
  const [enviada, setEnviada] = useState(false);
  const mandar = () => {
    if (!texto.trim()) return;
    onEnviar(tipo, texto);
    setTexto(""); setEnviada(true);
    setTimeout(() => setEnviada(false), 3000);
  };
  return (
    <div>
      <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
        {[["cancha", "⛳ Una cancha"], ["modalidad", "🎲 Una modalidad"]].map(([k, l]) => (
          <button key={k} onClick={() => setTipo(k)} style={{
            border: `1.5px solid ${tipo === k ? C.green : C.line}`, cursor: "pointer", borderRadius: 10,
            padding: "7px 14px", fontWeight: 700, fontSize: 13, fontFamily: "'Spline Sans',sans-serif",
            background: tipo === k ? C.green : "#fff", color: tipo === k ? C.cream : C.green }}>{l}</button>
        ))}
      </div>
      <Field label={tipo === "cancha" ? "¿Qué cancha?" : "¿Qué modalidad?"}
        hint={tipo === "cancha" ? "El nombre y dónde queda. Si tienes los pares y los índices, mejor."
                                : "Cómo se juega y cómo se cobra, con un ejemplo si puedes."}>
        <textarea style={{ ...inputStyle, minHeight: 90, resize: "vertical", fontFamily: "'Spline Sans',sans-serif" }}
          value={texto} onChange={(e) => setTexto(e.target.value)}
          placeholder={tipo === "cancha" ? "Ej: Country Club Villa, en Chorrillos. Par 72." : "Ej: Skins — el hoyo se acumula si hay empate."} />
      </Field>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        {enviada ? <span style={{ color: C.green, fontWeight: 700, fontSize: 13 }}>✓ Enviada. Le llega a los administradores.</span> : <span />}
        <Btn disabled={!texto.trim()} onClick={mandar}>Enviar sugerencia</Btn>
      </div>
    </div>
  );
}

/* ---------------- PERFIL / ESTADÍSTICAS ---------------- */
/* Evolución del hándicap: una línea de la fecha más antigua a la más reciente.
   Ojo con el eje: en golf BAJAR de hándicap es mejorar, así que el eje va al
   revés — los hándicaps más bajos quedan ARRIBA. */
function GraficoHcp({ hist }) {
  const enCelular = useMedia("(max-width: 680px)");
  if (!hist || hist.length === 0) return null;
  // En el celular el dibujo es más angosto: si no, se achicaba entero hasta
  // dejar la letra diminuta, y además había que deslizarlo de lado.
  const W = enCelular ? 360 : 640, H = 190, mx = 34, my = 26;
  const vals = hist.map((h) => h.hcp);
  let min = Math.min(...vals), max = Math.max(...vals);
  if (min === max) { min -= 1; max += 1; }          // línea plana: aún así se ve
  const x = (i) => (hist.length === 1 ? W / 2 : mx + (i * (W - mx * 2)) / (hist.length - 1));
  const y = (v) => my + ((v - min) / (max - min)) * (H - my * 2);   // menos hcp = más arriba
  const pts = hist.map((h, i) => [x(i), y(h.hcp)]);
  const linea = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join(" ");
  const area = `${linea} L${pts[pts.length - 1][0].toFixed(1)},${H - my} L${pts[0][0].toFixed(1)},${H - my} Z`;
  const primero = hist[0].hcp, ultimo = hist[hist.length - 1].hcp;
  const delta = ultimo - primero;
  const dia = (d) => String(d || "").slice(5).replace("-", "/");
  // con muchas fechas no caben todas las etiquetas: se muestran salteadas
  const paso = Math.ceil(hist.length / (enCelular ? 5 : 8));
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8, marginBottom: 6 }}>
        <div style={{ fontSize: 13, color: "#7a8780" }}>
          De <b style={{ color: C.ink }}>{primero}</b> a <b style={{ color: C.ink }}>{ultimo}</b> en {hist.length} {hist.length === 1 ? "ronda" : "rondas"}
          {delta !== 0 && (
            <span style={{ color: delta < 0 ? C.green : C.red, fontWeight: 700 }}>
              {" "}· {delta < 0 ? `bajaste ${Math.abs(delta)}` : `subiste ${delta}`}
            </span>
          )}
        </div>
        <div style={{ fontSize: 11.5, color: "#9aa69e" }}>más abajo en el gráfico = hándicap más alto</div>
      </div>
      <div style={{ overflowX: "auto" }}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", minWidth: enCelular ? 0 : 320, height: "auto", display: "block" }} role="img"
             aria-label={`Hándicap de ${primero} a ${ultimo} en ${hist.length} rondas`}>
          <path d={area} fill="rgba(45,106,79,.10)" />
          <path d={linea} fill="none" stroke={C.green} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          {pts.map(([px, py], i) => (
            <g key={i}>
              <circle cx={px} cy={py} r="4" fill="#fff" stroke={C.green} strokeWidth="2" />
              <text x={px} y={py - 10} textAnchor="middle" fontSize="12" fontWeight="700" fill={C.green}>{hist[i].hcp}</text>
              {(i % paso === 0 || i === hist.length - 1) && (
                <text x={px} y={H - 6} textAnchor="middle" fontSize="10.5" fill="#9aa69e">{dia(hist[i].date)}</text>
              )}
            </g>
          ))}
        </svg>
      </div>
      <div style={{ fontSize: 12, color: "#7a8780", marginTop: 8 }}>
        Hándicap con el que jugaste cada ronda, de la más antigua a la más reciente.
      </div>
    </div>
  );
}

/* Elegir una opción entre varias (comunidad, temporada): el mismo estilo que el
   selector de temporada de la comunidad, para que se lean igual. */
function Pildoras({ titulo, opciones, valor, onCambiar }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
      {titulo && <span style={{ fontSize: 12.5, fontWeight: 700, color: "#7a8780", textTransform: "uppercase", letterSpacing: .4 }}>{titulo}</span>}
      {opciones.map(([v, etiqueta]) => (
        <button key={v} onClick={() => onCambiar(v)} aria-pressed={v === valor} style={{
          border: `1.5px solid ${v === valor ? C.green : C.line}`, background: v === valor ? C.green : "#fff",
          color: v === valor ? C.cream : C.ink, borderRadius: 999, padding: "5px 14px", fontWeight: 700, fontSize: 13,
          cursor: "pointer", fontFamily: "'Spline Sans',sans-serif" }}>{etiqueta}</button>
      ))}
    </div>
  );
}

/* Cómo se juega una fecha con una vuelta cerrada, con el índice de cada hoyo en
   las dos pasadas, para que cualquiera vea de dónde salen sus strokes. */
function ExplicaRecorrido({ recorrido, cancha, plegado = false, abierta, onAlternar }) {
  // Dentro del evento va plegada: en el celular, abierta empujaba la pantalla
  // de anotar hacia abajo. Al crear la fecha va abierta, que es cuando se decide.
  // Dentro del evento el estado viene de afuera (`abierta` + `onAlternar`): el
  // encabezado del evento se vuelve a armar en cada cambio, y un estado propio
  // se perdería —se volvería a plegar sola— con cada golpe anotado.
  const [propia, setPropia] = useState(!plegado);
  const verla = abierta ?? propia;
  const alternar = onAlternar || (() => setPropia((v) => !v));
  const plegable = plegado || !!onAlternar;
  const link = { border: "none", background: "transparent", color: C.green, fontWeight: 700, cursor: "pointer", padding: 0, fontSize: 12.5, fontFamily: "'Spline Sans',sans-serif" };
  const c = canchaDeLaFecha(cancha, recorrido);
  if (!c || !c.hoyoReal) return null;
  if (!verla) {
    return (
      <div style={{ fontSize: 12.5, color: "#3a4a42", margin: "2px 0 8px" }}>
        Se juega {recorrido === "ida" ? "del 1 al 9" : "del 10 al 18"} dos veces y todos salen por el hoyo {hoyoDeSalida(recorrido)}.{" "}
        <button onClick={alternar} style={link}>¿Cómo se reparten los strokes? ▼</button>
      </div>
    );
  }
  const primera = Array.from({ length: 18 }, (_, h) => h).filter((h) => !c.segundaPasada[h]);
  const suSegunda = (h) => c.segundaPasada.findIndex((s, i) => s && c.hoyoReal[i] === c.hoyoReal[h]);
  const celda = { padding: "2px 0", textAlign: "center", minWidth: 24 };
  const titulo = { ...celda, textAlign: "left", paddingRight: 8, color: "#7a8780", fontWeight: 700, whiteSpace: "nowrap" };
  return (
    <div style={{ fontSize: 12.5, color: "#3a4a42", background: C.cream, border: `1px solid ${C.line}`, borderRadius: 12, padding: "10px 12px", margin: "2px 0 8px", lineHeight: 1.5 }}>
      Se juegan 18 hoyos pasando <b>dos veces</b> por el {recorrido === "ida" ? "1 al 9" : "10 al 18"}, y todos salen por el
      hoyo {hoyoDeSalida(recorrido)}. Los strokes van primero a los hoyos más difíciles: la primera pasada con el índice de
      la tarjeta y la segunda con el de al lado, así cada uno recibe exactamente los suyos. El Front es la primera
      pasada y el Back la segunda.
      <div style={{ overflowX: "auto", marginTop: 8 }}>
        <table style={{ borderCollapse: "collapse", fontSize: 12 }}>
          <tbody>
            <tr><td style={titulo}>Hoyo</td>{primera.map((h) => <td key={h} style={{ ...celda, fontWeight: 800 }}>{c.hoyoReal[h]}</td>)}</tr>
            <tr><td style={titulo}>Par</td>{primera.map((h) => <td key={h} style={celda}>{c.pars[h]}</td>)}</tr>
            <tr><td style={titulo}>SI 1ª pasada</td>{primera.map((h) => <td key={h} style={celda}>{c.strokes[h]}</td>)}</tr>
            <tr><td style={titulo}>SI 2ª pasada</td>{primera.map((h) => <td key={h} style={{ ...celda, color: C.gold, fontWeight: 700 }}>{c.strokes[suSegunda(h)]}</td>)}</tr>
          </tbody>
        </table>
      </div>
      {plegable && <button onClick={alternar} style={{ ...link, marginTop: 6 }}>Ocultar ▲</button>}
    </div>
  );
}

function PlayerView({ me, rounds, roundsStats, communities, players, courses: coursesProp, onSaveProfile, onChangePassword }) {
  const [openCardId, setOpenCardId] = useState(null);
  const enCelular = useMedia("(max-width: 680px)");
  const [anioJuego, setAnioJuego] = useState("todas");   // "Mi juego": todas las temporadas, o un año
  const [plataCom, setPlataCom] = useState(null);        // "Mi plata": comunidad elegida (null = la principal)
  const [plataTemp, setPlataTemp] = useState(null);      // "Mi plata": temporada elegida (null = la actual)
  const [holeCourse, setHoleCourse] = useState(null);
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState({ name: me.name || "", last: me.last || "", last2: me.last2 || "", birth: me.birth || "", hcp: me.hcp ?? "" });
  const [msg, setMsg] = useState("");
  const [pw, setPw] = useState({ a: "", b: "" });
  const [pwMsg, setPwMsg] = useState("");
  const [cambiandoPw, setCambiandoPw] = useState(false);
  const openEdit = () => { setF({ name: me.name || "", last: me.last || "", last2: me.last2 || "", birth: me.birth || "", hcp: me.hcp ?? "" }); setMsg(""); setEditing(true); };
  const save = async () => {
    if (!f.name.trim()) { setMsg("El nombre no puede quedar vacío."); return; }
    await onSaveProfile({ name: f.name.trim(), last: f.last.trim(), last2: f.last2.trim(), birth: f.birth, hcp: f.hcp === "" ? undefined : parseInt(f.hcp) });
    setEditing(false);
  };
  const savePassword = async () => {
    setPwMsg("");
    if (pw.a.length < MIN_PASS) { setPwMsg(`La contraseña debe tener al menos ${MIN_PASS} caracteres.`); return; }
    if (pw.a !== pw.b) { setPwMsg("Las contraseñas no coinciden."); return; }
    const err = await onChangePassword(pw.a);
    setPwMsg(err || "✓ Contraseña actualizada.");
    if (!err) { setPw({ a: "", b: "" }); setTimeout(() => setCambiandoPw(false), 1500); }
  };
  const courses = coursesProp || [];
  const porFechaDesc = masRecientePrimero;
  const cName = (id) => communities.find((c) => c.id === id)?.name || (id === "libre" ? "🕊️ Rondas libres" : "Comunidad");
  const cCur = (id) => communities.find((c) => c.id === id)?.currency || "S/.";
  const juegoEn = (r) => (r.teams || []).some((t) => t.players.some((p) => p.id === me.id));
  const rStats = roundsStats || rounds;   // incluye las tarjetas de las fechas previas a la app
  const byComm = playerMoneyByCommunity(me.id, rounds, communities);

  /* ===== MI PLATA: por comunidad y por temporada =====
     La plata no se suma entre comunidades: son grupos distintos, con valores de
     token distintos, y podrían jugar en monedas distintas. Antes había un
     "Balance total" que hacía justo eso; no significaba nada. */
  const fechasEn = (id) => (byComm.find((b) => b.communityId === id) || {}).rounds || 0;
  const misRondasApp = rounds.filter((r) => !r.soloTarjeta && r.results.rows.some((x) => x.id === me.id));
  const misComunidades = [...new Set([...byComm.map((b) => b.communityId), ...misRondasApp.map((r) => r.communityId || "libre")])]
    // Primero la que más jugaste; las rondas libres siempre al final.
    .sort((a, b) => (a === "libre") - (b === "libre") || fechasEn(b) - fechasEn(a) || cName(a).localeCompare(cName(b)));
  const comElegida = misComunidades.includes(plataCom) ? plataCom : misComunidades[0] || null;
  const temporadasCom = comElegida ? [...new Set([
    ...((byComm.find((b) => b.communityId === comElegida) || {}).temporadas || []).map((t) => t.temporada),
    ...misRondasApp.filter((r) => (r.communityId || "libre") === comElegida).map(temporadaDe),
  ])].filter((t) => t && t !== "—").sort((a, b) => (a < b ? 1 : -1)) : [];
  // Al cambiar de comunidad, si no jugaste ahí ese año, se va a su temporada más reciente.
  const tempElegida = temporadasCom.includes(plataTemp) ? plataTemp
    : temporadasCom.includes(temporadaActual()) ? temporadaActual() : temporadasCom[0] || null;
  const plata = comElegida && tempElegida ? miPlataEn(me.id, rounds, communities, comElegida, tempElegida) : null;
  const cur = comElegida ? cCur(comElegida) : "S/.";

  /* ===== MI JUEGO: de todas las comunidades juntas =====
     Tu juego es el mismo donde sea que juegues, así que acá sí se junta todo.
     Tiene su propio selector de año, que no toca la plata. */
  const aniosJuego = [...new Set([
    ...rStats.filter(juegoEn).map(temporadaDe),
    ...byComm.flatMap((b) => b.temporadas.map((t) => t.temporada)),
  ])].filter((t) => t && t !== "—").sort((a, b) => (a < b ? 1 : -1));
  const anio = anioJuego === "todas" || aniosJuego.includes(anioJuego) ? anioJuego : "todas";
  const rJuego = anio === "todas" ? rStats : rStats.filter((r) => temporadaDe(r) === anio);
  const stats = playerScoreStats(me.id, rJuego, courses);
  const hcpHist = playerHcpHistory(me.id, rJuego);
  // El hándicap de hoy es el de hoy: no depende del año que se esté mirando.
  const ultJugado = ultimoHcpJugado(me.id, rStats);
  const maxCat = Math.max(1, ...Object.values(stats.counts));
  // Fechas jugadas, contando también las de antes de usar la app.
  const enAnio = (b) => (anio === "todas" ? b : (b.temporadas.find((t) => t.temporada === anio) || { rounds: 0, histFechas: 0 }));
  const fechasJugadas = byComm.reduce((s, b) => s + enAnio(b).rounds, 0);
  const fechasAntes = byComm.reduce((s, b) => s + enAnio(b).histFechas, 0);

  // Tarjetas completas del jugador (18 hoyos): gross y neto por ronda
  const myCards = [...rJuego].sort(porFechaDesc).map((r) => {
    const course = courses.find((c) => c.id === r.courseId);
    let mp = null; r.teams.forEach((t) => t.players.forEach((p) => { if (p.id === me.id) mp = p; }));
    if (!mp || !course) return null;
    const filled = mp.gross.length === 18 && mp.gross.every((g) => g !== "" && g != null);
    if (!filled) return null;
    const grossTotal = mp.gross.reduce((s, g) => s + (parseInt(g) || 0), 0);
    const hcp = parseInt(mp.hcp) || 0;
    return { grossTotal, netTotal: grossTotal - hcp, date: r.date, hcp, courseName: course.name, previa: !!r.soloTarjeta };
  }).filter(Boolean);
  // Las evoluciones (gross/neto y hándicap) van al revés: de la más antigua a
  // la más reciente, que es como se lee un gráfico de progreso.
  const trend = [...myCards].reverse();
  const avg = (arr) => (arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(1);

  const Bloque = ({ titulo, sub }) => (
    <div style={{ margin: "26px 0 12px", paddingBottom: 8, borderBottom: `2px solid ${C.green}` }}>
      <div style={{ fontFamily: "'Fraunces'", fontWeight: 900, fontSize: 24, color: C.green }}>{titulo}</div>
      {sub && <div style={{ fontSize: 13, color: "#7a8780", marginTop: 2 }}>{sub}</div>}
    </div>
  );
  const Subtitulo = ({ children }) => (
    <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 18, color: C.green, marginBottom: 10 }}>{children}</div>
  );
  const etiquetaDato = { fontSize: 11.5, fontWeight: 700, color: "#7a8780", textTransform: "uppercase" };
  // Varios datos chicos en UNA tarjeta, en columnas parejas: cinco tarjetas
  // sueltas en dos columnas dejaban una sola colgando abajo.
  // `plantilla` reparte el ancho a mano: un número de fechas necesita menos
  // lugar que una cifra en soles, que en un celular angosto no entraba.
  const FilaDatos = ({ datos, columnas, plantilla }) => (
    <Card style={{ padding: "12px 14px", marginBottom: 12, display: "grid", gridTemplateColumns: plantilla || `repeat(${columnas}, minmax(0,1fr))`, gap: "12px 10px" }}>
      {datos.map(([t, v, color]) => (
        <div key={t} style={{ minWidth: 0 }}>
          <div style={{ ...etiquetaDato, fontSize: 11 }}>{t}</div>
          <div style={{ fontFamily: "'Fraunces'", fontWeight: 900, fontSize: enCelular ? 16 : 18, color: color || C.green, marginTop: 2, whiteSpace: "nowrap" }}>{v}</div>
        </div>
      ))}
    </Card>
  );
  const ordinal = (n) => `${n}º`;

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
        <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 24, color: C.green }}>Mi perfil</div>
        {!editing && <Btn variant="ghost" onClick={openEdit}>✏️ Editar mis datos</Btn>}
      </div>

      {editing && (
        <Card style={{ padding: 22, marginBottom: 18, border: `1.5px solid ${C.gold}` }}>
          <div style={{ fontWeight: 700, fontSize: 16, color: C.green, marginBottom: 14 }}>Editar mis datos</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Nombre*"><input style={inputStyle} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Apellido"><input style={inputStyle} value={f.last} onChange={(e) => setF({ ...f, last: e.target.value })} /></Field>
          </div>
          <Field label="Segundo apellido" hint="Si alguien más se llama igual que tú, esto es lo que los diferencia">
            <input style={inputStyle} value={f.last2} onChange={(e) => setF({ ...f, last2: e.target.value })} />
          </Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Fecha de nacimiento"><input style={dateStyle} type="date" value={f.birth} onChange={(e) => setF({ ...f, birth: e.target.value })} /></Field>
            <Field label="Hándicap actual" hint="Si eres hándicap positivo (+2), escríbelo como −2"><input style={inputStyle} type="number" step="1" value={f.hcp} onChange={(e) => setF({ ...f, hcp: e.target.value })} placeholder="ej. 12 · +2 se escribe -2" /></Field>
          </div>
          <div style={{ fontSize: 12.5, color: "#7a8780", marginTop: -4, marginBottom: 12 }}>
            Tu hándicap se usa como valor inicial cuando te suman a un grupo; el anotador puede ajustarlo el día de la ronda.
          </div>
          <Field label="Email"><input style={{ ...inputStyle, background: C.cream, color: "#7a8780" }} value={me.email || ""} disabled /></Field>
          {msg && <div style={{ color: C.red, fontSize: 13.5, fontWeight: 600, marginBottom: 10 }}>{msg}</div>}
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <Btn variant="ghost" onClick={() => setEditing(false)}>Cancelar</Btn>
            <Btn onClick={save}>Guardar cambios</Btn>
          </div>

        </Card>
      )}

      {/* La contraseña vivía escondida DENTRO de "Editar mis datos": nadie la
          encontraba y todos terminaban pidiendo el correo de recuperación, que
          es justo lo que falla. Ahora está a la vista, en su propia tarjeta. */}
      {onChangePassword && (
        <Card style={{ padding: 18, marginBottom: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 15, color: C.green }}>🔑 Mi contraseña</div>
              <div style={{ fontSize: 12.5, color: "#7a8780", marginTop: 2 }}>
                Cámbiala desde aquí cuando quieras. Es más rápido y seguro que pedir el correo de recuperación.
              </div>
            </div>
            {!cambiandoPw && <Btn variant="ghost" onClick={() => { setCambiandoPw(true); setPwMsg(""); }}>Cambiar contraseña</Btn>}
          </div>
          {cambiandoPw && (
            <div style={{ marginTop: 14 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <Field label="Nueva contraseña" hint={`Mínimo ${MIN_PASS} caracteres`}><input style={inputStyle} type="password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} /></Field>
                <Field label="Repetir"><input style={inputStyle} type="password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} /></Field>
              </div>
              {pwMsg && <div style={{ color: pwMsg.startsWith("✓") ? C.green : C.red, fontSize: 13.5, fontWeight: 600, marginBottom: 10 }}>{pwMsg}</div>}
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <Btn variant="ghost" onClick={() => { setCambiandoPw(false); setPw({ a: "", b: "" }); setPwMsg(""); }}>Cancelar</Btn>
                <Btn disabled={!pw.a || !pw.b} onClick={savePassword}>Actualizar contraseña</Btn>
              </div>
            </div>
          )}
        </Card>
      )}

      <Card style={{ padding: 18 }}>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: "#7a8780", textTransform: "uppercase" }}>Jugador</div>
        <div style={{ fontFamily: "'Fraunces'", fontSize: 22, fontWeight: 600, marginTop: 4 }}>{me.name} {me.last}</div>
        <div style={{ color: "#7a8780", fontSize: 13.5, marginTop: 2 }}>{me.email}</div>
        <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap" }}>
          {/* Si nunca cargó el hándicap en su perfil, se muestra con el que
              jugó la última vez, que es el que la app usa igual. */}
          <Chip tone="green">hcp {me.hcp ?? (ultJugado ? ultJugado.hcp : "—")}</Chip>
          {me.birth && <Chip tone="neutral">{me.birth}</Chip>}
        </div>
        {me.hcp == null && ultJugado && (
          <div style={{ fontSize: 11.5, color: C.gold, fontWeight: 700, marginTop: 6, lineHeight: 1.45 }}>
            Es el de tu última fecha ({fechaCorta(ultJugado.date)}). Cárgalo en tu perfil para que sea el tuyo.
          </div>
        )}
      </Card>

      {/* ================= MI PLATA ================= */}
      <Bloque titulo="Mi plata" sub="Por comunidad y por temporada. Son los mismos números del money list de cada comunidad." />
      {!comElegida ? (
        <Card style={{ padding: 22, color: "#7a8780", marginBottom: 22 }}>
          Todavía no jugaste ninguna fecha. Cuando juegues, aquí verás cuánto llevas en cada comunidad y en cada temporada.
        </Card>
      ) : (
        <>
          {misComunidades.length > 1 && (
            <Pildoras titulo="Comunidad" valor={comElegida} onCambiar={setPlataCom}
              opciones={misComunidades.map((id) => [id, cName(id)])} />
          )}
          <Pildoras titulo="Temporada" valor={tempElegida} onCambiar={setPlataTemp}
            opciones={temporadasCom.map((t) => [t, t])} />

          {/* El balance es EL número: va solo y grande, con el puesto al lado.
              Así entra aunque sea de cuatro cifras (+S/.1250.00). */}
          <Card style={{ padding: 16, margin: "6px 0 12px", display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 10 }}>
            <div>
              <div style={etiquetaDato}>Balance {tempElegida}{misComunidades.length === 1 ? ` · ${cName(comElegida)}` : ""}</div>
              <div style={{ fontFamily: "'Fraunces'", fontSize: 32, fontWeight: 900, lineHeight: 1.1, marginTop: 2, color: colorPlata(plata.total) }}>{money(plata.total, cur)}</div>
            </div>
            {plata.puesto != null && (
              <div style={{ textAlign: "right" }}>
                <div style={etiquetaDato}>Money list</div>
                <div style={{ fontFamily: "'Fraunces'", fontSize: 32, fontWeight: 900, lineHeight: 1.1, marginTop: 2, color: C.green }}>
                  {ordinal(plata.puesto)}<span style={{ fontFamily: "'Spline Sans',sans-serif", fontSize: 13.5, fontWeight: 600, color: "#7a8780" }}> de {plata.de}</span>
                </div>
              </div>
            )}
          </Card>
          <FilaDatos columnas={3} plantilla="minmax(0,.6fr) minmax(0,1fr) minmax(0,1fr)" datos={[
            ["Fechas", plata.fechas, C.ink],
            // El color sigue al signo: la "peor" fecha también puede haber sido ganadora.
            ["Mejor fecha", plata.mejor != null ? money(plata.mejor, cur) : "—", plata.mejor != null ? colorPlata(plata.mejor) : "#9aa69e"],
            ["Peor fecha", plata.peor != null ? money(plata.peor, cur) : "—", plata.peor != null ? colorPlata(plata.peor) : "#9aa69e"],
          ]} />
          {plata.histFechas > 0 && (
            <div style={{ fontSize: 12, color: "#7a8780", marginBottom: 18, lineHeight: 1.5 }}>
              Incluye {money(plata.hist, cur)} de {plata.histFechas} {plata.histFechas === 1 ? "fecha jugada" : "fechas jugadas"} antes
              de usar la app. De esas fechas no está el detalle de cómo se repartió la plata, así que «Mejor» y «Peor» y la lista
              de abajo solo miran lo jugado en la app.
            </div>
          )}

          {/* El Medal es un concurso de la comunidad: va con su plata */}
          {(() => {
            const medal = playerMedalHistory(me.id, plata.rondas);
            if (!medal.length) return null;
            const ganados = medal.filter((m) => m.ganó).length;
            const mejor = Math.min(...medal.map((m) => m.neto ?? Infinity));
            return (
              <>
                <Subtitulo>Medal</Subtitulo>
                <Card style={{ overflow: "hidden", marginBottom: 22 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1.5fr .7fr .8fr .8fr", background: C.greenDeep, color: C.lime, fontWeight: 700, fontSize: 12.5, padding: "10px 14px" }}>
                    <div>Fecha</div><div style={{ textAlign: "right" }}>Neto</div><div style={{ textAlign: "center" }}>Resultado</div><div style={{ textAlign: "right" }}>Caminos</div>
                  </div>
                  {medal.map((m, i) => (
                    <div key={i} style={{ display: "grid", gridTemplateColumns: "1.5fr .7fr .8fr .8fr", padding: "10px 14px", alignItems: "center", borderTop: `1px solid ${C.line}`, background: i % 2 ? C.cream : C.paper }}>
                      <div><div style={{ fontWeight: 600, fontSize: 13.5 }}>{m.name}</div><div style={{ fontSize: 11.5, color: "#9aa69e" }}>{m.date}</div></div>
                      <div style={{ textAlign: "right", fontWeight: 800, fontFamily: "'Fraunces'" }}>{m.neto ?? "—"}</div>
                      <div style={{ textAlign: "center", fontSize: 12.5 }}>{m.anulado ? <Chip tone="neutral">Anulado</Chip> : m.ganó ? <Chip tone="gold">🏆 Ganado</Chip> : "—"}</div>
                      <div style={{ textAlign: "right", fontWeight: 700, color: m.tokens > 0 ? C.green : m.tokens < 0 ? C.red : "#9aa69e" }}>{fmtTokSigned(m.tokens)}</div>
                    </div>
                  ))}
                  <div style={{ padding: "11px 14px", borderTop: `2px solid ${C.green}`, background: C.creamDk, fontSize: 13, fontWeight: 700, color: C.green }}>
                    {ganados} {ganados === 1 ? "Medal ganado" : "Medales ganados"} de {medal.length} · mejor neto {Number.isFinite(mejor) ? mejor : "—"}
                  </div>
                </Card>
              </>
            );
          })()}

          <Subtitulo>Mis fechas</Subtitulo>
          {plata.rondas.length === 0 && (
            <Card style={{ padding: 18, color: "#7a8780", marginBottom: 22 }}>
              {plata.histFechas > 0
                ? `En ${tempElegida} solo tienes fechas de antes de usar la app; de esas no hay detalle fecha por fecha.`
                : `No jugaste fechas en ${tempElegida} en esta comunidad.`}
            </Card>
          )}
          {plata.rondas.map((r) => {
            const c = communities.find((x) => x.id === r.communityId);
            const myRow = r.results.rows.find((x) => x.id === me.id);
            // La tarjeta de ESA fecha: si se jugó una vuelta dos veces, con sus hoyos reales.
            const course = canchaDe(courses, r);
            const isOpen = openCardId === r.id;
            const fSum = (arr, a, b) => arr.slice(a, b).reduce((s, v) => s + (parseInt(v) || 0), 0);
            return (
              <Card key={r.id} style={{ padding: 14, marginBottom: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 700 }}>{r.eventName || cName(r.communityId)} · {r.date} {r.results.simple && <Chip tone="neutral">Ronda simple</Chip>}</div>
                    <div style={{ color: "#7a8780", fontSize: 13 }}>{course?.name || ""}{esPorVuelta(r.recorrido) ? ` · ${RECORRIDOS[r.recorrido].corto.toLowerCase()}` : ""} · {r.results.rows.length} jugadores</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    {r.results.simple ? (
                      <>
                        <div style={{ fontSize: 12, color: "#7a8780" }}>Tu tarjeta</div>
                        <div style={{ fontWeight: 800, color: C.green }}>{myRow.grossTotal} gross · {myRow.netTotal} neto</div>
                      </>
                    ) : (
                      <>
                        <div style={{ fontSize: 12, color: "#7a8780" }}>Tu resultado</div>
                        <div style={{ fontWeight: 800, color: myRow.totalMoney >= 0 ? C.green : C.red }}>{money(myRow.totalMoney, c?.currency)}</div>
                      </>
                    )}
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
                  {course ? (
                    <button onClick={() => setOpenCardId(isOpen ? null : r.id)} style={{ border: "none", background: "transparent", color: C.green, fontWeight: 700, cursor: "pointer", fontSize: 12.5, fontFamily: "'Spline Sans',sans-serif", padding: 0 }}>
                      {isOpen ? "Ocultar tarjetas ▲" : "Ver tarjetas de la ronda ▼"}
                    </button>
                  ) : <span />}
                  <ShareRoundBtn round={r} communityName={c?.name} courseName={course?.name} currency={c?.currency || "S/."} />
                </div>
                {isOpen && course && (() => {
                  const guestIds = new Set((r.guests || []).map((x) => x.id));
                  const rowsOf = r.teams.flatMap((t) => t.players.map((p) => ({ ...p, teamId: t.id, guest: guestIds.has(p.id) || (r.results.rows.find((x) => x.id === p.id) || {}).guest })));
                  return (
                    <div style={{ overflowX: "auto", marginTop: 8, borderTop: `1px solid ${C.line}`, paddingTop: 8 }}>
                      <table style={{ borderCollapse: "collapse", fontSize: 12, minWidth: 26 * 21 + 120 }}>
                        <tbody>
                          <tr>
                            <td style={{ padding: "3px 8px", color: "#7a8780", fontWeight: 700, textAlign: "left", minWidth: 110 }}>Hoyo</td>
                            {course.pars.map((_, h) => <td key={h} title={nombreHoyo(course, h)} style={{ padding: "3px 0", textAlign: "center", color: "#7a8780", fontWeight: 700, minWidth: 26,
                              background: esSegundaPasada(course, h) ? "rgba(212,168,67,.16)" : "transparent" }}>{nroHoyo(course, h)}</td>)}
                            <td style={{ padding: "3px 6px", fontWeight: 700, color: "#7a8780", textAlign: "center" }}>F</td>
                            <td style={{ padding: "3px 6px", fontWeight: 700, color: "#7a8780", textAlign: "center" }}>B</td>
                            <td style={{ padding: "3px 8px", fontWeight: 700, color: "#7a8780", textAlign: "center" }}>Tot</td>
                          </tr>
                          <tr style={{ background: C.cream }}>
                            <td style={{ padding: "3px 8px", fontWeight: 600, textAlign: "left" }}>Par</td>
                            {course.pars.map((p, h) => <td key={h} style={{ padding: "3px 0", textAlign: "center" }}>{p}</td>)}
                            <td style={{ padding: "3px 6px", textAlign: "center" }}>{course.pars.slice(0, 9).reduce((a, b) => a + b, 0)}</td>
                            <td style={{ padding: "3px 6px", textAlign: "center" }}>{course.pars.slice(9).reduce((a, b) => a + b, 0)}</td>
                            <td style={{ padding: "3px 8px", fontWeight: 700, textAlign: "center" }}>{course.pars.reduce((a, b) => a + b, 0)}</td>
                          </tr>
                          {rowsOf.map((p) => {
                            const mine = p.id === me.id;
                            return (
                              <tr key={p.id} style={{ borderTop: `1px solid ${C.line}`, background: mine ? "rgba(212,168,67,.10)" : "transparent" }}>
                                <td style={{ padding: "3px 8px", fontWeight: mine ? 800 : 600, textAlign: "left", whiteSpace: "nowrap" }}>
                                  {mine ? "★ " : ""}{p.name}{p.guest ? " 🎟️" : ""} <span style={{ color: "#9aa69e", fontWeight: 500 }}>({p.hcp})</span>
                                </td>
                                {p.gross.map((g, h) => {
                                  const v = parseInt(g);
                                  const col = !v ? "#9aa69e" : v < course.pars[h] ? "#3fa46a" : v > course.pars[h] ? C.red : C.ink;
                                  return <td key={h} style={{ padding: "3px 0", textAlign: "center", fontWeight: 700, color: col }}>{g ?? "·"}</td>;
                                })}
                                <td style={{ padding: "3px 6px", textAlign: "center" }}>{fSum(p.gross, 0, 9)}</td>
                                <td style={{ padding: "3px 6px", textAlign: "center" }}>{fSum(p.gross, 9, 18)}</td>
                                <td style={{ padding: "3px 8px", fontWeight: 800, textAlign: "center" }}>{fSum(p.gross, 0, 18)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      <div style={{ fontSize: 12, color: "#7a8780", marginTop: 6 }}>
                        Tarjeta completa de la ronda: todos los jugadores{(r.guests || []).length ? ", incluidos los invitados (🎟️)" : ""}. Entre paréntesis, el hándicap con el que jugó cada uno.
                        {course.recorrido && <> Se jugó {RECORRIDOS[course.recorrido].corto.toLowerCase()}: los hoyos marcados en dorado son la segunda pasada.</>}
                      </div>
                    </div>
                  );
                })()}
              </Card>
            );
          })}
        </>
      )}

      {/* ================= MI JUEGO ================= */}
      <Bloque titulo="Mi juego" sub="De todas tus comunidades juntas: tu juego es el mismo donde sea que juegues." />
      {aniosJuego.length > 1 && (
        <Pildoras titulo="Temporada" valor={anio} onCambiar={setAnioJuego}
          opciones={[["todas", "Todas"], ...aniosJuego.map((t) => [t, t])]} />
      )}

      <div style={{ fontSize: 14, color: C.ink, margin: "2px 0 12px" }}>
        <b style={{ fontFamily: "'Fraunces'", fontSize: 20, color: C.green }}>{fechasJugadas}</b>{" "}
        {fechasJugadas === 1 ? "ronda jugada" : "rondas jugadas"}{anio === "todas" ? "" : ` en ${anio}`}
        {fechasAntes > 0 && <span style={{ color: "#9aa69e" }}> · {fechasJugadas - fechasAntes} en la app, {fechasAntes} antes de usarla</span>}
      </div>
      {myCards.length > 0 && (
        <FilaDatos columnas={2} datos={[
          ["Mejor gross", Math.min(...myCards.map((c) => c.grossTotal))],
          ["Promedio gross", avg(myCards.map((c) => c.grossTotal))],
          ["Mejor neto", Math.min(...myCards.map((c) => c.netTotal))],
          ["Promedio neto", avg(myCards.map((c) => c.netTotal))],
        ]} />
      )}
      <div style={{ height: 10 }} />

      {/* ESTADÍSTICAS DE JUEGO */}
      <Subtitulo>Estadísticas de juego</Subtitulo>
      {stats.holes === 0 ? (
        <Card style={{ padding: 22, color: "#7a8780", marginBottom: 22 }}>
          {anio === "todas"
            ? "Tus estadísticas (hoyos en uno, albatros, eagles, birdies, pares, bogeys, dobles, +dobles) aparecerán aquí cuando juegues una ronda en la que estés incluido."
            : `No hay tarjetas tuyas de ${anio}.`}
        </Card>
      ) : (
        <Card style={{ padding: 18, marginBottom: 22 }}>
          <div style={{ fontSize: 13, color: "#7a8780", marginBottom: 12 }}>Sobre {stats.holes} hoyos jugados{anio === "todas" ? "" : ` en ${anio}`}</div>
          <div style={{ display: "grid", gap: 9 }}>
            {SCORE_CATS.map(([key, label, color]) => {
              const n = stats.counts[key];
              const pct = Math.round((n / stats.holes) * 100);
              return (
                <div key={key} style={{ display: "grid", gridTemplateColumns: "140px 1fr 70px", alignItems: "center", gap: 10 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600 }}>{label}</div>
                  <div style={{ background: C.creamDk, borderRadius: 999, height: 16, overflow: "hidden" }}>
                    <div style={{ width: `${(n / maxCat) * 100}%`, height: "100%", background: color, borderRadius: 999, minWidth: n > 0 ? 6 : 0 }} />
                  </div>
                  <div style={{ textAlign: "right", fontSize: 13, fontWeight: 700 }}>{n} <span style={{ color: "#9aa69e", fontWeight: 500 }}>· {pct}%</span></div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* GROSS Y NETO, ronda por ronda: barra gross con la porción neta marcada */}
      {trend.length > 1 && (
        <>
          <Subtitulo>Gross y neto</Subtitulo>
          <Card style={{ padding: 18, marginBottom: 22, overflowX: "auto" }}>
            <div style={{ fontSize: 13, color: "#7a8780", marginBottom: 14 }}>Ronda por ronda · barra completa = gross, tramo oscuro = neto</div>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 10, minHeight: 130 }}>
              {trend.map((c, i) => {
                const max = Math.max(...trend.map((x) => x.grossTotal));
                const h = Math.round((c.grossTotal / max) * 110);
                const hn = Math.round((c.netTotal / c.grossTotal) * h);
                return (
                  <div key={i} style={{ textAlign: "center", minWidth: 48 }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: C.green, marginBottom: 3 }}>{c.grossTotal}</div>
                    <div title={`${c.date} · ${c.courseName} · gross ${c.grossTotal} · neto ${c.netTotal}`}
                      style={{ height: h, background: "rgba(63,164,106,.35)", borderRadius: "6px 6px 0 0", display: "flex", alignItems: "flex-end", overflow: "hidden" }}>
                      <div style={{ width: "100%", height: hn, background: C.green }} />
                    </div>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: C.gold }}>{c.netTotal}</div>
                    <div style={{ fontSize: 10.5, color: "#9aa69e" }}>{(c.date || "").slice(5)}</div>
                  </div>
                );
              })}
            </div>
          </Card>
        </>
      )}

      {/* RENDIMIENTO HOYO POR HOYO */}
      {(() => {
        const canchasJugadas = [...new Set(rJuego.filter(juegoEn).map((r) => r.courseId))]
          .map((id) => courses.find((c) => c.id === id)).filter(Boolean);
        if (!canchasJugadas.length) return null;
        const elegida = canchasJugadas.some((c) => c.id === holeCourse) ? holeCourse : canchasJugadas[0].id;
        const hs = playerHoleStats(me.id, rJuego, elegida, courses);
        if (!hs) return null;
        const peor = Math.max(...hs.hoyos.map((h) => (h.vsPar == null ? -99 : h.vsPar)));
        return (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
              <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 18, color: C.green }}>Hoyo por hoyo</div>
              {canchasJugadas.length > 1 && (
                <select style={{ ...inputStyle, width: "auto", padding: "7px 10px", marginBottom: 0 }} value={elegida} onChange={(e) => setHoleCourse(e.target.value)}>
                  {canchasJugadas.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
            </div>
            <Card style={{ padding: 18, marginBottom: 22, overflowX: "auto" }}>
              <div style={{ fontSize: 13, color: "#7a8780", marginBottom: 14 }}>
                Promedio contra el par en {hs.course.name} · {hs.vueltas} {hs.vueltas === 1 ? "vuelta" : "vueltas"}. Las barras hacia arriba son los hoyos que te cuestan.
              </div>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 5, minWidth: 18 * 34 }}>
                {hs.hoyos.map((h) => {
                  const v = h.vsPar == null ? 0 : h.vsPar;
                  const alto = Math.round((Math.abs(v) / Math.max(0.5, peor)) * 70);
                  const esPeor = v > 0 && Math.abs(v - peor) < 1e-9;
                  return (
                    <div key={h.hoyo} style={{ textAlign: "center", flex: 1, minWidth: 29 }} title={`Hoyo ${h.hoyo} · par ${h.par} · SI ${h.si} · ${h.veces} vez(ces)`}>
                      <div style={{ fontSize: 10.5, fontWeight: 800, color: v > 0 ? C.red : v < 0 ? "#3fa46a" : "#9aa69e" }}>{v > 0 ? "+" : ""}{v.toFixed(1)}</div>
                      <div style={{ height: 74, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
                        <div style={{ height: alto, background: esPeor ? C.red : v > 0 ? "rgba(180,69,47,.45)" : "#3fa46a", borderRadius: "4px 4px 0 0" }} />
                      </div>
                      <div style={{ fontSize: 11, fontWeight: 700, borderTop: `1px solid ${C.line}`, paddingTop: 3 }}>{h.hoyo}</div>
                      <div style={{ fontSize: 9.5, color: "#9aa69e" }}>par {h.par}</div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </>
        );
      })()}

      {/* MOVIMIENTO DE HÁNDICAP */}
      {hcpHist.length > 0 && (
        <>
          <Subtitulo>Movimiento de hándicap</Subtitulo>
          <Card style={{ padding: 18, marginBottom: 22 }}>
            <GraficoHcp hist={hcpHist} />
          </Card>
        </>
      )}
    </div>
  );
}

/* Selector del hoyo de salida de un grupo (1 o 10), reutilizable */
function SalidaEditable({ start, onChange, compacto = false }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: compacto ? 0 : 10 }}>
      <span style={{ fontSize: 12, fontWeight: 700, color: "#7a8780", textTransform: "uppercase", letterSpacing: .3 }}>Salida</span>
      {[1, 10].map((h) => (
        <button key={h} onClick={() => onChange(h)} style={{
          border: `1.5px solid ${start === h ? C.green : C.line}`, cursor: "pointer", borderRadius: 8,
          padding: compacto ? "4px 10px" : "5px 13px", fontWeight: 700, fontSize: 12.5,
          fontFamily: "'Spline Sans',sans-serif",
          background: start === h ? C.green : "#fff", color: start === h ? C.cream : C.green }}>Hoyo {h}</button>
      ))}
      <span style={{ fontSize: 11.5, color: "#9aa69e" }}>¿Salieron por el otro nueve? Cámbialo aquí.</span>
    </div>
  );
}

/* ---------------- GESTOR DE EVENTOS (inscripción → grupos → juego → consolidación) ---------------- */
/* mode: "admin" = gestión desde la comunidad (sin llenado de scores);
   "play" = anotación de scores desde Iniciar Ronda. */
function EventManager({ event, community: comunidadBase, courses, players, me, setEvents, onSaveRound, onDeleteRound, onClose, mode = "admin", rounds = [], roundsStats = null }) {
  // La comunidad con las reglas de ESTE evento, si tiene propias. Todo lo de
  // abajo —strokes al anotar, resumen en vivo, consolidar— las toma de aquí.
  const community = conReglasDelEvento(comunidadBase, event);
  // Para el hándicap de arranque valen todas las tarjetas, también las fechas
  // anteriores a la app: es de donde sale "con cuánto jugó la última vez".
  const tarjetas = roundsStats || rounds;
  const cancha = courses.find((c) => c.id === event.courseId) || courses[0];
  // La tarjeta de ESTA fecha. Si hay una vuelta cerrada por mantenimiento, son
  // 18 casillas pasando dos veces por la abierta (ver canchaDeLaFecha). Todo lo
  // de abajo —anotar, en vivo, consolidar, auditar— usa esta.
  const course = canchaDeLaFecha(cancha, event.recorrido);
  // Con una sola vuelta abierta todos salen por ella: la salida no se elige.
  const fija = salidaFija(event.recorrido);
  const salidaDe = (g) => fija ?? g.start;
  const admin = isAdmin(community, me.id);
  /* Organiza la fecha quien la creó (un miembro, si la comunidad lo permite)
     y cualquier administrador: inscribe, cierra la inscripción, arma los
     grupos, elige anotadores, sortea y consolida. Reabrir una fecha ya
     cerrada y la auditoría siguen siendo solo del administrador. */
  const organiza = admin || (!!event.createdBy && event.createdBy === me.id);
  const nombreOrganizador = event.createdBy ? resolveName(event.createdBy, players) : "";
  /* _rev crece con cada cambio: en la fusión entre celulares gana la versión
     más nueva. El parche puede ser una FUNCIÓN del evento vigente, y esa es la
     forma correcta cuando lo nuevo se calcula a partir de lo anterior: si dos
     toques caen antes de que la pantalla se vuelva a dibujar, el segundo leería
     el evento viejo y borraría lo del primero (un score que "no se guardó"). */
  const updateEvent = (patch) => setEvents((prev) => prev.map((e) => {
    if (e.id !== event.id) return e;
    const p = typeof patch === "function" ? patch(e) : patch;
    return { ...e, ...p, _rev: (e._rev || 0) + 1 };
  }));
  const STATUS = { inscripcion: "Inscripción abierta", grupos: "Armando grupos", jugando: "En juego", cerrado: "Cerrado" };
  const registered = event.registered || [];
  // En juego, un grupo que se quedó sin nadie (a todos se los pasó a otro) ya no
  // existe: ni se muestra ni frena la consolidación. Al armar los grupos sí se ve.
  const groups = event.status === "jugando" ? conGente(event) : (event.groups || []);
  const [scoringGroup, setScoringGroup] = useState(null);
  const [entryMode, setEntryMode] = useState("hole"); // "hole" = hoyo por hoyo · "matrix" = tarjeta completa
  const [loanStep, setLoanStep] = useState(false);    // elección del jugador prestado al consolidar
  const [loanChoices, setLoanChoices] = useState({}); // {groupId: playerId}
  const [editHcps, setEditHcps] = useState(false);    // editor de hándicaps en la pantalla de anotación
  const [cambio, setCambio] = useState(null);         // panel «Cambiar jugador» abierto: { gid, sale, entra, vez }
  const [guestName, setGuestName] = useState("");     // invitado a agregar (no es de la comunidad)
  const [verIndices, setVerIndices] = useState(false);  // la tablita de índices de una fecha por vuelta
  /* Al confirmar los grupos la pantalla cambia entera y «Compartir los grupos» quedaba más
     abajo de lo que se ve en un celular: se lleva la vista hasta ahí. */
  const [vecesConfirmados, setVecesConfirmados] = useState(0);
  const cajaCompartir = useRef(null);
  useEffect(() => { if (vecesConfirmados && cajaCompartir.current) cajaCompartir.current.scrollIntoView({ block: "center" }); }, [vecesConfirmados]);

  const eventGuests = event.guests || [];
  const guestIdSet = new Set(eventGuests.map((g) => g.id));
  const memberPool = miembrosAlfabetico(community, players).map((id) => ({ id, name: resolveName(id, players) }));

  /* ---- ANOTADOR DEL GRUPO ----
     Anota UNA sola persona por grupo. Tiene que tener cuenta: un invitado no
     entra a la app, así que si quedaba designado nadie podía anotar. */
  const tieneCuenta = (pid) => players.some((p) => p.id === pid && (p.cuenta || p.email));
  const anotadoresPosibles = (g) => {
    const delGrupo = (g.playerIds || []).filter(tieneCuenta).map((id) => ({ id, name: resolveName(id, players) }));
    // Quien organiza (o un administrador) siempre puede tomarlo: si el anotador
    // designado no llegó, alguien tiene que poder anotar o la ronda queda trabada.
    if (organiza && !delGrupo.some((o) => o.id === me.id)) delGrupo.push({ id: me.id, name: resolveName(me.id, players) + (admin ? " (admin)" : " (organizas)") });
    return delGrupo.length ? delGrupo : [{ id: me.id, name: resolveName(me.id, players) + " (tú)" }];
  };
  const anotadorValido = (g) => !!g.scorerId && (tieneCuenta(g.scorerId) || g.scorerId === me.id);
  // Puede escribir el anotador designado. El admin NO escribe por encima de
  // él: si hace falta, primero se pone como anotador (un clic). La excepción
  // es un grupo sin anotador válido, para que la ronda no quede trabada.
  /* Quien puede anotar, anota, sin importar por dónde entró a la fecha. Antes
     se exigía además haber llegado por "Iniciar Ronda": si el anotador abría su
     fecha desde Comunidad → Eventos → Gestionar, veía la tarjeta pero no podía
     escribir, sin ninguna explicación. El permiso lo da esta función, no la
     puerta por la que se entró. */
  const puedeAnotar = (g) => g.scorerId === me.id || (organiza && !anotadorValido(g));
  // Agrega un invitado: entra al evento (inscrito) pero se marca como invitado
  // para NO contar en la money list acumulada (solo en las cuentas del día).
  const addGuest = () => {
    const name = guestName.trim(); if (!name) return;
    const id = "eguest" + Date.now();
    updateEvent({ guests: [...eventGuests, { id, name, guest: true }], registered: [...registered, id], regAt: { ...(event.regAt || {}), [id]: Date.now() } });
    setGuestName("");
  };
  const groupPlayerIds = (gid) => groups.filter((g) => g.id !== gid).flatMap((g) => g.playerIds);

  /* Corregir el hoyo de salida ya con los grupos armados. Los scores están
     guardados por número de hoyo, así que no se mueven: lo que cambia es qué
     nueve cuenta como Front y cuál como Back, y con eso los caminos. */
  const cambiarSalida = (g, hoyo) => {
    if (g.start === hoyo) return;
    const conScores = Object.values(g.scores || {}).some((arr) => (arr || []).some((v) => v !== "" && v != null));
    if (conScores && !window.confirm(
      `¿Cambiar la salida del Grupo ${g.id} al hoyo ${hoyo}?\n\nLos golpes anotados no se tocan, pero cambia qué hoyos cuentan como Front y cuáles como Back, así que los resultados se recalculan.`
    )) return;
    setGroup(g.id, { start: hoyo });
  };

  // ---- inscripción ----
  const toggleRegister = (pid) => {
    const has = registered.includes(pid);
    if (has) { unregister(pid); return; }
    // se guarda la hora: el orden de inscripción define la prioridad y así
    // sobrevive a que dos celulares inscriban gente a la vez
    updateEvent({ registered: [...registered, pid], regAt: { ...(event.regAt || {}), [pid]: Date.now() } });
  };
  // Retira a un inscrito (miembro o invitado): lo saca de la lista y de su grupo
  // si ya estaba asignado. Lo que anotaron los demás no se toca.
  const unregister = (pid) => {
    const name = resolveName(pid, players);
    const enGrupo = groups.some((g) => g.playerIds.includes(pid));
    const conScores = groups.some((g) => g.playerIds.includes(pid) && hayGolpes(g.scores[pid]));
    const losDemas = hayScores ? "\n\nLo que ya anotaron los demás no se toca." : "";
    const aviso = conScores
      ? `${name} ya tiene golpes anotados, que dejarán de contar. ¿Retirarlo del evento?${losDemas}`
      : enGrupo ? `${name} ya está en un grupo. ¿Retirarlo del evento?${losDemas}` : null;
    if (aviso && !window.confirm(aviso)) return;
    updateEvent((ev) => ({
      ...cambiarDeGrupo(ev, { [pid]: null }),
      registered: (ev.registered || []).filter((x) => x !== pid),
      unregAt: { ...(ev.unregAt || {}), [pid]: Math.max(Date.now(), ((ev.regAt || {})[pid] || 0) + 1) },
      guests: (ev.guests || []).filter((g) => g.id !== pid),
    }));
  };

  // ---- grupos ----
  const addGroup = () => updateEvent({ groups: [...groups, { id: (groups.at(-1)?.id || 0) + 1, start: 1, playerIds: [], hcps: {}, scorerId: null, loanPlayerId: null, dropPlayerId: null, scores: {} }] });
  // `patch` puede ser una función del grupo vigente, para no partir de una copia vieja.
  const setGroup = (gid, patch) => updateEvent((ev) => ({
    groups: (ev.groups || []).map((g) => (g.id === gid ? { ...g, ...(typeof patch === "function" ? patch(g) : patch) } : g)),
  }));
  const removeGroup = (gid) => {
    const g = groups.find((x) => x.id === gid);
    if (g.playerIds.some((pid) => hayGolpes(g.scores[pid]))) {
      window.alert(`El Grupo ${gid} ya tiene golpes anotados y se perderían.\n\nSi ese grupo no va, pasa a sus jugadores a otro: toca su nombre aquí y después en el otro grupo. Se llevan sus golpes.`);
      return;
    }
    updateEvent((ev) => {
      const sinGente = cambiarDeGrupo(ev, Object.fromEntries(g.playerIds.map((pid) => [pid, null])));
      return { ...sinGente, groups: sinGente.groups.filter((x) => x.id !== gid) };
    });
  };
  /* Grupos al azar, con la regla de armado de la comunidad (armarGruposAlAzar).
     Cada grupo sale con los hándicaps de arranque y un anotador con cuenta:
     quien organiza, si le tocó en ese grupo; si no, el primero con cuenta que
     salió en el sorteo. Todo se puede cambiar a mano antes de confirmar. */
  const armarAlAzar = () => {
    if (hayScores) return;   // con golpes anotados no se rearma: se perderían
    const conGente = groups.some((g) => g.playerIds.length > 0);
    if (conGente && !window.confirm("¿Armar los grupos al azar?\n\nSe reemplaza el armado actual: jugadores, anotadores y salidas.")) return;
    const { grupos: listas } = armarGruposAlAzar(registered, modoArmado(community));
    const ahora = Date.now();
    const nuevos = listas.map((ids, i) => {
      const hcps = {}, hcpsAt = {};
      ids.forEach((pid) => { hcps[pid] = hcpInicial(pid, players, tarjetas).hcp; hcpsAt[pid] = ahora; });
      const scorerId = ids.includes(me.id) ? me.id : (ids.find(tieneCuenta) || me.id);
      return { id: i + 1, start: 1, playerIds: ids, hcps, hcpsAt, scorerId, loanPlayerId: null, dropPlayerId: null, fueraGvG: null, drawnOrder: null, drawnMode: null, scores: {} };
    });
    // Si antes se había cambiado a alguien a mano, ese cambio ya no vale: todos van donde salió el sorteo.
    const antes = event.lugarAt || {};
    const lugarAt = Object.keys(antes).length === 0 ? null : Object.fromEntries([...new Set([...Object.keys(antes), ...registered])].map((pid) =>
      [pid, { g: (nuevos.find((g) => g.playerIds.includes(pid)) || { id: null }).id, t: Math.max(ahora, ((antes[pid] || {}).t || 0) + 1) }]));
    updateEvent({ status: "grupos", groups: nuevos, ...(lugarAt ? { lugarAt } : {}), armadoAlAzar: { por: me.id, el: new Date().toISOString() } });
  };
  // Se entra con el hándicap de la última fecha jugada; si nunca jugó, con el de
  // su perfil, y recién si tampoco lo tiene, en cero.
  const hcpDe = (pid) => hcpInicial(pid, players, tarjetas).hcp;
  // Un grupo admite hasta 5 y nadie puede estar en dos grupos a la vez.
  const cabeEnGrupo = (gid, pid) => {
    const g = groups.find((x) => x.id === gid);
    if (!g || g.playerIds.includes(pid)) return true;   // sacarlo siempre se puede
    return g.playerIds.length < 5 && !groupPlayerIds(gid).includes(pid);
  };
  const toggleGroupPlayer = (gid, pid) => {
    if (!cabeEnGrupo(gid, pid)) return;
    updateEvent((ev) => {
      const g = (ev.groups || []).find((x) => x.id === gid);
      return g ? cambiarDeGrupo(ev, { [pid]: g.playerIds.includes(pid) ? null : gid }, { hcpDe }) : {};
    });
  };
  /* ---- con la fecha en juego: cambiar a uno, sacarlo o pasarlo de grupo ---- */
  const abrirCambio = (gid, sale = "", entra = "") => setCambio({ gid, sale, entra, vez: Date.now() });
  // Si salió el que anotaba: quien entra en su lugar o, si no tiene cuenta, otro
  // del grupo que tenga (o quien hace el cambio).
  const quienAnotaria = (ids, entra) => (entra && tieneCuenta(entra) ? entra : ids.find(tieneCuenta) || me.id);
  const otroAnota = (x) => quienAnotaria(x.playerIds);
  const confirmarCambio = (g, { sale, entra, destino, invitado }) => {
    const ahora = Date.now();
    if (entra === NADIE) updateEvent((ev) => noLlego(ev, sale, { ahora, anotadorDe: otroAnota }));
    else if (destino != null) updateEvent((ev) => cambiarDeGrupo(ev, { [sale]: destino }, { ahora, hcpDe, anotadorDe: otroAnota, sellar: true }));
    else updateEvent((ev) => {
      const r = cambiarDeGrupo(ev, { [sale]: null, [entra]: g.id }, { ahora, hcpDe, sellar: true, anotadorDe: (x) => quienAnotaria(x.playerIds, entra) });
      // Ocupa el lugar de quien salió: el orden arma las parejas mientras no se sorteen.
      const orden = ((ev.groups || []).find((x) => x.id === g.id) || g).playerIds.map((id) => (id === sale ? entra : id));
      return { ...r, groups: r.groups.map((x) => (x.id === g.id ? { ...x, playerIds: orden } : x)),
        // Queda inscrito con su hora: si antes se había dado de baja, sin ella la
        // fusión con otro celular lo volvía a sacar de la lista.
        ...((ev.registered || []).includes(entra) ? {} : { registered: [...(ev.registered || []), entra],
          regAt: { ...(ev.regAt || {}), [entra]: Math.max(ahora, ((ev.unregAt || {})[entra] || 0) + 1) },
          ...(invitado ? { guests: [...(ev.guests || []), invitado] } : {}) }) };
    });
    // Pasando a los que quedaron en un grupo corto, se sigue con el que falta.
    const quedan = g.playerIds.filter((id) => id !== sale);
    const despues = groups.map((x) => (x.id === destino ? { ...x, playerIds: [...x.playerIds, sale] } : x));
    const sigue = destino != null && quedan.length > 0 && quedan.length < 3 && arreglosDe(g, quedan.length, despues).caben;
    if (sigue) abrirCambio(g.id, quedan[0], despues.find((x) => x.id === destino).playerIds.length < 5 ? AL_GRUPO + destino : "");
    else setCambio(null);
  };
  // Un grupo que quedó con menos del mínimo: qué se puede hacer, a un toque.
  const arreglarGrupo = (g) => {
    const { caben, dan } = arreglosDe(g, g.playerIds.length, groups);
    if (!organiza || groups.length < 2) return null;
    return (
      <span data-arreglar={g.id} style={{ display: "inline-flex", flexWrap: "wrap", gap: "4px 14px" }}>
        {caben && <button type="button" onClick={() => abrirCambio(g.id, g.playerIds[0])} style={enlaceStyle}>{g.playerIds.length > 1 ? "Pasarlos" : "Pasarlo"} a otro grupo</button>}
        {dan.map((x) => <button key={x.id} type="button" onClick={() => abrirCambio(x.id, "", AL_GRUPO + g.id)} style={enlaceStyle}>Traer a uno del Grupo {x.id}</button>)}
      </span>
    );
  };
  // Quien no llegó (o se retiró a la mitad): a la vista, en la tarjeta de su grupo,
  // y con cómo volver a ponerlo si fue un error.
  const ausentes = Object.entries(event.lugarAt || {}).filter(([, l]) => l.g == null && l.falto).map(([pid, l]) => {
    const de = (event.groups || []).find((x) => x.id === l.de);
    return { pid, de: l.de, nombre: l.invitado ? `🎟️ ${l.invitado.name}` : resolveName(pid, players),
      seFue: de && hayGolpes(de.scores[pid]) ? "se retiró" : "no llegó",
      puedeVolver: !!de && de.playerIds.length < 5 && (organiza || de.scorerId === me.id) };
  });
  const avisoAusente = (a, conGrupo = false) => (
    <div key={a.pid} data-ausente={a.pid} style={{ display: "flex", flexWrap: "wrap", gap: "2px 12px", fontSize: 12.5, color: "#5c6b63", lineHeight: 1.6, marginTop: 4 }}>
      <span><b>{a.nombre}</b> {a.seFue}{conGrupo && a.de != null ? ` (Grupo ${a.de})` : ""}</span>
      {a.puedeVolver && <button type="button" onClick={() => volverAPoner(a.pid)} style={enlaceStyle}>↩︎ Volver a ponerlo</button>}
    </div>
  );
  const volverAPoner = (pid) => updateEvent((ev) => siLlego(ev, pid, { hcpDe, anotadorDe: otroAnota }));
  // Con la hora: si dos celulares tocan el mismo hándicap, gana el último.
  const setGroupHcp = (gid, pid, v) => setGroup(gid, (g) => ({
    hcps: { ...g.hcps, [pid]: v },
    hcpsAt: { ...(g.hcpsAt || {}), [pid]: Date.now() },
  }));
  // Cada score se escribe sobre la tarjeta vigente, no sobre la del último
  // dibujado: así dos golpes anotados seguidos no se pisan entre ellos.
  const setGroupScore = (gid, pid, h, v) => setGroup(gid, (g) => {
    const cur = (g.scores || {})[pid] ? g.scores[pid].slice() : new Array(18).fill("");
    cur[h] = v;
    return { scores: { ...(g.scores || {}), [pid]: cur } };
  });
  // En una ronda rápida (o libre) se admite jugar solo o en pareja: ahí no hay
  // Machetero, se guarda como ronda simple (tarjeta y estadísticas).
  const minPorGrupo = event.quick ? 1 : 3;
  const simpleMode = !!event.quick && groups.some((g) => g.playerIds.length < 3);
  const groupFilled = (g) => g.playerIds.length >= minPorGrupo && g.playerIds.every((pid) => (g.scores[pid] || []).length === 18 && g.scores[pid].every((s) => s !== "" && s != null));
  const allGroupsReady = groups.length >= 1 && groups.every((g) => g.playerIds.length >= minPorGrupo && g.scorerId);
  const allScored = groups.length >= 1 && groups.every(groupFilled);
  /* Qué le falta a la fecha para poder consolidar. Antes el botón simplemente
     quedaba apagado: en la cancha, con el grupo esperando, no había manera de
     saber a qué jugador le faltaba qué hoyo. */
  const loQueFalta = () => {
    const out = [];
    if (!groups.length) { out.push({ grupo: null, txt: "todavía no hay grupos armados" }); return out; }
    groups.forEach((g) => {
      if (g.playerIds.length < minPorGrupo) {
        out.push({ grupo: g.id, pocos: true, txt: `quedó con ${g.playerIds.length} jugador${g.playerIds.length === 1 ? "" : "es"} y el mínimo es ${minPorGrupo}` });
        return;
      }
      g.playerIds.forEach((pid) => {
        const sc = g.scores[pid] || [];
        const faltan = [];
        // Jugando una vuelta dos veces, se nombran en el orden en que se juegan
        // y con su número real: "el 1 (2ª pasada)", no "el 10".
        const casillas = fija ? playOrder(fija) : Array.from({ length: 18 }, (_, h) => h);
        casillas.forEach((h) => { if (sc[h] === "" || sc[h] == null) faltan.push(nombreHoyo(course, h)); });
        if (!faltan.length) return;
        out.push({ grupo: g.id, sinNada: faltan.length === 18 ? pid : null, txt: faltan.length === 18
          ? `${resolveName(pid, players)} no tiene ningún hoyo anotado`
          : `${resolveName(pid, players)}: falta${faltan.length === 1 ? "" : "n"} el hoyo ${faltan.join(", ")}` });
      });
    });
    return out;
  };

  /* Grupos vs. Grupos según cuántos grupos de 3 y de 4 hay (gvgConTres):
     - con más grupos de 3 que de 4, cada grupo juega con tres scores y en los
       grupos de 4 (o de 5) sale uno (o dos) POR SORTEO, al consolidar. El
       sorteo se guarda en la fecha (fueraGvG) y no se repite: si se cancela y
       se vuelve, sale lo mismo. Solo se vuelve a sortear un grupo que cambió.
     - si no, a cada grupo de 3 se le presta uno de un grupo de 4 (Regla 10). */
  const conTres = gvgConTres(groups.map((x) => x.playerIds.length));
  const sorteoValido = (g) => {
    const f = (g.fueraGvG || []).filter((id) => g.playerIds.includes(id));
    return f.length > 0 && f.length === g.playerIds.length - 3 && f.length === (g.fueraGvG || []).length;
  };
  const aSortear = conTres ? groups.filter((x) => x.playerIds.length > 3) : [];
  const sortearFuera = () => updateEvent((ev) => ({
    groups: (ev.groups || []).map((g) => {
      if (!aSortear.some((x) => x.id === g.id) || sorteoValido(g)) return g;
      return { ...g, fueraGvG: shuffleIds(g.playerIds).slice(0, g.playerIds.length - 3), fueraGvGEl: new Date().toISOString(), fueraGvGPor: me.id };
    }),
  }));

  // El jugador prestado (grupos de 3) se decide recién al consolidar, con
  // todos los scores ya ingresados: llega en `choices` como {groupId: playerId}.
  const consolidate = (choices = {}) => {
    const teams = groups.map((g) => {
      const ids = groupOrder(g); // respeta el sorteo de parejas hecho en el tee
      return {
        // El mismo número que se vio en la cancha, aunque un grupo haya desaparecido.
        id: g.id, start: salidaDe(g),
        players: ids.map((pid) => ({ id: pid, name: resolveName(pid, players), hcp: typeof g.hcps[pid] === "number" ? g.hcps[pid] : parseInt(g.hcps[pid]) || 0, gross: g.scores[pid].map((s) => parseInt(s)) })),
        pairs: autoPairsIds(ids), loanPlayerId: choices[g.id] || g.loanPlayerId, dropPlayerId: g.dropPlayerId,
        // Con más grupos de 3 que de 4: quién no cuenta en Grupos vs. Grupos (sorteo).
        ...(sorteoValido(g) ? { fueraGvG: g.fueraGvG.slice() } : {}),
      };
    });
    /* `createdBy` viaja también en la fecha guardada. En una ronda casual (sin
       comunidad) es lo que le permite al servidor saber a quién le pertenece:
       si quien consolidó no jugó, no estaría en los resultados y se quedaría
       sin poder guardar su propia ronda. */
    const evObj = { id: event.id, courseId: event.courseId, communityId: community.id, date: event.date,
      teams, eventName: event.name, createdBy: event.createdBy || me.id,
      // Si se jugó una vuelta dos veces, la fecha lo recuerda: todo lo que se
      // rehace después (auditoría, estadísticas, cara a cara) arma la misma tarjeta.
      ...(esPorVuelta(event.recorrido) ? { recorrido: event.recorrido } : {}),
      // Y si tuvo reglas propias, también: los resultados dicen con cuáles se jugó.
      ...(event.reglasPropias ? { reglasPropias: event.reglasPropias } : {}) };
    const rules = reglasParaCalcular(community, event.courseId);
    const results = simpleMode
      ? computeSimpleRound(JSON.parse(JSON.stringify(evObj)), course, rules)
      : computeEvent(JSON.parse(JSON.stringify(evObj)), course, rules);
    // Marca a los invitados: juegan en las cuentas del día pero no cuentan
    // para la money list acumulada de la comunidad.
    results.rows.forEach((r) => { if (guestIdSet.has(r.id)) r.guest = true; });
    // correcciones: cuántas veces se reabrió y volvió a cerrar esta fecha.
    // El _rev hace que la versión corregida gane en la fusión entre celulares: sube
    // de a dos porque reabrir gasta uno en marcar la anterior como borrada. Antes
    // quedaban iguales, y quien había visto la fecha reabierta se quedaba con la
    // borrada: no veía el resultado corregido, y podía quitárselo a los demás.
    const correcciones = (event.correcciones || 0);
    onSaveRound({ ...evObj, guests: eventGuests, results, correcciones, _rev: correcciones * 2 + 1 });
    updateEvent({ status: "cerrado", resultsRoundId: event.id });
  };
  /* Reabrir una fecha ya cerrada para corregir un score mal anotado.
     La ronda guardada se marca como borrada (la marca sí viaja a los demás)
     y el evento vuelve a "en juego" con los scores tal como quedaron. */
  const reabrir = () => {
    if (!window.confirm(`¿Reabrir "${event.name}" para corregir?\n\nLos resultados actuales se quitan de la Money List hasta que vuelvas a consolidar.`)) return;
    if (onDeleteRound) onDeleteRound(event.resultsRoundId || event.id);
    updateEvent({ status: "jugando", resultsRoundId: null, correcciones: (event.correcciones || 0) + 1, reabiertoPor: me.id, reabiertoEl: new Date().toISOString() });
  };

  /* Eliminar una ronda empezada: puede hacerlo quien la creó (y los admins de
     la comunidad). Se marca como borrada para que desaparezca también en los
     demás celulares, en vez de reaparecer con la sincronización. */
  const puedeEliminar = event.status !== "cerrado" && (event.createdBy === me.id || admin);
  const hayScores = groups.some((g) => Object.entries(g.scores || {}).some(([pid, t]) => (g.playerIds.includes(pid) || registered.includes(pid)) && hayGolpes(t)));
  /* Cambiar qué hoyos están habilitados. Los golpes guardados no se mueven:
     lo que cambia es a qué hoyo corresponde cada casilla (y su par y su índice),
     así que si ya hay golpes se pide confirmar, como al cambiar la salida. */
  const cambiarRecorrido = (rec) => {
    if ((event.recorrido || "18") === rec) return;
    if (hayScores && !window.confirm(
      `¿Cambiar a «${RECORRIDOS[rec].nombre}»?\n\nLos golpes ya anotados no se borran, pero cambia a qué hoyo corresponde cada casilla, y con eso los strokes y los resultados. Revisa que coincidan con lo que se jugó.`
    )) return;
    updateEvent({ recorrido: rec });
  };
  const eliminarEvento = () => {
    const aviso = hayScores
      ? `¿Eliminar "${event.name}"?\n\nYa hay scores anotados y se perderán. Esto no se puede deshacer.`
      : `¿Eliminar "${event.name}"?\n\nSe quita para todos los participantes.`;
    if (!window.confirm(aviso)) return;
    setEvents((prev) => prev.map((e) => (e.id === event.id ? marcarBorrado(e) : e)));
    onClose();
  };

  const Head = () => (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
      <div>
        <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 24, color: C.green }}>{event.name}</div>
        <div style={{ color: "#7a8780", fontSize: 13.5, marginTop: 4 }}>{course?.name} · {event.date}</div>
        {community.id !== "libre" && nombreOrganizador && (
          <div data-organiza style={{ color: "#7a8780", fontSize: 12.5, marginTop: 2 }}>
            Organiza <b style={{ color: C.green }}>{nombreOrganizador}</b>{event.createdBy === me.id ? " (tú)" : ""}
          </div>
        )}
        <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Chip tone={event.status === "cerrado" ? "neutral" : "gold"}>{STATUS[event.status]}</Chip>
          {esPorVuelta(event.recorrido) && <Chip tone="gold">⛳ {RECORRIDOS[event.recorrido].corto}</Chip>}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {puedeEliminar && <Btn variant="danger" onClick={eliminarEvento}>🗑 Eliminar</Btn>}
        <Btn variant="ghost" onClick={onClose}>{mode === "play" ? "← Volver" : "← Volver a eventos"}</Btn>
      </div>
      {/* Muchas veces se sabe recién en la cancha que una vuelta está cerrada:
          quien organiza (o un administrador) lo puede cambiar mientras la fecha
          no esté cerrada. */}
      {organiza && event.status !== "cerrado" && (
        <div style={{ flexBasis: "100%" }}>
          <Pildoras titulo="Hoyos habilitados" valor={event.recorrido || "18"} onCambiar={cambiarRecorrido}
            opciones={Object.entries(RECORRIDOS).map(([k, v]) => [k, v.corto])} />
          {esPorVuelta(event.recorrido) && <ExplicaRecorrido recorrido={event.recorrido} cancha={cancha} plegado abierta={verIndices} onAlternar={() => setVerIndices((v) => !v)} />}
        </div>
      )}
      {!(organiza && event.status !== "cerrado") && esPorVuelta(event.recorrido) && (
        <div style={{ flexBasis: "100%" }}><ExplicaRecorrido recorrido={event.recorrido} cancha={cancha} plegado abierta={verIndices} onAlternar={() => setVerIndices((v) => !v)} /></div>
      )}
    </div>
  );
  /* Con qué reglas se juega (una ronda libre no tiene comunidad con qué comparar:
     las suyas se eligen al armarla). Va debajo del encabezado y no adentro: el
     encabezado se vuelve a armar en cada cambio y se perdería lo que se escribe. */
  const tarjetaReglas = (compacta = false) => (comunidadBase.id === "libre" ? null : (
    <ReglasDelEvento event={event} comunidad={comunidadBase} cancha={cancha} players={players} compacta={compacta}
      puedeCambiar={organiza && event.status !== "cerrado"} hayScores={hayScores}
      onGuardar={(reglas) => updateEvent({ reglasPropias: reglas, reglasAt: Date.now(), reglasPor: me.id })} />
  ));

  // ---- render por estado ----
  if (event.status === "inscripcion") {
    const iAmIn = registered.includes(me.id);
    const modo = modoArmado(community);
    const armado = armadoSugerido(registered.length, modo);
    const cupos = armado.grupos.reduce((s, g) => s + g, 0);
    return (
      <div>
        <Head />
        {tarjetaReglas()}
        <Card style={{ padding: 18, marginBottom: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <div style={{ fontWeight: 700 }}>Inscritos ({registered.length})</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Btn variant="ghost" onClick={() => {
                const reglas = event.reglasPropias ? `\n⚙️ Reglas solo de este evento: ${textoReglas(event.reglasPropias, event.courseId, community.currency)}` : "";
                const msg = `⛳ *${community.name}* — nuevo evento:\n*${event.name}*\n📅 ${event.date} · ${course?.name || ""}${reglas}\n\nInscríbete en la app: ${window.location.origin}${window.location.pathname}`;
                window.open("https://wa.me/?text=" + encodeURIComponent(msg), "_blank");
              }}>📲 Avisar por WhatsApp</Btn>
              <Btn variant={iAmIn ? "danger" : "gold"} onClick={() => toggleRegister(me.id)}>{iAmIn ? "Salir del evento" : "Inscribirme"}</Btn>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
            {registered.length === 0 && <div style={{ color: "#7a8780", fontSize: 13.5 }}>Nadie inscrito todavía. Usa "Avisar por WhatsApp" para convocar a la comunidad.</div>}
            {registered.map((id, i) => {
              const esInvitado = guestIdSet.has(id);
              const puedoRetirar = organiza || id === me.id;
              const espera = i >= cupos;
              return (
                <span key={id} title={espera ? "En lista de espera" : `${i + 1}º en inscribirse`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 4, background: espera ? "transparent" : esInvitado ? C.gold : C.green,
                    border: espera ? `1.5px dashed ${C.line}` : "none", color: espera ? "#7a8780" : esInvitado ? "#3a2c0a" : C.lime,
                    borderRadius: 999, padding: puedoRetirar ? "2px 4px 2px 10px" : "2px 10px", fontSize: 12, fontWeight: 700 }}>
                  <span style={{ opacity: .65, fontWeight: 800 }}>{i + 1}.</span>
                  {esInvitado ? " 🎟️ " : " "}{resolveName(id, players)}
                  {espera && <span style={{ fontSize: 10.5, fontWeight: 700 }}>· espera</span>}
                  {puedoRetirar && (
                    <button onClick={() => unregister(id)} title={`Retirar a ${resolveName(id, players)}`}
                      style={{ border: "none", background: "rgba(0,0,0,.14)", color: "inherit", cursor: "pointer", borderRadius: 999, width: 18, height: 18, lineHeight: 1, fontSize: 12, fontWeight: 800, padding: 0 }}>✕</button>
                  )}
                </span>
              );
            })}
          </div>
          {registered.length >= 3 && (
            <div style={{ marginTop: 12, padding: 12, background: C.cream, borderRadius: 12, fontSize: 13 }}>
              <div><b style={{ color: C.green }}>{registered.length} inscritos → {textoArmado(armado.grupos)}</b>{armado.espera > 0 && <> · <b style={{ color: C.gold }}>{armado.espera} en lista de espera</b></>}</div>
              <div style={{ color: "#7a8780", fontSize: 12.5, marginTop: 4 }}>
                {modo === "4y3" && "Se sale de a 4 y, si no se llena, de a 3 (de 5 solo si son justo 5). Juegan todos."}
                {modo === "4y3o5" && "La comunidad completa con grupos de 3 o de 5. Juegan todos."}
                {modo === "solo4" && "La comunidad juega solo en grupos de 4. Los números son el orden de inscripción: si sobran uno o dos, esperan los últimos."}
              </div>
              {armado.espera > 0 && (
                <div style={{ color: "#7a8780", fontSize: 12.5, marginTop: 4 }}>
                  Si prefieren que jueguen todos: <b>{textoArmado(armadoSugerido(registered.length, "4y3").grupos)}</b>. El armado es una sugerencia: los grupos se arman en el siguiente paso, a mano o al azar.
                </div>
              )}
            </div>
          )}
          {registered.length > 0 && (organiza || registered.includes(me.id)) && (
            <div style={{ fontSize: 12, color: "#7a8780", marginTop: 8 }}>Toca la ✕ para retirar a alguien que ya no puede jugar.</div>
          )}
        </Card>
        {organiza && (
          <Card style={{ padding: 18, marginBottom: 14 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green, textTransform: "uppercase", marginBottom: 8 }}>Inscribir miembros</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {memberPool.map((m) => {
                const sel = registered.includes(m.id);
                return <button key={m.id} onClick={() => toggleRegister(m.id)} style={{ border: `1.5px solid ${sel ? C.green : C.line}`, cursor: "pointer", borderRadius: 999, padding: "6px 13px", fontWeight: 600, fontSize: 13, background: sel ? C.green : "#fff", color: sel ? C.cream : C.ink }}>{m.name}</button>;
              })}
            </div>
            <div style={{ borderTop: `1px solid ${C.line}`, marginTop: 14, paddingTop: 12 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green, textTransform: "uppercase", marginBottom: 8 }}>Agregar invitado (no es de la comunidad)</div>
              <div style={{ display: "flex", gap: 8 }}>
                <input style={{ ...inputStyle, flex: 1 }} placeholder="Nombre del invitado" value={guestName}
                  onChange={(e) => setGuestName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addGuest(); }} />
                <Btn variant="ghost" disabled={!guestName.trim()} onClick={addGuest}>+ Agregar</Btn>
              </div>
              <div style={{ fontSize: 12, color: "#7a8780", marginTop: 8 }}>Juega y entra en las cuentas del día, pero no cuenta para la money list acumulada.</div>
            </div>
          </Card>
        )}
        {/* Al cerrar la inscripción, quien organiza elige: armar los grupos a
            mano o que salgan al azar con la regla de armado de la comunidad. */}
        {organiza && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Btn variant="gold" disabled={registered.length < 3 || hayScores} onClick={armarAlAzar}>🎲 Cerrar inscripción y armar al azar</Btn>
            <Btn variant="ghost" disabled={registered.length < 3} onClick={() => updateEvent({ status: "grupos", groups: groups.length ? groups : [{ id: 1, start: 1, playerIds: [], hcps: {}, scorerId: null, loanPlayerId: null, dropPlayerId: null, scores: {} }] })}>Cerrar inscripción y armar grupos a mano →</Btn>
          </div>
        )}
        {organiza && registered.length >= 3 && (
          <div style={{ fontSize: 12.5, color: "#7a8780", marginTop: 8 }}>
            Al azar: {textoArmado(armado.grupos)}{armado.espera > 0 ? ` (${armado.espera} en espera)` : ""}, con anotador y hándicap ya puestos. Después se puede cambiar todo a mano.
          </div>
        )}
        {organiza && registered.length < 3 && <div style={{ fontSize: 12.5, color: "#7a8780", marginTop: 8 }}>Se necesitan al menos 3 inscritos ({registered.length} por ahora). Suma miembros o invitados arriba.</div>}
        {!organiza && <div style={{ color: "#7a8780", fontSize: 13 }}>{nombreOrganizador ? `Organiza ${nombreOrganizador}: cerrará la inscripción y armará los grupos.` : "El administrador cerrará la inscripción y armará los grupos."}</div>}
      </div>
    );
  }

  if (event.status === "grupos") {
    const unassigned = registered.filter((id) => !groups.some((g) => g.playerIds.includes(id)));
    return (
      <div>
        <Head />
        {tarjetaReglas()}
        {!organiza && <Card style={{ padding: 18, color: "#7a8780" }}>{nombreOrganizador ? `${nombreOrganizador} (organiza) está armando los grupos.` : "El administrador está armando los grupos."}</Card>}
        {organiza && (
          <>
            <Card style={{ padding: 14, marginBottom: 12, background: C.cream }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green, textTransform: "uppercase", marginBottom: 8 }}>Agregar invitado (no es de la comunidad)</div>
              <div style={{ display: "flex", gap: 8 }}>
                <input style={{ ...inputStyle, flex: 1 }} placeholder="Nombre del invitado" value={guestName}
                  onChange={(e) => setGuestName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addGuest(); }} />
                <Btn variant="ghost" disabled={!guestName.trim()} onClick={addGuest}>+ Agregar</Btn>
              </div>
              <div style={{ fontSize: 12, color: "#7a8780", marginTop: 8 }}>El invitado juega y entra en las cuentas del día, pero no cuenta para la money list acumulada de la comunidad.</div>
              {registered.length > 0 && (
                <div style={{ borderTop: `1px solid ${C.line}`, marginTop: 12, paddingTop: 10 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green, textTransform: "uppercase", marginBottom: 8 }}>Inscritos ({registered.length}) — toca la ✕ para retirar</div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {registered.map((id) => {
                      const esInvitado = guestIdSet.has(id);
                      return (
                        <span key={id} style={{ display: "inline-flex", alignItems: "center", gap: 4, background: esInvitado ? C.gold : C.green, color: esInvitado ? "#3a2c0a" : C.lime, borderRadius: 999, padding: "2px 4px 2px 10px", fontSize: 12, fontWeight: 700 }}>
                          {esInvitado ? "🎟️ " : ""}{resolveName(id, players)}
                          <button onClick={() => unregister(id)} title={`Retirar a ${resolveName(id, players)}`}
                            style={{ border: "none", background: "rgba(0,0,0,.14)", color: "inherit", cursor: "pointer", borderRadius: 999, width: 18, height: 18, lineHeight: 1, fontSize: 12, fontWeight: 800, padding: 0 }}>✕</button>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </Card>
            {(() => {
              const armado = armadoSugerido(registered.length, modoArmado(community));
              return (
                <div style={{ fontSize: 13, color: "#7a8780", marginBottom: 10 }}>
                  <Card data-armar-azar style={{ padding: 14, marginBottom: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                      <div style={{ flex: "1 1 220px", fontSize: 13, color: "#5c6b63", lineHeight: 1.45 }}>
                        <b style={{ color: C.green }}>🎲 Grupos al azar</b> con la regla de la comunidad: {textoArmado(armado.grupos)}{armado.espera > 0 ? ` (${armado.espera} en espera)` : ""}. Salen con anotador y hándicap; después se cambia a mano lo que haga falta.
                        {event.armadoAlAzar && event.armadoAlAzar.por && (
                          <div style={{ fontSize: 12, marginTop: 4, color: "#7a8780" }}>Los grupos de abajo los sorteó {resolveName(event.armadoAlAzar.por, players)}.</div>
                        )}
                        {hayScores && <div style={{ fontSize: 12, marginTop: 4, color: C.red, fontWeight: 600 }}>Ya hay golpes anotados: los grupos no se pueden rearmar al azar. A mano sí: quien cambia de grupo se lleva sus golpes.</div>}
                      </div>
                      <Btn variant="gold" disabled={hayScores || registered.length < 3} onClick={armarAlAzar}>🎲 Armar al azar</Btn>
                    </div>
                  </Card>
                  <div><b style={{ color: C.green }}>{registered.length} inscritos → sugerido: {textoArmado(armado.grupos)}</b>{armado.espera > 0 && <> · {armado.espera} en lista de espera</>}</div>
                  {unassigned.length > 0 && (
                    <div style={{ marginTop: 3 }}>
                      Sin asignar ({unassigned.length}): {unassigned.map((id, i) => `${registered.indexOf(id) + 1}. ${resolveName(id, players)}`).join(" · ")}
                      <span style={{ display: "block", marginTop: 2 }}>El número es el orden de inscripción; quien quede fuera debería ser el último.</span>
                    </div>
                  )}
                </div>
              );
            })()}
            {groups.map((g) => (
              <Card key={g.id} style={{ padding: 16, marginBottom: 12 }}>
                {/* En el celular, la salida baja a su propia línea en vez de partir "Grupo 1" en dos. */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                  <div style={{ fontWeight: 700, fontFamily: "'Fraunces'", fontSize: 17, color: C.green, whiteSpace: "nowrap" }}>Grupo {g.id}</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: C.green }}>SALIDA</span>
                    {/* Con una sola vuelta abierta todos salen por ella: no hay qué elegir. */}
                    {fija
                      ? <Chip tone="neutral">Hoyo {hoyoDeSalida(event.recorrido)}</Chip>
                      : [1, 10].map((h) => <button key={h} onClick={() => setGroup(g.id, { start: h })} style={{ border: "none", cursor: "pointer", borderRadius: 8, padding: "5px 12px", fontWeight: 700, background: g.start === h ? C.green : C.creamDk, color: g.start === h ? C.cream : C.green }}>Hoyo {h}</button>)}
                    {groups.length > 1 && <button onClick={() => removeGroup(g.id)} style={{ border: "none", background: "transparent", color: C.red, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>Eliminar</button>}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                  {[...registered, ...g.playerIds.filter((id) => !registered.includes(id))].map((id) => {
                    const sel = g.playerIds.includes(id);
                    const taken = !sel && groupPlayerIds(g.id).includes(id);
                    const isGuest = guestIdSet.has(id);
                    return <button key={id} disabled={taken} onClick={() => toggleGroupPlayer(g.id, id)} style={{ border: `1.5px solid ${sel ? C.green : isGuest ? C.gold : C.line}`, cursor: taken ? "not-allowed" : "pointer", borderRadius: 999, padding: "6px 13px", fontWeight: 600, fontSize: 13, background: sel ? C.green : "#fff", color: sel ? C.cream : taken ? "#c2c9c0" : C.ink, textDecoration: taken ? "line-through" : "none", opacity: taken ? .6 : 1 }}>{isGuest ? "🎟️ " : ""}{resolveName(id, players)}</button>;
                  })}
                </div>
                {g.playerIds.length > 0 && (
                  <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 10 }}>
                    {g.playerIds.map((pid) => (
                      <div key={pid} style={{ display: "grid", gridTemplateColumns: "1.4fr .7fr .7fr", gap: 8, alignItems: "center", marginBottom: 6 }}>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>{resolveName(pid, players)}</div>
                        <input style={{ ...inputStyle, padding: "7px 9px" }} type="number" value={g.hcps[pid]} onChange={(e) => setGroupHcp(g.id, pid, e.target.value === "" ? "" : parseInt(e.target.value))} />
                        <div style={{ fontSize: 12.5, color: C.green, fontWeight: 700 }}>Aj. {g.hcps[pid] === "" || g.hcps[pid] == null ? "—" : adjustedHcp(g.hcps[pid], community.rulePct)}</div>
                      </div>
                    ))}
                    {/* Dos columnas en la computadora; en el celular, una debajo de la otra
                        (si no, el nombre del anotador queda cortado). */}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", columnGap: 10, marginTop: 8 }}>
                      <Field label="Anotador del grupo">
                        <select style={{ ...inputStyle, padding: "8px 10px" }} value={g.scorerId || ""} onChange={(e) => setGroup(g.id, { scorerId: e.target.value || null, scorerAt: Date.now() })}>
                          <option value="">Elegir…</option>
                          {anotadoresPosibles(g).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                        </select>
                      </Field>
                      {g.playerIds.length === 3 && groups.length > 1 && !conTres && (
                        <div style={{ fontSize: 12.5, color: "#7a8780", alignSelf: "end", paddingBottom: 14 }}>
                          Grupo de 3: el jugador <b>prestado</b> para Grupos vs. Grupos se elige al final, al consolidar el evento.
                        </div>
                      )}
                      {/* Con más grupos de 3 que de 4, Grupos vs. Grupos se juega con
                          3 scores por grupo: en los de 4 (o 5) sale uno (o dos) por sorteo. */}
                      {g.playerIds.length > 3 && conTres && (
                        <div data-nota-sorteo style={{ fontSize: 12.5, color: "#7a8780", alignSelf: "end", paddingBottom: 14 }}>
                          Hay más grupos de 3 que de 4: en Grupos vs. Grupos cada grupo juega con 3. Aquí <b>sale{g.playerIds.length - 3 > 1 ? `n ${g.playerIds.length - 3}` : " uno"} por sorteo</b>, al consolidar.
                        </div>
                      )}
                      {g.playerIds.length === 5 && !conTres && (
                        <Field label="Eliminar (Grupos vs. Grupos)">
                          <select style={{ ...inputStyle, padding: "8px 10px" }} value={g.dropPlayerId || ""} onChange={(e) => setGroup(g.id, { dropPlayerId: e.target.value || null })}>
                            <option value="">Automático</option>
                            {g.playerIds.map((pid) => <option key={pid} value={pid}>{resolveName(pid, players)}</option>)}
                          </select>
                        </Field>
                      )}
                    </div>
                    {g.playerIds.length >= 4 && (
                      <TeeDraw g={g} players={players} canDraw onDraw={(final, mode) => setGroup(g.id, { drawnOrder: final, drawnMode: mode })} />
                    )}
                  </div>
                )}
              </Card>
            ))}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <Btn variant="ghost" onClick={addGroup}>+ Añadir grupo</Btn>
              <div style={{ display: "flex", gap: 10 }}>
                <Btn variant="ghost" onClick={() => updateEvent({ status: "inscripcion" })}>← Inscripción</Btn>
                <Btn disabled={!allGroupsReady} onClick={() => { updateEvent({ status: "jugando" }); setVecesConfirmados((n) => n + 1); }}>Confirmar grupos →</Btn>
              </div>
            </div>
            {!allGroupsReady && <div style={{ color: C.red, fontSize: 13, marginTop: 8, textAlign: "right" }}>Cada grupo necesita 3–5 jugadores y un anotador.</div>}
            <div style={{ fontSize: 12.5, color: "#7a8780", marginTop: 8, textAlign: "right" }}>Aquí solo se confirma quiénes juegan juntos y su salida — las parejas se pueden sortear ya o en el tee, al momento de salir. Al confirmar podrás compartir los grupos por WhatsApp, con las parejas si ya están.</div>
          </>
        )}
      </div>
    );
  }

  if (event.status === "jugando") {
    const g = groups.find((x) => x.id === scoringGroup);
    if (g) {
      // Escribe SOLO el anotador designado. Todos los demás —incluidos los
      // administradores— ven la tarjeta en vivo en modo lectura.
      const canEdit = puedeAnotar(g);
      // el orden sorteado define las parejas del resumen interno
      const playerList = groupOrder(g).map((pid) => ({ id: pid, name: resolveName(pid, players), hcp: g.hcps[pid] }));
      return (
        <div>
          <Head />
          {tarjetaReglas(true)}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
            <div>
              <div style={{ fontWeight: 700 }}>Grupo {g.id} · anotador: {anotadorValido(g) ? resolveName(g.scorerId, players) : "sin designar"}</div>
              <div style={{ fontSize: 13, color: "#7a8780" }}>
                {canEdit ? "Golpes brutos por hoyo · solo números enteros."
                  : `👀 Vista en vivo (solo lectura) · anota ${resolveName(g.scorerId, players)} y se actualiza sola.`}
              </div>
              {canEdit && !fija && <SalidaEditable start={g.start} compacto onChange={(h) => cambiarSalida(g, h)} />}
            </div>
            <div style={{ display: "flex", gap: 4, background: C.creamDk, borderRadius: 10, padding: 3 }}>
              {[["hole", "Hoyo por hoyo"], ["matrix", "Tarjeta completa"]].map(([m, l]) => (
                <button key={m} onClick={() => setEntryMode(m)} style={{ border: "none", cursor: "pointer", borderRadius: 8, padding: "7px 12px", fontWeight: 700, fontSize: 12.5,
                  fontFamily: "'Spline Sans',sans-serif", background: entryMode === m ? C.green : "transparent", color: entryMode === m ? C.cream : C.green }}>{l}</button>
              ))}
            </div>
          </div>

          {/* La Regla 8 se marca CANCHA POR CANCHA, porque los índices de
              dificultad cambian de una a otra. Si está activa pero hoy se juega
              en una cancha sin hoyos marcados, no aplica — y eso hay que decirlo
              antes de empezar, no descubrirlo al ver las cuentas. */}
          {(() => {
            if (!community.regla8) return null;
            const marcados = ((community.regla8Map || {})[event.courseId]) || [];
            // Con una vuelta cerrada, solo cuentan los marcados de la vuelta abierta
            // (y en sus dos pasadas).
            const hoyos = course && course.hoyoReal ? marcados.filter((h) => course.hoyoReal.includes(Number(h))) : marcados;
            if (marcados.length && !hoyos.length) {
              return (
                <Card style={{ padding: 12, marginBottom: 12 }}>
                  <div style={{ fontSize: 12.5, lineHeight: 1.5, color: "#5c6b63" }}>
                    <b style={{ color: C.green }}>Regla 8:</b> hoy no aplica en ningún hoyo. Los marcados ({marcados.join(", ")}) están en la vuelta cerrada.
                  </div>
                </Card>
              );
            }
            return (
              <Card style={{ padding: 12, marginBottom: 12, border: `1.5px solid ${hoyos.length ? C.line : C.gold}` }}>
                <div style={{ fontSize: 12.5, lineHeight: 1.5, color: hoyos.length ? "#5c6b63" : "#5c6b63" }}>
                  {hoyos.length ? (
                    <><b style={{ color: C.green }}>Regla 8 activa</b> en {course?.name}: hoyos <b>{hoyos.join(", ")}</b>{course && course.hoyoReal ? " (en sus dos pasadas)" : ""}. Ahí el stroke solo sirve para llegar al par.</>
                  ) : (
                    <><b style={{ color: C.gold }}>⚠️ La Regla 8 NO aplica hoy.</b> Está activada en {community.reglasPropias ? "las reglas de este evento" : community.id === "libre" ? "esta ronda" : "la comunidad"}, pero nadie marcó en qué hoyos
                      aplica para <b>{course?.name || "esta cancha"}</b>. Se marcan por cancha, porque los índices de dificultad cambian de una a otra.
                      {community.reglasPropias ? (organiza && <> Quien organiza los marca en <b>← Grupos → Cambiar</b>, en las reglas del evento.</>)
                        : admin && community.id !== "libre" && <> Un administrador puede marcarlos en <b>Comunidad → Reglas</b>.</>}</>
                  )}
                </div>
              </Card>
            );
          })()}

          {/* HÁNDICAPS DEL DÍA: se confirman aquí, al momento de anotar */}
          <Card style={{ padding: 12, marginBottom: 12, border: editHcps ? `1.5px solid ${C.gold}` : `1px solid ${C.line}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 14, color: C.green }}>Hándicaps de hoy</div>
              {canEdit && (
                <button onClick={() => setEditHcps(!editHcps)} style={{ border: "none", background: "transparent", color: C.green, fontWeight: 700, cursor: "pointer", fontSize: 12.5, fontFamily: "'Spline Sans',sans-serif" }}>
                  {editHcps ? "Listo ✓" : "✏️ Corregir"}
                </button>
              )}
            </div>
            {!(editHcps && canEdit) ? (
              (() => {
                const conHcp = playerList.filter((p) => p.hcp !== "" && p.hcp != null);
                const adj = {}; conHcp.forEach((p) => (adj[p.id] = adjustedHcp(parseInt(p.hcp) || 0, community.rulePct)));
                const base = conHcp.length ? Math.min(...conHcp.map((p) => adj[p.id])) : 0;
                const cortoJ = nombresCortos(playerList.map((p) => p.id), playerList.map((p) => ({ id: p.id, name: p.name })));
                const deLaBase = conHcp.filter((p) => adj[p.id] === base).map((p) => cortoJ(p.id));
                return (
                  <>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                      {playerList.map((p) => {
                        const sin = p.hcp === "" || p.hcp == null;
                        const st = sin ? null : Math.min(adj[p.id] - base, 18);
                        return (
                          <Chip key={p.id} tone={st === 0 ? "gold" : "neutral"}>
                            {cortoJ(p.id)} · hcp {sin ? "—" : p.hcp} (aj. {sin ? "—" : adj[p.id]}) · {sin ? "—" : st === 0 ? "da los strokes" : `${st} stroke${st === 1 ? "" : "s"}`}
                          </Chip>
                        );
                      })}
                    </div>
                    {conHcp.length > 0 && (
                      <div style={{ fontSize: 12, color: "#7a8780", marginTop: 7 }}>
                        Base del grupo: <b>{base}</b> ({deLaBase.join(", ")}) · los strokes de cada uno son su hándicap ajustado menos la base, con tope de 18.
                        {base < 0 && " Un hándicap positivo se carga en negativo y baja la base, así que el resto recibe más strokes."}
                      </div>
                    )}
                  </>
                );
              })()
            ) : (
              <div style={{ marginTop: 10 }}>
                {playerList.map((p) => {
                  // De dónde salió el número que está en la casilla, para que el
                  // anotador sepa si vale la pena revisarlo.
                  const ult = ultimoHcpJugado(p.id, tarjetas);
                  const perfil = players.find((x) => x.id === p.id);
                  const origen = ult ? `jugó ${ult.hcp} el ${fechaCorta(ult.date)}`
                    : perfil && typeof perfil.hcp === "number" ? `de su perfil (${perfil.hcp})`
                    : "sin fechas ni perfil: va en 0";
                  return (
                    <div key={p.id} style={{ display: "grid", gridTemplateColumns: "1.4fr .7fr .7fr", gap: 8, alignItems: "center", marginBottom: 8 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</div>
                        <div style={{ fontSize: 11.5, color: ult ? "#7a8780" : C.gold, fontWeight: ult ? 400 : 700 }}>{origen}</div>
                      </div>
                      <input style={{ ...inputStyle, padding: "8px 10px" }} type="number" step="1" value={g.hcps[p.id] ?? ""}
                        onChange={(e) => setGroupHcp(g.id, p.id, e.target.value === "" ? "" : parseInt(e.target.value))} />
                      <div style={{ fontSize: 12.5, color: C.green, fontWeight: 700 }}>Aj. {g.hcps[p.id] === "" || g.hcps[p.id] == null ? "—" : adjustedHcp(parseInt(g.hcps[p.id]) || 0, community.rulePct)}</div>
                    </div>
                  );
                })}
                <div style={{ fontSize: 12, color: "#7a8780" }}>Cada uno entra con el hándicap de su última fecha jugada; corrígelo si hoy juega con otro ({community.rulePct}% según {community.reglasPropias ? "las reglas de este evento" : community.id === "libre" ? "las reglas de la ronda" : "la regla de la comunidad"}). Los strokes por hoyo se recalculan al instante.</div>
              </div>
            )}
          </Card>

          {entryMode === "hole" ? (
            <HoleByHole key={g.id} course={course} start={salidaDe(g)} playerList={playerList} scores={g.scores} rulePct={community.rulePct}
              multiStroke={!!community.multiStroke} readOnly={!canEdit} onSet={(pid, h, v) => setGroupScore(g.id, pid, h, v)} />
          ) : (
            <div style={{ overflowX: "auto", border: `1px solid ${C.line}`, borderRadius: 14 }}>
              <div style={{ minWidth: 30 * 19 + 140 }}>
                <div style={{ display: "grid", gridTemplateColumns: `140px repeat(18, minmax(30px,1fr))` }}>
                  <div style={{ ...cellHead, textAlign: "left", paddingLeft: 10 }}>Hoyo</div>
                  {course.pars.map((_, i) => <div key={i} style={cabeceraHoyo(course, i)} title={nombreHoyo(course, i)}>{nroHoyo(course, i)}</div>)}
                  <div style={{ ...cellHead, background: "#143b2c", textAlign: "left", paddingLeft: 10 }}>Par</div>
                  {course.pars.map((p, i) => <div key={i} style={{ ...cellHead, background: "#143b2c", color: C.cream }}>{p}</div>)}
                  {g.playerIds.map((pid) => (
                    <React.Fragment key={pid}>
                      <div style={{ padding: "6px 10px", fontWeight: 600, fontSize: 13, background: C.cream, borderTop: `1px solid ${C.line}`, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{resolveName(pid, players)}</div>
                      {/* Letra de 16 px: con una más chica el iPhone se acerca (zoom) al tocar la casilla. */}
                      {Array.from({ length: 18 }, (_, h) => (
                        <input key={h} value={(g.scores[pid] || [])[h] ?? ""} inputMode="numeric" pattern="[0-9]*" readOnly={!canEdit} onFocus={marcarAlTocar}
                          onChange={(e) => { const v = leerGolpes(e.target.value, (g.scores[pid] || [])[h]); if (v !== null) setGroupScore(g.id, pid, h, v); }}
                          style={{ border: `1px solid ${C.line}`, textAlign: "center", fontFamily: "'Spline Sans'", fontSize: 16, padding: "6px 0", outline: "none", background: canEdit ? "#fff" : C.cream, minWidth: 30, width: "100%", boxSizing: "border-box", touchAction: "manipulation" }} />
                      ))}
                    </React.Fragment>
                  ))}
                </div>
              </div>
            </div>
          )}

          <GroupLiveSummary course={course} playerList={playerList} scores={g.scores} rulePct={community.rulePct} start={salidaDe(g)} multiStroke={!!community.multiStroke} />

          {/* Al terminar una tarjeta se puede saltar directo a la siguiente que
              me toque anotar, sin volver a la lista de grupos. */}
          {(() => {
            const míos = groups.filter((x) => puedeAnotar(x));
            const pendiente = míos.find((x) => x.id !== g.id && !groupFilled(x));
            return (
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 14, gap: 10, flexWrap: "wrap" }}>
                <Btn variant="ghost" onClick={() => setScoringGroup(null)}>← Grupos</Btn>
                {canEdit && (
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <Btn variant={pendiente ? "ghost" : "gold"} onClick={() => setScoringGroup(null)}>
                      {groupFilled(g) ? "Guardar y volver" : "Guardar y seguir después"}
                    </Btn>
                    {pendiente && (
                      <Btn variant="gold" onClick={() => { setScoringGroup(pendiente.id); window.scrollTo(0, 0); }}>
                        Siguiente tarjeta · Grupo {pendiente.id} →
                      </Btn>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
          {canEdit && !groupFilled(g) && (
            <div style={{ fontSize: 12.5, color: "#7a8780", marginTop: 8, textAlign: "right" }}>
              Lo que anotas se guarda solo, hoyo por hoyo: puedes salir y volver cuando quieras.
            </div>
          )}
        </div>
      );
    }
    // El prestado solo existe para Grupos vs. Grupos: con un único grupo ese
    // concurso no se juega y no hay de dónde prestar, así que no se pregunta.
    // Con más grupos de 3 que de 4 tampoco: ahí no se presta, se sortea quién sale.
    const threeGroups = groups.length > 1 && !conTres ? groups.filter((x) => x.playerIds.length === 3) : [];
    const grossTotal = (pid) => {
      for (const gr of groups) { const s = gr.scores[pid]; if (s && s.length) return s.reduce((sum, v) => sum + (parseInt(v) || 0), 0); }
      return null;
    };
    const cuantosJuegan = groups.reduce((n, x) => n + x.playerIds.length, 0);
    const allLoansChosen = threeGroups.every((x) => loanChoices[x.id]);
    const faltaSorteo = aSortear.filter((x) => !sorteoValido(x));
    const startConsolidate = () => {
      if (threeGroups.length > 0 || aSortear.length > 0) { setLoanChoices({}); setLoanStep(true); }
      else consolidate({});
    };
    return (
      <div>
        <Head />
        {tarjetaReglas()}
        {mode === "admin" && (
          <Card style={{ padding: 12, marginBottom: 12, background: C.cream }}>
            <div style={{ fontSize: 13, color: "#3a4a42" }}>ℹ️ Los scores se anotan desde <b>Iniciar Ronda</b> (cada anotador entra ahí desde su celular). Aquí puedes seguir el avance en vivo, gestionar las parejas y consolidar al final.</div>
          </Card>
        )}
        {/* Encabeza la lista de grupos: recién confirmados, lo que sigue es avisarles. Lo puede
            mandar cualquiera que vea la fecha. Una ronda rápida o libre de un solo grupo no
            tiene a quién avisarle. */}
        {(groups.length > 1 || (groups.length === 1 && !event.quick)) && (
          <div ref={cajaCompartir} data-compartir-grupos>
            <Card style={{ padding: 14, marginBottom: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                <div style={{ flex: "1 1 200px", fontSize: 13, color: "#5c6b63", lineHeight: 1.45 }}>
                  <div style={{ fontWeight: 700, fontSize: 14.5, color: C.green }}>
                    {groups.length === 1 ? "1 grupo confirmado" : `${groups.length} grupos confirmados`} · {cuantosJuegan} jugador{cuantosJuegan === 1 ? "" : "es"}
                  </div>
                  {!hayScores && <div style={{ marginTop: 3 }}>Avísales con quién juega cada uno, por qué hoyo sale y quién anota. Si las parejas ya están, también van. Si algo cambia, compártelo otra vez.</div>}
                </div>
                <Btn variant={hayScores ? "ghost" : "gold"} onClick={() => openWhatsApp(gruposShareText(event, { community, course, players,
                  anotador: (x) => (anotadorValido(x) ? resolveName(x.scorerId, players) : ""), enlace: window.location.origin + window.location.pathname }))}>
                  📲 Compartir {groups.length === 1 ? "el grupo" : "los grupos"}
                </Btn>
              </div>
            </Card>
          </div>
        )}
        {ausentes.some((a) => !groups.some((x) => x.id === a.de)) && (
          <Card style={{ padding: "9px 14px", marginBottom: 12 }}>
            {ausentes.filter((a) => !groups.some((x) => x.id === a.de)).map((a) => avisoAusente(a, true))}
          </Card>
        )}
        <div style={{ display: "grid", gap: 10, marginBottom: 16 }}>
          {groups.map((g) => {
            const done = groupFilled(g);
            // Sortear/elegir parejas y reemplazar jugadores son cambios que
            // afectan las cuentas: los hace el anotador del grupo, quien organiza
            // la fecha o un administrador de la comunidad, no cualquiera del grupo.
            const canDraw = organiza || g.scorerId === me.id;
            const iScore = puedeAnotar(g);
            // El anotador se puede cambiar durante el juego: lo hace quien
            // organiza (o un admin) o el propio anotador (para pasarle la posta).
            const puedeCambiarAnotador = organiza || g.scorerId === me.id;
            return (
              <Card key={g.id} style={{ padding: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <div style={{ fontWeight: 700 }}>Grupo {g.id} · salida hoyo {nroHoyo(course, salidaDe(g) - 1)}</div>
                    <div style={{ color: "#7a8780", fontSize: 13 }}>{g.playerIds.map((id) => resolveName(id, players)).join(", ")}</div>
                    <div style={{ fontSize: 12.5, color: anotadorValido(g) ? "#7a8780" : C.red, marginTop: 3, fontWeight: anotadorValido(g) ? 400 : 700 }}>
                      {anotadorValido(g) ? <>Anotador: {resolveName(g.scorerId, players)}{g.scorerId === me.id ? " (tú)" : ""}</> : "⚠️ Sin anotador con cuenta"}
                    </div>
                    {ausentes.filter((a) => a.de === g.id).map((a) => avisoAusente(a))}
                    {conTres && g.playerIds.length > 3 && sorteoValido(g) && (
                      <div data-sorteo-hecho={g.id} style={{ fontSize: 12.5, color: "#7a8780", marginTop: 3 }}>
                        🎲 No cuenta{g.fueraGvG.length > 1 ? "n" : ""} en Grupos vs. Grupos: <b>{g.fueraGvG.map((id) => resolveName(id, players)).join(" y ")}</b> (sorteo)
                      </div>
                    )}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    {done ? <Chip tone="green">Completo</Chip> : <Chip tone="neutral">Pendiente</Chip>}
                    <Btn variant={iScore && !done ? "primary" : "ghost"} onClick={() => setScoringGroup(g.id)}>
                      {iScore ? (done ? "Editar" : "Llenar scores") : "👀 Ver en vivo"}
                    </Btn>
                  </div>
                </div>
                {g.playerIds.length < minPorGrupo && (
                  <div data-corto={g.id} style={{ marginTop: 10, fontSize: 12.5, lineHeight: 1.6 }}>
                    <b style={{ color: C.red }}>Quedó con {g.playerIds.length} y el mínimo es {minPorGrupo}.</b> {arreglarGrupo(g)}
                  </div>
                )}
                {/* Cambiar quién anota, sin rehacer los grupos */}
                {puedeCambiarAnotador && (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: "#7a8780", textTransform: "uppercase", letterSpacing: .3 }}>Anota</span>
                    <select style={{ ...inputStyle, width: "auto", padding: "6px 10px", marginBottom: 0 }}
                      value={anotadorValido(g) ? g.scorerId : ""} onChange={(e) => setGroup(g.id, { scorerId: e.target.value || null, scorerAt: Date.now() })}>
                      {!anotadorValido(g) && <option value="">Elegir…</option>}
                      {anotadoresPosibles(g).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </select>
                    <span style={{ fontSize: 11.5, color: "#9aa69e" }}>Solo esta persona escribe los scores; el resto mira.</span>
                  </div>
                )}
                {/* La salida define qué hoyos son Front y cuáles Back: si se
                    puso mal, se corrige aquí sin rehacer los grupos. Lo puede
                    hacer quien organiza (o un admin) y el anotador del grupo. */}
                {(organiza || g.scorerId === me.id) && !fija && <SalidaEditable start={g.start} onChange={(h) => cambiarSalida(g, h)} />}
                <TeeDraw g={g} players={players} canDraw={canDraw} onDraw={(final, dm) => setGroup(g.id, { drawnOrder: final, drawnMode: dm })} />
                {canDraw && (cambio && cambio.gid === g.id ? (
                  <CambiarJugador key={cambio.vez} g={g} grupos={groups} libre={community.id === "libre"} rapida={!!event.quick} players={players} meId={me.id}
                    miembros={community.id === "libre" ? [] : miembrosAlfabetico(community, players).filter((m) => !groups.some((gr) => gr.playerIds.includes(m)))}
                    inicial={cambio} puedeMover={organiza} quienAnotaria={quienAnotaria} onCancelar={() => setCambio(null)} onConfirmar={(c) => confirmarCambio(g, c)} />
                ) : (
                  <button onClick={() => abrirCambio(g.id)} style={{ marginTop: 8, border: "none", background: "transparent", color: "#7a8780", fontWeight: 700, cursor: "pointer", fontSize: 12.5, fontFamily: "'Spline Sans',sans-serif", padding: 0 }}>↔ Cambiar jugador <span style={{ fontWeight: 400 }}>(o no llegó)</span></button>
                ))}
              </Card>
            );
          })}
        </div>

        {organiza && loanStep && conTres && (
          <Card style={{ padding: 18, marginBottom: 14, border: `1.5px solid ${C.gold}` }}>
            <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 18, color: C.green, marginBottom: 6 }}>Grupos vs. Grupos: cada grupo juega con 3</div>
            <div style={{ fontSize: 13, color: "#5c6b63", marginBottom: 12, lineHeight: 1.55 }}>
              Hay más grupos de 3 que de 4 ({textoArmado(groups.map((x) => x.playerIds.length))}), así que no se presta a nadie:
              en <b>Grupos vs. Grupos</b> cada grupo juega con <b>tres scores</b> y en cada grupo de 4 sale uno{groups.some((x) => x.playerIds.length === 5) ? " (en el de 5, dos)" : ""}, <b>por sorteo</b>.
              El que sale sigue jugando todo lo demás (individual, parejas, medal) y cobra o paga este concurso con su grupo, como cualquiera.
            </div>
            <div style={{ display: "grid", gap: 8, marginBottom: 12 }}>
              {aSortear.map((x) => {
                const c = nombresCortos(x.playerIds, players);
                const listo = sorteoValido(x);
                return (
                  <div key={x.id} data-sorteo-grupo={x.id} style={{ padding: "9px 12px", borderRadius: 10, background: listo ? "rgba(212,168,67,.12)" : C.cream, fontSize: 13.5, lineHeight: 1.45 }}>
                    <b style={{ color: C.green }}>Grupo {x.id}</b> <span style={{ color: "#7a8780" }}>({x.playerIds.map(c).join(", ")})</span>
                    <div>{listo
                      ? <>No cuenta en Grupos vs. Grupos: <b>{x.fueraGvG.map((id) => resolveName(id, players)).join(" y ")}</b> 🎲</>
                      : <span style={{ color: "#7a8780" }}>Falta sortear quién no cuenta.</span>}</div>
                  </div>
                );
              })}
            </div>
            {faltaSorteo.length > 0 ? (
              <Btn variant="gold" onClick={sortearFuera}>🎲 Sortear quién no cuenta</Btn>
            ) : (
              <div style={{ fontSize: 12.5, color: "#7a8780" }}>El sorteo quedó guardado en la fecha y no se repite.</div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 14, gap: 10, flexWrap: "wrap" }}>
              <Btn variant="ghost" onClick={() => setLoanStep(false)}>Cancelar</Btn>
              <Btn variant="gold" disabled={faltaSorteo.length > 0} onClick={() => { setLoanStep(false); consolidate({}); }}>Confirmar y consolidar →</Btn>
            </div>
          </Card>
        )}

        {organiza && loanStep && !conTres && (
          <Card style={{ padding: 18, marginBottom: 14, border: `1.5px solid ${C.gold}` }}>
            <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 18, color: C.green, marginBottom: 6 }}>Jugador prestado para grupos de 3</div>
            <div style={{ fontSize: 13, color: "#7a8780", marginBottom: 12 }}>
              Para el concurso <b>Grupos vs. Grupos</b>, cada grupo de 3 recibe un jugador prestado de otro grupo, que entra con el score que ya jugó.
              Por la regla 10 se sortea de un <b>grupo de cuatro</b>; solo presta el score: cobra y paga con su propio grupo.
            </div>
            {threeGroups.map((tg) => {
              const deCuatro = groups.filter((x) => x.id !== tg.id && x.playerIds.length === 4);
              const candidatos = (deCuatro.length ? deCuatro : groups.filter((x) => x.id !== tg.id)).flatMap((x) => x.playerIds);
              return (
              <Field key={tg.id} label={`Prestado para el Grupo ${tg.id} (${(() => { const c = nombresCortos(tg.playerIds, players); return tg.playerIds.map(c).join(", "); })()})`}>
                <select style={inputStyle} value={loanChoices[tg.id] || ""} onChange={(e) => setLoanChoices({ ...loanChoices, [tg.id]: e.target.value || undefined })}>
                  <option value="">Elegir jugador…</option>
                  {candidatos.map((pid) => (
                    <option key={pid} value={pid}>{resolveName(pid, players)} — {grossTotal(pid) ?? "?"} golpes</option>
                  ))}
                </select>
              </Field>
              );
            })}
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
              <Btn variant="ghost" onClick={() => setLoanStep(false)}>Cancelar</Btn>
              <Btn variant="gold" disabled={!allLoansChosen} onClick={() => { setLoanStep(false); consolidate(loanChoices); }}>Confirmar y consolidar →</Btn>
            </div>
            {!allLoansChosen && (
              <div style={{ fontSize: 12.5, color: C.gold, fontWeight: 700, marginTop: 8 }}>
                Falta elegir el prestado {threeGroups.filter((x) => !loanChoices[x.id]).map((x) => `del Grupo ${x.id}`).join(" y ")}.
              </div>
            )}
          </Card>
        )}

        {organiza && !loanStep && (
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            {/* una ronda rápida nunca pasó por la etapa de inscripción/grupos */}
            {event.quick ? <Btn variant="ghost" onClick={onClose}>← Salir</Btn>
              : <Btn variant="ghost" onClick={() => updateEvent((ev) => ({ status: "grupos", groups: conGente(ev) }))}>← Grupos</Btn>}
            <Btn variant="gold" disabled={!allScored} onClick={startConsolidate}>
              {simpleMode ? "Terminar ronda →" : "Consolidar resultados →"}
            </Btn>
          </div>
        )}
        {!allScored && (() => {
          const faltan = loQueFalta();
          return (
            <div style={{ marginTop: 10 }}>
              {faltan.length > 0 && (
                <Card style={{ padding: 14, border: `1.5px solid ${C.gold}`, marginBottom: 8 }}>
                  <div style={{ fontWeight: 700, fontSize: 13.5, color: C.green, marginBottom: 7 }}>
                    Falta esto para poder consolidar
                  </div>
                  <div style={{ display: "grid", gap: 5 }}>
                    {faltan.map((f, i) => (
                      <div key={i} style={{ fontSize: 12.5, color: "#5c6b63", lineHeight: 1.45 }}>
                        {f.grupo != null && <b style={{ color: C.green }}>Grupo {f.grupo}</b>}{f.grupo != null && " · "}{f.txt}
                        {(() => {
                          // Lo que se puede resolver aquí mismo, para quien puede hacer el cambio.
                          const gr = groups.find((x) => x.id === f.grupo);
                          if (!gr || !(organiza || gr.scorerId === me.id)) return null;
                          const losOtrosYa = f.sinNada && gr.playerIds.some((p) => p !== f.sinNada && hayGolpes(gr.scores[p]));
                          return losOtrosYa ? <>{" "}<button type="button" data-no-llego={f.sinNada} onClick={() => abrirCambio(gr.id, f.sinNada, NADIE)} style={enlaceStyle}>¿No llegó? Sacarlo</button></>
                            : f.pocos ? <>{" "}{arreglarGrupo(gr)}</> : null;
                        })()}
                      </div>
                    ))}
                  </div>
                  <div style={{ fontSize: 11.5, color: "#7a8780", marginTop: 9, lineHeight: 1.5 }}>
                    Lo completa el anotador de ese grupo. Si esa persona ya se fue, quien organiza (o un
                    administrador) puede ponerse como anotador del grupo y terminar la tarjeta.
                  </div>
                </Card>
              )}
              <div style={{ color: "#7a8780", fontSize: 13 }}>
                {event.quick
                  ? "Cuando todas las tarjetas estén completas se calculan los resultados. Mientras tanto puedes salir: lo anotado queda guardado."
                  : `Cuando todos los grupos estén completos, ${organiza ? "consolidas tú el evento (o un administrador)" : nombreOrganizador ? `${nombreOrganizador} (organiza) o un administrador consolida el evento` : "un administrador consolida el evento"}.`}
              </div>
            </div>
          );
        })()}
      </div>
    );
  }

  // cerrado: se muestran los resultados y se pueden compartir por WhatsApp
  const roundSaved = rounds.find((r) => r.id === (event.resultsRoundId || event.id));
  return (
    <div>
      <Head />
      <Card style={{ padding: 18, color: "#7a8780", marginBottom: 14 }}>
        {community.id === "libre"
          ? <>Ronda cerrada. Los resultados y la tarjeta completa quedaron en <b style={{ color: C.green }}>Jugador (yo)</b>, para ti y para cada participante con cuenta.</>
          : <>Evento consolidado. Los resultados están en la pestaña <b style={{ color: C.green }}>Resultados</b> de la comunidad y en la Money List.</>}
      </Card>
      {admin && (
        <Card style={{ padding: 16, marginBottom: 14, border: `1.5px dashed ${C.gold}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <div style={{ fontSize: 13, color: "#5c6b63" }}>
              ¿Apareció un score mal anotado? Puedes <b style={{ color: C.green }}>reabrir</b> la fecha, corregir la tarjeta y volver a consolidar.
              Si lo que quieres es borrarla del todo, reábrela y usa <b style={{ color: C.green }}>🗑 Eliminar</b>.
              {event.correcciones > 0 && <> · Ya se corrigió {event.correcciones} {event.correcciones === 1 ? "vez" : "veces"}.</>}
            </div>
            <Btn variant="ghost" onClick={reabrir}>↩︎ Reabrir para corregir</Btn>
          </div>
        </Card>
      )}
      {admin && roundSaved && !roundSaved.results.simple && (
        <AuditoriaFecha round={roundSaved} event={event} community={community}
          // La tarjeta con la que se CONSOLIDÓ (la que quedó guardada en la fecha).
          course={canchaDeLaFecha(cancha, roundSaved.recorrido)}
          rondasPrevias={tarjetas.filter((r) => r.communityId === community.id)} />
      )}
      {roundSaved && (
        <>
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 14 }}>
            <ShareRoundBtn round={roundSaved} communityName={community.id === "libre" ? null : community.name}
              courseName={course?.name} currency={community.currency} />
          </div>
          {roundSaved.results.simple
            ? <SimpleResults results={roundSaved.results} />
            : <Results results={roundSaved.results} community={community} course={canchaDeLaFecha(cancha, roundSaved.recorrido)} ronda={roundSaved} />}
        </>
      )}
    </div>
  );
}


/* Editor de reglas de la comunidad (solo admins): % hándicap, caminos, Medal
   y la Regla 8 con sus hoyos POR CANCHA. */
function CommunityRulesEditor({ community, courses, onCancel, onSave }) {
  const [f, setF] = useState({
    rulePct: community.rulePct, tokenValue: community.tokenValue, currency: community.currency,
    front: community.bet.front, back: community.bet.back, match: community.bet.match, bye: community.bet.bye,
    medalTokens: community.medal?.tokens || 0, medalPct: community.medal?.rulePct || 100, regla8: !!community.regla8,
    multiStroke: !!community.multiStroke,
    armado: modoArmado(community),
    miembrosOrganizan: miembrosCreanEventos(community),
  });
  const [map, setMap] = useState(community.regla8Map || {});
  const [rk, setRk] = useState({ wMoney: rankWeights(community).pctMoney, wPart: rankWeights(community).pctPart });
  const [pz, setPz] = useState(pozoConcepts(community));
  const upd = (k) => (e) => setF({ ...f, [k]: e.target.value });
  // Los dos pesos del ranking siempre suman 100: al mover uno se ajusta el otro.
  const setPeso = (campo) => (e) => {
    const v = Math.max(0, Math.min(100, parseInt(e.target.value) || 0));
    setRk(campo === "wMoney" ? { wMoney: v, wPart: 100 - v } : { wMoney: 100 - v, wPart: v });
  };
  const toggleHole = (courseId, h) => setMap((m) => {
    const cur = m[courseId] || [];
    const next = cur.includes(h) ? cur.filter((x) => x !== h) : [...cur, h].sort((a, b) => a - b);
    return { ...m, [courseId]: next };
  });
  return (
    <Card style={{ padding: 22 }}>
      <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 22, color: C.green, marginBottom: 16 }}>Reglas de {community.name}</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
        <Field label="Regla % hándicap"><input style={inputStyle} type="number" inputMode="numeric" value={f.rulePct} onChange={upd("rulePct")} /></Field>
        <Field label="Valor del token"><input style={inputStyle} type="number" inputMode="numeric" value={f.tokenValue} onChange={upd("tokenValue")} /></Field>
        <Field label="Moneda">
          <select style={inputStyle} value={f.currency} onChange={upd("currency")}><option>S/.</option><option>$</option></select>
        </Field>
      </div>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green, letterSpacing: .4, textTransform: "uppercase", marginBottom: 8 }}>Caminos por apuesta</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12 }}>
        {[["front", "Front"], ["back", "Back"], ["match", "Match"], ["bye", "Bye"]].map(([k, l]) => (
          <Field key={k} label={l}><input style={inputStyle} type="number" inputMode="numeric" value={f[k]} onChange={upd(k)} /></Field>
        ))}
      </div>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green, letterSpacing: .4, textTransform: "uppercase", marginBottom: 8 }}>Medal (opcional)</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <Field label="Caminos Medal (0 = sin Medal)"><input style={inputStyle} type="number" inputMode="numeric" value={f.medalTokens} onChange={upd("medalTokens")} /></Field>
        <Field label="% hándicap del Medal"><input style={inputStyle} type="number" inputMode="numeric" value={f.medalPct} onChange={upd("medalPct")} /></Field>
      </div>
      <label style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 10, cursor: "pointer" }}>
        <input type="checkbox" checked={f.multiStroke} onChange={(e) => setF({ ...f, multiStroke: e.target.checked })} style={{ width: 18, height: 18, marginTop: 2 }} />
        <span style={{ fontSize: 13.5 }}>
          <b>Más de 1 stroke por hoyo</b>: cuando la diferencia de hándicap ajustado supera los 18, se reparte un segundo stroke en los hoyos de menor índice.
          <span style={{ display: "block", color: "#7a8780", fontSize: 12.5, marginTop: 2 }}>
            {f.multiStroke ? "Activada: un gap de 20, por ejemplo, da 2 strokes en los hoyos de índice 1 y 2." : "Desactivada (clásico): máximo 1 stroke por hoyo, aunque el gap sea mayor a 18."}
          </span>
        </span>
      </label>
      {/* Cómo se arman los grupos al cerrar la inscripción (a mano es la
          sugerencia; al azar, la regla que se aplica). */}
      <Field label="Armado de grupos" hint={`Ejemplos: 10 inscritos → ${textoArmado(armadoSugerido(10, f.armado).grupos)}${armadoSugerido(10, f.armado).espera ? ` y ${armadoSugerido(10, f.armado).espera} esperan` : ""}; 13 → ${textoArmado(armadoSugerido(13, f.armado).grupos)}${armadoSugerido(13, f.armado).espera ? ` y ${armadoSugerido(13, f.armado).espera} espera` : ""}.`}>
        <select data-armado style={inputStyle} value={f.armado} onChange={(e) => setF({ ...f, armado: e.target.value })}>
          {Object.entries(MODOS_ARMADO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
      <label style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 10, cursor: "pointer" }}>
        <input data-miembros-organizan type="checkbox" checked={f.miembrosOrganizan} onChange={(e) => setF({ ...f, miembrosOrganizan: e.target.checked })} style={{ width: 18, height: 18, marginTop: 2 }} />
        <span style={{ fontSize: 13.5 }}>
          <b>Cualquier miembro puede crear eventos</b>: quien lo crea lo organiza. Cierra la inscripción, arma los grupos (a mano o al azar), designa anotadores y consolida.
          <span style={{ display: "block", color: "#7a8780", fontSize: 12.5, marginTop: 2 }}>
            {f.miembrosOrganizan
              ? "Activado: todos los miembros ven «+ Crear evento». Reabrir un evento cerrado y la auditoría siguen siendo de los administradores."
              : "Desactivado: solo los administradores crean eventos."}
          </span>
        </span>
      </label>
      <label style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 10, cursor: "pointer" }}>
        <input type="checkbox" checked={f.regla8} onChange={(e) => setF({ ...f, regla8: e.target.checked })} style={{ width: 18, height: 18, marginTop: 2 }} />
        <span style={{ fontSize: 13.5 }}>
          <b>Regla 8</b>: en los hoyos marcados abajo (par 3), el stroke solo sirve para llegar al par.
          <span style={{ display: "block", color: "#7a8780", fontSize: 12.5, marginTop: 2 }}>
            Un gross de 4 con stroke queda en 3; uno de 3 se queda en 3, el stroke no lo baja a 2.
          </span>
        </span>
      </label>
      {f.regla8 && (
        <div style={{ padding: 12, background: C.cream, borderRadius: 12, marginBottom: 14 }}>
          <div style={{ fontSize: 12.5, color: "#7a8780", marginBottom: 10 }}>Marca en qué hoyos aplica la Regla 8, cancha por cancha (normalmente los par 3):</div>
          {courses.map((co) => (
            <div key={co.id} style={{ marginBottom: 10 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 6 }}>{co.name}</div>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                {co.pars.map((par, i) => {
                  const h = i + 1;
                  const sel = (map[co.id] || []).includes(h);
                  return (
                    <button key={h} onClick={() => toggleHole(co.id, h)} title={`Hoyo ${h} · Par ${par}`} style={{
                      border: "none", cursor: "pointer", width: 30, height: 30, borderRadius: 8, fontSize: 11.5, fontWeight: 700,
                      background: sel ? C.gold : par === 3 ? "rgba(212,168,67,.18)" : C.creamDk,
                      color: sel ? "#2c2003" : "#7a8780" }}>{h}</button>
                  );
                })}
              </div>
            </div>
          ))}
          <div style={{ fontSize: 11.5, color: "#9aa69e" }}>Los hoyos par 3 aparecen sombreados como sugerencia.</div>
        </div>
      )}
      <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green, letterSpacing: .4, textTransform: "uppercase", marginBottom: 8 }}>Ranking</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <Field label="% Money list"><input style={inputStyle} type="number" inputMode="numeric" value={rk.wMoney} onChange={setPeso("wMoney")} /></Field>
        <Field label="% Participación"><input style={inputStyle} type="number" inputMode="numeric" value={rk.wPart} onChange={setPeso("wPart")} /></Field>
      </div>
      <div style={{ fontSize: 12.5, color: "#7a8780", marginBottom: 14, marginTop: -6, lineHeight: 1.6 }}>
        Los dos pesos suman siempre 100. Con <b>{rk.wMoney}/{rk.wPart}</b>{" "}
        {rk.wMoney === rk.wPart ? "pesa igual ganar plata que estar presente."
          : rk.wMoney > rk.wPart ? "manda la money list; la asistencia solo desempata."
          : "manda la asistencia; la plata pesa menos."}{" "}
        Al ranking solo entran las fechas de 2 grupos o más.
      </div>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green, letterSpacing: .4, textTransform: "uppercase", marginBottom: 8 }}>Pozo (solo administradores)</div>
      <div style={{ padding: 12, background: C.cream, borderRadius: 12, marginBottom: 14 }}>
        <div style={{ fontSize: 12.5, color: "#7a8780", marginBottom: 10 }}>
          Porcentajes que se calculan sobre lo ganado en cada fecha:
        </div>
        {pz.map((c, i) => (
          <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 90px 38px", gap: 8, alignItems: "center", marginBottom: 8 }}>
            <input style={inputStyle} value={c.name} placeholder="Concepto"
              onChange={(e) => setPz(pz.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <input style={inputStyle} type="number" inputMode="numeric" value={c.pct}
              onChange={(e) => setPz(pz.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))} />
            <button onClick={() => setPz(pz.filter((_, j) => j !== i))} title={`Quitar ${c.name}`} style={{
              border: "none", cursor: "pointer", width: 34, height: 34, borderRadius: 9, background: "rgba(180,69,47,.12)", color: C.red, fontWeight: 800 }}>×</button>
          </div>
        ))}
        <Btn variant="ghost" onClick={() => setPz([...pz, { name: "", pct: 0 }])}>+ Agregar concepto</Btn>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
        <Btn variant="ghost" onClick={onCancel}>Cancelar</Btn>
        <Btn onClick={() => onSave({
          ...community,
          rulePct: +f.rulePct || 0, tokenValue: +f.tokenValue || 0, currency: f.currency,
          bet: { front: +f.front || 0, back: +f.back || 0, match: +f.match || 0, bye: +f.bye || 0 },
          medal: { tokens: +f.medalTokens || 0, rulePct: +f.medalPct || 100 },
          regla8: !!f.regla8, regla8Map: map, multiStroke: !!f.multiStroke,
          // `prefer4` queda por compatibilidad con versiones viejas de la app.
          armado: f.armado, prefer4: f.armado !== "4y3o5",
          soloAdminsCrean: !f.miembrosOrganizan, miembrosOrganizan: !!f.miembrosOrganizan,
          rank: { wMoney: +rk.wMoney || 0, wPart: +rk.wPart || 0 },
          pozo: pz.filter((c) => (c.name || "").trim()).map((c) => ({ name: c.name.trim(), pct: +c.pct || 0 })),
        })}>Guardar reglas</Btn>
      </div>
    </Card>
  );
}

/* Tira hoyo a hoyo del match entre dos jugadores en una fecha. */
function MatchHoyoAHoyo({ m, nA, nB }) {
  const corto = (n) => n || "";   // ya vienen desambiguados desde el cara a cara
  let acum = 0;
  const estados = m.hoyos.map((h) => { acum += h.gana === "a" ? 1 : h.gana === "b" ? -1 : 0; return acum; });
  const celda = (h, lado) => {
    const gana = h.gana === lado;
    const str = lado === "a" ? h.aStr : h.bStr;
    return (
      <td key={h.hoyo} style={{ padding: "3px 2px", textAlign: "center", background: gana ? "rgba(45,106,79,.14)" : "transparent", fontWeight: gana ? 800 : 500, color: gana ? C.green : C.ink }}>
        <span style={{ position: "relative" }}>
          {lado === "a" ? h.aNet : h.bNet}
          {str > 0 && <span title={`Recibe ${str} stroke${str > 1 ? "s" : ""} en este hoyo`} style={{ color: C.gold, fontSize: 9, verticalAlign: "super", fontWeight: 800 }}>{"•".repeat(Math.min(str, 2))}</span>}
        </span>
        <div style={{ fontSize: 9.5, color: "#9aa69e", fontWeight: 500 }}>{lado === "a" ? h.aGross : h.bGross}</div>
      </td>
    );
  };
  return (
    <div style={{ padding: "0 14px 14px" }}>
      <div style={{ fontSize: 12, color: "#7a8780", marginBottom: 6 }}>
        <b>Neto del match</b> en cada hoyo, con el gross en gris debajo · salida por el hoyo {m.salida ?? m.start} ·
        el punto <span style={{ color: C.gold, fontWeight: 800 }}>•</span> marca el hoyo donde recibe stroke.
        Hándicap del día: {corto(nA)} {m.aHcp} · {corto(nB)} {m.bHcp} — al {m.pct}% la diferencia son{" "}
        <b>{Math.max(m.aStrokes, m.bStrokes)} strokes</b> para {m.aStrokes > m.bStrokes ? corto(nA) : corto(nB)}
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", fontSize: 12, minWidth: 560 }}>
          <thead>
            <tr style={{ color: "#7a8780" }}>
              <th style={{ textAlign: "left", padding: "3px 8px 3px 0", whiteSpace: "nowrap" }}>Hoyo</th>
              {/* Jugando una vuelta dos veces, el hoyo real (la 2ª pasada en dorado). */}
              {m.hoyos.map((h) => <th key={h.hoyo} title={h.segunda ? `Hoyo ${h.nro} (2ª pasada)` : `Hoyo ${h.nro ?? h.hoyo}`}
                style={{ padding: "3px 2px", minWidth: 26, fontWeight: 700, color: h.segunda ? C.gold : undefined }}>{h.nro ?? h.hoyo}</th>)}
              <th style={{ padding: "3px 8px" }}>Gana</th>
            </tr>
          </thead>
          <tbody>
            <tr style={{ borderTop: `1px solid ${C.line}` }}>
              <td style={{ padding: "3px 8px 3px 0", fontWeight: 700, whiteSpace: "nowrap" }}>{corto(nA)}<div style={{ fontSize: 10, color: "#9aa69e", fontWeight: 500 }}>{m.aStrokes ? `+${m.aStrokes} strokes` : "scratch"}</div></td>
              {m.hoyos.map((h) => celda(h, "a"))}
              <td style={{ padding: "3px 8px", fontWeight: 800, color: C.green, textAlign: "center" }}>{m.aHoyos}</td>
            </tr>
            <tr style={{ borderTop: `1px solid ${C.line}` }}>
              <td style={{ padding: "3px 8px 3px 0", fontWeight: 700, whiteSpace: "nowrap" }}>{corto(nB)}<div style={{ fontSize: 10, color: "#9aa69e", fontWeight: 500 }}>{m.bStrokes ? `+${m.bStrokes} strokes` : "scratch"}</div></td>
              {m.hoyos.map((h) => celda(h, "b"))}
              <td style={{ padding: "3px 8px", fontWeight: 800, color: C.green, textAlign: "center" }}>{m.bHoyos}</td>
            </tr>
            <tr style={{ borderTop: `1px solid ${C.line}`, color: "#7a8780" }}>
              <td style={{ padding: "3px 8px 3px 0", whiteSpace: "nowrap" }}>Va ganando</td>
              {m.hoyos.map((h, i) => (
                <td key={h.hoyo} style={{ padding: "3px 2px", textAlign: "center", fontWeight: 700, color: estados[i] > 0 ? C.green : estados[i] < 0 ? C.red : "#9aa69e" }}>
                  {estados[i] === 0 ? "AS" : Math.abs(estados[i])}
                </td>
              ))}
              <td style={{ padding: "3px 8px" }} />
            </tr>
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 12, color: "#7a8780", marginTop: 6 }}>
        {m.aHoyos === m.bHoyos
          ? `Empatados ${m.aHoyos}–${m.bHoyos}, con ${m.empatados} hoyos partidos.`
          : `${m.aHoyos > m.bHoyos ? corto(nA) : corto(nB)} ganó el match ${Math.max(m.aHoyos, m.bHoyos)}–${Math.min(m.aHoyos, m.bHoyos)}, con ${m.empatados} hoyos partidos.`}
        {" "}«Va ganando» es la diferencia acumulada: AS es empate.
      </div>
    </div>
  );
}

/* El evento que ya hay ese día, con la puerta para ir a él. Sale al crear uno (el mismo no
   se puede; en otra cancha solo se avisa) y cuando, por crearlos dos personas a la vez,
   quedaron dos iguales. */
const ESTADO_EVENTO = { inscripcion: ["Inscripción", "gold"], grupos: ["Armando grupos", "gold"], jugando: ["En juego", "green"], cerrado: ["Cerrado", "neutral"] };
function EventosDeEseDia({ titulo, eventos, nota, freno, players, courses, onVer }) {
  return (
    <div data-ya-hay={freno ? "igual" : "otro"} role="status" style={{ border: `1.5px solid ${freno ? C.redSoft : C.gold}`, borderRadius: 12, padding: "12px 14px", marginBottom: 14, fontSize: 13, lineHeight: 1.5, color: "#5c6b63" }}>
      <div style={{ fontWeight: 700, fontSize: 13.5, color: freno ? C.red : C.green }}>{titulo}</div>
      {eventos.map((e) => {
        const [lbl, tone] = ESTADO_EVENTO[e.status] || ["—", "neutral"], n = (e.registered || []).length;
        return (
          <div key={e.id} style={{ marginTop: 7 }}>
            <b style={{ color: C.ink }}>{e.name}</b> <Chip tone={tone}>{lbl}</Chip>
            <div style={{ fontSize: 12.5, color: "#7a8780" }}>
              {courses.find((c) => c.id === e.courseId)?.name}{e.createdBy ? ` · organiza ${resolveName(e.createdBy, players)}` : ""} · {n} inscrito{n === 1 ? "" : "s"}
            </div>
            <button type="button" onClick={() => onVer(e.id)} style={{ marginTop: 4, border: "none", background: "transparent", color: C.green, cursor: "pointer", padding: "5px 0", fontWeight: 700, fontSize: 13, textDecoration: "underline", fontFamily: "'Spline Sans',sans-serif" }}>Ver ese evento →</button>
          </div>
        );
      })}
      <div style={{ marginTop: 5 }}>{nota}</div>
    </div>
  );
}

function CommunityDetail({ community, rounds, roundsStats, players, communities, me, events, eventsAll, setEvents, courses, onUpdateCommunity, onSaveRound, onDeleteRound, onBack, onStartRound, initialEventId }) {
  const [tab, setTab] = useState(initialEventId ? "eventos" : "jugadores");
  const enCelular = useMedia("(max-width: 680px)");
  const [openRound, setOpenRound] = useState(null);
  const [managingEventId, setManagingEventId] = useState(initialEventId || null);
  const [creatingEvent, setCreatingEvent] = useState(false);
  const [editingRules, setEditingRules] = useState(false);
  const [evForm, setEvForm] = useState({ name: "", courseId: courses[0]?.id, date: hoyISO() });
  const [evReglas, setEvReglas] = useState(null);   // reglas solo para el evento que se está creando (null = las de la comunidad)
  const [evIntento, setEvIntento] = useState(false);   // ya tocó «Crear evento»: se le dice qué falta
  const [evCreando, setEvCreando] = useState(false);
  const [rankSort, setRankSort] = useState("rank");
  const [h2h, setH2h] = useState({ a: me.id, b: "" });
  const [h2hAbierta, setH2hAbierta] = useState(null);   // qué fecha muestra el hoyo a hoyo
  const cur = community.currency;
  const temporadas = temporadasDe(community.id, rounds, community);
  const [temporada, setTemporada] = useState(temporadas[0] || temporadaActual());
  // Los resultados de la comunidad, de la fecha más reciente a la más antigua
  const commRounds = rounds.filter((r) => r.communityId === community.id && !r.soloTarjeta && temporadaDe(r) === temporada)
    .sort(masRecientePrimero);
  const list = communityMoneyList(community.id, rounds, temporada, community);
  const ranking = communityRanking(community, rounds, temporada);
  const pozo = communityPozo(community, rounds, temporada);
  const histTemp = historicoDe(community, temporada);
  const commEvents = events.filter((e) => e.communityId === community.id);
  const iAmAdmin = isAdmin(community, me.id);
  const isOwner = community.admin === me.id;
  /* Crear un evento: cualquier miembro, salvo que la comunidad lo deje solo a sus
     administradores (⚙️ Reglas → «Cualquier miembro puede crear eventos»). Quien lo crea
     lo organiza: cierra la inscripción, arma los grupos, designa anotadores y consolida.
     Reabrir y auditar siguen siendo de los administradores. */
  const puedoCrearFecha = iAmAdmin || (miembrosCreanEventos(community) && (community.members || []).includes(me.id));
  const managingEvent = commEvents.find((e) => e.id === managingEventId);
  const verEvento = (id) => { setCreatingEvent(false); setManagingEventId(id); };
  const nombreCancha = (id) => courses.find((c) => c.id === id)?.name || "esa cancha";
  const eseDia = eventosDeEseDia(commEvents, community.id, evForm.date, evForm.courseId);
  const leFaltaAlEvento = !evForm.name.trim() ? "Falta el nombre del evento (arriba)." : !evForm.date ? "Falta la fecha del evento (arriba)." : "";
  // Dos iguales que se crearon a la vez: cada uno avisa del otro, mientras no esté cerrado.
  const repetidoDe = (e) => (e.quick || e.status === "cerrado" ? null
    : eventosDeEseDia(commEvents.filter((x) => x.id !== e.id), community.id, e.date, e.courseId).igual);
  const crearEvento = async () => {
    setEvIntento(true);
    if (leFaltaAlEvento || eseDia.igual) return;
    // Otro miembro pudo crear el mismo hace unos segundos: se mira la nube antes.
    setEvCreando(true);
    const nube = await eventosAhora(community.id);
    setEvCreando(false);
    if (nube.length) setEvents((prev) => mergeEvents(prev, nube));
    const { igual, otros } = eventosDeEseDia(mergeEvents(eventsAll, nube), community.id, evForm.date, evForm.courseId);
    if (igual) return;   // el aviso sale solo: ese evento acaba de llegar a la lista
    if (otros.length && !window.confirm(`El ${fechaCorta(evForm.date)} ya hay otro evento: «${otros[0].name}», en ${nombreCancha(otros[0].courseId)}.\n\n¿Crear uno más, en ${nombreCancha(evForm.courseId)}?`)) return;
    const propias = evReglas ? reglasDeForm(evReglas, community, evForm.courseId) : null;
    const ev = { id: "ev" + Date.now(), communityId: community.id, courseId: evForm.courseId, date: evForm.date, name: evForm.name.trim(), status: "inscripcion", createdBy: me.id, registered: [], groups: [], resultsRoundId: null,
      ...(esPorVuelta(evForm.recorrido) ? { recorrido: evForm.recorrido } : {}),
      ...(propias && !mismasReglas(propias, community, evForm.courseId) ? { reglasPropias: propias, reglasAt: Date.now(), reglasPor: me.id } : {}) };
    setEvents((prev) => [ev, ...prev]); verEvento(ev.id);
  };

  const toggleAdmin = (pid) => {
    const admins = community.admins || [];
    const next = admins.includes(pid) ? admins.filter((x) => x !== pid) : [...admins, pid];
    onUpdateCommunity(decidir(community, pid, { admins: next }));
  };
  const applicants = community.applicants || [];
  const blocked = community.blocked || [];
  const approve = (pid) => onUpdateCommunity(decidir(community, pid, {
    members: community.members.includes(pid) ? community.members : [...community.members, pid],
    applicants: applicants.filter((x) => x !== pid),
  }));
  const reject = (pid) => onUpdateCommunity(decidir(community, pid, { applicants: applicants.filter((x) => x !== pid) }));
  const removeMember = (pid) => {
    if (!window.confirm(`¿Sacar a ${resolveName(pid, players)} de la comunidad?`)) return;
    onUpdateCommunity(decidir(community, pid, { members: community.members.filter((x) => x !== pid), admins: (community.admins || []).filter((x) => x !== pid) }));
  };
  const blockMember = (pid) => {
    if (!window.confirm(`¿Bloquear a ${resolveName(pid, players)}? No podrá volver a postular hasta que lo desbloquees.`)) return;
    onUpdateCommunity(decidir(community, pid, { members: community.members.filter((x) => x !== pid), admins: (community.admins || []).filter((x) => x !== pid), applicants: applicants.filter((x) => x !== pid), blocked: [...blocked, pid] }));
  };
  const unblock = (pid) => onUpdateCommunity(decidir(community, pid, { blocked: blocked.filter((x) => x !== pid) }));

  /* SUGERENCIAS: cualquier miembro puede proponer una cancha o una modalidad y
     le llega al administrador, que es quien puede aplicarlas. Antes eso se
     hablaba por WhatsApp y se perdía. */
  const sugerencias = community.sugerencias || [];
  const enviarSugerencia = (tipo, texto) => {
    const nueva = { id: "s" + Date.now(), tipo, texto: texto.trim(), de: me.id, fecha: new Date().toISOString() };
    onUpdateCommunity({ ...community, sugerencias: [nueva, ...sugerencias] });
  };
  const cerrarSugerencia = (sid) => onUpdateCommunity({
    ...community,
    sugerencias: sugerencias.map((x) => (x.id === sid ? { ...x, hecha: true, cerradaPor: me.id } : x)),
  });
  const borrarSugerencia = (sid) => onUpdateCommunity({ ...community, sugerencias: sugerencias.filter((x) => x.id !== sid) });
  const sugerenciasAbiertas = sugerencias.filter((x) => !x.hecha);

  const Tab = ({ id, label }) => (
    <button onClick={() => { setTab(id); setOpenRound(null); setManagingEventId(null); }} style={{
      border: "none", cursor: "pointer", padding: "9px 16px", borderRadius: 10, fontWeight: 700, fontSize: 14,
      fontFamily: "'Spline Sans',sans-serif", background: tab === id ? C.green : "transparent", color: tab === id ? C.cream : C.green }}>{label}</button>
  );

  return (
    <div>
      <Btn variant="ghost" onClick={onBack} style={{ marginBottom: 14 }}>← Volver</Btn>
      <Card style={{ padding: 22, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
          <div>
            <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 26, color: C.green }}>{community.name}</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "12px 0 0" }}>
              <Chip tone="gold">{community.gameMode}</Chip>
              <Chip tone="neutral">Regla {community.rulePct}%</Chip>
              <Chip tone="neutral">Token {community.currency}{community.tokenValue}</Chip>
              <Chip tone="green">F{community.bet.front} · B{community.bet.back} · M{community.bet.match} · Bye{community.bet.bye}</Chip>
              {community.medal && community.medal.tokens > 0 && <Chip tone="gold">Medal {community.medal.tokens} ({community.medal.rulePct}%)</Chip>}
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Btn variant="gold" onClick={() => {
              const url = window.location.origin + window.location.pathname;
              const msg = `⛳ Te invito a *${community.name}* en GolfBuddy\n\n`
                + `1️⃣ Entra a: ${url}\n`
                + `2️⃣ Crea tu cuenta (nombre, correo y tu hándicap)\n`
                + `3️⃣ Ve a *Comunidades* → *${community.name}* → *Postular*\n\n`
                + `🎬 Si es tu primera vez, mira cómo se usa (videos cortos): ${url}${HASH_VIDEOS}\n\n`
                + `Te acepto y ya podrás inscribirte a las fechas 👊`;
              window.open("https://wa.me/?text=" + encodeURIComponent(msg), "_blank");
            }}>📲 Invitar</Btn>
            {iAmAdmin && <Btn variant="ghost" onClick={() => setEditingRules(true)}>⚙️ Reglas</Btn>}
            <Btn onClick={onStartRound}>Ronda rápida</Btn>
          </div>
        </div>
      </Card>

      {editingRules && iAmAdmin && (
        <div style={{ marginBottom: 16 }}>
          <CommunityRulesEditor community={community} courses={courses}
            onCancel={() => setEditingRules(false)}
            onSave={(uc) => { onUpdateCommunity(uc); setEditingRules(false); }} />
        </div>
      )}

      {veAnuncios(me, community) && <AdSlot />}

      <div style={{ display: "flex", gap: 6, marginBottom: 16, background: C.creamDk, borderRadius: 12, padding: 4, width: "fit-content", flexWrap: "wrap" }}>
        <Tab id="jugadores" label={`Jugadores (${community.members.length})${iAmAdmin && applicants.length ? " · " + applicants.length + "📩" : ""}`} />
        <Tab id="moneylist" label="Money List" />
        <Tab id="ranking" label="Ranking" />
        <Tab id="caracara" label="Cara a cara" />
        {iAmAdmin && <Tab id="pozo" label="Pozo" />}
        <Tab id="sugerencias" label={`Sugerencias${iAmAdmin && sugerenciasAbiertas.length ? " · " + sugerenciasAbiertas.length + "💡" : ""}`} />
        <Tab id="eventos" label={`Eventos (${commEvents.length})`} />
        <Tab id="resultados" label={`Resultados (${commRounds.length})`} />
      </div>

      {/* TEMPORADA: money list, ranking, pozo y resultados se miran por año */}
      {["moneylist", "ranking", "pozo", "resultados"].includes(tab) && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: "#7a8780", textTransform: "uppercase", letterSpacing: .4 }}>Temporada</span>
          {temporadas.map((t) => (
            <button key={t} onClick={() => setTemporada(t)} style={{
              border: `1.5px solid ${t === temporada ? C.green : C.line}`, background: t === temporada ? C.green : "#fff",
              color: t === temporada ? C.cream : C.ink, borderRadius: 999, padding: "5px 14px", fontWeight: 700, fontSize: 13,
              cursor: "pointer", fontFamily: "'Spline Sans',sans-serif" }}>{t}</button>
          ))}
          {histTemp.fechas > 0 && (
            <span style={{ fontSize: 12, color: "#7a8780" }}>
              incluye <b>{histTemp.fechas}</b> {histTemp.fechas === 1 ? "fecha jugada" : "fechas jugadas"} antes de usar la app
              {histTemp.desde ? ` (${histTemp.desde} a ${histTemp.hasta})` : ""}
            </span>
          )}
        </div>
      )}

      {tab === "jugadores" && (
        <div>
          {/* POSTULANTES (solo admins) */}
          {iAmAdmin && applicants.length > 0 && (
            <Card style={{ padding: 16, marginBottom: 14, border: `1.5px solid ${C.gold}` }}>
              <div style={{ fontWeight: 700, fontSize: 15, color: C.green, marginBottom: 10 }}>📩 Postulantes ({applicants.length})</div>
              <div style={{ display: "grid", gap: 8 }}>
                {applicants.map((id) => (
                  <div key={id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <div style={{ fontWeight: 600 }}>{resolveName(id, players)}</div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <Btn variant="gold" onClick={() => approve(id)}>Aceptar</Btn>
                      <Btn variant="danger" onClick={() => reject(id)}>Rechazar</Btn>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {community.members.length <= 1 && applicants.length === 0 && (
            <Card style={{ padding: 16, marginBottom: 12, background: C.cream }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>Por ahora estás solo en la comunidad</div>
              <div style={{ fontSize: 13.5, color: "#7a8780", lineHeight: 1.6 }}>
                Usa <b>📲 Invitar</b> (arriba) para mandar el enlace por WhatsApp: cada uno crea su cuenta, postula a
                <b> {community.name}</b> y tú lo aceptas desde aquí. Para una fecha suelta también puedes sumar invitados al crear el evento.
              </div>
            </Card>
          )}
          {isOwner && <div style={{ fontSize: 13, color: "#7a8780", marginBottom: 10 }}>Como dueño, puedes nombrar administradores (pueden manejar cualquier evento, editar reglas y gestionar jugadores).</div>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 10 }}>
            {miembrosAlfabetico(community, players).map((id) => {
              const owner = community.admin === id;
              const adminFlag = (community.admins || []).includes(id);
              const isMe = id === me.id;
              return (
                <Card key={id} style={{ padding: 14 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <div style={{ width: 38, height: 38, borderRadius: 999, background: C.green, color: C.lime, display: "grid", placeItems: "center", fontWeight: 800, fontFamily: "'Fraunces'" }}>{resolveName(id, players).slice(0, 1)}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 14.5 }}>{resolveName(id, players)}</div>
                      <div style={{ display: "flex", gap: 4, marginTop: 2, flexWrap: "wrap" }}>
                        {owner && <Chip tone="gold">Dueño</Chip>}
                        {!owner && adminFlag && <Chip tone="green">Admin</Chip>}
                      </div>
                    </div>
                  </div>
                  {isOwner && !owner && (
                    <button onClick={() => toggleAdmin(id)} style={{ marginTop: 10, width: "100%", border: `1.5px solid ${adminFlag ? C.redSoft : C.green}`, background: "transparent", color: adminFlag ? C.red : C.green, cursor: "pointer", borderRadius: 9, padding: "6px", fontWeight: 600, fontSize: 13 }}>
                      {adminFlag ? "Quitar admin" : "Hacer admin"}
                    </button>
                  )}
                  {iAmAdmin && !owner && !isMe && (
                    <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                      <button onClick={() => removeMember(id)} style={{ flex: 1, border: `1.5px solid ${C.line}`, background: "transparent", color: "#7a8780", cursor: "pointer", borderRadius: 9, padding: "6px", fontWeight: 600, fontSize: 12.5 }}>Sacar</button>
                      <button onClick={() => blockMember(id)} style={{ flex: 1, border: `1.5px solid ${C.redSoft}`, background: "transparent", color: C.red, cursor: "pointer", borderRadius: 9, padding: "6px", fontWeight: 600, fontSize: 12.5 }}>Bloquear</button>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>

          {/* BLOQUEADOS (solo admins) */}
          {iAmAdmin && blocked.length > 0 && (
            <Card style={{ padding: 16, marginTop: 14 }}>
              <div style={{ fontWeight: 700, fontSize: 14, color: C.red, marginBottom: 10 }}>Bloqueados ({blocked.length})</div>
              <div style={{ display: "grid", gap: 8 }}>
                {blocked.map((id) => (
                  <div key={id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <div style={{ fontWeight: 600, color: "#7a8780" }}>{resolveName(id, players)}</div>
                    <Btn variant="ghost" onClick={() => unblock(id)}>Desbloquear</Btn>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {tab === "moneylist" && (
        list.length === 0 ? <Card style={{ padding: 22, color: "#7a8780" }}>Todavía no hay rondas jugadas en esta comunidad.</Card> : (
          <Card style={{ overflow: "hidden" }}>
            {enCelular ? (
              <>
                <div style={cabeceraCel}><div>#</div><div>Jugador</div><div style={{ textAlign: "right" }}>Acumulado</div></div>
                {list.map((p, i) => (
                  <div key={p.id} style={filaCel(i)}>
                    <div style={puestoCel(i === 0)}>{i + 1}</div>
                    <div>
                      <div style={{ fontWeight: 600, lineHeight: 1.35 }}>{p.name || resolveName(p.id, players)}</div>
                      <Cifras items={[
                        ["Jugó", `${p.rounds} ${p.rounds === 1 ? "fecha" : "fechas"}`],
                        ["Mejor", Number.isFinite(p.best) ? money(p.best, cur) : "—", Number.isFinite(p.best) ? colorPlata(p.best) : "#9aa69e"],
                        ["Peor", Number.isFinite(p.worst) ? money(p.worst, cur) : "—", Number.isFinite(p.worst) ? colorPlata(p.worst) : "#9aa69e"],
                      ]} />
                      {p.histFechas > 0 && (
                        <div style={{ fontSize: 11, color: "#9aa69e", fontWeight: 500, marginTop: 2 }}>
                          incluye {money(p.hist, cur)} de {p.histFechas} {p.histFechas === 1 ? "fecha previa" : "fechas previas"}
                        </div>
                      )}
                    </div>
                    <div style={montoCel(p.total)}>{money(p.total, cur)}</div>
                  </div>
                ))}
              </>
            ) : (
            <>
            <div style={{ display: "grid", gridTemplateColumns: "26px 1.6fr .7fr 1fr 1fr 1fr", background: C.greenDeep, color: C.lime, fontWeight: 700, fontSize: 12.5, padding: "10px 14px" }}>
              <div>#</div><div>Jugador</div><div style={{ textAlign: "center" }}>Rdas</div><div style={{ textAlign: "right" }}>Mejor</div><div style={{ textAlign: "right" }}>Peor</div><div style={{ textAlign: "right" }}>Acumulado</div>
            </div>
            {list.map((p, i) => (
              <div key={p.id} style={{ display: "grid", gridTemplateColumns: "26px 1.6fr .7fr 1fr 1fr 1fr", padding: "11px 14px", alignItems: "center", borderTop: `1px solid ${C.line}`, background: i % 2 ? C.cream : C.paper }}>
                <div style={{ fontWeight: 800, color: i === 0 ? C.gold : "#9aa69e", fontFamily: "'Fraunces'" }}>{i + 1}</div>
                <div style={{ fontWeight: 600 }}>
                  {p.name || resolveName(p.id, players)}
                  {p.histFechas > 0 && (
                    <div style={{ fontSize: 11, color: "#9aa69e", fontWeight: 500 }}>
                      incluye {money(p.hist, cur)} de {p.histFechas} {p.histFechas === 1 ? "fecha previa" : "fechas previas"}
                    </div>
                  )}
                </div>
                <div style={{ textAlign: "center" }}>{p.rounds}</div>
                <div style={{ textAlign: "right", color: C.green, fontSize: 13 }}>{Number.isFinite(p.best) ? money(p.best, cur) : "—"}</div>
                <div style={{ textAlign: "right", color: C.red, fontSize: 13 }}>{Number.isFinite(p.worst) ? money(p.worst, cur) : "—"}</div>
                <div style={{ textAlign: "right", fontWeight: 800, fontFamily: "'Fraunces'", fontSize: 16, color: p.total >= 0 ? C.green : C.red }}>{money(p.total, cur)}</div>
              </div>
            ))}
            </>
            )}
            {histTemp.fechas > 0 && (
              <div style={{ padding: "10px 14px", borderTop: `1px solid ${C.line}`, fontSize: 12, color: "#7a8780", background: C.creamDk }}>
                Las <b>{histTemp.fechas}</b> fechas anteriores a la app entran con su resultado en soles: no tienen tarjeta,
                por eso «Mejor» y «Peor» solo miran las fechas jugadas dentro de la app.
              </div>
            )}
          </Card>
        )
      )}

      {/* RANKING: money list + participación, como en el Excel del grupo */}
      {tab === "ranking" && (
        ranking.rows.length === 0 ? (
          <Card style={{ padding: 22, color: "#7a8780" }}>
            <b style={{ color: C.green }}>Todavía no hay ranking.</b>
            <div style={{ fontSize: 13.5, marginTop: 6, lineHeight: 1.6 }}>
              El ranking se arma con las fechas de <b>2 grupos o más</b>. Las fechas de un solo grupo entran a la
              Money List pero no al ranking.
            </div>
          </Card>
        ) : (() => {
          const key = rankSort === "ml" ? "ml" : rankSort === "part" ? "fechas" : "score";
          const posKey = rankSort === "ml" ? "posMl" : rankSort === "part" ? "posPart" : "posRank";
          const filas = [...ranking.rows].sort((a, b) => b[key] - a[key] || b.score - a.score);
          const cols = "26px 1.5fr .9fr .8fr 1fr";
          return (
            <div>
              <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap", alignItems: "center" }}>
                {[["rank", "Por ranking"], ["ml", "Por money list"], ["part", "Por participación"]].map(([k, l]) => (
                  <button key={k} onClick={() => setRankSort(k)} style={{
                    border: `1.5px solid ${rankSort === k ? C.green : C.line}`, cursor: "pointer", padding: "6px 13px", borderRadius: 999,
                    fontFamily: "'Spline Sans',sans-serif", fontWeight: 700, fontSize: 12.5,
                    background: rankSort === k ? C.green : "transparent", color: rankSort === k ? C.cream : C.green }}>{l}</button>
                ))}
                {iAmAdmin && <Btn variant="ghost" onClick={() => setEditingRules(true)} style={{ marginLeft: "auto" }}>⚙️ Pesos</Btn>}
              </div>
              <Card style={{ overflow: "hidden" }}>
                {enCelular ? (
                  <>
                    <div style={cabeceraCel}><div>#</div><div>Jugador</div><div style={{ textAlign: "right" }}>Puntos</div></div>
                    {filas.map((p, i) => (
                      <div key={p.id} style={filaCel(i)}>
                        <div style={puestoCel(p[posKey] === 1)}>{p[posKey]}</div>
                        <div>
                          <div style={{ fontWeight: 600, lineHeight: 1.35 }}>{p.name || resolveName(p.id, players)}</div>
                          <Cifras items={[
                            ["Money list", money(p.ml, cur), colorPlata(p.ml)],
                            ["Fechas", `${p.fechas}/${ranking.fechas} (${Math.round(p.pctPart * 100)}%)`],
                          ]} />
                          <div style={{ fontSize: 11.5, color: "#9aa69e", marginTop: 1 }}>
                            ML {p.posMl}º · Part {p.posPart}º{p.histFechas > 0 ? ` · ${p.histFechas} previas` : ""}
                          </div>
                        </div>
                        <div style={{ textAlign: "right", fontWeight: 800, fontFamily: "'Fraunces'", fontSize: 17, color: C.green, whiteSpace: "nowrap", lineHeight: 1.3 }}>{(p.score * 100).toFixed(1)}</div>
                      </div>
                    ))}
                  </>
                ) : (
                <>
                <div style={{ display: "grid", gridTemplateColumns: cols, background: C.greenDeep, color: C.lime, fontWeight: 700, fontSize: 12.5, padding: "10px 14px" }}>
                  <div>#</div><div>Jugador</div>
                  <div style={{ textAlign: "right" }}>Money list</div>
                  <div style={{ textAlign: "center" }}>Fechas</div>
                  <div style={{ textAlign: "right" }}>Puntos</div>
                </div>
                {filas.map((p, i) => (
                  <div key={p.id} style={{ display: "grid", gridTemplateColumns: cols, padding: "11px 14px", alignItems: "center", borderTop: `1px solid ${C.line}`, background: i % 2 ? C.cream : C.paper }}>
                    <div style={{ fontWeight: 800, color: p[posKey] === 1 ? C.gold : "#9aa69e", fontFamily: "'Fraunces'" }}>{p[posKey]}</div>
                    <div>
                      <div style={{ fontWeight: 600 }}>{p.name || resolveName(p.id, players)}</div>
                      <div style={{ fontSize: 11.5, color: "#9aa69e" }}>
                        ML {p.posMl}º · Part {p.posPart}º{p.histFechas > 0 ? ` · ${p.histFechas} previas` : ""}
                      </div>
                    </div>
                    <div style={{ textAlign: "right", fontSize: 13, color: p.ml >= 0 ? C.green : C.red }}>{money(p.ml, cur)}</div>
                    <div style={{ textAlign: "center", fontSize: 13 }}>
                      {p.fechas}<span style={{ color: "#9aa69e" }}>/{ranking.fechas}</span>
                      <div style={{ fontSize: 11, color: "#9aa69e" }}>{Math.round(p.pctPart * 100)}%</div>
                    </div>
                    <div style={{ textAlign: "right", fontWeight: 800, fontFamily: "'Fraunces'", fontSize: 17, color: C.green }}>{(p.score * 100).toFixed(1)}</div>
                  </div>
                ))}
                </>
                )}
              </Card>
              <Card style={{ padding: 16, marginTop: 12, background: C.cream }}>
                <div style={{ fontSize: 13, color: "#5c6b63", lineHeight: 1.65 }}>
                  <b style={{ color: C.green }}>Puntos = {ranking.weights.pctMoney}% money list + {ranking.weights.pctPart}% participación.</b>{" "}
                  Cada componente se normaliza entre el mejor y el peor de la tabla (0 a 100), así que premia ganar
                  plata y también estar presente.
                  <div style={{ marginTop: 6 }}>
                    Se cuentan <b>{ranking.fechas}</b> {ranking.fechas === 1 ? "fecha válida" : "fechas válidas"} de la temporada {temporada} (mínimo 2 grupos){histTemp.fechas > 0 ? <>, de las cuales <b>{histTemp.fechas}</b> se jugaron antes de usar la app</> : null}.
                    Los invitados no acumulan{ranking.sinFechas > 0 ? <> · <b>{ranking.sinFechas}</b> {ranking.sinFechas === 1 ? "miembro aún sin fechas" : "miembros aún sin fechas"}</> : null}.
                  </div>
                  {commRounds.length + histTemp.fechas > ranking.fechas && (
                    <div style={{ marginTop: 6, color: "#7a8780" }}>
                      Nota: la Money List incluye todas las fechas jugadas, por eso puede no coincidir con la columna de aquí.
                    </div>
                  )}
                </div>
              </Card>
            </div>
          );
        })()
      )}

      {/* CARA A CARA: cómo le fue a dos jugadores en las fechas que compartieron */}
      {tab === "caracara" && (() => {
        const opciones = miembrosAlfabetico(community, players).map((id) => ({ id, name: resolveName(id, players) }));
        const sel = (k) => (e) => setH2h({ ...h2h, [k]: e.target.value });
        const listo = h2h.a && h2h.b && h2h.a !== h2h.b;
        const r = listo ? headToHead(h2h.a, h2h.b, roundsStats || rounds, community.id, courses, { rulePct: community.rulePct, regla8: community.regla8, regla8Holes: [], multiStroke: community.multiStroke }) : null;
        const nA = resolveName(h2h.a, players), nB = resolveName(h2h.b, players);
        // si los dos se llaman igual de pila, se muestran con apellido
        const cortoH2H = nombresCortos([h2h.a, h2h.b].filter(Boolean), players);
        const cA = h2h.a ? cortoH2H(h2h.a) : nA, cB = h2h.b ? cortoH2H(h2h.b) : nB;
        return (
          <div>
            <Card style={{ padding: 18, marginBottom: 14 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 12, alignItems: "end" }}>
                <Field label="Jugador"><select style={inputStyle} value={h2h.a} onChange={sel("a")}>{opciones.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
                <div style={{ paddingBottom: 18, fontWeight: 800, color: C.gold, fontFamily: "'Fraunces'" }}>vs</div>
                <Field label="Contra">
                  <select style={inputStyle} value={h2h.b} onChange={sel("b")}>
                    <option value="">Elegir…</option>
                    {opciones.filter((o) => o.id !== h2h.a).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                </Field>
              </div>
            </Card>
            {!listo ? (
              <Card style={{ padding: 22, color: "#7a8780" }}>Elige a los dos jugadores para comparar sus fechas en común.</Card>
            ) : r.fechas === 0 ? (
              <Card style={{ padding: 22, color: "#7a8780" }}>{nA} y {nB} todavía no han jugado una misma fecha en {community.name}.</Card>
            ) : (
              <div>
                <Card style={{ padding: 18, marginBottom: 14 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 10, textAlign: "center" }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 15 }}>{nA}</div>
                      <div style={{ fontFamily: "'Fraunces'", fontSize: 34, fontWeight: 900, color: r.aGanó >= r.bGanó ? C.green : "#9aa69e" }}>{r.aGanó}</div>
                      <div style={{ fontSize: 12.5, color: "#7a8780" }}><b>{r.aHoyos}</b> hoyos ganados</div>
                      <div style={{ fontSize: 12, color: "#9aa69e" }}>neto prom. {r.aNetProm == null ? "—" : r.aNetProm.toFixed(1)} · gross prom. {r.aGrossProm == null ? "—" : r.aGrossProm.toFixed(1)} · mejor neto {r.aMejor ?? "—"}</div>
                    </div>
                    <div style={{ color: "#9aa69e", fontSize: 12.5 }}>
                      <div style={{ fontWeight: 700 }}>{r.fechas} {r.fechas === 1 ? "fecha" : "fechas"}</div>
                      {r.empates > 0 && <div>{r.empates} {r.empates === 1 ? "empate" : "empates"}</div>}
                      {r.hoyosEmpatados > 0 && <div style={{ marginTop: 4 }}>{r.hoyosEmpatados} hoyos<br />empatados</div>}
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 15 }}>{nB}</div>
                      <div style={{ fontFamily: "'Fraunces'", fontSize: 34, fontWeight: 900, color: r.bGanó > r.aGanó ? C.green : "#9aa69e" }}>{r.bGanó}</div>
                      <div style={{ fontSize: 12.5, color: "#7a8780" }}><b>{r.bHoyos}</b> hoyos ganados</div>
                      <div style={{ fontSize: 12, color: "#9aa69e" }}>neto prom. {r.bNetProm == null ? "—" : r.bNetProm.toFixed(1)} · gross prom. {r.bGrossProm == null ? "—" : r.bGrossProm.toFixed(1)} · mejor neto {r.bMejor ?? "—"}</div>
                    </div>
                  </div>
                  <div style={{ fontSize: 12.5, color: "#7a8780", textAlign: "center", marginTop: 10 }}>
                    Es un <b>match entre los dos, con hándicap</b>: el de hándicap más bajo juega scratch y el otro recibe la
                    diferencia al {community.rulePct}% de la comunidad{r.filas.some((f) => f.reglasPropias) ? " (o al de la fecha, si tuvo reglas propias)" : ""}, repartida por stroke index. Cada fecha la gana quien
                    ganó <b>más hoyos</b>, y ese es el número grande; los <b>hoyos ganados</b> son el acumulado de todas las fechas.
                  </div>
                </Card>
                <Card style={{ overflow: "hidden" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr", background: C.greenDeep, color: C.lime, fontWeight: 700, fontSize: 12.5, padding: "10px 14px" }}>
                    <div>Fecha</div>
                    <div style={{ textAlign: "right" }}>{cA}<div style={{ fontWeight: 500, fontSize: 11, opacity: .75 }}>neto del match · hcp · gross</div></div>
                    <div style={{ textAlign: "right" }}>{cB}<div style={{ fontWeight: 500, fontSize: 11, opacity: .75 }}>neto del match · hcp · gross</div></div>
                  </div>
                  {r.filas.map((f, i) => {
                    const abierta = h2hAbierta === i;
                    return (
                    <div key={i} style={{ borderTop: `1px solid ${C.line}`, background: i % 2 ? C.cream : C.paper }}>
                      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr", padding: "10px 14px", alignItems: "center" }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 13.5 }}>{f.name}</div>
                          <div style={{ fontSize: 11.5, color: "#9aa69e" }}>{f.date}</div>
                          {f.match && (
                            <button onClick={() => setH2hAbierta(abierta ? null : i)}
                              style={{ border: "none", background: "transparent", color: C.green, fontWeight: 700, cursor: "pointer", fontSize: 12, padding: "3px 0 0", fontFamily: "'Spline Sans',sans-serif" }}>
                              {abierta ? "Ocultar hoyos ▲" : `Hoyo a hoyo ${f.match.aHoyos}–${f.match.bHoyos} ▼`}
                            </button>
                          )}
                        </div>
                        {[["a", f.aNet, f.aGross, f.bNet, f.aHcp, f.aStrokes], ["b", f.bNet, f.bGross, f.aNet, f.bHcp, f.bStrokes]].map(([lado, net, gross, otro, hcp, st]) => {
                          const gana = f.match
                            ? (lado === "a" ? f.match.aHoyos > f.match.bHoyos : f.match.bHoyos > f.match.aHoyos)
                            : (net != null && otro != null && net < otro);
                          return (
                            <div key={lado} style={{ textAlign: "right", fontWeight: gana ? 800 : 500, color: gana ? C.green : C.ink }}>
                              {net ?? "—"}{gana && " ✓"}
                              <div style={{ fontSize: 11, color: "#9aa69e", fontWeight: 500 }}>
                                hcp {hcp ?? "—"}{st != null && ` · ${st} str`} · {gross ?? "—"} gross
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {abierta && f.match && <MatchHoyoAHoyo m={f.match} nA={cA} nB={cB} />}
                    </div>
                    );
                  })}
                </Card>
              </div>
            )}
          </div>
        );
      })()}

      {/* POZO: seguimiento interno, solo para administradores */}
      {tab === "pozo" && iAmAdmin && (
        pozo.rows.length === 0 ? <Card style={{ padding: 22, color: "#7a8780" }}>Todavía no hay fechas jugadas en esta comunidad.</Card> : (() => {
          const cols = `1.1fr .8fr ${pozo.concepts.map(() => "1fr").join(" ")}`;
          return (
            <div>
              <Card style={{ padding: 14, marginBottom: 12, background: C.cream, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                <div style={{ fontSize: 13, color: "#5c6b63" }}>🔒 Solo lo ven los administradores de {community.name}.</div>
                <Btn variant="ghost" onClick={() => setEditingRules(true)}>⚙️ Conceptos</Btn>
              </Card>
              {enCelular ? (
                // En el celular, cada fecha en su bloque: lo ganado arriba a la
                // derecha y lo de cada concepto debajo, con su nombre.
                <Card style={{ overflow: "hidden" }}>
                  {pozo.rows.map((r, i) => (
                    <div key={r.id} style={{ padding: "11px 14px", borderTop: i ? `1px solid ${C.line}` : "none", background: i % 2 ? C.cream : C.paper }}>
                      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", columnGap: 10, alignItems: "start" }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 13.5 }}>{r.name}</div>
                          <div style={{ fontSize: 11.5, color: "#9aa69e" }}>{r.date} · {r.grupos} {r.grupos === 1 ? "grupo" : "grupos"}</div>
                        </div>
                        <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          <div style={{ fontSize: 11, color: "#9aa69e", fontWeight: 700 }}>Ganado</div>
                          <div style={{ fontWeight: 700, fontSize: 14 }}>{cur}{r.base.toFixed(2)}{r.historico && <span title="Fecha jugada antes de usar la app" style={{ color: C.gold, marginLeft: 4 }}>·</span>}</div>
                        </div>
                      </div>
                      <Cifras items={pozo.concepts.map((c, j) => [`${c.name} ${c.pct}%`, `${cur}${r.amounts[j].toFixed(2)}`, C.green])} />
                    </div>
                  ))}
                  <div style={{ padding: "13px 14px", borderTop: `2px solid ${C.green}`, background: C.creamDk }}>
                    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", columnGap: 10, alignItems: "baseline" }}>
                      <div style={{ fontWeight: 800, color: C.green }}>Acumulado</div>
                      <div style={{ textAlign: "right", fontWeight: 800, fontFamily: "'Fraunces'", whiteSpace: "nowrap" }}>{cur}{pozo.baseTotal.toFixed(2)}</div>
                    </div>
                    <Cifras tam={14} items={pozo.concepts.map((c, j) => [`${c.name} ${c.pct}%`, `${cur}${pozo.totals[j].toFixed(2)}`, C.green])} />
                  </div>
                </Card>
              ) : (
              <Card style={{ overflowX: "auto" }}>
                <div style={{ minWidth: 340 }}>
                  <div style={{ display: "grid", gridTemplateColumns: cols, background: C.greenDeep, color: C.lime, fontWeight: 700, fontSize: 12.5, padding: "10px 14px" }}>
                    <div>Fecha</div><div style={{ textAlign: "right" }}>Ganado</div>
                    {pozo.concepts.map((c) => <div key={c.name} style={{ textAlign: "right" }}>{c.name} {c.pct}%</div>)}
                  </div>
                  {pozo.rows.map((r, i) => (
                    <div key={r.id} style={{ display: "grid", gridTemplateColumns: cols, padding: "11px 14px", alignItems: "center", borderTop: `1px solid ${C.line}`, background: i % 2 ? C.cream : C.paper }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 13.5 }}>{r.name}</div>
                        <div style={{ fontSize: 11.5, color: "#9aa69e" }}>{r.date} · {r.grupos} {r.grupos === 1 ? "grupo" : "grupos"}</div>
                      </div>
                      <div style={{ textAlign: "right", fontWeight: 700, fontSize: 13.5 }}>{cur}{r.base.toFixed(2)}{r.historico && <span title="Fecha jugada antes de usar la app" style={{ color: C.gold, marginLeft: 4 }}>·</span>}</div>
                      {r.amounts.map((a, j) => <div key={j} style={{ textAlign: "right", fontSize: 13.5, color: C.green }}>{cur}{a.toFixed(2)}</div>)}
                    </div>
                  ))}
                  <div style={{ display: "grid", gridTemplateColumns: cols, padding: "13px 14px", alignItems: "center", borderTop: `2px solid ${C.green}`, background: C.creamDk }}>
                    <div style={{ fontWeight: 800, color: C.green }}>Acumulado</div>
                    <div style={{ textAlign: "right", fontWeight: 800, fontFamily: "'Fraunces'" }}>{cur}{pozo.baseTotal.toFixed(2)}</div>
                    {pozo.totals.map((t, j) => <div key={j} style={{ textAlign: "right", fontWeight: 800, fontFamily: "'Fraunces'", fontSize: 15, color: C.green }}>{cur}{t.toFixed(2)}</div>)}
                  </div>
                </div>
              </Card>
              )}
              <div style={{ fontSize: 12.5, color: "#7a8780", marginTop: 10, lineHeight: 1.6 }}>
                «Ganado» es la suma de lo que ganaron los ganadores de esa fecha; sobre ese monto se calcula cada concepto.
              </div>
            </div>
          );
        })()
      )}

      {tab === "sugerencias" && (
        <div>
          <Card style={{ padding: 18, marginBottom: 14 }}>
            <div style={{ fontWeight: 700, fontSize: 16, color: C.green, marginBottom: 4 }}>💡 Proponer algo</div>
            <div style={{ fontSize: 13, color: "#7a8780", marginBottom: 14, lineHeight: 1.55 }}>
              ¿Falta una cancha donde juegan? ¿Se les ocurre otra modalidad de apuesta?
              Déjalo acá y le llega a los administradores de {community.name}.
            </div>
            <SugerenciaForm onEnviar={enviarSugerencia} />
          </Card>

          {sugerencias.length === 0 ? (
            <Card style={{ padding: 18, color: "#7a8780", fontSize: 13.5 }}>Todavía no hay sugerencias.</Card>
          ) : (
            <div style={{ display: "grid", gap: 10 }}>
              {sugerencias.map((x) => (
                <Card key={x.id} style={{ padding: 14, opacity: x.hecha ? 0.6 : 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 5 }}>
                        <Chip tone={x.tipo === "cancha" ? "green" : "gold"}>{x.tipo === "cancha" ? "⛳ Cancha" : "🎲 Modalidad"}</Chip>
                        {x.hecha && <Chip tone="neutral">Aplicada</Chip>}
                      </div>
                      <div style={{ fontSize: 14, lineHeight: 1.5 }}>{x.texto}</div>
                      <div style={{ fontSize: 11.5, color: "#9aa69e", marginTop: 5 }}>
                        {resolveName(x.de, players)} · {fechaCorta(x.fecha)}
                      </div>
                    </div>
                    {iAmAdmin && (
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {!x.hecha && <Btn variant="ghost" onClick={() => cerrarSugerencia(x.id)}>Marcar hecha</Btn>}
                        <button onClick={() => { if (window.confirm("¿Borrar esta sugerencia?")) borrarSugerencia(x.id); }}
                          style={{ border: `1.5px solid ${C.line}`, background: "transparent", color: "#9aa69e", cursor: "pointer", borderRadius: 9, padding: "6px 12px", fontWeight: 600, fontSize: 12.5, fontFamily: "'Spline Sans',sans-serif" }}>Borrar</button>
                      </div>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "eventos" && (
        managingEvent ? (
          <>
            {repetidoDe(managingEvent) && <EventosDeEseDia freno titulo={`Hay otro evento igual el ${fechaCorta(managingEvent.date)}`} eventos={[repetidoDe(managingEvent)]}
              nota="Que quede uno solo: el que sobra lo quita quien lo creó, o un administrador, con «🗑 Eliminar»." players={players} courses={courses} onVer={verEvento} />}
            <EventManager key={managingEvent.id} event={managingEvent} community={community} courses={courses} players={[...players, ...(managingEvent.guests || [])]} me={me} setEvents={setEvents} rounds={rounds} roundsStats={roundsStats} onSaveRound={onSaveRound} onDeleteRound={onDeleteRound} onClose={() => setManagingEventId(null)} />
          </>
        ) : creatingEvent ? (
          <Card style={{ padding: 22, maxWidth: 520 }}>
            <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 20, color: C.green, marginBottom: 14 }}>Nuevo evento</div>
            <Field label="Nombre del evento"><input style={inputStyle} value={evForm.name} onChange={(e) => setEvForm({ ...evForm, name: e.target.value })} placeholder="Ej: Fecha 5 — Mayo" /></Field>
            <Field label="Cancha">
              <select style={inputStyle} value={evForm.courseId} onChange={(e) => setEvForm({ ...evForm, courseId: e.target.value })}>
                {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Fecha"><input style={dateStyle} type="date" value={evForm.date} onChange={(e) => setEvForm({ ...evForm, date: e.target.value })} /></Field>
            {eseDia.igual ? (
              <EventosDeEseDia freno titulo={`Ya hay un evento el ${fechaCorta(evForm.date)} en ${nombreCancha(evForm.courseId)}`} eventos={[eseDia.igual]}
                nota="No puede haber dos iguales: entra a ese o elige otra fecha." players={players} courses={courses} onVer={verEvento} />
            ) : eseDia.otros.length > 0 && (
              <EventosDeEseDia titulo={`El ${fechaCorta(evForm.date)} ya hay otro evento, en otra cancha`} eventos={eseDia.otros}
                nota="Si es el mismo, no crees otro: entra a ese." players={players} courses={courses} onVer={verEvento} />
            )}
            <Field label="Hoyos habilitados" hint="Si una vuelta está cerrada por mantenimiento, se juega la otra dos veces. Se puede cambiar después, mientras la fecha no esté cerrada.">
              <select style={inputStyle} value={evForm.recorrido || "18"} onChange={(e) => setEvForm({ ...evForm, recorrido: e.target.value })}>
                {Object.entries(RECORRIDOS).map(([k, v]) => <option key={k} value={k}>{v.nombre}</option>)}
              </select>
            </Field>
            {esPorVuelta(evForm.recorrido) && <ExplicaRecorrido recorrido={evForm.recorrido} cancha={courses.find((c) => c.id === evForm.courseId)} />}
            {/* Un evento puede tener sus propias reglas sin tocar las de la comunidad. */}
            <label style={{ display: "flex", alignItems: "flex-start", gap: 10, margin: "2px 0 12px", cursor: "pointer" }}>
              <input data-reglas-distintas type="checkbox" checked={!!evReglas} onChange={(e) => setEvReglas(e.target.checked ? formDeReglas(community) : null)} style={{ width: 18, height: 18, marginTop: 2, flex: "none" }} />
              <span style={{ fontSize: 13.5, lineHeight: 1.45 }}>
                <b>Usar reglas distintas en este evento</b>
                <span style={{ display: "block", color: "#7a8780", fontSize: 12.5, marginTop: 2 }}>
                  {evReglas ? `Valen solo para este evento: las de ${community.name} no cambian.`
                    : `Si no, se juega con las de ${community.name}: ${textoReglas(community, evForm.courseId, cur)}.`}
                </span>
              </span>
            </label>
            {evReglas && <CamposReglas f={evReglas} setF={setEvReglas} base={community} cancha={courses.find((c) => c.id === evForm.courseId)} moneda={cur} />}
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
              <Btn variant="ghost" disabled={evCreando} onClick={() => setCreatingEvent(false)}>Cancelar</Btn>
              <Btn disabled={evCreando || !!eseDia.igual} onClick={crearEvento}>{evCreando ? "Creando…" : "Crear evento"}</Btn>
            </div>
            {(eseDia.igual || (evIntento && leFaltaAlEvento)) && (
              <div style={{ color: C.red, fontSize: 13, fontWeight: 600, marginTop: 8, textAlign: "right" }}>
                {eseDia.igual ? "Ya hay un evento ese día en esa cancha (arriba)." : leFaltaAlEvento}
              </div>
            )}
          </Card>
        ) : (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
              <div style={{ fontSize: 13, color: "#7a8780", flex: "1 1 240px", lineHeight: 1.5 }}>
                {iAmAdmin
                  ? (miembrosCreanEventos(community) ? "Cualquier miembro puede crear un evento y los demás se inscriben. Si prefieres que solo los creen los administradores, cámbialo en ⚙️ Reglas."
                    : "Aquí solo los administradores crean eventos; los miembros se inscriben. Se puede abrir a todos en ⚙️ Reglas.")
                  : puedoCrearFecha
                    ? "Cualquier miembro puede crear un evento. Si lo creas tú, lo organizas: cierras la inscripción, armas los grupos (a mano o al azar), designas anotadores y consolidas."
                    : "Los administradores crean los eventos; tú te inscribes."}
              </div>
              {puedoCrearFecha && <Btn variant="gold" onClick={() => { setEvForm({ name: "", courseId: courses[0]?.id, date: hoyISO() }); setEvReglas(null); setEvIntento(false); setCreatingEvent(true); }}>+ Crear evento</Btn>}
            </div>
            {commEvents.length === 0 ? <Card style={{ padding: 22, color: "#7a8780" }}>No hay eventos activos. {puedoCrearFecha ? "Crea el primero." : ""}</Card> : (
              <div style={{ display: "grid", gap: 10 }}>
                {commEvents.map((e) => {
                  const [lbl, tone] = ESTADO_EVENTO[e.status] || ["—", "neutral"];
                  const co = courses.find((c) => c.id === e.courseId);
                  return (
                    <Card key={e.id} style={{ padding: 16, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 700 }}>{e.name} <Chip tone={tone}>{lbl}</Chip>{e.reglasPropias && <> <Chip tone="neutral">⚙️ Reglas propias</Chip></>}</div>
                        <div style={{ color: "#7a8780", fontSize: 13, marginTop: 2 }}>{co?.name}{esPorVuelta(e.recorrido) ? ` (${RECORRIDOS[e.recorrido].corto.toLowerCase()})` : ""} · {e.date} · {(e.registered || []).length} inscritos</div>
                        {repetidoDe(e) && <div data-repetido style={{ color: C.red, fontSize: 12.5, fontWeight: 600, marginTop: 3 }}>Repetido: hay otro igual ese día.</div>}
                      </div>
                      <Btn variant={e.status === "cerrado" ? "ghost" : "primary"} onClick={() => setManagingEventId(e.id)}>{e.status === "inscripcion" ? "Inscribirme / Gestionar" : "Gestionar"}</Btn>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        )
      )}

      {tab === "resultados" && (
        commRounds.length === 0 ? <Card style={{ padding: 22, color: "#7a8780" }}>Aún no hay resultados consolidados en esta comunidad.</Card> : (
          <div style={{ display: "grid", gap: 10 }}>
            {commRounds.map((r, i) => {
              const top = [...r.results.rows].sort((a, b) => b.totalMoney - a.totalMoney)[0];
              const isOpen = openRound === i;
              return (
                <Card key={i} style={{ padding: 0, overflow: "hidden" }}>
                  <div onClick={() => setOpenRound(isOpen ? null : i)} style={{ padding: 16, display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }}>
                    <div>
                      <div style={{ fontWeight: 700 }}>{r.eventName ? r.eventName : "Evento"} · {r.date}</div>
                      <div style={{ color: "#7a8780", fontSize: 13 }}>{r.teams.length} equipos · {r.results.rows.length} jugadores · líder {top?.name}</div>
                    </div>
                    <span style={{ color: C.green, fontWeight: 700 }}>{isOpen ? "Ocultar ▲" : "Ver resultados ▼"}</span>
                  </div>
                  {isOpen && (
                    <div style={{ padding: enCelular ? "0 10px 14px" : "0 16px 18px", borderTop: `1px solid ${C.line}` }}>
                      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
                        <ShareRoundBtn round={r} communityName={community.name} currency={cur}
                          courseName={courses.find((x) => x.id === r.courseId)?.name} />
                      </div>
                      <div style={{ marginTop: 14 }}>
                        {r.results.simple ? <SimpleResults results={r.results} /> : <Results results={r.results} community={community} course={canchaDe(courses, r)} ronda={r} />}
                      </div>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )
      )}
    </div>
  );
}

/* ---------------- MONETIZACIÓN: anuncios y suscripción ---------------- */
const userIsPro = (me) => me && me.plan === "pro";

/* GolfBuddy Pro todavía NO se vende: el botón de suscripción es una
   demostración y cualquiera lo activa gratis. Mientras sea así, los anuncios
   los ve TODO el mundo — si no, bastaría con tocar "Suscribirme (demo)" para
   dejar de ver a los auspiciadores. Cuando Pro se cobre de verdad, esto pasa a
   true y los anuncios vuelven a ocultarse a quien pagó (o a su comunidad). */
const PRO_A_LA_VENTA = false;
const veAnuncios = (me, community) => !PRO_A_LA_VENTA || (!userIsPro(me) && !(community && community.pro));

/* Administrador de la APP (dueño de la plataforma): mantiene el catálogo de
   canchas. En modo local (sin nube) cualquiera puede gestionarlo, para probar. */
const APP_ADMIN_EMAILS = ["horna.rodrigo@gmail.com"];
const isAppAdmin = (me) => !!me && (!CLOUD || APP_ADMIN_EMAILS.includes((me.email || "").toLowerCase()));

/* ---- LOS AUSPICIADORES ----
   Para poner un anuncio: dejar la imagen en frontend/public/anuncios/ y anotar
   su nombre en `imagenes`. Tamaño pedido: 1200 × 300 px (proporción 4:1).
   Si un auspiciador manda varias, se muestra una al azar cada vez.
   Mientras no haya ninguna imagen, el espacio sigue mostrando el cartel de
   muestra — y el enlace no se usa, porque no hay nada que tocar. */
const AUSPICIADORES = [
  { nombre: "Pink River", enlace: "https://www.pinkriverbrand.com", imagenes: ["pinkriver-1.jpg"] },
];
const ANUNCIOS = AUSPICIADORES.flatMap((a) => (a.imagenes || []).map((imagen) => ({ ...a, imagen })));

function AdSlot({ label = "Espacio publicitario", height = 92, anuncios = ANUNCIOS }) {
  // Se elige una vez al aparecer, no en cada redibujo: si no, el anuncio
  // cambiaría solo cada vez que alguien anota un golpe.
  const [anuncio] = useState(() => (anuncios.length ? anuncios[Math.floor(Math.random() * anuncios.length)] : null));
  // Si la imagen no carga (mal nombre, mala señal), vuelve el cartel de
  // muestra en vez de un cuadro roto.
  const [noCargo, setNoCargo] = useState(false);
  if (anuncio && !noCargo) {
    return (
      // En el celular ocupa todo el ancho; en un computador se limita a 728 px
      // de ancho (182 de alto), para que no quede un cartel gigante.
      <a href={anuncio.enlace} target="_blank" rel="noopener sponsored" aria-label={`Publicidad: ${anuncio.nombre}`}
        data-anuncio={anuncio.nombre}
        style={{ display: "block", maxWidth: 728, margin: "14px auto", borderRadius: 14, overflow: "hidden", border: `1px solid ${C.line}`, lineHeight: 0 }}>
        <img src={`anuncios/${anuncio.imagen}`} alt={`Publicidad de ${anuncio.nombre}`} loading="lazy"
          onError={() => setNoCargo(true)}
          style={{ display: "block", width: "100%", aspectRatio: "4 / 1", objectFit: "cover" }} />
      </a>
    );
  }
  return (
    <div style={{ border: `1.5px dashed ${C.line}`, borderRadius: 14, minHeight: height, display: "grid", placeItems: "center", color: "#9aa69e", margin: "14px 0",
      background: "repeating-linear-gradient(45deg,#faf7ee,#faf7ee 10px,#f2ecda 10px,#f2ecda 20px)" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontWeight: 800, letterSpacing: 1.5, textTransform: "uppercase", fontSize: 12.5 }}>{label}</div>
        <div style={{ fontSize: 11, marginTop: 3 }}>{PRO_A_LA_VENTA ? "Anuncio · se oculta con GolfBuddy Pro" : "Anuncio"}</div>
      </div>
    </div>
  );
}

/* El botón Compartir del iPhone (cuadrado con flecha hacia arriba), para que
   se reconozca en los pasos. */
const IconoCompartir = () => (
  <svg width="15" height="17" viewBox="0 0 16 18" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-label="Compartir" style={{ verticalAlign: "-2px", margin: "0 2px" }}>
    <path d="M8 11.5V1.5M4.6 4.6 8 1.2l3.4 3.4" /><path d="M5.4 7.5H2.5v9h11v-9h-2.9" />
  </svg>
);

/* Tarjeta del inicio que invita a instalar la app: con botón directo donde el
   navegador lo permite (Chrome, Edge), o con los pasos (iPhone, y Android si
   el navegador no ofrece el botón). No sale si ya se abrió desde el ícono, si
   se instaló desde aquí, ni durante un mes después de tocar "Ahora no". */
const OCULTAR_INSTALAR_DIAS = 30;
function TarjetaInstalar() {
  const [, refrescar] = useState(0);
  const [verPasos, setVerPasos] = useState(false);
  const [oculta, setOculta] = useState(() => {
    try {
      if (localStorage.getItem("gb_app_instalada")) return true;
      const desde = Number(localStorage.getItem("gb_instalar_oculta")) || 0;
      return Date.now() - desde < OCULTAR_INSTALAR_DIAS * 864e5;
    } catch { return false; }
  });
  useEffect(() => {
    const f = () => refrescar((n) => n + 1);
    escuchasInstalar.add(f);
    return () => { escuchasInstalar.delete(f); };
  }, []);
  const celular = tipoCelular();
  if (oculta || abiertaComoApp()) return null;
  if (!avisoInstalar && !celular) return null;   // computador sin opción de instalar
  const ahoraNo = () => { try { localStorage.setItem("gb_instalar_oculta", String(Date.now())); } catch {} setOculta(true); };
  const instalar = async () => {
    const aviso = avisoInstalar;
    if (!aviso) return;
    avisoInstalar = null;   // el aviso del navegador sirve una sola vez
    try {
      aviso.prompt();
      const { outcome } = await aviso.userChoice;
      if (outcome === "accepted") { try { localStorage.setItem("gb_app_instalada", "1"); } catch {} setOculta(true); return; }
    } catch {}
    refrescar((n) => n + 1);
  };
  const pasos = celular === "iphone" ? [
    <>Toca el botón <b>Compartir</b> <IconoCompartir /> (en Safari está abajo; en Chrome, arriba a la derecha). Si no lo ves, toca primero <b>⋯</b>.</>,
    <>Baja en la lista y elige <b>«Agregar a inicio»</b>.</>,
    <>Toca <b>«Agregar»</b>. El ícono de GolfBuddy queda en tu pantalla.</>,
  ] : [
    <>Toca el menú del navegador: <b>⋮</b> arriba a la derecha (en Samsung, <b>≡</b> abajo).</>,
    <>Elige <b>«Instalar app»</b> o <b>«Agregar a la pantalla principal»</b>.</>,
    <>Confirma. El ícono de GolfBuddy queda junto a tus otras apps.</>,
  ];
  const nota = celular === "iphone"
    ? "Ábrela siempre desde ese ícono. La primera vez puede pedirte tu correo y contraseña."
    : "Si abriste el enlace desde WhatsApp, primero toca ⋮ y elige «Abrir en Chrome».";
  return (
    <Card style={{ padding: 14, marginBottom: 18, border: `1.5px solid ${C.green}`, display: "grid", gap: 12 }}>
      <div data-tarjeta-instalar style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <img src="./icono-192.png" alt="" width={48} height={48} style={{ borderRadius: 12, flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700 }}>{celular ? "Instala GolfBuddy en tu celular" : "Instala GolfBuddy en este computador"}</div>
          <div style={{ fontSize: 13, color: "#7a8780", lineHeight: 1.45, marginTop: 2 }}>
            Ábrela desde un ícono, a pantalla completa, como cualquier app. No pasa por la tienda ni ocupa espacio.
          </div>
        </div>
      </div>
      {verPasos && !avisoInstalar && (
        <div style={{ background: C.cream, borderRadius: 12, padding: "12px 14px" }}>
          <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 8, fontSize: 14, lineHeight: 1.5 }}>
            {pasos.map((p, i) => <li key={i}>{p}</li>)}
          </ol>
          <div style={{ fontSize: 12.5, color: "#6b7a72", marginTop: 10, lineHeight: 1.5 }}>{nota}</div>
        </div>
      )}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {avisoInstalar
          ? <Btn onClick={instalar}>Instalar</Btn>
          : !verPasos && <Btn onClick={() => setVerPasos(true)}>Ver cómo instalarla</Btn>}
        <Btn variant="ghost" onClick={ahoraNo}>Ahora no</Btn>
      </div>
    </Card>
  );
}

/* ---------------- CÓMO SE USA: los videos tutoriales ----------------
   Cinco videos cortos grabados con la app de verdad (scripts/videos), que
   viven en public/videos y se publican con la app. Cada uno se baja recién
   cuando alguien lo abre: la lista no precarga nada, así no gasta datos.
   El enlace «app#videos» abre esta sección directo, con o sin sesión: va en la
   invitación por WhatsApp, para que quien llega nuevo los vea antes de empezar.
   Si se vuelven a grabar, `dura` se actualiza con lo que imprime el script. */
const VIDEOS_AYUDA = [
  { id: "1-crea-tu-cuenta", titulo: "Crea tu cuenta y únete a tu comunidad", texto: "Crear la cuenta, instalar la app en el celular y postular a tu comunidad.", dura: "37 s" },
  { id: "2-inscribete", titulo: "Inscríbete en una fecha", texto: "Inscribirte desde el aviso del inicio, salirte si no puedes ir y avisar por WhatsApp.", dura: "26 s" },
  { id: "3-anota-los-scores", titulo: "Anota los scores de tu grupo", texto: "Los hándicaps del día y los golpes hoyo por hoyo, escribiendo o con + y −.", dura: "40 s" },
  { id: "4-resultados", titulo: "Resultados, Money List y tu perfil", texto: "La Money List, el detalle de cada fecha, y tu plata y tu juego en «Yo».", dura: "39 s" },
  { id: "5-organiza-una-fecha", titulo: "Organiza una fecha", texto: "Crear la fecha, armar los grupos al azar, el sorteo de Grupos vs. Grupos y consolidar.", dura: "1 min 19 s" },
];
const HASH_VIDEOS = "#videos";
const pideVideos = () => { try { return window.location.hash === HASH_VIDEOS; } catch { return false; } };
const olvidarHashVideos = () => {
  try { if (window.location.hash === HASH_VIDEOS) window.history.replaceState(null, "", window.location.pathname + window.location.search); } catch {}
};
const enlaceVideos = () => window.location.origin + window.location.pathname + HASH_VIDEOS;

function ComoSeUsa({ onVolver, volverTexto = "← Volver" }) {
  const [viendo, setViendo] = useState(null);     // índice del video abierto
  const [termino, setTermino] = useState(false);  // el abierto llegó al final
  const v = viendo == null ? null : VIDEOS_AYUDA[viendo];
  const abrir = (i) => { setTermino(false); setViendo(i); };
  const cerrar = () => setViendo(null);
  // Con un video abierto: Escape lo cierra y la página de atrás no se mueve.
  useEffect(() => {
    if (viendo == null) return;
    const tecla = (e) => { if (e.key === "Escape") setViendo(null); };
    window.addEventListener("keydown", tecla);
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", tecla); document.body.style.overflow = antes; };
  }, [viendo]);
  const compartir = () => {
    const msg = "🎬 Cómo se usa GolfBuddy: 5 videos cortos (crear la cuenta, inscribirse, anotar scores, ver resultados y organizar una fecha).\n\n" + enlaceVideos();
    window.open("https://wa.me/?text=" + encodeURIComponent(msg), "_blank");
  };
  const botonClaro = { color: C.cream, borderColor: "rgba(246,241,227,.45)" };
  return (
    <div data-como-se-usa style={{ maxWidth: 760 }}>
      {onVolver && <Btn variant="ghost" onClick={onVolver} style={{ marginBottom: 14 }}>{volverTexto}</Btn>}
      <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 24, color: C.green, marginBottom: 6 }}>Cómo se usa GolfBuddy</div>
      <div style={{ color: "#6b7a72", fontSize: 14, marginBottom: 16, lineHeight: 1.5 }}>
        Cinco videos cortos, grabados con la app. No tienen sonido: todo va en los subtítulos.
      </div>
      <div style={{ display: "grid", gap: 10 }}>
        {VIDEOS_AYUDA.map((x, i) => (
          <button key={x.id} data-video={x.id} onClick={() => abrir(i)} style={{
            display: "flex", gap: 14, alignItems: "center", width: "100%", textAlign: "left", cursor: "pointer",
            background: C.paper, border: `1px solid ${C.line}`, borderRadius: 18, padding: "14px 16px",
            fontFamily: "'Spline Sans',sans-serif", color: C.ink }}>
            <span aria-hidden="true" style={{ flexShrink: 0, width: 44, height: 44, borderRadius: 999, background: C.green, color: C.cream,
              display: "grid", placeItems: "center", fontSize: 15, paddingLeft: 3, boxSizing: "border-box" }}>▶</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", fontWeight: 700, fontSize: 15.5, color: C.green, lineHeight: 1.3 }}>{i + 1}. {x.titulo}</span>
              <span style={{ display: "block", fontSize: 13, color: "#6b7a72", marginTop: 3, lineHeight: 1.45 }}>{x.texto}</span>
            </span>
            <span style={{ flexShrink: 0, fontSize: 12.5, fontWeight: 700, color: "#7a8780", whiteSpace: "nowrap" }}>{x.dura}</span>
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginTop: 16 }}>
        <Btn variant="gold" onClick={compartir}>📲 Compartir por WhatsApp</Btn>
        <span style={{ fontSize: 12.5, color: "#7a8780", lineHeight: 1.5, flex: "1 1 220px" }}>
          Mándale el enlace a quien recién empieza: abre esta página directo, aunque todavía no tenga cuenta.
        </span>
      </div>

      {v && (
        <div role="dialog" aria-modal="true" aria-label={v.titulo} data-reproductor={v.id}
          onClick={(e) => { if (e.target === e.currentTarget) cerrar(); }}
          style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(6,24,18,.95)", overflowY: "auto",
            display: "flex", flexDirection: "column", alignItems: "center",
            padding: "calc(12px + env(safe-area-inset-top, 0px)) 12px calc(16px + env(safe-area-inset-bottom, 0px))" }}>
          <div style={{ width: "100%", maxWidth: 520, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 10 }}>
            <div style={{ color: C.cream, fontWeight: 700, fontSize: 14.5, lineHeight: 1.3 }}>{viendo + 1}. {v.titulo}</div>
            <button onClick={cerrar} style={{ flexShrink: 0, border: "1px solid rgba(246,241,227,.4)", background: "transparent", color: C.cream,
              borderRadius: 10, padding: "7px 13px", fontWeight: 700, fontSize: 13.5, cursor: "pointer", fontFamily: "'Spline Sans',sans-serif" }}>✕ Cerrar</button>
          </div>
          {/* Alto completo a la vista: el ancho sale del alto disponible (los
              videos son verticales, 720 × 1862). Sin sonido, así que puede
              arrancar solo; playsInline para que el iPhone no lo abra aparte. */}
          <video key={v.id} src={`./videos/${v.id}.mp4`} poster={`./videos/${v.id}.jpg`}
            controls autoPlay muted playsInline preload="auto" onEnded={() => setTermino(true)}
            style={{ display: "block", width: "min(100%, 420px, calc((100vh - 150px) * 720 / 1862))", maxWidth: "100%", height: "auto",
              aspectRatio: "720 / 1862", borderRadius: 14, background: "#000" }} />
          <div style={{ display: "flex", gap: 10, marginTop: 12, flexWrap: "wrap", justifyContent: "center" }}>
            {viendo > 0 && <Btn variant="ghost" onClick={() => abrir(viendo - 1)} style={botonClaro}>← Anterior</Btn>}
            {viendo < VIDEOS_AYUDA.length - 1
              ? <Btn variant={termino ? "gold" : "ghost"} onClick={() => abrir(viendo + 1)} style={termino ? undefined : botonClaro}>Siguiente →</Btn>
              : <Btn variant={termino ? "gold" : "ghost"} onClick={cerrar} style={termino ? undefined : botonClaro}>Listo</Btn>}
          </div>
        </div>
      )}
    </div>
  );
}

function SubscriptionView({ me, onSetPlan, myOwnedCommunities, onToggleCommunityPro }) {
  const pro = userIsPro(me);
  const Plan = ({ title, price, features, active, cta, onClick, tone }) => (
    <Card style={{ padding: 22, border: active ? `2px solid ${C.gold}` : `1px solid ${C.line}`, position: "relative" }}>
      {active && <div style={{ position: "absolute", top: 14, right: 14 }}><Chip tone="gold">Tu plan</Chip></div>}
      <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 22, color: C.green }}>{title}</div>
      <div style={{ fontFamily: "'Fraunces'", fontWeight: 900, fontSize: 30, color: C.ink, margin: "6px 0 14px" }}>{price}</div>
      <div style={{ display: "grid", gap: 8, marginBottom: 16 }}>
        {features.map((f, i) => <div key={i} style={{ fontSize: 13.5, color: "#3a4a42" }}>✓ {f}</div>)}
      </div>
      {cta && <Btn variant={tone || "primary"} onClick={onClick} style={{ width: "100%" }}>{cta}</Btn>}
    </Card>
  );
  return (
    <div>
      <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 24, color: C.green, marginBottom: 6 }}>GolfBuddy Pro</div>
      <div style={{ color: "#7a8780", fontSize: 14, marginBottom: 18 }}>La suscripción sostiene el servidor en la nube y el score en vivo. Los anuncios apoyan el plan gratuito.</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 14 }}>
        <Plan title="Gratis" price="S/.0" active={!pro}
          features={["Calcular rondas y resultados", "Money list y estadísticas básicas", "Con anuncios"]} />
        <Plan title="Pro (jugador)" price={<>S/.12<span style={{ fontSize: 14, fontWeight: 400 }}>/mes</span></>} active={pro}
          features={[...(PRO_A_LA_VENTA ? ["Sin anuncios"] : []), "Historial y estadísticas completas", "Score en vivo en tus eventos"]}
          cta={pro ? "Cancelar Pro (demo)" : "Suscribirme (demo)"} tone={pro ? "ghost" : "gold"}
          onClick={() => onSetPlan(pro ? "free" : "pro")} />
        <Plan title="Pro Comunidad" price={<>S/.49<span style={{ fontSize: 14, fontWeight: 400 }}>/mes</span></>}
          features={["Todo Pro para hasta 30 miembros", ...(PRO_A_LA_VENTA ? ["Sin anuncios para el grupo"] : []), "Lo paga el organizador"]}
          cta={myOwnedCommunities.length ? "Gestionar abajo" : "Crea una comunidad"} tone="ghost" onClick={() => {}} />
      </div>

      {myOwnedCommunities.length > 0 && (
        <div style={{ marginTop: 22 }}>
          <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 18, color: C.green, marginBottom: 10 }}>Pro Comunidad (eres dueño)</div>
          <div style={{ display: "grid", gap: 10 }}>
            {myOwnedCommunities.map((c) => (
              <Card key={c.id} style={{ padding: 16, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div><div style={{ fontWeight: 700 }}>{c.name}</div><div style={{ fontSize: 13, color: "#7a8780" }}>{c.members.length} miembros · {c.pro ? "Pro activo" : "Plan gratis"}</div></div>
                <Btn variant={c.pro ? "ghost" : "gold"} onClick={() => onToggleCommunityPro(c)}>{c.pro ? "Desactivar (demo)" : "Activar Pro (demo)"}</Btn>
              </Card>
            ))}
          </div>
        </div>
      )}

      <Card style={{ padding: 18, marginTop: 22, background: C.cream }}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>Nota</div>
        <div style={{ fontSize: 13.5, color: "#3a4a42", lineHeight: 1.6 }}>
          Esto es una demostración del flujo: el botón solo simula el estado de suscripción. El cobro real (tarjeta, Yape) se haría con una pasarela como <b>Culqi</b> o <b>Mercado Pago</b> conectada a un servidor; el pago dispara la activación del plan. {PRO_A_LA_VENTA
            ? "Los anuncios se ocultan automáticamente al ser Pro."
            : "Mientras Pro no se cobre, los anuncios de los auspiciadores se muestran a todos, en cualquier plan."}
        </div>
      </Card>
    </div>
  );
}

/* ---------------- GESTIÓN DE CANCHAS ---------------- */
function CourseEditor({ course, onCancel, onSave }) {
  const [name, setName] = useState(course?.name || "");
  const [loc, setLoc] = useState(course?.location || "");
  const [holes, setHoles] = useState(() => Array.from({ length: 18 }, (_, i) => ({
    par: course ? course.pars[i] : 4,
    si: course ? course.strokes[i] : i + 1,
  })));
  const [err, setErr] = useState("");
  const [pegado, setPegado] = useState("");
  const [pegadoMsg, setPegadoMsg] = useState("");
  const setH = (i, k, v) => setHoles(holes.map((h, j) => (j === i ? { ...h, [k]: v } : h)));
  const parTotal = holes.reduce((s, h) => s + (parseInt(h.par) || 0), 0);
  const siList = holes.map((h) => parseInt(h.si));
  const siValid = new Set(siList).size === 18 && Math.min(...siList) === 1 && Math.max(...siList) === 18;
  // Qué le falta o le sobra al stroke index, para poder corregirlo de un vistazo
  const siFaltan = Array.from({ length: 18 }, (_, i) => i + 1).filter((n) => !siList.includes(n));
  const siRepetidos = [...new Set(siList.filter((n, i) => siList.indexOf(n) !== i))];

  /* Cargar una cancha desde la tarjeta del club: se pegan dos filas de 18
     números (pares y stroke index), separados por espacios, comas o tabs. */
  const aplicarPegado = () => {
    const filas = pegado.split(/\n+/).map((f) => (f.match(/-?\d+/g) || []).map(Number)).filter((f) => f.length);
    const dieciocho = filas.filter((f) => f.length === 18);
    if (dieciocho.length < 2) {
      const nums = filas.flat();
      if (nums.length === 36) { dieciocho.push(nums.slice(0, 18), nums.slice(18)); }
      else { setPegadoMsg(`Necesito dos filas de 18 números (pares y stroke index). Encontré ${nums.length} números.`); return; }
    }
    const [pars, sis] = dieciocho;
    setHoles(pars.map((p, i) => ({ par: p, si: sis[i] })));
    setPegadoMsg(`✓ Cargados 18 hoyos · par ${pars.reduce((s, p) => s + p, 0)}`);
    setErr("");
  };

  const save = () => {
    if (!name.trim()) { setErr("Pon un nombre."); return; }
    if (!siValid) { setErr("El stroke index debe usar cada número del 1 al 18 exactamente una vez."); return; }
    const pars = holes.map((h) => parseInt(h.par));
    if (pars.some((p) => !(p >= 3 && p <= 6))) { setErr("Los pares deben estar entre 3 y 6."); return; }
    onSave({
      id: course?.id || "course" + Date.now(),
      name: name.trim(), location: loc.trim(),
      pars, strokes: siList,
    });
  };

  const cell = { border: `1px solid ${C.line}`, padding: 0, textAlign: "center", minWidth: 34 };
  const numInput = { width: "100%", boxSizing: "border-box", border: "none", textAlign: "center", padding: "7px 0", fontFamily: "'Spline Sans'", fontSize: 16, outline: "none", background: "transparent" };

  return (
    <div>
      <Btn variant="ghost" onClick={onCancel} style={{ marginBottom: 14 }}>← Volver a canchas</Btn>
      <Card style={{ padding: 22 }}>
        <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 22, color: C.green, marginBottom: 16 }}>{course ? "Editar cancha" : "Nueva cancha"}</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Nombre"><input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej: Golf Los Inkas" /></Field>
          <Field label="Ubicación"><input style={inputStyle} value={loc} onChange={(e) => setLoc(e.target.value)} placeholder="Ej: Lima · Perú" /></Field>
        </div>
        {/* Carga rápida desde la tarjeta del club */}
        <div style={{ padding: 12, background: C.cream, borderRadius: 12, marginBottom: 14 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green, marginBottom: 6 }}>Cargar desde la tarjeta del club</div>
          <div style={{ fontSize: 12.5, color: "#7a8780", marginBottom: 8, lineHeight: 1.55 }}>
            Pega dos filas de 18 números: primero los <b>pares</b> y debajo el <b>stroke index</b>. Sirve copiar de un Excel o escribirlos separados por espacios.
          </div>
          <textarea rows={3} value={pegado} onChange={(e) => { setPegado(e.target.value); setPegadoMsg(""); }}
            placeholder={"4 4 5 3 4 3 4 5 4 4 4 4 3 5 4 5 3 4\n9 13 5 15 1 17 11 3 7 8 10 14 18 12 2 4 16 6"}
            style={{ ...inputStyle, fontFamily: "monospace", fontSize: 13, minHeight: 70, resize: "vertical" }} />
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <Btn variant="ghost" disabled={!pegado.trim()} onClick={aplicarPegado}>Rellenar hoyos</Btn>
            {pegadoMsg && <span style={{ fontSize: 12.5, fontWeight: 600, color: pegadoMsg.startsWith("✓") ? C.green : C.red }}>{pegadoMsg}</span>}
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "6px 0 10px", flexWrap: "wrap", gap: 8 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: C.green, textTransform: "uppercase", letterSpacing: .4 }}>Hoyos</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <Chip tone={parTotal === 72 ? "green" : "neutral"}>Par total {parTotal}</Chip>
            <Chip tone={siValid ? "green" : "gold"}>
              {siValid ? "Stroke index correcto" : siRepetidos.length ? `SI repetido: ${siRepetidos.join(", ")}` : `Falta el SI ${siFaltan.join(", ")}`}
            </Chip>
          </div>
        </div>
        <div style={{ overflowX: "auto", border: `1px solid ${C.line}`, borderRadius: 12 }}>
          <table style={{ borderCollapse: "collapse", minWidth: 34 * 19 + 90 }}>
            <tbody>
              <tr>
                <td style={{ ...cell, background: C.greenDeep, color: C.lime, fontWeight: 700, fontSize: 12, textAlign: "left", padding: "6px 8px", minWidth: 90 }}>Hoyo</td>
                {holes.map((_, i) => <td key={i} style={{ ...cell, background: C.greenDeep, color: C.lime, fontWeight: 700, fontSize: 12 }}>{i + 1}</td>)}
              </tr>
              <tr>
                <td style={{ ...cell, fontWeight: 700, fontSize: 12.5, textAlign: "left", padding: "6px 8px", background: C.cream }}>Par</td>
                {holes.map((h, i) => <td key={i} style={cell}><input style={numInput} inputMode="numeric" pattern="[0-9]*" value={h.par} onChange={(e) => setH(i, "par", e.target.value.replace(/[^0-9]/g, "") === "" ? "" : parseInt(e.target.value.replace(/[^0-9]/g, "")))} /></td>)}
              </tr>
              <tr>
                <td style={{ ...cell, fontWeight: 700, fontSize: 12.5, textAlign: "left", padding: "6px 8px", background: C.cream }}>Stroke Index</td>
                {holes.map((h, i) => <td key={i} style={{ ...cell, background: siValid ? "#fff" : "rgba(180,69,47,.06)" }}><input style={numInput} inputMode="numeric" pattern="[0-9]*" value={h.si} onChange={(e) => setH(i, "si", e.target.value.replace(/[^0-9]/g, "") === "" ? "" : parseInt(e.target.value.replace(/[^0-9]/g, "")))} /></td>)}
              </tr>
            </tbody>
          </table>
        </div>
        {err && <div style={{ color: C.red, fontSize: 13.5, fontWeight: 600, marginTop: 10 }}>{err}</div>}
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 16 }}>
          <Btn variant="ghost" onClick={onCancel}>Cancelar</Btn>
          <Btn onClick={save}>Guardar cancha</Btn>
        </div>
      </Card>
    </div>
  );
}

function CoursesView({ courses, setCourses, rounds, canManage }) {
  const [editing, setEditing] = useState(null);
  if (editing && canManage) {
    return <CourseEditor course={editing === "new" ? null : editing} onCancel={() => setEditing(null)}
      onSave={(c) => { setCourses((prev) => { const old = prev.find((x) => x.id === c.id); const nc = { ...c, _rev: ((old && old._rev) || 0) + 1 }; return old ? prev.map((x) => (x.id === c.id ? nc : x)) : [...prev, nc]; }); setEditing(null); }} />;
  }
  const usedCount = (id) => rounds.filter((r) => r.courseId === id).length;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 24, color: C.green }}>Canchas</div>
        {canManage && <Btn variant="gold" onClick={() => setEditing("new")}>+ Nueva cancha</Btn>}
      </div>
      <div style={{ fontSize: 13, color: "#7a8780", marginBottom: 14 }}>
        {canManage
          ? "Catálogo oficial de canchas. Solo tú (admin de la app) puedes agregarlas o corregirlas."
          : "Catálogo oficial de canchas disponibles, mantenido por GolfBuddy. ¿Falta alguna? Avísale al administrador."}
      </div>
      <div style={{ display: "grid", gap: 10 }}>
        {courses.map((c) => (
          <Card key={c.id} style={{ padding: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 17 }}>{c.name}</div>
                <div style={{ color: "#7a8780", fontSize: 13, marginTop: 2 }}>{c.location || "Sin ubicación"} · Par {c.pars.reduce((s, p) => s + p, 0)}{usedCount(c.id) ? ` · ${usedCount(c.id)} ronda(s)` : ""}</div>
              </div>
              {canManage && (
                <div style={{ display: "flex", gap: 8 }}>
                  <Btn variant="ghost" onClick={() => setEditing(c)}>Editar</Btn>
                  {usedCount(c.id) === 0 && <Btn variant="danger" onClick={() => { if (window.confirm(`¿Eliminar "${c.name}"?`)) setCourses((prev) => prev.map((x) => (x.id === c.id ? marcarBorrado(x) : x))); }}>Eliminar</Btn>}
                </div>
              )}
            </div>
            <div style={{ overflowX: "auto", marginTop: 12 }}>
              <table style={{ borderCollapse: "collapse", fontSize: 12, minWidth: 30 * 19 + 80 }}>
                <tbody>
                  <tr><td style={{ padding: "3px 8px", color: "#7a8780", fontWeight: 700, textAlign: "left" }}>Hoyo</td>{c.pars.map((_, i) => <td key={i} style={{ padding: "3px 0", textAlign: "center", color: "#7a8780", fontWeight: 700, minWidth: 30 }}>{i + 1}</td>)}</tr>
                  <tr><td style={{ padding: "3px 8px", fontWeight: 600, textAlign: "left" }}>Par</td>{c.pars.map((p, i) => <td key={i} style={{ padding: "3px 0", textAlign: "center" }}>{p}</td>)}</tr>
                  <tr><td style={{ padding: "3px 8px", fontWeight: 600, textAlign: "left", color: "#7a8780" }}>SI</td>{c.strokes.map((s, i) => <td key={i} style={{ padding: "3px 0", textAlign: "center", color: "#7a8780" }}>{s}</td>)}</tr>
                </tbody>
              </table>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

/* ---------------- APP ---------------- */
export default function App() {
  useFonts();
  const isMobile = useMedia("(max-width: 680px)");
  const [ready, setReady] = useState(false);
  const [playersAll, setPlayers] = useState([]);
  // Las comunidades tal como se guardan (sin el histórico), y el histórico de
  // cada una aparte, leído de su fila privada. La app trabaja con las dos
  // juntas; al guardar, solo sale lo primero.
  const [communitiesRaw, setCommunities] = useState([]);
  const [historicos, setHistoricos] = useState({});
  const communities = useMemo(() => conHistorico(communitiesRaw, historicos), [communitiesRaw, historicos]);
  // El estado guarda TODO (incluido lo marcado como borrado, que hay que
  // seguir subiendo para que la marca llegue a los demás); la app trabaja con
  // la versión sin lo borrado.
  const [coursesAll, setCourses] = useState([]);
  const [histCards, setHistCards] = useState([]);   // tarjetas previas a la app (solo lectura)
  const [roundsAll, setRounds] = useState([]);
  const [me, setMe] = useState(null);
  // "ayuda" son los videos de «Cómo se usa»: el enlace app#videos entra ahí.
  const [view, setView] = useState(() => (pideVideos() ? "ayuda" : "home"));
  useEffect(() => { if (view !== "ayuda") olvidarHashVideos(); }, [view]);
  // Con la app ya abierta, tocar un enlace app#videos no recarga la página.
  useEffect(() => {
    const alCambiar = () => { if (pideVideos()) setView("ayuda"); };
    window.addEventListener("hashchange", alCambiar);
    return () => window.removeEventListener("hashchange", alCambiar);
  }, []);
  const [openCommunity, setOpenCommunity] = useState(null);
  const [roundCommunity, setRoundCommunity] = useState(null);
  const [eventsAll, setEvents] = useState([]);
  // Un jugador borrado sigue en el estado con su marca, para que el borrado
  // llegue a los demás celulares en vez de que el primero que guarde lo
  // resucite desde su copia en memoria.
  const players = useMemo(() => vivos(playersAll), [playersAll]);
  const courses = useMemo(() => vivos(coursesAll), [coursesAll]);
  const rounds = useMemo(() => vivos(roundsAll), [roundsAll]);
  const events = useMemo(() => vivos(eventsAll), [eventsAll]);
  const savedSnap = useRef({}); // última versión subida/cargada de cada colección
  const [quickRound, setQuickRound] = useState(false); // "Iniciar Ronda": true = ronda casual sin evento
  const [eventJump, setEventJump] = useState(null);    // id de evento a abrir directamente en la comunidad
  const [playEventId, setPlayEventId] = useState(null); // evento abierto en modo anotación (Iniciar Ronda)
  const [recuperando, setRecuperando] = useState(false); // llegó del enlace de recuperar contraseña

  // Al cambiar de pantalla, volver al tope de la página
  useEffect(() => { window.scrollTo(0, 0); }, [view, openCommunity]);

  /* Lee una colección repartida por comunidad y la deja como una sola lista.
     Devuelve también cada fila tal como vino, para no reescribir lo que no
     cambió.

     La fila única del formato anterior ya no se usa: quedó congelada en la base
     como respaldo, y leerla sería peor que no leerla — una corrección hecha
     después (un score borrado a mano, por ejemplo) volvería a aparecer, porque
     la fusión nunca pisa un valor con uno vacío. Solo se mira si no llegó NI
     UNA fila por comunidad, que es la señal de que algo salió mal. */
  const leerSeparado = async (raiz) => {
    const todas = await store.getPrefijo(raiz);
    const fusionar = SEPARADAS[raiz];
    /* La fila donde antes iban juntas TODAS las rondas casuales también quedó
       congelada, por lo mismo: si se siguiera leyendo, lo viejo volvería a
       entrar. Solo cuenta mientras no exista ni una fila casual propia, que es
       el rato entre publicar esta versión y que cada ronda tenga su fila. */
    const laVieja = CLAVE_LIBRE_VIEJA(raiz);
    const propias = Object.keys(todas).filter((k) => k !== laVieja);
    const hayCasualesPropias = propias.some((k) => k.startsWith(laVieja + ":"));
    const filas = {};
    propias.forEach((k) => (filas[k] = todas[k]));
    if (!hayCasualesPropias && todas[laVieja]) filas[laVieja] = todas[laVieja];

    const claves = Object.keys(filas).sort();
    if (!claves.length) {
      const vieja = (await store.get(raiz, [])) || [];
      return { lista: vieja, filas: {} };
    }
    let lista = [];
    claves.forEach((k) => { lista = fusionar(lista, filas[k] || []); });
    return { lista, filas };
  };
  const fotos = (filas) => Object.fromEntries(Object.entries(filas).map(([k, v]) => [k, JSON.stringify(v)]));

  // Carga (o siembra) todas las colecciones y devuelve la lista de jugadores.
  // En modo nube solo debe llamarse con sesión iniciada (las políticas RLS
  // bloquean la lectura a usuarios anónimos y devolverían los defaults).
  const loadData = async () => {
    // Sin datos de ejemplo: cada quien crea su cuenta, sus comunidades y sus
    // rondas. Lo único sembrado es el catálogo oficial de canchas.
    if (CLOUD) dataEpoch = await readEpoch();
    const base = (await store.get("gb_players_v2", null)) || [];
    const comm = await store.get("gb_comm_v2", []);
    // El histórico de cada comunidad, de su fila privada: el servidor solo
    // entrega el de las comunidades a las que uno pertenece.
    const hist = leerHistoricos(await store.getPrefijo(RAIZ_HISTORICO));
    const crs = await store.get("gb_courses_v2", SEED_COURSES);
    // Fechas y eventos: la fila de cada comunidad, más la fila única del
    // formato anterior mientras dure la transición.
    const { lista: rnd, filas: filasRnd } = await leerSeparado(RAIZ_RONDAS);
    const { lista: evs, filas: filasEvs } = await leerSeparado(RAIZ_EVENTOS);
    // Las tarjetas previas, también por comunidad. Se leen una sola vez al
    // entrar y este dispositivo nunca las escribe (las carga el flujo de
    // importación), así que quedan fuera del sondeo de cada 15 s.
    const porComunidad = await store.getPrefijo(RAIZ_HIST);
    const clavesHist = Object.keys(porComunidad).sort();
    const hcards = clavesHist.length
      ? clavesHist.flatMap((k) => porComunidad[k] || [])
      : (await store.get(RAIZ_HIST, [])) || [];
    // Foto de lo cargado: mientras no cambie, este dispositivo no lo reescribe.
    // De las colecciones repartidas se guarda la foto de CADA fila tal como
    // vino, no la de la lista fusionada: así la primera vez que entre alguien
    // se escriben solas las filas por comunidad que todavía no existen.
    savedSnap.current = {
      gb_players_v2: JSON.stringify(base), gb_comm_v2: JSON.stringify(sinHistorico(comm)),
      gb_courses_v2: JSON.stringify(crs),
      ...fotos(filasRnd), ...fotos(filasEvs),
    };
    setPlayers(base); setCommunities(comm); setHistoricos(hist); setCourses(crs); setRounds(rnd); setEvents(evs);
    setHistCards(Array.isArray(hcards) ? hcards : []);
    return base;
  };

  // Rondas con tarjeta para estadísticas: las de la app más las fechas previas.
  // Las vistas de dinero filtran `soloTarjeta`, así que pasarlas es seguro.
  const roundsStats = useMemo(
    () => conTarjetas(rounds, rondasDeTarjetas(histCards, communities, players)),
    [rounds, histCards, players],
  );

  // arranque
  useEffect(() => {
    (async () => {
      if (CLOUD) {
        const { data } = await sb.auth.getSession();
        const u = data?.session?.user;
        if (u) {
          const base = await loadData();
          // Se ignora la ficha marcada como borrada: ensureCloudPlayer la revive.
          const ficha = base.find((p) => p.id === u.id && !p._deleted) || ensureCloudPlayer(u, base, setPlayers);
          // El correo y la fecha de nacimiento se toman de la sesión (solo
          // los ve su dueño) y se pegan en memoria: la lista compartida no
          // los lleva.
          setMe(conDatosDeLaCuenta(ficha, u));
        }
        // Sin sesión no se cargan datos: se cargan recién al iniciar sesión.
      } else {
        const base = await loadData();
        const savedMeId = await localStore.get("gb_me_v1", null);
        if (savedMeId) { const u = base.find((p) => p.id === savedMeId && !p._deleted); if (u) setMe(u); }
      }
      setReady(true);
    })();
  }, []);

  /* Si un evento ya cerrado apunta a una fecha que este celular todavía no
     tiene, el sondeo trae las fechas sin esperar su turno — e insiste unas
     cuantas veces, no para siempre: si esa fecha se borró, no tiene sentido
     volver a pedirlas cada 15 s el resto del día. */
  const faltanFechas = useRef(false);
  const insistir = useRef(0);
  {
    const falta = events.some((e) => e.status === "cerrado" && !rounds.some((r) => r.id === (e.resultsRoundId || e.id)));
    if (!falta) insistir.current = 0;
    faltanFechas.current = falta;
  }

  const loMio = useRef({}); loMio.current = { rondas: roundsAll, eventos: eventsAll, comunidades: communitiesRaw };
  const repuestas = useRef({}); // qué se volvió a subir de cada fila, y cuántas veces lo mismo

  // SINCRONIZACIÓN EN VIVO (modo nube): cada 15s se traen los datos compartidos
  // y se fusionan con lo local — así cada anotador ve el avance de los demás
  // grupos sin pisar lo suyo.
  useEffect(() => {
    if (!CLOUD || !me) return;
    const stable = (prev, next) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
    let vuelta = -1;
    const tick = async () => {
      if (document.hidden) return;
      vuelta++;
      const cada = (n) => vuelta % n === 0;
      try {
        if (await epochChanged()) { window.location.reload(); return; }
        /* NO todo hace falta cada 15 segundos, y pedirlo igual se paga con los
           datos del celular de cada uno:
           - Los EVENTOS cambian con cada golpe que anota alguien: cada vuelta.
           - Las FECHAS consolidadas casi nunca cambian y son lo más pesado de
             todo (88 kB de los 115 que se pedían): cada 2 minutos alcanza, y si
             acaba de cerrarse una fecha se piden al instante (ver arriba).
           - Las fichas de jugadores y las comunidades cambian poco: cada minuto.
           Las filas únicas de antes ya no se consultan: nadie las escribe. */
        const tocaGente = cada(4);
        const tocaFechas = cada(8) || (faltanFechas.current && insistir.current++ < 4);
        const claves = tocaGente ? ["gb_players_v2", "gb_comm_v2"] : [];
        const vacio = { data: [] };
        const [globales, rondas, eventos] = await Promise.all([
          claves.length ? sb.from("collections").select("key,value").in("key", claves) : vacio,
          tocaFechas ? sb.from("collections").select("key,value").like("key", RAIZ_RONDAS + ":%") : vacio,
          sb.from("collections").select("key,value").like("key", RAIZ_EVENTOS + ":%"),
        ]);
        const map = {}; (globales.data || []).forEach((r) => (map[r.key] = r.value));
        if (map.gb_players_v2) setPlayers((prev) => stable(prev, mergeByIdRev(prev, map.gb_players_v2)));
        if (map.gb_comm_v2) setCommunities((prev) => stable(prev, mergeCommunities(prev, map.gb_comm_v2)));
        /* Las fechas y los eventos llegan repartidos: se fusionan fila por
           fila. Se saltea la fila vieja donde iban juntas todas las casuales:
           está congelada, y mezclarla acá devolvería datos viejos. */
        const juntar = (raiz, filas, fusionar) => (prev) => {
          let out = prev;
          (filas || []).forEach((r) => {
            if (r.key === CLAVE_LIBRE_VIEJA(raiz) || !Array.isArray(r.value)) return;
            out = fusionar(out, r.value);
          });
          return stable(prev, out);
        };
        setRounds(juntar(RAIZ_RONDAS, rondas.data, mergeByIdRev));
        setEvents(juntar(RAIZ_EVENTOS, eventos.data, mergeEvents));
        /* Y al revés: lo que este celular tiene y a la nube le falta se vuelve a subir
           (o lo que no se pudo guardar, ahora que hay señal). Si lo mismo sigue
           faltando después de varios intentos, se deja: no es cuestión de insistir. */
        const reponer = (porFila, filas, fusionar, propias = (lista) => lista) => {
          (filas || []).forEach(({ key, value }) => {
            if (!porFila[key] || !Array.isArray(value) || syncStatus.pendientes.has(key)) return;
            const juntas = fusionar(porFila[key], value);
            if (!syncStatus.fallidas.has(key) && !faltaEnLaNube(propias(juntas), value)) return;
            const que = juntas.map((x) => x._rev || 0).join(), van = repuestas.current[key] || {};
            repuestas.current[key] = { que, veces: van.que === que ? van.veces + 1 : 1 };
            if (repuestas.current[key].veces <= 8) store.set(key, juntas);
          });
        };
        reponer(repartirEnFilas(RAIZ_RONDAS, loMio.current.rondas), rondas.data, mergeByIdRev);
        reponer(repartirEnFilas(RAIZ_EVENTOS, loMio.current.eventos), eventos.data, mergeEvents);
        // De las comunidades, solo las que administra: lo demás la base no se lo aceptaría.
        reponer({ gb_comm_v2: sinHistorico(loMio.current.comunidades) }, globales.data, mergeCommunities, (lista) => lista.filter((c) => isAdmin(c, me.id)));
      } catch {}
    };
    const iv = setInterval(tick, 15000);
    return () => clearInterval(iv);
  }, [me]);

  // Persistencia: en modo nube solo se escribe con sesión iniciada (me).
  const canWrite = ready && (!CLOUD || !!me);
  // Solo se sube lo que este dispositivo cambió: si una colección quedó igual
  // a como se cargó, no se escribe. Evita que un celular con datos viejos
  // reescriba (y pise) colecciones que ni siquiera tocó.
  const persist = (key, value) => {
    if (!canWrite) return;
    const snap = JSON.stringify(value);
    if (savedSnap.current[key] === snap) return;
    savedSnap.current[key] = snap;
    store.set(key, value);
  };
  useEffect(() => { persist("gb_players_v2", playersAll); }, [playersAll, canWrite]);
  // Las comunidades se guardan SIEMPRE sin el histórico: es plata de los
  // miembros, y esta fila la lee cualquiera con cuenta.
  useEffect(() => { persist("gb_comm_v2", sinHistorico(communitiesRaw)); }, [communitiesRaw, canWrite]);
  useEffect(() => { persist("gb_courses_v2", coursesAll); }, [coursesAll, canWrite]);
  /* Fechas y eventos: cada comunidad a su fila. La fila única de antes ya no se
     escribe — queda congelada en la base como respaldo. Mientras la app la
     siguiera escribiendo no se le podía poner llave, y sin llave cualquiera que
     entre puede leerla entera, que es justo lo que se quiere evitar. */
  const persistSeparado = (raiz, lista) => {
    Object.entries(repartirEnFilas(raiz, lista)).forEach(([k, v]) => persist(k, v));
  };
  useEffect(() => { persistSeparado(RAIZ_RONDAS, roundsAll); }, [roundsAll, canWrite]);
  useEffect(() => { persistSeparado(RAIZ_EVENTOS, eventsAll); }, [eventsAll, canWrite]);

  // Avisos de arriba: guardado pendiente/fallido y versión nueva publicada.
  // Si hay una versión nueva y NO estás anotando, la app se actualiza sola;
  // anotando nunca: una recarga a mitad de una tarjeta sería peor. Tampoco eligiendo
  // la contraseña nueva: esa pantalla sale una sola vez, al llegar del correo.
  const sync = useSyncStatus();
  const versionNueva = useVersionNueva();
  useEffect(() => {
    if (!versionNueva) return;
    if (view === "round" || recuperando || syncStatus.pendientes.size || syncStatus.fallidas.size) return;
    const t = setTimeout(() => window.location.reload(), 4000);
    return () => clearTimeout(t);
  }, [versionNueva, view, recuperando]);

  // Guardar una ronda: si ya existía (una fecha corregida) se reemplaza en su
  // sitio; si no, entra al principio del historial.
  const saveRound = (round) => setRounds((prev) => (prev.some((r) => r.id === round.id) ? prev.map((r) => (r.id === round.id ? round : r)) : [round, ...prev]));
  // Borrar una ronda: se marca como borrada para que la marca llegue a todos
  // los celulares en vez de que uno desactualizado la resucite.
  const deleteRound = (roundId) => setRounds((prev) => prev.map((r) => (r.id === roundId ? marcarBorrado(r) : r)));

  // Edición del propio perfil: actualiza el registro del jugador (con _rev
  // para que la fusión lo propague a los demás celulares).
  const saveProfile = async (patch) => {
    const clean = { ...patch };
    if (clean.hcp === undefined || Number.isNaN(clean.hcp)) delete clean.hcp;
    const updated = { ...me, ...clean, _rev: (me._rev || 0) + 1 };
    setMe(updated);
    // A la lista COMPARTIDA va la ficha sin correo ni fecha de nacimiento:
    // `me` los lleva pegados en memoria desde la sesión, y si se guardara tal
    // cual volverían a viajar a todos los celulares, que es justo lo que se
    // quiso evitar. La fecha se guarda en la cuenta (abajo).
    const paraCompartir = { ...fichaCompartida(updated), cuenta: true };
    setPlayers((prev) => (prev.some((p) => p.id === updated.id)
      ? prev.map((p) => (p.id === updated.id ? paraCompartir : p))
      : [...prev, paraCompartir]));
    if (CLOUD) { try { await sb.auth.updateUser({ data: datosParaLaCuenta(me, updated) }); } catch {} }
  };
  const changePassword = CLOUD ? async (password) => {
    const { error } = await sb.auth.updateUser({ password });
    return error ? "No se pudo actualizar: " + error.message : "";
  } : null;

  /* Recuperación de contraseña: al abrir el enlace del correo, Supabase deja
     el token en la dirección y avisa con el evento PASSWORD_RECOVERY. */
  useEffect(() => {
    if (!CLOUD) return;
    if (/type=recovery/.test(window.location.hash) || /type=recovery/.test(window.location.search)) setRecuperando(true);
    const { data } = sb.auth.onAuthStateChange((evento) => { if (evento === "PASSWORD_RECOVERY") setRecuperando(true); });
    /* La sesión del enlace se lee al cargar la página. Con la app ya abierta (en Android el
       enlace va a parar a la instalada) solo cambia la dirección, y no pasaba nada: hay que
       cargarla de nuevo. */
    const alLlegar = () => { if (enlaceDelCorreo()) cargarDeNuevo(); };
    window.addEventListener("hashchange", alLlegar);
    return () => { data?.subscription?.unsubscribe(); window.removeEventListener("hashchange", alLlegar); };
  }, []);
  // Un enlace que ya no sirve, con la sesión abierta: no hay nada que recuperar, pero se dice.
  const [enlaceViejo, setEnlaceViejo] = useState(false);
  useEffect(() => { if (me && enlaceDelCorreo() === "no sirve") { limpiarHash(); setEnlaceViejo(true); } }, [me]);

  const login = async (u) => {
    if (CLOUD && u.cloudUser) {
      // Primero se cargan los datos compartidos y recién entonces se crea
      // (si hace falta) el registro del jugador — nunca antes, para no
      // pisar los datos de la nube con los valores de ejemplo.
      setReady(false);
      const base = await loadData();
      const ficha = base.find((p) => p.id === u.cloudUser.id && !p._deleted) || ensureCloudPlayer(u.cloudUser, base, setPlayers);
      setMe(conDatosDeLaCuenta(ficha, u.cloudUser));
      setReady(true);
      return;
    }
    setMe(u); localStore.set("gb_me_v1", u.id);
  };
  const logout = () => {
    if (CLOUD) sb.auth.signOut();
    setMe(null); setView("home"); localStore.set("gb_me_v1", null);
  };

  // Llegó desde el enlace del correo de recuperación: antes que nada, elegir
  // la contraseña nueva (aunque la sesión ya esté abierta por el enlace).
  // Al terminar entra; si esta ventana todavía no tenía la sesión, la toma al cargar.
  if (recuperando) return <NuevaPassword onListo={() => { limpiarHash(); if (me) setRecuperando(false); else window.location.reload(); }} />;
  if (!ready) return <div style={{ minHeight: 400, display: "grid", placeItems: "center", color: C.green }}>Cargando…</div>;
  // En columna, para que el fondo verde de la pantalla de entrar llegue hasta abajo.
  if (!me) return <div style={{ fontFamily: "'Spline Sans',sans-serif", display: "flex", flexDirection: "column" }}><Auth onAuth={login} players={players} setPlayers={setPlayers}
    verVideos={view === "ayuda"} setVerVideos={(si) => setView(si ? "ayuda" : "home")} /></div>;

  const myCommunitiesList = communities.filter((c) => c.members.includes(me.id) || c.admin === me.id);
  const myCommunities = myCommunitiesList.length ? myCommunitiesList : communities;
  const myOwnedCommunities = communities.filter((c) => c.admin === me.id);
  const setPlan = (plan) => {
    const u = { ...me, plan };
    setMe(u);
    // Misma precaución que en saveProfile: el correo y la fecha no vuelven a la lista compartida.
    const paraCompartir = fichaCompartida(u);
    setPlayers((prev) => prev.map((p) => (p.id === u.id ? paraCompartir : p)));
    // Y como en saveProfile, la fecha queda en la cuenta: si estaba solo en la
    // lista, no se pierde al salir de ella.
    if (CLOUD && u.birth) sb.auth.updateUser({ data: { birth: u.birth } }).catch(() => {});
  };
  const toggleCommunityPro = (c) => setCommunities((prev) => prev.map((x) => (x.id === c.id ? { ...x, pro: !x.pro } : x)));
  const myPro = userIsPro(me);

  // Eventos activos en mis comunidades (para avisos y para "Iniciar Ronda").
  // Las rondas libres no tienen comunidad: las ven quienes juegan en ellas.
  const myOpenEvents = events.filter((e) => {
    if (e.status === "cerrado") return false;
    if (e.communityId === "libre") return e.createdBy === me.id || (e.registered || []).includes(me.id);
    const c = communities.find((x) => x.id === e.communityId);
    return c && (c.members.includes(me.id) || c.admin === me.id);
  });
  const needRegister = myOpenEvents.filter((e) => e.status === "inscripcion" && !(e.registered || []).includes(me.id));
  const inPlay = myOpenEvents.filter((e) => e.status !== "inscripcion" && (e.registered || []).includes(me.id));
  const goToEvent = (ev) => {
    // Una ronda libre no vive en ninguna comunidad: se entra directo a jugarla
    if (ev.communityId === "libre") { setPlayEventId(ev.id); setView("round"); return; }
    const c = communities.find((x) => x.id === ev.communityId);
    if (!c) return;
    setEventJump(ev.id); setOpenCommunity(c); setView("communities");
  };
  // ¿Soy anotador (o admin) de algún grupo del evento? Define si entro a anotar o a ver en vivo.
  // ¿Anoto yo algún grupo? Ser administrador NO da permiso de anotar: define
  // quién anota, pero para escribir tiene que designarse a sí mismo.
  const isScorer = (ev) => conGente(ev).some((g) => g.scorerId === me.id);
  // Gestiona la fecha quien la organiza (la creó) o un administrador de su comunidad.
  const isEventAdmin = (ev) => { const c = communityForEvent(ev, communities); return !!c && (isAdmin(c, me.id) || (!!ev.createdBy && ev.createdBy === me.id)); };
  const etiquetaEvento = (ev) => (isScorer(ev) ? "Anotar scores →" : isEventAdmin(ev) ? "Gestionar →" : "👀 Ver en vivo →");
  const EVJUMP_STATUS = { inscripcion: ["Inscripción abierta", "gold"], grupos: ["Armando grupos", "gold"], jugando: ["En juego", "green"] };

  /* Barra de avisos: SOLO para lo que se queda en pantalla (un guardado que
     falló, una versión nueva). El "Guardando…" de cada tecla vive abajo, en
     `AvisoGuardando`, porque esta barra ocupa lugar y empuja todo el contenido:
     aparecía y desaparecía con cada score y la pantalla saltaba. */
  const AvisosBarra = () => {
    if (!CLOUD && !versionNueva) return null;
    const hayFallo = sync.fallidas > 0;
    if (!hayFallo && !versionNueva && !enlaceViejo) return null;
    const boton = { border: "1px solid rgba(0,0,0,.35)", background: "transparent", color: "#2c2003", borderRadius: 8, padding: "4px 12px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" };
    const [fondo, texto] = hayFallo ? ["#b4452f", "#fff"] : [C.gold, "#2c2003"];
    return (
      <div style={{ background: fondo, color: texto, padding: "9px 14px", fontSize: 13.5, fontWeight: 600,
        display: "flex", alignItems: "center", justifyContent: "center", gap: 12, flexWrap: "wrap",
        fontFamily: "'Spline Sans',sans-serif", position: "sticky", top: "env(safe-area-inset-top, 0px)", zIndex: 25 }}>
        {hayFallo ? (
          <>
            <span>⚠️ No se pudo guardar en la nube ({sync.fallidas} {sync.fallidas === 1 ? "cambio" : "cambios"}). Lo anotado sigue en este celular.</span>
            <button onClick={reintentarGuardado} style={{ border: "1px solid rgba(255,255,255,.6)", background: "transparent", color: texto, borderRadius: 8, padding: "4px 12px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Reintentar</button>
          </>
        ) : enlaceViejo ? (
          <>
            <span>🔗 Ese enlace ya no sirve, pero ya estás dentro de tu cuenta. Tu contraseña la cambias en «Yo» → 🔑 Mi contraseña.</span>
            <button onClick={() => { setEnlaceViejo(false); setOpenCommunity(null); setView("player"); }} style={boton}>Ir a «Yo»</button>
            <button onClick={() => setEnlaceViejo(false)} style={boton}>Cerrar</button>
          </>
        ) : (
          <>
            <span>✨ Hay una versión nueva de la app.</span>
            <button onClick={() => window.location.reload()} style={boton}>Actualizar ahora</button>
          </>
        )}
      </div>
    );
  };

  /* Aviso flotante de guardado: no ocupa lugar en la página, así que no mueve
     nada de lo que el anotador está mirando. Solo sale si la subida se demora
     más de un segundo y medio (señal mala en la cancha). */
  const AvisoGuardando = () => {
    if (!CLOUD || !sync.subiendoLento || sync.fallidas > 0) return null;
    return (
      <div aria-live="polite" style={{ position: "fixed", left: "50%", transform: "translateX(-50%)",
        bottom: isMobile ? "calc(76px + env(safe-area-inset-bottom, 0px))" : 18, zIndex: 30, background: "#143b2c", color: C.lime,
        padding: "7px 15px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, pointerEvents: "none",
        boxShadow: "0 6px 18px rgba(0,0,0,.22)", fontFamily: "'Spline Sans',sans-serif" }}>⏳ Guardando…</div>
    );
  };

  const NavBtn = ({ id, label }) => (
    <button onClick={() => { setView(id); setOpenCommunity(null); setQuickRound(false); setEventJump(null); setPlayEventId(null); }} style={{
      border: "none", cursor: "pointer", background: view === id ? "rgba(200,230,160,.16)" : "transparent",
      color: view === id ? C.lime : "rgba(246,241,227,.75)", fontWeight: 600, fontSize: 14.5, padding: "8px 14px", borderRadius: 10, fontFamily: "'Spline Sans',sans-serif" }}>{label}</button>
  );

  const NAV_ITEMS = [
    ["home", "Inicio", "🏠"],
    ["player", "Yo", "👤"],
    ["communities", "Comunidades", "👥"],
    ["courses", "Canchas", "⛳"],
    ["round", "Ronda", "🏌️"],
  ];

  return (
    <div style={{ fontFamily: "'Spline Sans',sans-serif", color: C.ink, background: C.cream, minHeight: "100%" }}>
      <AvisosBarra />
      <AvisoGuardando />
      {/* TOP BAR. Se queda pegada arriba, justo debajo de la hora y la batería
          cuando la app está instalada en un iPhone (en el resto, eso mide 0). */}
      <div style={{ background: C.greenDeep, padding: isMobile ? "10px 14px" : "12px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, position: "sticky", top: "env(safe-area-inset-top, 0px)", zIndex: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 22, flexWrap: "wrap" }}>
          <div style={{ fontFamily: "'Fraunces',serif", fontWeight: 900, fontSize: 24, color: C.cream, letterSpacing: -.5 }}>Golf<span style={{ color: C.gold }}>Buddy</span></div>
          {!isMobile && (
            <div style={{ display: "flex", gap: 2, flexWrap: "wrap" }}>
              <NavBtn id="home" label="Inicio" />
              <NavBtn id="player" label="Jugador (yo)" />
              <NavBtn id="communities" label="Comunidades" />
              <NavBtn id="courses" label="Canchas" />
              <NavBtn id="round" label="Iniciar Ronda" />
            </div>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <button onClick={() => setView("subscription")} style={{ border: "none", cursor: "pointer", borderRadius: 999, padding: "6px 13px", fontWeight: 700, fontSize: 12.5,
            background: myPro ? C.gold : "rgba(212,168,67,.18)", color: myPro ? "#2c2003" : C.gold }}>★ {myPro ? "Pro" : "GolfBuddy Pro"}</button>
          {!isMobile && <span style={{ color: "rgba(246,241,227,.8)", fontSize: 13.5 }}>{me.name}</span>}
          <button onClick={logout} style={{ border: `1px solid rgba(246,241,227,.3)`, background: "transparent", color: C.cream, cursor: "pointer", borderRadius: 9, padding: "6px 12px", fontSize: 13 }}>Salir</button>
        </div>
      </div>

      {/* CONTENT */}
      <div style={{ maxWidth: 980, margin: "0 auto", padding: isMobile ? "18px 14px 110px" : "26px 18px 60px" }}>
        {view === "home" && (
          <div>
            {/* AVISOS: eventos con inscripción abierta o rondas en juego */}
            {(needRegister.length > 0 || inPlay.length > 0) && (
              <div style={{ display: "grid", gap: 10, marginBottom: 18 }}>
                {needRegister.map((e) => {
                  const c = communities.find((x) => x.id === e.communityId);
                  return (
                    <Card key={e.id} style={{ padding: 14, border: `1.5px solid ${C.gold}`, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, background: "rgba(212,168,67,.07)" }}>
                      <div>
                        <div style={{ fontWeight: 700 }}>📣 Nuevo evento: {e.name}</div>
                        <div style={{ fontSize: 13, color: "#7a8780" }}>{c?.name} · {e.date} · inscripción abierta ({(e.registered || []).length} inscritos)</div>
                      </div>
                      <Btn variant="gold" onClick={() => goToEvent(e)}>Inscribirme →</Btn>
                    </Card>
                  );
                })}
                {inPlay.map((e) => {
                  const c = communities.find((x) => x.id === e.communityId);
                  const [lbl] = EVJUMP_STATUS[e.status] || ["—"];
                  return (
                    <Card key={e.id} style={{ padding: 14, border: `1.5px solid ${C.green}`, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                      <div>
                        <div style={{ fontWeight: 700 }}>⛳ {e.name} <Chip tone="green">{lbl}</Chip></div>
                        <div style={{ fontSize: 13, color: "#7a8780" }}>{c?.name} · {e.date}</div>
                      </div>
                      <Btn onClick={() => { if (e.status === "jugando") { setPlayEventId(e.id); setView("round"); } else goToEvent(e); }}>{e.status === "jugando" ? etiquetaEvento(e) : "Continuar →"}</Btn>
                    </Card>
                  );
                })}
              </div>
            )}
            <TarjetaInstalar />
            <div style={{ background: `linear-gradient(135deg, ${C.green}, ${C.greenDeep})`, borderRadius: 22, padding: "34px 30px", color: C.cream, position: "relative", overflow: "hidden", marginBottom: 24 }}>
              {/* Círculos de adorno: solo se ven. Sin pointerEvents "none" se
                  quedaban con los toques y en el celular la mitad derecha de
                  "Mis comunidades" no respondía. */}
              <div style={{ position: "absolute", right: -40, top: -40, width: 220, height: 220, borderRadius: 999, border: `2px solid rgba(200,230,160,.18)`, pointerEvents: "none" }} />
              <div style={{ position: "absolute", right: 10, bottom: -60, width: 180, height: 180, borderRadius: 999, border: `2px solid rgba(212,168,67,.22)`, pointerEvents: "none" }} />
              <div style={{ fontFamily: "'Fraunces'", fontWeight: 900, fontSize: 34, lineHeight: 1.05, maxWidth: 560 }}>Bienvenido, {me.name}.</div>
              <div style={{ color: C.lime, marginTop: 10, maxWidth: 540, fontSize: 15.5 }}>Calcula resultados del modo <b>Machetero</b>: concursos por equipo y por evento, tokens, Carry Over y Bye — todo automático.</div>
              <div style={{ display: "flex", gap: 10, marginTop: 20, flexWrap: "wrap" }}>
                <Btn variant="gold" onClick={() => setView("round")}>Iniciar una ronda</Btn>
                <Btn variant="ghost" style={{ color: C.cream, borderColor: "rgba(246,241,227,.45)" }} onClick={() => setView("communities")}>Mis comunidades</Btn>
                <Btn variant="ghost" style={{ color: C.cream, borderColor: "rgba(246,241,227,.45)" }} onClick={() => setView("ayuda")}>▶ Cómo se usa</Btn>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 14 }}>
              {[["Jugador (yo)", "Tu perfil, comunidades y estadísticas de rondas.", "player"],
                ["Comunidades", "Crea o únete a comunidades con sus reglas Machetero.", "communities"],
                ["Canchas", "Consulta las canchas disponibles: pares y stroke index.", "courses"],
                ["Iniciar Ronda", "Arma equipos, ingresa scores y obtén resultados.", "round"]].map(([t, d, v]) => (
                <Card key={v} style={{ padding: 18, cursor: "pointer" }} >
                  <div onClick={() => setView(v)}>
                    <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 19, color: C.green }}>{t}</div>
                    <div style={{ color: "#7a8780", fontSize: 13.5, marginTop: 6 }}>{d}</div>
                  </div>
                </Card>
              ))}
            </div>
            {veAnuncios(me) && <AdSlot />}
          </div>
        )}

        {view === "subscription" && <SubscriptionView me={me} onSetPlan={setPlan} myOwnedCommunities={myOwnedCommunities} onToggleCommunityPro={toggleCommunityPro} />}

        {view === "ayuda" && <ComoSeUsa onVolver={() => setView("home")} />}

        {view === "player" && <PlayerView me={me} rounds={rounds} roundsStats={roundsStats} communities={communities} players={players} courses={courses} onSaveProfile={saveProfile} onChangePassword={changePassword} />}

        {view === "courses" && <CoursesView courses={courses} setCourses={setCourses} rounds={rounds} canManage={isAppAdmin(me)} />}

        {view === "communities" && !openCommunity && (
          <Communities communities={communities} me={me} onOpen={setOpenCommunity}
            onCreate={(c, isJoin) => setCommunities((prev) => isJoin ? prev.map((x) => (x.id === c.id ? { ...c, _rev: (x._rev || 0) + 1 } : x)) : [...prev, { ...c, _rev: 1 }])} />
        )}
        {view === "communities" && openCommunity && (
          <CommunityDetail
            community={communities.find((c) => c.id === openCommunity.id) || openCommunity}
            rounds={rounds}
            roundsStats={roundsStats}
            players={players}
            communities={communities}
            me={me}
            events={events}
            eventsAll={eventsAll}
            setEvents={setEvents}
            courses={courses}
            initialEventId={eventJump}
            onUpdateCommunity={(uc) => { const bumped = { ...uc, _rev: (uc._rev || 0) + 1 }; setCommunities((prev) => prev.map((x) => (x.id === bumped.id ? bumped : x))); setOpenCommunity(bumped); }}
            onSaveRound={saveRound}
            onDeleteRound={deleteRound}
            onBack={() => { setOpenCommunity(null); setEventJump(null); }}
            onStartRound={() => { setRoundCommunity(openCommunity.id); setOpenCommunity(null); setView("round"); }}
          />
        )}

        {view === "round" && playEventId && (() => {
          const ev = events.find((x) => x.id === playEventId);
          const comm = ev && communityForEvent(ev, communities);
          if (!ev || !comm) return null;
          return (
            <EventManager mode="play" event={ev} community={comm} courses={courses} players={[...players, ...(ev.guests || [])]} me={me}
              setEvents={setEvents} rounds={rounds} roundsStats={roundsStats} onSaveRound={saveRound} onDeleteRound={deleteRound} onClose={() => setPlayEventId(null)} />
          );
        })()}
        {view === "round" && !playEventId && !roundCommunity && !quickRound && myOpenEvents.length > 0 && (
          <div>
            <div style={{ fontFamily: "'Fraunces'", fontWeight: 600, fontSize: 24, color: C.green, marginBottom: 6 }}>Iniciar Ronda</div>
            <div style={{ fontSize: 13.5, color: "#7a8780", marginBottom: 14 }}>Tienes rondas activas. Continúa ahí, o crea una ronda casual aparte.</div>
            <div style={{ display: "grid", gap: 10, marginBottom: 16 }}>
              {myOpenEvents.map((e) => {
                const libre = e.communityId === "libre";
                const c = libre ? null : communities.find((x) => x.id === e.communityId);
                const [lbl, tone] = EVJUMP_STATUS[e.status] || ["—", "neutral"];
                const registered = (e.registered || []).includes(me.id);
                return (
                  <Card key={e.id} style={{ padding: 16, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                    <div>
                      <div style={{ fontWeight: 700 }}>{e.name} <Chip tone={tone}>{lbl}</Chip></div>
                      <div style={{ fontSize: 13, color: "#7a8780", marginTop: 2 }}>
                        {libre ? "🕊️ Ronda libre" : c?.name} · {e.date}
                        {libre ? ` · ${conGente(e).length} ${conGente(e).length === 1 ? "equipo" : "equipos"}` : e.status === "inscripcion" ? ` · ${(e.registered || []).length} inscritos` : ""}
                      </div>
                    </div>
                    <Btn variant={e.status === "inscripcion" && !registered ? "gold" : "primary"}
                      onClick={() => { if (e.status === "jugando") setPlayEventId(e.id); else goToEvent(e); }}>
                      {e.status === "inscripcion" && !registered ? "Inscribirme →" : e.status === "jugando" ? etiquetaEvento(e) : "Continuar →"}
                    </Btn>
                  </Card>
                );
              })}
            </div>
            <Card style={{ padding: 16, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, background: C.cream }}>
              <div>
                <div style={{ fontWeight: 700 }}>Ronda casual (sin evento)</div>
                <div style={{ fontSize: 13, color: "#7a8780" }}>Para un juego suelto: armas los equipos y anotas los scores igual que en un evento.</div>
              </div>
              <Btn variant="ghost" onClick={() => setQuickRound(true)}>Crear ronda rápida</Btn>
            </Card>
          </div>
        )}
        {view === "round" && !playEventId && (roundCommunity || quickRound || myOpenEvents.length === 0) && (
          <StartRound
            courses={courses}
            communities={myCommunities}
            players={players}
            roundsStats={roundsStats}
            me={me}
            initialEvent={roundCommunity ? { communityId: roundCommunity } : null}
            onCancel={() => { setRoundCommunity(null); setQuickRound(false); setView("home"); }}
            onStart={(ev) => {
              // la ronda nace como evento guardado y se sigue en el motor de eventos
              setEvents((prev) => [ev, ...prev]);
              setRoundCommunity(null); setQuickRound(false); setPlayEventId(ev.id); setView("round");
            }}
          />
        )}
      </div>

      {!isMobile && (
        <div style={{ textAlign: "center", padding: "18px", color: "#9aa69e", fontSize: 12.5 }}>
          GolfBuddy · Modo Machetero · Motor de cálculo verificado contra el ejemplo del documento
        </div>
      )}

      {/* NAVEGACIÓN INFERIOR (solo móvil) */}
      {isMobile && (
        <div style={{ position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 30, background: C.greenDeep,
          display: "grid", gridTemplateColumns: `repeat(${NAV_ITEMS.length}, 1fr)`,
          paddingBottom: "env(safe-area-inset-bottom)", boxShadow: "0 -4px 16px rgba(0,0,0,.25)" }}>
          {NAV_ITEMS.map(([id, label, icon]) => {
            const active = view === id;
            return (
              <button key={id} onClick={() => { setView(id); setOpenCommunity(null); setQuickRound(false); setEventJump(null); setPlayEventId(null); }} style={{
                border: "none", cursor: "pointer", background: active ? "rgba(200,230,160,.14)" : "transparent",
                color: active ? C.lime : "rgba(246,241,227,.7)", padding: "9px 2px 8px",
                display: "grid", justifyItems: "center", gap: 2, fontFamily: "'Spline Sans',sans-serif" }}>
                <span style={{ fontSize: 19, lineHeight: 1 }}>{icon}</span>
                <span style={{ fontSize: 10.5, fontWeight: 700 }}>{label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
