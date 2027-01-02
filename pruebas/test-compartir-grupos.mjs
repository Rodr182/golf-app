// El mensaje de «📲 Compartir los grupos»: lo que llega al chat cuando los grupos ya
// están confirmados. Se compara el texto entero y después los casos que se prestan a
// errores: invitados, alguien que se llama igual, un grupo sin quién anote, las parejas (con
// sorteo, sin él o con uno que ya no vale), una vuelta dos veces, reglas propias, un solo
// grupo, una ronda libre. Con el código de la app.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../frontend/src/App.jsx", import.meta.url), "utf8");
const funcion = (inicio) => { const i = src.indexOf(inicio); return src.slice(i, src.indexOf("\n}\n", i) + 3); };
const linea = (inicio) => { const i = src.indexOf(inicio); return src.slice(i, src.indexOf("\n", i) + 1); };
const codigo = [
  src.slice(src.indexOf("const rnd = (x) =>"), src.indexOf("function SimpleResults")),
  linea("const nombreYApellido ="), funcion("function resolveName("), linea("const conGente = (ev)"),
  linea("const autoPairsIds ="), linea("const ordenDeParejas ="), linea("const groupOrder ="),
  linea("const DIAS_SEMANA ="), funcion("function gruposShareText("),
].join("\n");
const { gruposShareText, canchaDeLaFecha, resolveName, reglasDeForm, formDeReglas, fechaCorta, autoPairsIds, groupOrder } =
  new Function(`${codigo}; return { gruposShareText, canchaDeLaFecha, resolveName, reglasDeForm, formDeReglas, fechaCorta, autoPairsIds, groupOrder };`)();

let fallos = 0;
const check = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };

const INKAS = { id: "losinkas", name: "Golf Los Inkas",
  pars:    [4, 4, 5, 3, 4, 3, 4, 5, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4],
  strokes: [9, 13, 5, 15, 1, 17, 11, 3, 7, 8, 10, 14, 18, 12, 2, 4, 16, 6] };
const BIRDIES = { id: "c1", name: "Los Birdies", currency: "S/.", rulePct: 75, tokenValue: 5,
  bet: { front: 2, back: 2, match: 3, bye: 1 }, medal: { tokens: 0, rulePct: 100 }, regla8: false };
const JUG = ["Ana Ríos", "Beto Salas", "Carlos Vera", "Dante Muñoz", "Eva Paz", "Fabio Lira", "Gino Mora"]
  .map((n, i) => ({ id: `u${i + 1}`, name: n.split(" ")[0], last: n.split(" ")[1], last2: "", hcp: 5 + i * 2, email: `u${i + 1}@t.com` }));
const PRIMO = { id: "eg1", name: "Primo de Ana", guest: true };
const grupo = (id, playerIds, start, scorerId) => ({ id, start, playerIds, scorerId, hcps: Object.fromEntries(playerIds.map((x) => [x, 33])), scores: {} });
const FECHA = { id: "ev1", communityId: "c1", courseId: "losinkas", date: "2027-01-02", name: "Sábado Birdies", status: "jugando",
  registered: [...JUG.map((j) => j.id), "eg1"], guests: [PRIMO],
  groups: [grupo(1, ["u2", "u3", "u4", "eg1"], 1, "u2"), grupo(2, ["u1", "u5", "u6", "u7"], 10, "u1")] };
const ENLACE = "https://ejemplo.pe/golf-app/";
const mensaje = (cambios = {}, { community = BIRDIES, players = JUG, sinCuenta = [] } = {}) => {
  const ev = { ...FECHA, ...cambios }, todos = [...players, ...(ev.guests || [])];
  return gruposShareText(ev, { community, course: canchaDeLaFecha(INKAS, ev.recorrido), players: todos, enlace: ENLACE,
    anotador: (g) => (g.scorerId && !sinCuenta.includes(g.scorerId) ? resolveName(g.scorerId, todos) : "") });
};
const veces = (t, x) => t.split(x).length - 1;

