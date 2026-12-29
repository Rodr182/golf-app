# Pruebas

Estas pruebas leen el código **tal como está** en `frontend/src/App.jsx` (extraen
las funciones del archivo, no las copian), así que si alguien cambia una regla
del Machetero y rompe algo, la prueba lo dice.

Antes vivían fuera del repositorio y se perdieron cuando se reinició la máquina
donde corrían. Por eso ahora van acá.

## Cómo correrlas

Las de lógica no necesitan nada más que Node:

```
node pruebas/test-auditoria.mjs
```

Las que abren un navegador (`smoke-*.mjs`) necesitan Playwright y la app
levantada. Playwright no está en las dependencias del proyecto a propósito, para
no hacer más lenta la publicación; se instala solo cuando hace falta:

```
npm i --no-save playwright                              # una vez
cd frontend && npm run build:local && npm run preview   # deja esto corriendo
node pruebas/smoke-auditoria.mjs                        # en otra terminal
```

`smoke-varios-celulares.mjs`, `smoke-crear-eventos.mjs`, `smoke-postulantes.mjs` y
`smoke-recuperar.mjs` no necesitan la app levantada: compilan la suya en una carpeta
temporal, con la dirección de una nube inventada que vive en la prueba. Eso lo hace
`nube-de-mentira.mjs`, que no es una prueba sino lo que comparten las cuatro. Con
`VERSION_APP=<commit>` se corren contra la app de ese commit: así se ve si una prueba
de verdad falla con el error que vino a cuidar.

Las capturas van al directorio actual; con `SHOTS_DIR=/otra/ruta` van a otro lado.

`build:local` compila **sin** las claves de la nube, para que la prueba no toque
los datos de verdad. Nunca hay que vaciar `frontend/src/config.js` para probar:
ese archivo lleva las claves reales y si se sube en blanco, nadie puede entrar.

Cada prueba termina en `RESULTADO: todo correcto` o enumera lo que falló, y
devuelve un código de salida distinto de cero si algo se rompió.

## Qué cubre cada una

