// Buscar a un jugador por su nombre (rondas libres): sin tildes ni mayúsculas,
// con cualquier parte del nombre, primero lo más parecido. Y los que se ofrecen
// sin buscar: con quienes juega seguido.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../frontend/src/App.jsx", import.meta.url), "utf8");
const motor = src.slice(src.indexOf("const rnd = (x) =>"), src.indexOf("function SimpleResults"));
const nombres = src.slice(src.indexOf("/* Nombre para mostrar."), src.indexOf("const isAdmin ="));
const orden = src.slice(src.indexOf("function playerHcpHistory"), src.indexOf("// Persistencia local del navegador"));
const { buscarJugadores, cuentasParaBuscar, mismoTexto, resolveName, companerosFrecuentes } =
  new Function(`${motor};${nombres};${orden}; return { buscarJugadores, cuentasParaBuscar, mismoTexto, resolveName, companerosFrecuentes };`)();

let fallos = 0;
const check = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Jugadores inventados.
const J = (id, name, last, last2 = "", extra = {}) => ({ id, name, last, last2, email: `${id}@t.com`, ...extra });
const PLAYERS = [
  J("p1", "Rodrigo", "Muñoz", "Salas"), J("p2", "Álvaro", "Romero", "Díaz"), J("p3", "Ramiro", "Paz", "Muñoz"),
  J("p4", "Alberto", "Núñez", "Vera"), J("p5", "José María", "de la Torre", "Ruiz"), J("p6", "Sean", "O'Brien"),
  J("p7", "Beto", "Alva", "Roca"), J("p8", "Romina", "Castro", "Lira"),
  { id: "sincuenta", name: "Roberto", last: "Sin Cuenta" },
  { id: "nube", name: "Ronaldo", last: "Nube", cuenta: true },
];
const LISTA = cuentasParaBuscar(PLAYERS);
const buscar = (t, lista = LISTA) => buscarJugadores(t, lista).map((j) => j.name);

console.log("=== 1. QUIÉNES SALEN ===");
{
  check("solo los que tienen cuenta (con correo o por la nube)", LISTA.length === 9 && !LISTA.some((j) => j.id === "sincuenta") && LISTA.some((j) => j.id === "nube"));
  check("se muestran con el mismo nombre que en el resto de la app", LISTA.every((j) => j.name === resolveName(j.id, PLAYERS)));
  check("el correo de nadie sirve para buscar", !/@/.test(JSON.stringify(LISTA)) && buscar("t.com").length === 0);
}

console.log("\n=== 2. LO QUE SE ESCRIBE ===");
{
  check("sin tildes ni eñes: «munoz» encuentra a Muñoz", buscar("munoz").includes("Rodrigo Muñoz"), buscar("munoz").join(" · "));
  check("con tildes y mayúsculas, igual: «MUÑOZ»", igual(buscar("MUÑOZ"), buscar("munoz")));
  check("«alvaro» encuentra a Álvaro", buscar("alvaro")[0] === "Álvaro Romero");
  check("con el principio alcanza: «ram»", igual(buscar("ram"), ["Ramiro Paz"]));
  check("nombre y apellido a medias: «ro mu»", igual(buscar("ro mu"), ["Rodrigo Muñoz"]), buscar("ro mu").join(" · "));
  check("con tres letras o más, también lo que está en el medio: «berto»", igual(buscar("berto"), ["Alberto Núñez"]));
  check("con una o dos no: «be» no trae a Alberto", igual(buscar("be"), ["Beto Alva"]), buscar("be").join(" · "));
  check("en cualquier orden: «romero alv»", igual(buscar("romero alv"), ["Álvaro Romero"]));
  check("un nombre compuesto: «jose torre»", igual(buscar("jose torre"), ["José María de la Torre"]));
  check("un apellido con apóstrofo: «obrien» y «o'brien»", igual(buscar("obrien"), ["Sean O'Brien"]) && igual(buscar("O’Brien"), ["Sean O'Brien"]));
  const vera = buscarJugadores("vera", LISTA);
  check("por el segundo apellido: «vera», y ahí sí se muestra", vera.length === 1 && vera[0].conSegundo === "Alberto Núñez Vera", vera[0] && vera[0].conSegundo);
  check("si coincide el nombre, no se le agrega nada", !buscarJugadores("alberto", LISTA)[0].conSegundo && !buscarJugadores("nunez", LISTA)[0].conSegundo);
  check("espacios de más no molestan", igual(buscar("  ro   mu "), ["Rodrigo Muñoz"]));
  check("sin escribir nada no sale nadie", buscar("").length === 0 && buscar("   ").length === 0 && buscar("...").length === 0);
  check("si nadie coincide, ninguno", buscar("zzz").length === 0);
  const raros = cuentasParaBuscar([J("r1", "Дмитрий", "Иванов"), J("r2", "🏌️", "", "Vera"), { id: "r3", email: "x@t.com", name: "Solo" }]);
  check("un nombre en otro alfabeto también se encuentra", igual(buscarJugadores("иван", raros).map((j) => j.id), ["r1"]));
  check("y uno que es solo un emoji no rompe la búsqueda", igual(buscarJugadores("vera", raros).map((j) => j.id), ["r2"]));
}