console.log("=== 1. EL MENSAJE ENTERO ===");
{
  const esperado = `⛳ *Los Birdies* — grupos confirmados:
*Sábado Birdies*
📅 Sábado ${fechaCorta("2027-01-02")} · Golf Los Inkas

*Grupo 1* · salida hoyo 1
• Beto Salas
• Carlos Vera
• Dante Muñoz
• Primo de Ana 🎟️
✍️ Anota Beto Salas

*Grupo 2* · salida hoyo 10
• Ana Ríos
• Eva Paz
• Fabio Lira
• Gino Mora
✍️ Anota Ana Ríos

🎟️ = invitado
Síguelo en vivo en la app: ${ENLACE}`;
  const m = mensaje();
  check("dos grupos con un invitado: sale palabra por palabra como se espera", m === esperado, m === esperado ? "" : "\n" + m);
  check("no lleva el correo ni el hándicap de nadie", !/@|t\.com|ándicap|33/.test(m));
}

console.log("\n=== 2. EL DÍA ===");
{
  const dia = (date) => mensaje({ date }).split("\n")[2].split(" ")[1];
  const casos = { "2026-12-29": "Martes", "2026-12-31": "Jueves", "2027-01-01": "Viernes", "2027-01-03": "Domingo", "2028-02-29": "Martes" };
  // La fecha es un día y no una hora: tiene que decir lo mismo en cualquier parte del mundo.
  for (const zona of ["America/Lima", "UTC", "Pacific/Auckland", "Pacific/Honolulu"]) {
    process.env.TZ = zona;
    const mal = Object.entries(casos).filter(([f, d]) => dia(f) !== d);
    check(`el día de la semana es el correcto con el celular en ${zona}`, mal.length === 0, mal.map(([f]) => `${f} → ${dia(f)}`).join(", "));
  }
  const esteAnio = new Date().getFullYear();
  check("lleva el año solo si no es el de ahora", !mensaje({ date: `${esteAnio}-06-15` }).includes(String(esteAnio)) && mensaje({ date: `${esteAnio + 1}-06-15` }).includes(String(esteAnio + 1)));
}

console.log("\n=== 3. QUIÉNES SALEN ===");
{
  const sinInv = mensaje({ groups: [grupo(1, ["u2", "u3", "u4"], 1, "u2"), FECHA.groups[1]] });
  check("si el invitado no juega, ni aparece ni se explica el 🎟️", !/Primo|🎟️|invitado/.test(sinInv));
  const falto = mensaje({ groups: [grupo(1, ["u2", "u3", "eg1"], 1, "u2"), FECHA.groups[1]] });
  check("quien quedó inscrito pero sin grupo no sale", !/Dante/.test(falto) && veces(falto, "•") === 7);
  const vacio = mensaje({ groups: [grupo(1, [], 1, "u2"), grupo(2, ["u1", "u5", "u6", "u7"], 10, "u1"), grupo(3, ["u2", "u3", "u4"], 1, "u2")] });
  check("un grupo que se quedó sin nadie no sale, y los demás conservan su número", !/Grupo 1\b/.test(vacio) && /\*Grupo 2\*/.test(vacio) && /\*Grupo 3\*/.test(vacio));
  const dos = [...JUG.slice(0, 5), { id: "u6", name: "Jaime", last: "Soto", last2: "Lara", hcp: 9 }, { id: "u7", name: "Jaime", last: "Soto", last2: "Vidal", hcp: 9 }];
  check("dos que se llaman igual se distinguen", /• Jaime Soto Lara\n• Jaime Soto Vidal/.test(mensaje({}, { players: dos })));
}

console.log("\n=== 4. QUIÉN ANOTA ===");
{
  const sin = mensaje({}, { sinCuenta: ["u1"] });
  check("un grupo sin quién anote no inventa a nadie; el otro sí lo dice", veces(sin, "✍️") === 1 && /✍️ Anota Beto Salas/.test(sin));
  const fuera = mensaje({ groups: [grupo(1, ["u3", "u4", "eg1"], 1, "u2"), FECHA.groups[1]] });
  check("si anota alguien que no juega en ese grupo, lo dice igual, sin contarlo entre los jugadores", /• Primo de Ana 🎟️\n✍️ Anota Beto Salas/.test(fuera) && !/• Beto/.test(fuera));
}

