// Arma los íconos de la app a partir de logo.svg y los deja en frontend/public.
// Se corre una vez, cuando cambia el logo:  node scripts/icono/generar.mjs
// (necesita Playwright, como las pruebas de navegador: ver pruebas/LEEME.md).
//
// - icono.svg: el de la pestaña del navegador, con las esquinas redondeadas.
// - icono-192/512.png: los "normales" (computador, ventana de instalar), redondeados.
// - icono-maskable-192/512.png: los de Android, a sangre y con el dibujo un poco
//   más chico, porque Android lo recorta en círculo, gota o cuadrado según el
//   teléfono y el dibujo tiene que quedar entero dentro de la zona segura.
// - apple-touch-icon.png (180): el del iPhone, a sangre; el iPhone redondea solo.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../frontend/package.json", import.meta.url));
const { chromium } = require("playwright");

const base = readFileSync(new URL("./logo.svg", import.meta.url), "utf8");
const publico = new URL("../../frontend/public/", import.meta.url);
const redondeado = base.replace('<rect width="512" height="512" fill="#0f3d2e"/>', '<rect width="512" height="512" rx="112" fill="#0f3d2e"/>');
const maskable = base.replace('<g id="dibujo">', '<g id="dibujo" transform="translate(256 256) scale(0.86) translate(-256 -256)">');

writeFileSync(new URL("icono.svg", publico), redondeado);
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const page = await browser.newPage();
const png = async (svg, lado, archivo) => {
  await page.setViewportSize({ width: lado, height: lado });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${lado}" height="${lado}" `)}</body></html>`);
  await page.screenshot({ path: new URL(archivo, publico).pathname, omitBackground: true, clip: { x: 0, y: 0, width: lado, height: lado } });
  console.log("listo", archivo, `${lado}×${lado}`);
};
await png(redondeado, 192, "icono-192.png");
await png(redondeado, 512, "icono-512.png");
await png(maskable, 192, "icono-maskable-192.png");
await png(maskable, 512, "icono-maskable-512.png");
await png(base, 180, "apple-touch-icon.png");
await browser.close();
