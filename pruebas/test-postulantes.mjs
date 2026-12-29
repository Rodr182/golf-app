// Postulantes, bloqueados y miembros entre varios celulares: vale la última decisión de un
// administrador sobre cada persona, y no se pierde ninguna postulación. Usa las funciones
// de los botones y de la fusión tal como están en la app, y al final las pone a prueba con
// miles de casos al azar: celulares atrasados, dos administradores a la vez, relojes
// corridos, y la base descartando lo que manda quien no administra.
import { readFileSync } from "node:fs";
import { comoLaBase } from "./nube-de-mentira.mjs";
const src = readFileSync(new URL("../frontend/src/App.jsx", import.meta.url), "utf8");
const trozo = (de, a) => { const i = src.indexOf(de), j = src.indexOf(a, i); if (i < 0 || j < 0) throw new Error(`no encuentro «${de}» … «${a}» en App.jsx`); return src.slice(i, j); };
let ahora = 1_800_000_000_000;   // la hora de quien toca el botón
const { decidir, mergeCommunities: juntar } = new Function("Date", `${trozo("const cuandoSeDecidio", "// Listas con id: unión")}; return { decidir, mergeCommunities };`)({ now: () => ahora });
const botones = new Function("community", "onUpdateCommunity", "decidir", "players", "resolveName", "window",
  `${trozo("const toggleAdmin = (pid)", "/* SUGERENCIAS: cualquier miembro")}; return { aceptar: approve, rechazar: reject, sacar: removeMember, bloquear: blockMember, desbloquear: unblock, admin: toggleAdmin };`);
/* La fusión que estaba publicada hasta diciembre de 2026, para comparar. */
const juntarAntes = (a, b) => a.map((lc) => {
  const rc = b.find((x) => x.id === lc.id); if (!rc) return lc;
  const base = (lc._rev || 0) >= (rc._rev || 0) ? lc : rc, blocked = [...new Set([...(lc.blocked || []), ...(rc.blocked || [])])];
  return { ...base, applicants: [...new Set([...(lc.applicants || []), ...(rc.applicants || [])])].filter((id) => !(base.members || []).includes(id) && !blocked.includes(id)), blocked };
}).concat(b.filter((rc) => !a.some((x) => x.id === rc.id)));

let fallos = 0;
const check = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---- un mundo chico: una comunidad, la nube y los celulares ---- */
const INICIO = [{ id: "c1", name: "Los Birdies", rulePct: 75, admin: "ana", admins: ["beto"], members: ["ana", "beto", "carla"], applicants: ["elsa"], blocked: ["gino"], _rev: 4 }];
function mundo(lista = INICIO, fusion = juntar) {
  const nube = { lista };
  const celular = (yo, { reloj = 0 } = {}) => {
    const c = { yo, lista: nube.lista,
      ponerseAlDia() { c.lista = fusion(c.lista, nube.lista); },
      // Como en la app: se lee lo último, se junta con lo propio, se guarda, y la base revisa.
      guardar() { nube.lista = comoLaBase(nube.lista, fusion(c.lista, nube.lista), yo); },
      cambia(nueva) { c.lista = c.lista.map((x) => (x.id === nueva.id ? { ...nueva, _rev: (nueva._rev || 0) + 1 } : x)); },
      toca(boton, quien) { ahora += 60_000; const real = ahora; ahora += reloj; botones(c.lista[0], c.cambia, decidir, [], (x) => x, { confirm: () => true })[boton](quien); ahora = real; c.guardar(); },
      postula() { c.cambia({ ...c.lista[0], applicants: [...(c.lista[0].applicants || []), yo] }); c.guardar(); },
      esta: (quien) => ["members", "blocked", "applicants"].filter((l) => (c.lista[0][l] || []).includes(quien)).join("+") || "nada" };
    return c;
  };
  return { nube, celular, esta: (quien) => ["members", "blocked", "applicants"].filter((l) => (nube.lista[0][l] || []).includes(quien)).join("+") || "nada" };
}