console.log("\n=== 5. LAS PAREJAS ===");
{
  const [g1, g2] = FECHA.groups, con = (g, drawnOrder, drawnMode = "sorteo") => ({ ...g, drawnOrder, drawnMode });
  const s1 = con(g1, ["u4", "u2", "eg1", "u3"]), s2 = con(g2, ["u7", "u1", "u5", "u6"], "manual");
  const esperado = `⛳ *Los Birdies* — grupos confirmados:
*Sábado Birdies*
📅 Sábado ${fechaCorta("2027-01-02")} · Golf Los Inkas

*Grupo 1* · salida hoyo 1
• Dante Muñoz & Beto Salas
   vs
• Primo de Ana 🎟️ & Carlos Vera
✍️ Anota Beto Salas

*Grupo 2* · salida hoyo 10
• Gino Mora & Ana Ríos
   vs
• Eva Paz & Fabio Lira
✍️ Anota Ana Ríos

🎟️ = invitado
Síguelo en vivo en la app: ${ENLACE}`;
  const m = mensaje({ groups: [s1, s2] });
  check("sorteadas en un grupo y elegidas en el otro: salen las dos, palabra por palabra", m === esperado, m === esperado ? "" : "\n" + m);
  const enElMensaje = m.split("\n").filter((l) => l.startsWith("• ")).map((l) => l.slice(2).replace(" 🎟️", "").split(" & "));
  const enLosResultados = [s1, s2].flatMap((g) => autoPairsIds(groupOrder(g))).map((par) => par.map((id) => resolveName(id, [...JUG, PRIMO])));
  check("son las mismas parejas con las que se sacan los resultados", JSON.stringify(enElMensaje) === JSON.stringify(enLosResultados), JSON.stringify(enLosResultados));
  const falta = mensaje({ groups: [s1, g2] });
  check("si a un grupo le falta el sorteo, sale su lista y lo dice", /hoyo 10\n• Ana Ríos\n• Eva Paz\n• Fabio Lira\n• Gino Mora\n🎲 Parejas por definir\n✍️/.test(falta) && veces(falta, "por definir") === 1 && veces(falta, "   vs\n") === 1);
  check("si todavía no se sorteó ninguno, no se habla de parejas", !/vs|Pareja|pareja|&/.test(mensaje()));
  const cinco = mensaje({ groups: [con(grupo(1, ["u1", "u2", "u3", "u4", "u5"], 1, "u1"), ["u3", "u5", "u1", "u4", "u2"])] });
  check("en un grupo de 5, la pareja fija y los tres que rotan", /hoyo 1\n• Carlos Vera & Eva Paz \(pareja fija\)\n   vs\n• Ana Ríos, Dante Muñoz, Beto Salas \(rotan\)\n✍️/.test(cinco), "\n" + cinco.split("\n").slice(4, 8).join("\n"));
  // Una ronda rápida guarda el orden de todos los grupos, también el de los que no llevan parejas.
  const tres = mensaje({ groups: [s1, con(grupo(2, ["u1", "u5", "u6"], 10, "u1"), ["u6", "u1", "u5"], "manual")] });
  check("un grupo de 3 juega sin parejas: sale su lista, sin decir que faltan", /hoyo 10\n• Ana Ríos\n• Eva Paz\n• Fabio Lira\n✍️/.test(tres) && !/por definir/.test(tres));
  const dos = mensaje({ groups: [s1, con(grupo(2, ["u1", "u5"], 10, "u1"), ["u5", "u1"], "manual")] });
  check("y uno de 2 tampoco", /hoyo 10\n• Ana Ríos\n• Eva Paz\n✍️/.test(dos) && !/por definir/.test(dos));
  // Si cambió quiénes juegan, el sorteo de antes no vale: no puede salir alguien que ya no está.
  const otro = mensaje({ groups: [con(g1, ["u4", "u2", "eg1", "u1"]), s2] }), demas = mensaje({ groups: [con(g1, ["u4", "u2", "eg1", "u3", "u1"]), s2] });
  check("un sorteo hecho con otros jugadores no se usa", [otro, demas].every((t) => /hoyo 1\n• Beto Salas\n• Carlos Vera\n• Dante Muñoz\n• Primo de Ana 🎟️\n🎲 Parejas por definir\n/.test(t)));
  const jaimes = [...JUG.slice(0, 5), { id: "u6", name: "Jaime", last: "Soto", last2: "Lara", hcp: 9 }, { id: "u7", name: "Jaime", last: "Soto", last2: "Vidal", hcp: 9 }];
  check("dos que se llaman igual se distinguen también en su pareja", /• Jaime Soto Vidal & Ana Ríos\n   vs\n• Eva Paz & Jaime Soto Lara\n/.test(mensaje({ groups: [s1, s2] }, { players: jaimes })));
}

