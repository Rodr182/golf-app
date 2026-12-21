// El correo de los demás no puede viajar en la lista compartida de jugadores.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../frontend/src/App.jsx", import.meta.url), "utf8");
const code = src.slice(src.indexOf("/* Nombre para mostrar."), src.indexOf("const isAdmin ="));
const { resolveName } = new Function(`${code}; return { resolveName };`)();

let fallos = 0;
const check = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };

console.log("=== 1. LA FICHA QUE SE COMPARTE NO LLEVA CORREO ===");
{
  // Así queda una ficha después de la limpieza: sin email, con cuenta: true.
  const players = [
    { id: "a", name: "Aldo", last: "Amianto", cuenta: true },
    { id: "b", name: "Boris", last: "Ljubicic", cuenta: true },
  ];
  check("el nombre se arma igual que siempre", resolveName("a", players) === "Aldo Amianto", resolveName("a", players));
  const texto = JSON.stringify(players);
  check("no hay ni un arroba en la lista", !texto.includes("@"), texto);
}

console.log("\n=== 2. LOS HOMÓNIMOS SE SIGUEN DISTINGUIENDO SIN CORREO ===");
{
  const players = [
    { id: "hijo", name: "Jaime", last: "Tagle", last2: "Jimenez", cuenta: true },
    { id: "papa", name: "Jaime", last: "Tagle", last2: "Bracamonte", cuenta: true },
  ];
  const a = resolveName("hijo", players), b = resolveName("papa", players);
  check("con segundo apellido, igual de claro que antes", a === "Jaime Tagle Jimenez" && b === "Jaime Tagle Bracamonte", `${a} · ${b}`);
  check("y sin filtrar ningún correo", !a.includes("@") && !b.includes("@"));
}
{
  // Nadie cargó segundo apellido: antes se usaba el correo, ahora el id.
  const players = [
    { id: "3ac42543-160d", name: "Jaime", last: "Tagle", cuenta: true },
    { id: "99fe7608-67c4", name: "Jaime", last: "Tagle", cuenta: true },
  ];
  const a = resolveName("3ac42543-160d", players), b = resolveName("99fe7608-67c4", players);
  check("sin segundo apellido siguen siendo distintos", a !== b, `${a} · ${b}`);
  check("y no se filtra el correo de nadie", !a.includes("@") && !b.includes("@"), `${a} · ${b}`);
}

console.log("\n=== 3. LAS FICHAS VIEJAS (CON CORREO) NO SE ROMPEN ===");
{
  // Durante el rato entre publicar la app y limpiar la base conviven las dos.
  const players = [
    { id: "a", name: "Aldo", last: "Amianto", email: "a@t.com" },
    { id: "b", name: "Boris", last: "Ljubicic", cuenta: true },
  ];
  check("una ficha vieja se sigue leyendo bien", resolveName("a", players) === "Aldo Amianto");
  check("y una nueva también", resolveName("b", players) === "Boris Ljubicic");
}