| Archivo | Qué revisa |
|---|---|
| `test-auditoria.mjs` | El cuadre de la plata (el Machetero es de suma cero), los netos y los strokes rehechos desde la tarjeta, el hándicap positivo, y los avisos: tarjeta incompleta, golpes poco creíbles, grupos fuera de 3–5, el préstamo (4+3) o el sorteo de quién no contó en Grupos vs. Grupos (4+3+3), saltos de hándicap e invitados. |
| `test-borrado-jugador.mjs` | Que borrar a un jugador llegue a los demás celulares y que el primero que guarde no lo resucite. |
| `test-casilla.mjs` | Lo que queda en una casilla de golpes según lo que se escribió: corregir encima de un número deja el nuevo (un 4 corregido a 5 es 5, no 15), un 10 o un 12 se escriben tecla por tecla, un 0 no es un score, y nunca pasa de 15. |
| `test-grupos.mjs` | Grupos vs. Grupos según cuántos grupos de 3 y de 4 hay: con más de 3 (10 = 4+3+3, 13, 9) cada grupo juega con 3 y en el de 4 sale el sorteado, que igual cobra con su grupo; con empate o más de 4 (7, 14, 11), el préstamo de siempre. La plata cuadra en 0 en todos los casos. El armado de grupos: la tabla de la comunidad de 3 a 21 jugadores (de a 4 y si no se llena de a 3, de 5 solo con 5), las otras dos reglas, las comunidades con la casilla vieja, y los grupos al azar (juegan todos, nadie repetido, en «solo de 4» esperan los últimos, y de verdad salen distintos). Y que el sorteo no se pierda si otro celular guarda la fecha al mismo tiempo. |
| `test-reglas-evento.mjs` | Las reglas propias de un evento: valen las del evento y nada más que reglas (no puede cambiar quién administra la comunidad), un campo en blanco vale lo de la comunidad y no 0, qué se marca como distinto, la misma fecha con token de 20 en vez de 5 paga exactamente 4 veces, con otro porcentaje o con Medal sigue cuadrando en 0, y al volver a las de la comunidad el resultado es el de siempre. Que el cambio no se pierda si otro celular sigue anotando a la vez, y que las viejas no revivan. |
| `test-no-llego.mjs` | Sacar a quien no llegó con golpes ya anotados, pasar a alguien a otro grupo con los suyos, poner a otro en su lugar o arrepentirse, mientras otros celulares siguen anotando (también con la versión anterior de la app): nadie reaparece ni queda en dos grupos, no se pierde un golpe y todos terminan viendo lo mismo. Que un grupo repartido no se vuelva a armar solo, y que una fecha reabierta y corregida le llegue a todos (a quien la había visto reabierta le quedaba borrada). Una fecha sin esos cambios se junta igual que siempre. |
| `test-guardado.mjs` | Guardar con varios celulares a la vez, con el código de la app en un mundo de mentira con reloj propio: dos que guardan en el mismo instante no se pisan, lo que se borró desde la versión anterior se repone, lo anotado sin señal se sube solo cuando vuelve, sin permiso se avisa y se deja de insistir, y 120 rondas al azar con señal lenta y cortes terminan completas y sin nadie guardando de más. |
| `test-postulantes.mjs` | Aceptar, rechazar, sacar, bloquear, desbloquear y hacer administrador, con los botones y la fusión de la app: vale lo último que se decidió sobre cada persona, aunque otro celular tenga la lista vieja, haya dos administradores a la vez o un reloj esté corrido; el rechazado puede volver a postular y ninguna postulación se pierde. Miles de casos al azar, con la base descartando lo que manda quien no administra. Sin decisiones de por medio, las comunidades se juntan igual que siempre. |
| `test-compartir-grupos.mjs` | El mensaje de «Compartir los grupos», comparado entero: el día de la semana en cualquier zona horaria, los invitados, dos que se llaman igual, un grupo sin quién anote o sin nadie, una vuelta dos veces, las reglas propias, un solo grupo, una ronda libre, y que no lleve el correo ni el hándicap de nadie. |
| `test-buscador.mjs` | Buscar a un jugador por su nombre: sin tildes ni eñes, con partes del nombre y del apellido en cualquier orden, por el segundo apellido, primero los que se llaman así; que se distingan dos con el mismo nombre, que el correo no sirva para buscar, con quiénes juega seguido cada uno, y que con 5000 cuentas no se trabe. |
| `test-correos.mjs` | Que el correo de nadie viaje en la lista de jugadores que se comparte con todos. |
| `test-historico.mjs` | Que la plata de antes de la app se lea de la fila privada de la comunidad y que, al guardar las comunidades, nunca vuelva a los datos que lee cualquiera. |
| `test-homonimos.mjs` | Que dos personas con el mismo nombre y apellido se distingan (por segundo apellido, y si no hay, por el id). |
| `test-mi-plata.mjs` | La plata del perfil por comunidad y temporada: sin mezclar años ni comunidades, con lo jugado antes de la app, el puesto en el money list, y exactamente el mismo número que el money list de la comunidad. |
| `test-por-vuelta.mjs` | Las fechas con una vuelta cerrada (del 1 al 9 o del 10 al 18, dos veces): la tarjeta de la fecha con el índice de la tarjeta en la 1ª pasada y el de al lado en la 2ª, cada uno recibe **exactamente** sus strokes (de 0 a 36, en Los Inkas y en Asia), la 1ª pasada es siempre el Front y la 2ª el Back (quien gana la primera pasada gana el Front, también del 10 al 18), la Regla 8 en sus dos pasadas, y que estadísticas, hoyo por hoyo, cara a cara y auditoría pongan cada golpe en su hoyo real. Las fechas normales no cambian. |
| `test-separacion.mjs` | Que repartir las fechas y los eventos en una fila por comunidad no pierda ni duplique nada, que dos celulares escriban el mismo texto, y que leer solo las filas permitidas no filtre las otras comunidades. |
| `smoke-auditoria.mjs` | El recorrido completo en el navegador: se juega una fecha de dos grupos, se consolida, el administrador ve la auditoría con las tarjetas, y un miembro que no es administrador **no** la ve. |
| `smoke-celular.mjs` | Los resultados en un celular de 360 y de 390 px, sin girarlo: se juega una fecha de dos grupos con nombres largos y se revisan los resultados de la fecha, la Money List, el Ranking, el Cara a cara, el Pozo, la pestaña Resultados y el perfil. Falla si la página se corre de lado, si un texto se sale de su columna o queda cortado, si dos números quedan pegados ("PeorAcumulado") o si una tabla chica hay que deslizarla (las tarjetas y gráficos de 18 hoyos sí se deslizan). Con el diseño anterior fallaba en 10 pantallas. |
| `smoke-consolidar.mjs` | Que la app diga qué falta para poder consolidar, que pida el jugador prestado del grupo de 3 (7 = 4+3), y que consolide cuando ya no falta nada. |
| `smoke-reglas-evento.mjs` | Un evento con reglas distintas a las de su comunidad, en un celular: se ponen al crearlo (la casilla viene apagada y arranca con las de la comunidad), las ven los demás miembros y la convocatoria por WhatsApp, se anota con sus strokes y se paga con su token, y ni la comunidad ni los otros eventos cambian. También: volver a las de la comunidad en una fecha reabierta, ponerlas con la fecha en juego, qué pasa si la comunidad cambia las suyas, y que «Personalizar reglas» de una ronda rápida se cumpla (antes se guardaba y no se usaba). |
| `smoke-ronda-libre.mjs` | Armar una ronda libre con más de 90 cuentas, en un celular: el buscador en vez de todos los nombres, los de siempre a la mano, agregar escribiendo y con «Intro», invitados desde la misma casilla, nadie en dos equipos, quitar jugadores y equipos de más, la Regla 8 de la ronda (antes no aplicaba nunca), y cambiar a quien no llegó por cualquiera con cuenta o por un invitado (antes la lista salía vacía). |
| `smoke-compartir-grupos.mjs` | «Compartir los grupos» en un celular (sin abrir WhatsApp: se mira lo que se iba a mandar): al confirmar, el botón queda a la vista sin mover la pantalla, también la segunda vez y en un celular chico; lo manda cualquiera que vea la fecha; y si cambia un jugador, la salida o quién anota, sale corregido. Una fecha con golpes, un solo grupo, rondas rápidas y libres, una vuelta dos veces y una fecha cerrada. |
| `smoke-no-llego.mjs` | En el navegador, con golpes ya anotados: sacar a quien no llegó desde «Falta esto» y desde «Cambiar jugador», volver a ponerlo, y consolidar: cada uno cobra y paga exactamente lo mismo que si nunca hubiera estado. Un grupo que se queda con 2 (en 360 px): traer a uno de otro o repartirlos. El ausente era el anotador, lo saca un anotador que no organiza, alguien se retira a mitad de la ronda, entra otro en su lugar, y lo mismo en una ronda rápida y en una libre con invitados. |
| `smoke-varios-celulares.mjs` | Cuatro celulares con la app abierta contra una nube de mentira: tres anotan sin parar mientras quien organiza saca a uno y pasa a otro de grupo. Nadie reaparece ni un instante, no se pierde un golpe de los que se tocaron en pantalla, todos ven lo mismo (también uno recién abierto) y al calmarse nadie sigue guardando. Después se consolida, se reabre para sacar a otro y se vuelve a consolidar: a todos les queda el resultado corregido. Con `VERSION_ANTERIOR=<commit>`, uno de los anotadores usa esa versión. |
| `smoke-postulantes.mjs` | Varios celulares contra una nube de mentira que, como la de verdad, solo le acepta estos cambios a un administrador: rechazar y desbloquear se quedan como se dejaron en todos los celulares y en la nube (antes se deshacían solos a los pocos segundos), el rechazado puede volver a postular, aceptar o sacar desde un celular atrasado no revive a nadie, y dos que postulan mientras se guardan reglas quedan los dos. Si otro guarda encima su lista vieja, o si no había señal, el celular del administrador lo repone solo; y al final nadie sigue guardando. |
| `smoke-recuperar.mjs` | Recuperar la contraseña con el enlace del correo, con un servidor de cuentas de mentira (no sale ningún correo): con la app cerrada, ya abierta, guardando algo, sin haber entrado, o en otra ventana. Un enlace usado o vencido dice por qué y deja pedir otro. Escribir la misma contraseña de antes no es un error. Si el correo no salió, lo dice en vez de darlo por enviado. Y una versión nueva de la app no se lleva la pantalla mientras se elige la contraseña. |
| `smoke-crear-eventos.mjs` | Que cualquier miembro pueda crear eventos (aunque la comunidad tuviera guardado el «no» de cuando venía cerrado) y que el administrador lo pueda dejar solo a los administradores. Que no haya dos iguales, el mismo día en la misma cancha: con el que existe abierto o cerrado, sin contar rondas rápidas, eliminados ni otras comunidades; en otra cancha avisa y pregunta. Con dos celulares: uno lo acaba de crear y el otro todavía no lo ve, los dos tocan a la vez (quedan dos y se avisa), con la nube lenta y sin señal. Y que a las 8 de la noche en Lima el evento nazca con la fecha de hoy. |
| `smoke-organizador.mjs` | Un miembro que no es administrador organiza una fecha de principio a fin. Si la comunidad lo deja solo a sus administradores no puede crearla; si no, la crea, inscribe, cierra la inscripción **armando los grupos al azar** (10 → 4+3+3, todos con anotador y hándicap), designa anotadores y consolida. Al consolidar sortea quién no cuenta en Grupos vs. Grupos: queda guardado, no se puede volver a sortear y los resultados dicen «sin X (sorteo)». Otro miembro solo se inscribe y mira. Reabrir y la auditoría siguen siendo del administrador. Y esa misma fecha no se puede crear otra vez. |
| `smoke-anotar-desde-comunidad.mjs` | Que el anotador designado pueda escribir, y que un administrador que no anota **no** escriba por encima de él. |
| `smoke-historico.mjs` | En el navegador: la plata de antes de la app en su fila privada se ve en el money list y en el perfil; guardar un cambio de la comunidad no la devuelve a los datos compartidos; y si todavía venía dentro de la comunidad, se sigue viendo y sale de ahí al primer guardado. |
| `smoke-homonimos.mjs` | Que al inscribir y al armar grupos se pueda elegir al Jaime correcto. |
| `smoke-gaps.mjs` | Las sugerencias de modalidades y canchas: quién puede proponer, quién puede cerrarlas. |
| `smoke-anuncios.mjs` | Que mientras Pro no se cobre, los anuncios los vea todo el mundo: aunque un jugador o una comunidad activen el Pro de demostración. |
| `smoke-auspiciador.mjs` | El espacio publicitario en celular y computador. Sin imagen: sigue el cartel de muestra, sin enlace. Con imagen: carga, se ve entera en 4:1, lleva al sitio del auspiciador en otra pestaña y en un computador no pasa de 728 px. |
| `smoke-por-vuelta.mjs` | Una fecha completa del 1 al 9 dos veces en el navegador: al crearla se explica cómo van los strokes, todos salen por el 1, al anotar se ven los hoyos reales con su pasada (en el celular, cada pasada en su fila), un jugador recibe sus strokes donde corresponde y ni uno más, la plata cuadra en 0, y la auditoría y el perfil la muestran bien. También una fecha completa del 10 al 18: todas las pantallas dicen que se sale por el 10, y en los resultados y la auditoría la 1ª pasada va primero y es el Front. |
| `smoke-casilla.mjs` | Anotar en un celular, con el dedo: tocar una casilla que ya tiene un número y escribir otro deja el nuevo (con el cursor donde sea), en "Hoyo por hoyo" y en "Tarjeta completa"; la tarjeta completa ya no acepta números imposibles (antes guardaba hasta 1452); y ningún campo tiene letra menor a 16 px, que es lo que hace que el iPhone se acerque al tocarlo. |
| `smoke-videos.mjs` | «Cómo se usa», los videos tutoriales dentro de la app. Se llega desde la pantalla de entrar (sin cuenta), desde el inicio y con el enlace `app#videos` (también con la app ya abierta y con la sesión iniciada). La lista muestra los 5 en orden y no descarga ninguno. Cada video se abre en un reproductor que cabe entero en el celular, con controles, dentro de la página en el iPhone, «Anterior» y «Siguiente», y se cierra con «✕ Cerrar» o Escape. Quien llega por el enlace, vuelve y crea su cuenta aterriza en el inicio. «Compartir por WhatsApp» e «📲 Invitar» mandan el enlace a los videos. Los archivos están publicados con su portada, empiezan a verse mientras bajan, miden 720 de ancho (y no más de 1920 de alto, para que cualquier celular los reproduzca) y duran lo que dice la lista. |
| `smoke-instalar.mjs` | Instalar GolfBuddy como app: el archivo de instalación y sus íconos (192, 512, los de Android y el del iPhone) cargan con su tamaño, Chrome la acepta como instalable sin ningún error, y la tarjeta del inicio: con botón **Instalar** donde el navegador lo permite, con los pasos en el iPhone (Compartir → Agregar a inicio) y en Android, que no salga si la app ya se abrió desde el ícono, y que «Ahora no» la esconda un mes. Con la app instalada en un iPhone, la hora y la batería no tapan la barra de arriba (ni al bajar), el menú de abajo deja libre la raya de inicio, y la pantalla de entrar llena todo el alto. También que todo el botón «Mis comunidades» responda al toque (un círculo de adorno se quedaba con la mitad). |
| `smoke-perfil.mjs` | El perfil en un celular: "Mi plata" por comunidad y temporada (entra en la principal y el año actual, cambia bien, sin puesto en las rondas libres, colores según el signo), "Mi juego" con todo junto y su propio año, y el mismo número que el money list de la comunidad. |
| `smoke-separacion.mjs` | En el navegador: que lo que hoy está en una sola fila se reparta solo por comunidad, que sin la fila única la app siga completa, y que si falta la fila de una comunidad **solo** falte esa. |