console.log("\n=== 3. EN QUÉ ORDEN ===");
{
  const r = buscar("ro");
  // Beto Alva sale por su segundo apellido, Roca.
  check("primero los que se llaman así, después los que tienen un apellido así",
    igual(r, ["Rodrigo Muñoz", "Romina Castro", "Ronaldo Nube", "Álvaro Romero", "Beto Alva"]), r.join(" · "));
  check("«al»: Alberto antes que Beto Alva", igual(buscar("al"), ["Alberto Núñez", "Álvaro Romero", "Beto Alva"]), buscar("al").join(" · "));
  check("«mir» (Ramiro) sale al final, después de los que empiezan así", igual(buscarJugadores("mir", [...LISTA, { id: "x", name: "Zoe Miranda" }]).map((j) => j.name), ["Zoe Miranda", "Ramiro Paz"]));
  check("salen todos los que coinciden: quien muestra 8 sabe cuántos faltan",
    buscarJugadores("ana", Array.from({ length: 30 }, (_, i) => ({ id: "a" + i, name: "Ana " + i }))).length === 30);
}

console.log("\n=== 4. DOS QUE SE LLAMAN IGUAL ===");
{
  const dos = cuentasParaBuscar([J("papa", "Jaime", "Tagle", "Bravo"), J("hijo", "Jaime", "Tagle", "Rey"), J("otro", "Jaime", "Soto")]);
  const r = buscarJugadores("jaime tagle", dos).map((j) => j.name);
  check("se distinguen por el segundo apellido", igual(r, ["Jaime Tagle Bravo", "Jaime Tagle Rey"]), r.join(" · "));
  check("y se puede escribir para llegar al correcto", igual(buscarJugadores("jaime rey", dos).map((j) => j.id), ["hijo"]));
}

console.log("\n=== 5. EL MISMO INVITADO, UNA SOLA VEZ ===");
{
  check("«primo de luis» y «Primo  de Luís» son el mismo", mismoTexto("primo de luis", "Primo  de Luís"));
  check("«Luis» y «Luisa» no", !mismoTexto("Luis", "Luisa"));
}

console.log("\n=== 6. CON QUIÉNES JUEGA SEGUIDO ===");
{
  const fecha = (id, date, ...grupos) => ({ id, date, teams: grupos.map((g, i) => ({ id: i + 1, players: g.map((x) => ({ id: x })) })) });
  const R = [
    fecha("f1", "2026-11-01", ["yo", "ana", "luis"], ["pepe", "juan", "rosa"]),
    fecha("f3", "2026-12-06", ["pepe", "juan", "rosa"], ["yo", "eva", "luis"]),
    fecha("f2", "2026-11-15", ["yo", "ana", "luis", "juan"]),
    fecha("f4", "2026-12-13", ["ana", "pepe"]),                                  // no jugó
    { ...fecha("vieja", "2025-05-01", ["yo", "otro"]), soloTarjeta: true },       // de antes de la app
  ];
  const c = companerosFrecuentes("yo", R);
  check("del que más se repite al que menos; a igualdad, el más reciente", igual(c, ["luis", "ana", "eva", "juan"]), c.join(" · "));
  check("solo los de su mismo grupo", !c.includes("pepe") && !c.includes("rosa"));
  check("ni él mismo ni las fechas de antes de la app", !c.includes("yo") && !c.includes("otro"));
  check("con un tope", igual(companerosFrecuentes("yo", R, 2), ["luis", "ana"]));
  check("quien recién empieza no tiene, y no se cae", igual(companerosFrecuentes("nuevo", R), []) && igual(companerosFrecuentes("yo", undefined), []));
}

console.log("\n=== 7. CON MILES DE CUENTAS ===");
{
  const muchos = Array.from({ length: 5000 }, (_, i) => J("m" + i, "Nombre" + (i % 700), "Apellido" + i, "Segundo" + i));
  const t0 = performance.now();
  const lista = cuentasParaBuscar(muchos);
  const t1 = performance.now();
  const r = buscarJugadores("nombre12 apellido712", lista);
  const t2 = performance.now();
  check("preparar 5000 cuentas no traba la pantalla", lista.length === 5000 && t1 - t0 < 1000, `${Math.round(t1 - t0)} ms`);
  check("ni buscar entre todas en cada tecla", r.length === 1 && t2 - t1 < 500, `${Math.round(t2 - t1)} ms`);
}

console.log(`\nRESULTADO: ${fallos === 0 ? "todo correcto" : fallos + " fallo(s)"}`);
process.exit(fallos ? 1 : 0);