console.log("=== 1. RECHAZAR ===");
{
  const m = mundo(), ana = m.celular("ana"), beto = m.celular("beto"), elsa = m.celular("elsa");
  ana.toca("rechazar", "elsa"); ana.ponerseAlDia();
  check("la rechazada no vuelve a la lista de quien la rechazó", ana.esta("elsa") === "nada" && m.esta("elsa") === "nada", ana.esta("elsa"));
  beto.guardar(); beto.ponerseAlDia(); ana.ponerseAlDia();
  check("ni con la lista vieja de otro administrador", [ana, beto].every((c) => c.esta("elsa") === "nada") && m.esta("elsa") === "nada");
  elsa.guardar(); elsa.ponerseAlDia();
  check("ni con la de su propio celular, donde figuraba como enviada", elsa.esta("elsa") === "nada" && m.esta("elsa") === "nada", elsa.esta("elsa"));
  elsa.postula(); ana.ponerseAlDia(); beto.guardar(); beto.ponerseAlDia();
  check("si vuelve a postular, les llega a los dos y nadie la borra", [ana, beto].every((c) => c.esta("elsa") === "applicants") && m.esta("elsa") === "applicants");
  ana.toca("aceptar", "elsa"); beto.guardar(); beto.ponerseAlDia(); elsa.ponerseAlDia();
  check("y si la aceptan, entra", [beto, elsa].every((c) => c.esta("elsa") === "members") && m.esta("elsa") === "members");
}

console.log("\n=== 2. BLOQUEAR Y DESBLOQUEAR ===");
{
  const m = mundo(), ana = m.celular("ana"), beto = m.celular("beto"), gino = m.celular("gino");
  ana.toca("desbloquear", "gino"); beto.guardar(); gino.guardar(); [ana, beto, gino].forEach((c) => c.ponerseAlDia());
  check("el desbloqueado no vuelve a quedar bloqueado", [ana, beto, gino].every((c) => c.esta("gino") === "nada") && m.esta("gino") === "nada");
  gino.postula(); beto.ponerseAlDia(); beto.toca("aceptar", "gino"); ana.ponerseAlDia();
  check("puede postular y entrar", ana.esta("gino") === "members");
  ana.toca("bloquear", "gino"); beto.guardar(); beto.ponerseAlDia();
  check("si lo bloquean, sale y queda bloqueado para todos", beto.esta("gino") === "blocked" && m.esta("gino") === "blocked");
  gino.postula();
  check("bloqueado no puede postular", m.esta("gino") === "blocked");
}