console.log("\n=== 4. EL CÓDIGO NO GUARDA EL CORREO EN LA LISTA COMPARTIDA ===");
{
  // Dos sitios escriben la ficha propia a la lista de todos: ambos tienen que
  // sacar el correo antes, porque `me` lo lleva pegado desde la sesión.
  // Los dos pasan la ficha por fichaCompartida, que saca el correo, la
  // contraseña y (en la nube) la fecha de nacimiento. Se prueba de verdad,
  // ejecutándola, no solo mirando el texto.
  const fuente = src.slice(src.indexOf("const fichaCompartida"), src.indexOf("/* Lo que el perfil propio toma de la cuenta"));
  const fc = (CLOUD) => new Function("CLOUD", `${fuente}; return fichaCompartida;`)(CLOUD);
  const yo = { id: "a", name: "Aldo", email: "a@t.com", pass: "x", birth: "1970-01-01", hcp: 9 };
  const nube = fc(true)(yo), local = fc(false)(yo);
  check("en la nube, la ficha compartida no lleva correo, contraseña ni fecha de nacimiento",
    !("email" in nube) && !("pass" in nube) && !("birth" in nube) && nube.name === "Aldo" && nube.hcp === 9, JSON.stringify(nube));
  check("sin nube (modo de prueba) la fecha se queda, el correo no", local.birth === "1970-01-01" && !("email" in local), JSON.stringify(local));
  check("y no toca la ficha original (el perfil la sigue mostrando)", yo.email === "a@t.com" && yo.birth === "1970-01-01");
  const perfil = src.slice(src.indexOf("const saveProfile"), src.indexOf("const changePassword"));
  check("saveProfile pasa la ficha por fichaCompartida antes de compartir", /fichaCompartida\(updated\)/.test(perfil));
  check("y no comparte el objeto con el correo", !/setPlayers\(\(prev\) => \(prev\.some\(\(p\) => p\.id === updated\.id\)\s*\?\s*prev\.map\(\(p\) => \(p\.id === updated\.id \? updated :/.test(perfil));
  const plan = src.slice(src.indexOf("const setPlan"), src.indexOf("const setPlan") + 420);
  check("setPlan también", /fichaCompartida\(u\)/.test(plan));
  // Hasta el final de la función, no un trozo de largo fijo: si la función
  // crece, un corte por longitud se queda mirando el pedazo equivocado.
  const ensure = src.slice(src.indexOf("function ensureCloudPlayer"), src.indexOf("/* ---------------- ESTILOS"));
  check("la ficha nueva nace sin correo", !/email: user\.email/.test(ensure) && /cuenta: true/.test(ensure));
  check("ni fecha de nacimiento", !/birth:/.test(ensure));
  // El perfil propio toma la fecha de la cuenta (que solo ve su dueño).
  const fuente2 = src.slice(src.indexOf("const conDatosDeLaCuenta"), src.indexOf("/* En modo nube: asegura"));
  const cdc = new Function(`${fuente2}; return conDatosDeLaCuenta;`)();
  const m = cdc({ id: "a", name: "Aldo" }, { email: "a@t.com", user_metadata: { birth: "1970-01-01" } });
  check("el perfil propio toma el correo y la fecha de la cuenta", m.email === "a@t.com" && m.birth === "1970-01-01", JSON.stringify(m));
  const m2 = cdc({ id: "a", name: "Aldo", birth: "1971-01-01" }, { email: "a@t.com", user_metadata: {} });
  check("si la cuenta todavía no la tiene, usa la que estaba en la lista", m2.birth === "1971-01-01", JSON.stringify(m2));

  // Lo que el perfil guarda en la cuenta: ninguna fecha se pierde.
  const dpc = new Function(`${fuente2}; return datosParaLaCuenta;`)();
  const nombre = { name: "Aldo", last: "A", last2: "" };
  const d1 = dpc({ ...nombre, birth: "" }, { ...nombre, birth: "" });
  check("perfil con la fecha vacía y sin tocar: no borra la que tenga la cuenta", !("birth" in d1) && d1.name === "Aldo", JSON.stringify(d1));
  const d2 = dpc({ ...nombre, birth: "1970-01-01" }, { ...nombre, birth: "1970-01-01" });
  check("fecha sin cambios: igual se guarda en la cuenta (la que estaba solo en la lista pasa a la cuenta)", d2.birth === "1970-01-01", JSON.stringify(d2));
  const d3 = dpc({ ...nombre, birth: "" }, { ...nombre, birth: "1980-05-05" });
  check("fecha nueva: se guarda", d3.birth === "1980-05-05", JSON.stringify(d3));
  const d4 = dpc({ ...nombre, birth: "1970-01-01" }, { ...nombre, birth: "" });
  check("fecha borrada a propósito: se borra de la cuenta", d4.birth === "", JSON.stringify(d4));
  check("saveProfile guarda en la cuenta con datosParaLaCuenta", /updateUser\(\{ data: datosParaLaCuenta\(me, updated\) \}\)/.test(perfil));
  const planEntero = src.slice(src.indexOf("const setPlan"), src.indexOf("const toggleCommunityPro"));
  check("setPlan deja la fecha en la cuenta antes de sacarla de la lista", /if \(CLOUD && u\.birth\) sb\.auth\.updateUser\(\{ data: \{ birth: u\.birth \} \}\)/.test(planEntero));
}

console.log("\n=== 5. 'TIENE CUENTA' YA NO DEPENDE DEL CORREO ===");
{
  const n = (src.match(/\(p\.cuenta \|\| p\.email\)/g) || []).length;
  check("las tres comprobaciones usan cuenta, con respaldo al correo viejo", n === 3, `${n} de 3`);
}

console.log(fallos === 0 ? "\nRESULTADO: todo correcto" : `\nRESULTADO: ${fallos} fallo(s)`);
process.exit(fallos ? 1 : 0);
