// La casilla de golpes: qué score queda según lo que se escribió.
// El caso que importa: la casilla tiene un 4 y se toca el 5 para corregir.
// Antes el texto quedaba "45" y la app lo convertía en 15.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../frontend/src/App.jsx", import.meta.url), "utf8");
const codigo = src.slice(src.indexOf("function leerGolpes"), src.indexOf("const marcarAlTocar"));
const leerGolpes = new Function(`${codigo}; return leerGolpes;`)();

let fallos = 0;
const check = (n, ok, d = "") => { if (!ok) fallos++; console.log(`${ok ? "✓" : "✗ FALLA"}  ${n}${d ? " — " + d : ""}`); };
const caso = (nombre, texto, anterior, esperado) => {
  const r = leerGolpes(texto, anterior);
  check(nombre, r === esperado, `«${texto}» sobre ${JSON.stringify(anterior)} → ${JSON.stringify(r)}`);
};

console.log("=== ESCRIBIR EN UNA CASILLA VACÍA ===");
caso("un 4", "4", "", 4);
caso("un 10, tecla por tecla: primero el 1", "1", "", 1);
caso("y después el 0", "10", 1, 10);
caso("un 15", "15", 1, 15);
caso("un 0 no es un score: se ignora", "0", "", null);
caso("letras o signos no cuentan", "a5-", "", 5);

console.log("\n=== CORREGIR ENCIMA DE UN NÚMERO ===");
caso("tenía 4 y se escribe 5 al final: queda 5, no 15", "45", 4, 5);
caso("tenía 4 y se escribe 5 adelante: queda 5", "54", 4, 5);
caso("tenía 7 y se escribe 6: queda 6", "76", 7, 6);
caso("tenía 10 y se escribe 5: queda 5", "105", 10, 5);
caso("tenía 12 y se escribe 3 adelante: queda 3", "312", 12, 3);
caso("tenía 4 y se escribe 0: se ignora (no hay score 0)", "40", 4, null);
caso("tenía 1 y se escribe 2: 12 es un score posible", "12", 1, 12);

console.log("\n=== MARCADO ENTERO Y REEMPLAZADO (lo normal al tocar) ===");
caso("tenía 4, se reemplaza por 5", "5", 4, 5);
caso("se borra: queda vacía", "", 4, "");

console.log("\n=== NUNCA PASA DE 15 ===");
caso("tres cifras pegadas sin número anterior", "999", "", 9);
caso("un 16 escrito de una", "16", "", 6);

console.log(fallos === 0 ? "\nRESULTADO: todo correcto" : `\nRESULTADO: ${fallos} fallo(s)`);
process.exit(fallos ? 1 : 0);