console.log("\n=== 6. HOYOS, REGLAS, UN SOLO GRUPO Y RONDA LIBRE ===");
{
  const ida = mensaje({ recorrido: "ida" }), vuelta = mensaje({ recorrido: "vuelta" });
  check("del 1 al 9 dos veces: todos salen por el 1, aunque un grupo tuviera guardado el 10", veces(ida, "salida hoyo 1\n") === 2 && /Golf Los Inkas \(del 1 al 9, dos veces\)/.test(ida));
  check("del 10 al 18 dos veces: todos salen por el 10", veces(vuelta, "salida hoyo 10\n") === 2 && /\(del 10 al 18, dos veces\)/.test(vuelta));
  check("en una fecha normal no se habla de los hoyos", !/dos veces|18 hoyos/.test(mensaje()));
  const propias = reglasDeForm({ ...formDeReglas(BIRDIES), rulePct: "100", tokenValue: "20" }, BIRDIES, "losinkas");
  check("con reglas propias, las dice", /\n⚙️ Reglas solo de este evento: Hándicap 100% · Token S\/\.20 · Front 2, Back 2, Match 3, Bye 1\n/.test(mensaje({ reglasPropias: propias })));
  check("sin reglas propias, no", !/⚙️/.test(mensaje()) && !/⚙️/.test(mensaje({ reglasPropias: null })));
  const uno = mensaje({ groups: [FECHA.groups[0]] });
  check("con un solo grupo habla en singular", /— grupo confirmado:/.test(uno) && veces(uno, "*Grupo ") === 1);
  const libre = mensaje({ communityId: "libre", name: "Los del jueves", quick: true }, { community: { ...BIRDIES, id: "libre", name: "Los del jueves" } });
  check("una ronda libre dice su nombre una sola vez", veces(libre, "Los del jueves") === 1 && libre.startsWith("⛳ *Los del jueves* — grupos confirmados:\n📅"));
  check("sin cancha conocida no queda un separador suelto", /^📅 Sábado [^·]*$/m.test(gruposShareText(FECHA, { community: BIRDIES, course: undefined, players: JUG, anotador: () => "", enlace: ENLACE })));
}

console.log("\n=== 7. UNA FECHA GRANDE ===");
{
  const muchos = Array.from({ length: 48 }, (_, i) => ({ id: `m${i}`, name: `Maximiliano${i}`, last: "Fernández-Villavicencio", last2: "" }));
  const grupos = Array.from({ length: 12 }, (_, i) => grupo(i + 1, muchos.slice(i * 4, i * 4 + 4).map((p) => p.id), i % 2 ? 10 : 1, `m${i * 4}`));
  const m = mensaje({ guests: [], groups: grupos }, { players: muchos });
  check("con 12 grupos de 4 y nombres largos salen los 48", veces(m, "•") === 48 && veces(m, "✍️") === 12);
  const p = mensaje({ guests: [], groups: grupos.map((g) => ({ ...g, drawnOrder: [...g.playerIds].reverse(), drawnMode: "sorteo" })) }, { players: muchos });
  const enLista = p.split("\n").filter((l) => l.startsWith("•")).join("\n");
  check("con las parejas también, cada uno una sola vez", veces(p, "•") === 24 && muchos.every((j) => veces(enLista, `${j.name} `) === 1));
  check("y el enlace que abre WhatsApp no se hace demasiado largo", [m, p].every((t) => encodeURIComponent(t).length < 8000), [m, p].map((t) => encodeURIComponent(t).length).join(" y ") + " caracteres");
}

console.log(`\nRESULTADO: ${fallos === 0 ? "todo correcto" : fallos + " fallo(s)"}`);
process.exit(fallos ? 1 : 0);