console.log("\n=== 3. DESDE UN CELULAR ATRASADO, O DOS A LA VEZ ===");
{
  const m = mundo([{ ...INICIO[0], applicants: ["elsa", "fito", "hugo"] }]), ana = m.celular("ana"), beto = m.celular("beto");
  ana.toca("rechazar", "elsa"); ana.toca("desbloquear", "gino"); ana.toca("aceptar", "hugo");
  beto.toca("aceptar", "fito"); [ana, beto].forEach((c) => c.ponerseAlDia());
  check("lo que acepta un celular atrasado vale, y no deshace lo del otro", ["fito", "hugo"].every((x) => m.esta(x) === "members" && ana.esta(x) === "members" && beto.esta(x) === "members") && m.esta("elsa") === "nada" && m.esta("gino") === "nada", ["elsa", "fito", "hugo", "gino"].map((x) => `${x}: ${m.esta(x)}`).join(" · "));
  ana.toca("sacar", "hugo"); beto.toca("admin", "fito"); [ana, beto].forEach((c) => c.ponerseAlDia());
  check("sacar a uno y hacer administrador a otro, a la vez: valen los dos", m.esta("hugo") === "nada" && beto.esta("hugo") === "nada" && ana.lista[0].admins.includes("fito") && m.nube.lista[0].admins.includes("fito"));
  ana.toca("sacar", "fito"); beto.guardar(); beto.ponerseAlDia();
  check("al que sacan no le queda el permiso de administrador", m.esta("fito") === "nada" && !m.nube.lista[0].admins.includes("fito") && !beto.lista[0].admins.includes("fito"));
}
{
  // El reloj de Ana va una hora adelantado; Beto decide después, con el suyo bien.
  const m = mundo(), ana = m.celular("ana", { reloj: 3_600_000 }), beto = m.celular("beto"), elsa = m.celular("elsa");
  ana.toca("rechazar", "elsa"); elsa.ponerseAlDia(); elsa.postula(); beto.ponerseAlDia(); beto.toca("aceptar", "elsa"); ana.ponerseAlDia();
  check("con el reloj de uno adelantado, igual vale la última decisión", ana.esta("elsa") === "members" && m.esta("elsa") === "members");
}
{
  const m = mundo([{ ...INICIO[0], applicants: [] }]), ana = m.celular("ana"), elsa = m.celular("elsa");
  ana.cambia({ ...ana.lista[0], rulePct: 80 }); elsa.postula(); ana.guardar(); ana.ponerseAlDia();
  check("postular mientras un administrador cambia las reglas: quedan la postulación y las reglas", igual(m.nube.lista[0].applicants, ["elsa"]) && m.nube.lista[0].rulePct === 80, JSON.stringify(m.nube.lista[0].applicants));
}

console.log("\n=== 4. QUIEN NO ADMINISTRA NO PUEDE DECIDIR ===");
{
  const m = mundo(), ana = m.celular("ana"), elsa = m.celular("elsa"), carla = m.celular("carla");
  ana.toca("bloquear", "elsa"); elsa.ponerseAlDia(); elsa.toca("desbloquear", "elsa"); carla.ponerseAlDia(); carla.toca("aceptar", "gino"); ana.ponerseAlDia();
  check("la base tira lo que decida, y ni siquiera guarda la hora", m.esta("elsa") === "blocked" && m.esta("gino") === "blocked" && !m.nube.lista[0].decididoAt.gino && ana.esta("elsa") === "blocked" && ana.esta("gino") === "blocked");
}

/* ---- al azar ---- */
let semilla = 7;
const azar = () => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };
const uno = (l) => l[Math.floor(azar() * l.length)];
const GENTE = ["elsa", "fito", "gino", "hugo"];
const PUEDE = { aceptar: "applicants", rechazar: "applicants", sacar: "members", bloquear: "members", desbloquear: "blocked" };
const conjunto = (c) => JSON.stringify([...["members", "admins", "applicants", "blocked"].map((l) => [...(c[l] || [])].sort()), Object.entries(c.decididoAt || {}).sort()]);
/* `atrasado`: a veces quien toca no se puso al día antes. Si todos están al día al tocar,
   el resultado tiene que ser exactamente el de hacer todo en orden, en una sola lista. */
function jugar(fusion, atrasado) {
  const m = mundo(INICIO, fusion), cels = ["ana", "beto", ...GENTE, "carla"].map((x) => m.celular(x, { reloj: Math.floor(azar() * 7_200_000) - 3_600_000 }));
  const verdad = { elsa: "applicants", fito: "nada", gino: "blocked", hugo: "nada" }, decidieron = new Set();
  for (let k = 0; k < 30; k++) {
    const c = uno(cels), quien = uno(GENTE);
    if (azar() < .35) { c.ponerseAlDia(); if (azar() < .7) c.guardar(); continue; }
    if (GENTE.includes(c.yo)) {
      c.ponerseAlDia();                                   // la app trae lo último al abrirse
      if (c.esta(c.yo) === "nada") { c.postula(); verdad[c.yo] = "applicants"; }
    } else if (c.yo !== "carla") {
      if (!atrasado || azar() < .5) c.ponerseAlDia();
      const boton = uno(Object.keys(PUEDE).filter((b) => c.esta(quien) === PUEDE[b]).concat("nada"));
      if (boton === "nada") { c.cambia({ ...c.lista[0], rulePct: 60 + k }); c.guardar(); continue; }
      c.toca(boton, quien); if (boton !== "aceptar") decidieron.add(quien);
      verdad[quien] = { aceptar: "members", bloquear: "blocked" }[boton] || "nada";
    }
  }
  // Se calma: todos se ponen al día y vuelven a guardar.
  for (let v = 0; v < 3; v++) cels.forEach((c) => { c.ponerseAlDia(); c.guardar(); });
  cels.forEach((c) => c.ponerseAlDia());
  return { m, verdad, decidieron, acuerdo: cels.every((c) => conjunto(c.lista[0]) === conjunto(m.nube.lista[0])) };
}
console.log("\n=== 5. MILES DE CASOS AL AZAR ===");
{
  const VECES = 3000, cuenta = (fusion, atrasado) => {
    let mal = 0, sinAcuerdo = 0, perdidos = 0;
    for (let i = 0; i < VECES; i++) {
      const r = jugar(fusion, atrasado);
      if (GENTE.some((x) => r.m.esta(x) !== r.verdad[x])) mal++;
      if (!r.acuerdo) sinAcuerdo++;
      if (GENTE.some((x) => r.verdad[x] !== "nada" && !r.decidieron.has(x) && r.m.esta(x) === "nada")) perdidos++;
    }
    return { mal, sinAcuerdo, perdidos };
  };
  const alDia = cuenta(juntar, false), atrasados = cuenta(juntar, true);
  check("si quien toca está al día, queda exactamente lo que se hizo, aunque los demás estén atrasados", alDia.mal === 0, `${alDia.mal} de ${VECES} mal`);
  check("todos los celulares y la nube terminan con la misma gente, también con administradores atrasados", alDia.sinAcuerdo + atrasados.sinAcuerdo === 0, `${alDia.sinAcuerdo + atrasados.sinAcuerdo} de ${2 * VECES} sin acuerdo`);
  check("nadie que postuló desaparece sin que un administrador lo haya decidido", alDia.perdidos + atrasados.perdidos === 0, `${alDia.perdidos + atrasados.perdidos} de ${2 * VECES}`);
  const antes = cuenta(juntarAntes, false);
  check("y la prueba sirve: con la fusión de antes sale mal", antes.mal > VECES / 10, `${antes.mal} de ${VECES} mal`);
}

console.log("\n=== 6. DONDE NADIE DECIDIÓ NADA, TODO QUEDA COMO ANTES ===");
{
  const sub = () => ["ana", "beto", "carla", ...GENTE].filter(() => azar() < .4);
  const suelta = (id) => ({ id, name: id, rulePct: 60 + Math.floor(azar() * 40), admin: "ana", members: sub(), _rev: Math.floor(azar() * 4),
    ...(azar() < .7 ? { admins: sub() } : {}), ...(azar() < .7 ? { applicants: sub() } : {}), ...(azar() < .7 ? { blocked: sub() } : {}), ...(azar() < .3 ? { historico: { 2026: { a: 1 } } } : {}) });
  let distintas = 0;
  for (let i = 0; i < 5000; i++) {
    const [a, b] = [0, 1].map(() => ["c1", "c2", "c3"].filter(() => azar() < .8).map(suelta));
    if (!igual(juntar(a, b), juntarAntes(a, b))) distintas++;
  }
  check("la fusión da lo mismo que la de antes, letra por letra", distintas === 0, `${distintas} de 5000 distintas`);
  const [c] = INICIO;
  check("y no se le agrega nada a la comunidad", !("decididoAt" in juntar([c], [{ ...c, _rev: 9 }])[0]));
}

console.log(`\nRESULTADO: ${fallos === 0 ? "todo correcto" : fallos + " fallo(s)"}`);
process.exit(fallos ? 1 : 0);
