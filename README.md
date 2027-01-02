# GolfBuddy — Modo Machetero

Web app responsive para calcular los resultados del modo de juego **Machetero**:
concursos por equipo y por evento, apuestas Front / Back / Match / Bye con
Carry Over, Regla 8, Medal, money list y estadísticas por jugador.

## Cómo correr la app

Necesitas [Node.js](https://nodejs.org) instalado (versión 18 o superior).

```bash
cd frontend
npm install     # solo la primera vez
npm run dev     # abre la app en http://localhost:5173
```

Para generar la versión lista para publicar:

```bash
cd frontend
npm run build   # deja el sitio final en frontend/dist/
```

La carpeta `frontend/dist/` se puede subir tal cual a cualquier hosting
estático (Vercel, Netlify, GitHub Pages, etc.).

## Primer uso

La app arranca **sin datos de ejemplo**: cada persona crea su cuenta, arma su
comunidad y desde ahí convoca eventos. Lo único precargado es el catálogo
oficial de canchas (Golf Los Inkas y Asia Golf), que mantiene el
administrador de la app.

Para empezar: crea tu cuenta → **Comunidades → + Nueva comunidad** → define
las reglas → comparte el enlace de la app con tu grupo para que postulen.
También puedes jugar sin comunidad desde **Iniciar Ronda → Ronda libre**.

## Cómo se usa (videos)

Para quien recién llega hay cinco **videos tutoriales** cortos dentro de la
app, en formato de celular y con subtítulos (no tienen sonido): crear la
cuenta, inscribirse, anotar scores, ver resultados y organizar una fecha.

- Se abren desde el inicio (**▶ Cómo se usa**) y también desde la pantalla de
  entrar (**¿Primera vez? Mira cómo se usa GolfBuddy**), sin tener cuenta.
- El enlace de la app terminado en **`#videos`** abre esa sección directo. Va
  en el mensaje de **📲 Invitar** de cada comunidad, y la misma sección tiene
  un botón para mandarlo por WhatsApp.
- Cada video se baja recién cuando alguien lo abre: la lista no gasta datos.

Se graban con la app de verdad y una comunidad inventada. Viven en
`frontend/public/videos/` y se publican con la app. Cuando la app cambie y
queden viejos, `scripts/videos/LEEME.md` explica cómo volver a grabarlos.

## Instalar la app en el celular

GolfBuddy se puede instalar como una app más, con su ícono en la pantalla del
celular, sin pasar por la tienda de apps. Se abre a pantalla completa, sin la
barra del navegador, y se actualiza sola igual que la página.

- **Android (Chrome):** en el inicio de la app sale la tarjeta *Instala
  GolfBuddy en tu celular* con el botón **Instalar**. Si no sale el botón:
  menú **⋮** → **Instalar app** (o *Agregar a la pantalla principal*).
- **iPhone (Safari):** botón **Compartir** (el cuadrado con la flecha hacia
  arriba; si no se ve, primero **⋯**) → **Agregar a inicio** → **Agregar**.
  La app instalada del iPhone guarda su sesión aparte de Safari: la primera
  vez que se abre desde el ícono pide el correo y la contraseña.

La tarjeta no sale si la app ya se abrió desde el ícono, y quien toca **Ahora
no** no la vuelve a ver en un mes.

El logo (una G con su bandera) está en `scripts/icono/logo.svg`. Si se cambia,
`node scripts/icono/generar.mjs` vuelve a armar todos los íconos en
`frontend/public/` (el de Android va con el dibujo un poco más chico, porque
cada teléfono lo recorta a su manera: círculo, gota o cuadrado).

## Si alguien no puede entrar

Lo más común es que **todavía no tenga cuenta**. Antes la app solo decía «Email
o contraseña incorrectos», y al pedir recuperar la contraseña, que le había
llegado un correo «si tiene una cuenta»: la persona se quedaba esperándolo. Ahora
las dos pantallas le preguntan si todavía no tiene cuenta y la llevan a crearla
con el email ya puesto. Y si al crearla resulta que ya tenía una, la llevan a entrar.

El aviso es el mismo para todos, tenga cuenta o no: si la app dijera qué emails
tienen una, cualquiera podría averiguar quién la usa. Eso solo se sabe al querer
crear una cuenta con ese email.

Cuando lo que falla es otra cosa (no hay señal, hubo muchos intentos seguidos, una
casilla quedó en blanco) dice eso, y no que la contraseña está mal.

Para saber si un email tiene cuenta está la acción `Revisar una cuenta` (pestaña
Actions): no cambia nada, y el email no queda a la vista en el registro.

## Si olvidaste tu contraseña

En la pantalla de inicio de sesión: **¿Olvidaste tu contraseña?** → escribes
tu email → llega un correo con un enlace → al abrirlo, la app pide la
contraseña nueva. El enlace vence a la hora, sirve una sola vez, y si se pide
otro vale solo el último.

Da lo mismo que la app esté cerrada o ya abierta (en Android, el enlace va a
parar a la instalada). En el iPhone se abre en Safari, que guarda su sesión
aparte: después se entra a la app instalada con la contraseña nueva. Si el
enlace ya no sirve, la app dice por qué y ahí mismo se pide otro; y si el correo
no se pudo mandar, también lo dice, en vez de dejar a la persona esperándolo.

El correo lo envía el servicio integrado de Supabase, que **limita los envíos
por hora** y a veces cae en spam. Una única vez hay que ejecutar la acción
`Configurar recuperacion de contrasena` (pestaña Actions) para que el enlace
del correo vuelva a la dirección pública de la app en vez de a `localhost`.

## Probar sin tocar la base de datos real

```bash
cd frontend && npm run build:local && npm run preview
```

`build:local` compila en modo local (datos solo en el navegador). **Nunca hay
que vaciar `src/config.js` para probar**: si ese archivo vacío llega al
repositorio, el despliegue publica una app sin base de datos y nadie puede
iniciar sesión. El flujo de publicación verifica esto y se detiene antes de
publicar si detecta que faltan las credenciales.

## Rondas fuera de un evento

Desde **Iniciar Ronda** se puede armar una ronda suelta, con o sin comunidad
(«ronda libre»). Al pulsar **Empezar ronda** la ronda **queda guardada**: se
puede salir de la app y volver, se sincroniza entre celulares, y los
participantes que tienen cuenta la ven en su propio *Iniciar Ronda*.

Cada equipo lleva un **anotador designado** (solo puede serlo quien tiene
cuenta; si todos son invitados, anota quien creó la ronda). Los demás del
equipo ven la tarjeta en vivo en modo lectura. Terminada una tarjeta se salta
a la siguiente con **Siguiente tarjeta**, y cuando todas están completas se
calculan los resultados. Jugando solo o en pareja no hay apuestas: se guarda
como *ronda simple* (tarjeta y estadísticas).

**A quién se puede poner.** En la ronda de una comunidad, a sus miembros, con un
toque. En una ronda libre, a cualquiera que tenga cuenta: como ya son muchas para
mostrarlas juntas, se **buscan por el nombre** —o el apellido, o una parte, con
tildes o sin ellas—. Sin escribir nada quedan a la mano uno mismo y las personas
con quienes juega seguido (las de su mismo grupo en sus últimas fechas). Quien no
tiene cuenta se escribe en la misma casilla y entra como **invitado**. Dos que se
llaman igual salen con su segundo apellido.

**Con qué reglas.** Las de la comunidad, o las de siempre en una ronda libre
(100% y token de 1). Con **Personalizar reglas** la ronda usa las suyas: ver
«Reglas distintas para un evento».

Si alguien no llegó, **↔ Cambiar jugador** lo saca o pone a otro en su lugar: en
una comunidad, a otro miembro; en una ronda libre se busca igual que al armarla,
y también puede entrar un invitado. Ver «Si alguien no llegó».

## Si se cae la señal en la cancha

Lo que se anota se guarda **primero en el propio celular** y después se sube.
Si la subida falla, la app **lo dice** con una barra arriba («No se pudo
guardar…») y un botón para reintentar; además reintenta sola cinco veces con
esperas crecientes, y si la app sigue abierta cuando vuelve la señal, lo que
faltaba se sube solo. Al volver a entrar sin señal, la app arranca con la copia
del celular en vez de aparecer vacía.

Cada compilación lleva un sello (`version.json`). Si el celular tiene una
versión vieja en caché, la app lo detecta y se actualiza — nunca en medio de
una tarjeta: mientras anotas solo avisa.

## Quién anota

En cada grupo **anota una sola persona**: la designada. Todos los demás —los
otros jugadores del grupo y también los administradores— ven la tarjeta en
vivo, pero en **solo lectura**.

- El anotador tiene que **tener cuenta**: un invitado no entra a la app, así
  que no aparece como opción.
- Se puede **cambiar durante el juego** desde la tarjeta del grupo, con el
  selector **Anota**. Lo pueden hacer quien organiza la fecha, el administrador
  y el propio anotador (para pasarle la posta).
- Quien organiza (o un administrador) que quiera anotar primero se designa a sí
  mismo; aparece como opción en cualquier grupo por si el anotador no llegó.

Los cambios de un grupo —**sortear o elegir las parejas**, **reemplazar un
jugador**, **cambiar el anotador** y **corregir el hoyo de salida**— también
quedan en manos del anotador de ese grupo, de quien organiza la fecha y de los
administradores de la comunidad. Los demás jugadores del grupo solo miran.

## Si alguien no llegó

Se lo puede sacar **con la fecha ya en juego y los golpes anotados**, sin pausar a
nadie y sin perder nada de lo que anotaron los demás. Hay dos caminos:

- en **Falta esto para poder consolidar**, tocar **¿No llegó? Sacarlo** junto a su
  nombre (aparece cuando en su grupo ya hay golpes y él no tiene ninguno);
- en la tarjeta de su grupo, **↔ Cambiar jugador (o no llegó)**: en «Sale», él; en
  «Entra», **Nadie: no llegó**.

La app dice antes de confirmar cómo queda el grupo y quién anota si el ausente era
el anotador. Lo puede hacer quien organiza, un administrador o el anotador de ese
grupo. En la fecha queda a la vista que faltó, con **↩︎ Volver a ponerlo** por si al
final llegó o se sacó al que no era.

**Si el grupo se queda con 2**, no alcanza para el Machetero y la app ofrece las dos
salidas: pasar a los que quedan a otro grupo, o traer a uno de otro. Quien cambia de
grupo **se lleva los golpes que ya tenía anotados** y su hándicap de hoy. Eso lo hace
quien organiza. El grupo que se vacía desaparece; los demás conservan su número.

Como los sorteos dependen de quiénes juegan, el de parejas de ese grupo (y el de
quién no cuenta en Grupos vs. Grupos) se vuelve a hacer. Un grupo con golpes ya no
se puede borrar entero por error: primero hay que mover o sacar a sus jugadores.

Si la fecha **ya estaba consolidada**, el administrador la reabre, saca a quien no
jugó y vuelve a consolidar.

## Corregir el hoyo de salida

Con los grupos ya armados, cada tarjeta de grupo trae el selector **Salida ·
Hoyo 1 / Hoyo 10**. Lo pueden cambiar quien organiza, el administrador y el
anotador de ese grupo, también desde la pantalla de anotación. Los golpes anotados no se
mueven: lo que cambia es qué nueve cuenta como Front y cuál como Back (y con
eso los caminos). Si ya hay scores, avisa antes de aplicarlo.

## Eliminar una ronda empezada

Dentro de una ronda o evento que todavía no se consolidó, **🗑 Eliminar**
(arriba a la derecha) la borra para todos. Solo lo ve **quien la creó** y los
administradores de la comunidad; si ya hay scores anotados, avisa antes. Para
borrar una fecha ya cerrada hay que reabrirla primero.

## Corregir una fecha ya cerrada

En un evento consolidado, el administrador tiene **↩︎ Reabrir para corregir**:
la fecha sale de la Money List, se corrige la tarjeta y se vuelve a
consolidar. Queda registrado cuántas veces se corrigió. Reabrir (y la
auditoría de la fecha) es **solo de los administradores**, aunque la fecha la
haya organizado un miembro.

Los borrados (una cancha, una fecha reabierta) no se eliminan de la base: se
**marcan** como borrados. Así la marca viaja a los demás celulares en vez de
que uno desactualizado resucite lo eliminado.

## Copias de seguridad

La acción `Copia de seguridad` corre sola todos los días (01:00 de Lima) y
también a mano. Guarda todas las colecciones y la lista de cuentas en un lugar
privado de la propia base (el esquema `respaldo`), al que la app no llega: la
API no lo publica, ni con cuenta ni sin ella. Quedan las de los últimos 35 días
y las de los domingos por 6 meses. Si existe el secreto `CLAVE_COPIA`, además
deja una copia **cifrada** como archivo de la corrida, por si algún día se
perdiera el proyecto entero. Las instrucciones para restaurar están al inicio
de `.github/workflows/backup.yml`.

Hasta diciembre de 2026 la copia quedaba como archivo descargable de cada
corrida, y en un repositorio público eso lo puede bajar cualquiera con una
cuenta de GitHub. `Proteger copias viejas` pasa esas copias al lugar privado y,
solo si quedaron idénticas, borra los archivos.

## Revisión de seguridad

La acción `Revisión de seguridad` (solo lectura) revisa la configuración de la
base y de las cuentas, prueba qué puede hacer alguien sin cuenta y una cuenta
cualquiera —cada prueba se deshace sola, no guarda nada— y mira si quedan datos
a la vista en GitHub. Mientras el repositorio sea público, el registro muestra
solo el resumen: el detalle sale cifrado para quien da su llave pública al
lanzarla.

### Proteger la base

Las listas que comparten todos (comunidades, jugadores, canchas y el número de
época) las lee cualquier cuenta, y cada celular las guarda enteras. La regla de
`supabase/reglas/proteger_listas.sql` mira **qué cambió** antes de guardar y
deja pasar solo lo que le toca a cada uno:

- **Comunidades**: sus administradores cambian lo que quieran; cualquiera puede
  postular (o retirar su postulación), salir y dejar sugerencias a su nombre;
  una comunidad nueva queda a nombre de quien la crea. Nadie borra nada
  sacándolo de la lista.
- **Jugadores**: cada uno cambia solo su ficha. La fecha de nacimiento, el
  correo y la contraseña no viajan en la lista (el perfil toma la fecha de la
  cuenta de cada uno). Al ponerla, la fecha que estaba solo en la lista pasa
  antes a la cuenta de su dueño; si alguna cuenta fuera a quedarse sin la suya,
  no se pone nada.
- **Canchas**: solo el administrador de la app. **Época**: solo el servidor.

Lo que no corresponde no da error: se descarta en silencio y se guarda el resto,
así el guardado nunca falla para quien hace lo normal. La acción
`Proteger la base` tiene cuatro modos: **probar** (pone la regla, la prueba sobre
los datos de verdad haciendo de cuenta que es cada persona, y deshace todo),
**APLICAR** (la pone, sube a 8 el largo mínimo de las contraseñas nuevas y vuelve
a probar; si algo falla, se deshace sola), **comprobar** y **REVERTIR**. Las
pruebas están en `supabase/pruebas/proteger_listas.sql`. La regla no está en
`supabase/migrations/` a propósito: así nada la aplica sola, sin pasar antes
por las pruebas.

**Está puesta desde el 21 de diciembre de 2026.** Si un cambio en la app hace que
alguien edite algo nuevo en una comunidad o en una ficha (por ejemplo, un campo
que puedan tocar los miembros), hay que cambiar la regla y sus pruebas en el
mismo cambio: si no, la base lo descarta en silencio. Después, correr
**comprobar**.

## Cómo se ganó, hoyo a hoyo

En los resultados de una fecha, **Cómo se ganó** trae una tabla por concurso con
los puntos del Front, el Back, el Match y el Bye. Con **Ver hoyo a hoyo** se abre
la tarjeta de ese concurso:

- cada casilla muestra el **score** (los golpes, sin descontar nada);
- va **pintada de verde** la de quien anota: el mejor neto del hoyo, y si empatan,
  todos los que empataron;
- un **punto dorado** es un stroke que ese jugador recibe en ese hoyo (dos, si
  recibe dos). Con la **Regla 8**, en los par 3 marcados el punto sale solo si el
  stroke le sirvió;
- en **Parejas** y **Grupos vs. Grupos** se ve el score que contó: el del mejor
  neto de la pareja o del grupo. Quien salió por sorteo no cuenta, y el prestado sí.

Los strokes son los de **ese concurso**: en los del grupo se cuentan desde el
hándicap más bajo del grupo, y en los del evento, desde el más bajo del evento.
Por eso un mismo jugador puede tener punto en uno y no en el otro. En el celular
el Front va arriba y el Back abajo, y entra todo sin correrlo de lado.

Los scores no se guardan otra vez con la fecha: se sacan de la tarjeta de ese día
con el mismo motor que la calculó, así que sirve también para las fechas ya
jugadas. **El verde sale siempre de los puntos que se guardaron y se pagaron.** Si
una fecha vieja ya no se puede rehacer igual (a la cancha le corrigieron los
índices, por ejemplo), los individuales muestran los golpes sin los puntos dorados,
y las parejas y los grupos quedan solo con quién anotó.

## Compartir resultados por WhatsApp

Toda ronda ya cerrada trae **📲 Compartir por WhatsApp**: al consolidar (en la
misma pantalla, junto a los resultados), en **Resultados** de la comunidad y en
el **historial del perfil**. El mensaje va en texto plano —nombre de la ronda,
fecha, cancha, comunidad, la tabla del día jugador por jugador con su resultado
y el pozo—, con 🎟️ marcando a los invitados.

Antes de jugar también se pueden mandar **los grupos**: ver
[Compartir los grupos](#compartir-los-grupos).

## La planilla manda

Los cálculos de la app replican las fórmulas de `Programa_KFB_2026.xlsx` (hojas
`Reglas`, `Pts General`, `Internos` y `RESULTADOS`). Ante cualquier duda, la
planilla es la referencia.

La prueba `scratchpad/test-excel.mjs` corre por el motor de la app una **fecha
real completa** tomada de la hoja `SCORES` —16 jugadores, 4 grupos— y compara
contra la hoja `RESULTADOS` camino por camino: Grupos vs. Grupos, Individual
general, Parejas, Individual interno, total de caminos y soles. Las 96
comparaciones dan igual.

Puntos donde la planilla es explícita y la app los sigue:

- **Hándicap** (regla 4): `ROUND(hcp × 75%, 0)`; strokes = `MIN(18, reducido −
  base)`, con base = el hándicap reducido más bajo (del grupo en los concursos
  internos, del evento en los generales).
  El **porcentaje no está fijo**: lo define cada comunidad en **⚙️ Reglas**, y
  un evento o una ronda suelta pueden usar el suyo propio (ver «Reglas distintas
  para un evento»).
- **Hándicap positivo**: quien juega bajo par le da strokes a la cancha. Se
  carga **en negativo** (+2 se escribe `-2`) y ahí la reducción se **divide**
  en vez de multiplicar: `-2` al 75% queda en `-3`. Multiplicar acercaría el
  hándicap a cero, o sea le recortaría lo que da mientras al resto le recorta
  lo que recibe; dividiendo, la penalización cae en la misma proporción para
  todos. Es el único punto donde la app se aparta de la planilla, que multiplica
  para todos porque nunca tuvo un hándicap positivo cargado.

  La **base** sigue siendo el hándicap ajustado más bajo del grupo (en los
  concursos internos) o del evento (en los generales), así que un positivo pasa
  a ser la base y le **da strokes al resto**. Al anotar, la pantalla muestra la
  base, quién la marca y cuántos strokes recibe cada uno.
- **Regla 8** (regla 16): en los hoyos marcados —solo par 3— el stroke sirve
  para **llegar al par, no para bajar de ahí**, y no se aplica si el hoyo ya se
  jugó en par o mejor. En los par 3 no marcados el stroke cuenta entero.
- **Mayoría que anula** (reglas 24 y 36): por **grupos** en Grupos vs. Grupos,
  por **jugadores** en los individuales, por **parejas** en Pareja vs. Pareja.
- **Préstamo** (regla 10): el jugador que completa un grupo de 3 se toma de un
  **grupo de cuatro**. Si hay **más grupos de 3 que de 4** no se presta: cada
  grupo juega con 3 scores (ver «Grupos de 3 y de 5»).

## Reglas distintas para un evento

Un evento se juega con las reglas de su comunidad. Para que uno use otras —un
clásico con el token más alto, una fecha al 100%, un torneo con Medal— se marca
**Usar reglas distintas en este evento** al crearlo. El formulario arranca con
las de la comunidad y se cambia lo que haga falta: el porcentaje de hándicap, el
token, los caminos, el Medal, si hay más de un stroke por hoyo y la Regla 8 con
sus hoyos en la cancha de ese día. Un campo en blanco vale lo de la comunidad.

- Valen **solo para ese evento**. Las de la comunidad no cambian, y los demás
  eventos siguen con ellas.
- Las pone quien organiza el evento o un administrador, y mientras no esté
  cerrado las puede **cambiar** o **volver a las de la comunidad**. Con golpes ya
  anotados también: no se borran, pero los strokes y los resultados se calculan
  de nuevo, y la app lo avisa.
- Las ve todo el mundo: en la lista de eventos («⚙️ Reglas propias»), en el
  evento —en dorado, lo que cambia—, al anotar, en los resultados, en la
  auditoría y en los mensajes de WhatsApp.
- La moneda, los miembros y el armado de grupos son siempre los de la comunidad,
  y la plata de esa fecha va a su Money List como la de cualquier otra.
- Si la comunidad cambia sus reglas después, el evento que tiene las suyas **se
  queda con ellas**.

**Personalizar reglas**, al armar una ronda rápida de la comunidad, hace lo mismo
con esa ronda.

Por dentro, las reglas van en el evento (`reglasPropias`, con la hora en que se
pusieron y quién) y pasan a la fecha al consolidar. La hora hace que, si alguien
sigue anotando con las anteriores, al juntarse los dos celulares ganen las más
nuevas.

## Fechas organizadas por los miembros

**Cualquier miembro puede crear un evento** en su comunidad, en **Eventos →
+ Crear evento**. Quien lo crea **lo organiza** —el evento lo dice arriba:
«Organiza Diego Guinea»— y puede hacer lo mismo que un administrador con esa
fecha:

- inscribir a otros miembros y agregar invitados, y retirar inscritos;
- cerrar la inscripción y armar los grupos, **a mano o al azar**;
- designar y cambiar a los anotadores, corregir salidas, reemplazar jugadores, sacar
  a quien no llegó y pasar a alguien a otro grupo (ver «Si alguien no llegó»);
- elegir los hoyos habilitados y consolidar los resultados;
- usar reglas distintas solo en esa fecha (ver «Reglas distintas para un evento»).

**Reabrir** una fecha ya cerrada y la **auditoría** siguen siendo solo de los
administradores, que además pueden manejar o eliminar cualquier evento. Los
demás miembros se inscriben (o se retiran ellos mismos) y miran.

Si una comunidad prefiere que los creen solo sus administradores, uno de ellos
desmarca **⚙️ Reglas → Cualquier miembro puede crear eventos**, y los miembros
dejan de ver **+ Crear evento**.

Al principio era al revés: venía cerrado y había que abrirlo. Por eso la
comunidad guarda dos datos: vale `soloAdminsCrean`, y `miembrosOrganizan` se
sigue escribiendo solo para los celulares con la versión anterior. El «no» que
algunas tenían guardado de antes no cuenta: se escribía al tocar cualquier otra
regla, sin que nadie lo hubiera decidido.

### No puede haber dos eventos iguales

Con todos creando, dos personas podrían armar el mismo evento sin saberlo y los
inscritos quedarían repartidos. Por eso en una comunidad **no puede haber dos el
mismo día en la misma cancha**: al elegir la fecha, la app muestra el que ya
existe, quién lo organiza y cuántos van, y lleva a él.

- Da igual cómo esté el que ya existe: con la inscripción abierta, en juego o
  cerrado. Uno eliminado no cuenta.
- **En otra cancha** sí se puede (a veces unos juegan en Lima y otros en Asia),
  pero avisa y pregunta antes de crearlo.
- Las **rondas rápidas** no cuentan: son de un grupo suelto y puede haber varias
  el mismo día. También sirven para una segunda vuelta en la misma cancha.
- Antes de crear se mira la nube, así que vale aunque otro lo haya creado hace
  unos segundos. Si dos personas lo crean en el mismo instante, o una de ellas
  sin señal, quedan los dos: la lista y el evento avisan que está **repetido**, y
  quien creó el que sobra (o un administrador) lo quita con **🗑 Eliminar**.

Las rondas rápidas de una comunidad funcionan igual: quien la empezó la puede
consolidar.

## Quién entra a una comunidad

Cualquiera con cuenta puede **postular**. En la pestaña **Jugadores**, los
administradores aceptan o rechazan, sacan a un miembro, lo bloquean o lo
desbloquean. A quien se rechaza se le vuelve a ofrecer **Postular**; a quien se
bloquea, no, hasta que lo desbloqueen.

Con varios administradores vale **lo último que se decidió sobre cada persona**, sea
quien sea el que lo decidió y aunque otro celular tuviera la lista de antes.

## Inscripción y armado de grupos

Los inscritos se numeran por **orden de llegada**, y ese orden manda si hay que
dejar a alguien fuera: espera el último. Cada alta y cada baja lleva su hora, así
que dos celulares inscribiendo gente a la vez no se pisan ni "reviven" a quien
fue retirado.

Los grupos válidos son de 3, 4 o 5 — nunca de 1 ni de 2, y confirmar los grupos
exige que todos estén en ese rango. Cada comunidad elige en **⚙️ Reglas →
Armado de grupos** cómo se arman:

- **De 4, y si no se llena, de 3** (por defecto): juegan todos. Se sale de a 4
  y lo que no llena un grupo de 4 va en grupos de 3; de 5 solo si son justo 5.

  | Inscritos | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 |
  |---|---|---|---|---|---|---|---|---|---|---|---|---|
  | Grupos | 3+3 | 4+3 | 4+4 | 3+3+3 | 4+3+3 | 4+4+3 | 4+4+4 | 4+3+3+3 | 4+4+3+3 | 4+4+4+3 | 4×4 | 4+4+3+3+3 |

- **De 4, completando con grupos de 3 o de 5**: juegan todos. Con 13 → 4, 4 y 5;
  con 14 → 4, 4, 3 y 3. (Es lo que hacía la casilla vieja «Priorizar grupos de
  4» desmarcada.)
- **Solo de 4**: si sobran uno o dos, esperan los últimos en inscribirse. Con 13
  → 3 grupos de 4 y 1 en lista de espera; si sobran justo tres, van en un grupo
  de 3.

Al cerrar la inscripción, quien organiza elige:

- **🎲 Cerrar inscripción y armar al azar**: la app baraja a los inscritos y
  arma los grupos con la regla de la comunidad. Cada grupo sale con los
  hándicaps puestos y con un anotador con cuenta (quien organiza, si le tocó en
  ese grupo; si no, el primero con cuenta). Todo se puede cambiar a mano antes
  de confirmar, y **🎲 Armar al azar** vuelve a barajar mientras no haya golpes
  anotados. Queda registrado quién sorteó.
- **Cerrar inscripción y armar grupos a mano**: la app muestra el armado
  sugerido y los grupos se arman tocando los nombres.

Las listas de jugadores de la comunidad —miembros, inscribir al evento,
reemplazar a alguien en un grupo— van en **orden alfabético**.

En **Grupos vs. Grupos** todos los grupos tienen que jugar con la misma
cantidad de scores. Cuántos depende de cuántos grupos de 3 y de 4 hay:

- **Más grupos de 3 que de 4** (10 = 4+3+3, 13 = 4+3+3+3, 9 = 3+3+3): cada grupo
  juega con **3 scores** y no se presta a nadie. En cada grupo de 4 **sale uno,
  por sorteo** (en uno de 5, dos). El sorteo se hace al consolidar, con el botón
  **🎲 Sortear quién no cuenta**, y queda guardado en la fecha: si se cancela y
  se vuelve, sale lo mismo; solo se vuelve a sortear un grupo cuyos jugadores
  cambiaron. Quien sale **sigue jugando todo lo demás** —individual, parejas,
  medal— y cobra o paga Grupos vs. Grupos con su grupo, como cualquiera. En los
  resultados el grupo figura «sin Diego Guinea (sorteo)».
- **Tantos grupos de 4 como de 3, o más de 4** (7 = 4+3, 14 = 4+4+3+3, 11 =
  4+4+3): cada grupo juega con **4 scores** y a cada grupo de 3 se le presta
  uno, como siempre:
  - **Grupo de 3**: se completa con un jugador **de un grupo de cuatro**. Es
    solo un **préstamo de score**: presta su tarjeta para el mejor bola del grupo
    de 3, pero él cobra o paga únicamente con **su propio** grupo. No gana ni
    pierde doble.
  - **Grupo de 5**: juega con cuatro scores: al consolidar se elige a quién se
    le deja fuera (si no, el último); ese jugador sigue jugando todo lo demás.

Dentro del grupo, el **grupo de 5** juega así: la pareja base (los dos primeros
del grupo) contra las tres combinaciones de los otros tres — tres matches
internos de parejas, uno por cada par posible.

La **mayoría que anula los caminos** se cuenta por participantes del concurso:
en Grupos vs. Grupos, **grupos** (regla 24 de la planilla: «más del 50% del no.
de grupos»); en los individuales, **jugadores** (regla 36). Con dos grupos de
distinto tamaño —5 contra 3— ganar uno es 1 de 2 = 50%, así que **no** anula y
los caminos se reparten.

### Compartir los grupos

Al tocar **Confirmar grupos →** la pantalla queda en **📲 Compartir los
grupos**, encima de la lista. Abre WhatsApp con el mensaje ya escrito:

```
⛳ *Los Birdies* — grupos confirmados:
*Sábado Birdies*
📅 Sábado 2 Ene · Golf Los Inkas

*Grupo 1* · salida hoyo 1
• Beto Salas & Carlos Vera
   vs
• Dante Muñoz & Primo de Ana 🎟️
✍️ Anota Beto Salas

*Grupo 2* · salida hoyo 10
…

🎟️ = invitado
Síguelo en vivo en la app: (enlace)
```

(En WhatsApp, lo que va entre asteriscos sale en negrita.) Si el evento tiene
reglas propias o se juega una vuelta dos veces, también lo dice. No lleva
hándicaps: el de hoy se confirma recién al anotar.

- Lo ve **cualquiera que entre a la fecha**, no solo quien la organiza, y desde
  las dos puertas: Comunidad → Eventos e Iniciar Ronda.
- **Las parejas** van si ya están, sorteadas o elegidas, al armar los grupos o
  después: son las mismas que se ven en la pantalla y con las que se sacan los
  resultados. En un grupo de 5 salen la pareja fija y los tres que rotan. Si
  todavía no hay parejas sale la lista de jugadores; si falta solo la de algún
  grupo, ahí dice «🎲 Parejas por definir». Al sortearlas después, se comparte
  otra vez.
- Se arma con los grupos **de ese momento**. Si alguien no llegó, cambia de
  grupo, de salida o de anotador, se comparte otra vez y sale corregido; la app
  no manda nada sola.
- Sigue ahí mientras se juega (más discreto cuando ya hay golpes anotados) y se
  va al consolidar, que es cuando se comparten los resultados.
- En una ronda rápida o libre aparece cuando hay más de un grupo.

## Nombres cuando se repiten

Las listas de un grupo —**elegir o sortear parejas**, «Hándicaps de hoy», el
jugador prestado, el cara a cara— muestran el **nombre de pila**, y le suman el
**apellido solo cuando dos comparten nombre**: el día que juegan dos Rodrigos
salen como «Rodrigo Horna» y «Rodrigo Arana». Si coinciden nombre y apellido se
usa el nombre completo. Los invitados conservan su nombre entero.

## Orden por fecha

Todo lo que es una **lista de rondas** —historial del perfil, Resultados de la
comunidad, tarjetas— va de la **más reciente a la más antigua**. Todo lo que es
una **evolución** —el gráfico de hándicap y las barras de gross y neto ronda por
ronda— va al revés, de la **más antigua a la más reciente**, que es como se lee
un progreso.

El **movimiento del hándicap** es un gráfico de línea: el eje está invertido a
propósito, porque en golf bajar de hándicap es mejorar, así que los valores más
bajos quedan arriba.

## Temporadas

Todo lo acumulado —**Money List, Ranking, Pozo y Resultados**— se mira por
**temporada**, y una temporada es un **año**: las fechas con `date` 2026-… son
la temporada 2026. Dentro de la comunidad hay un selector de temporada encima de
esas cuatro pestañas; por defecto se abre la más reciente.

### Fechas jugadas antes de usar la app

Una comunidad puede haber jugado media temporada antes de instalar la app. Esas
fechas se cargan como **histórico**: entra lo que cada uno ganó o perdió y en
cuántas fechas jugó, y eso suma a la money list, al ranking y al pozo. **No se
inventan rondas**: no hay tarjeta ni scores de esas fechas, por eso en la Money
List las columnas «Mejor» y «Peor» solo miran lo jugado dentro de la app.

En el **perfil del jugador** pasa lo mismo: el balance total, las rondas jugadas
y la money list por comunidad suman esas fechas, con el desglose por temporada y
una nota de cuánto viene de antes.

### Las tarjetas de esas fechas

Si además se cargan las **tarjetas** (hoja `Registro Medal` de la planilla: los
golpes hoyo por hoyo y el hándicap del día), la temporada entra completa en las
**estadísticas**: scoring (birdies, pares, bogeys…), rendimiento hoyo por hoyo,
movimiento del hándicap, gross y neto ronda por ronda, y el **cara a cara** hoyo
a hoyo en todas esas fechas.

Se cargan con la acción `Cargar tarjetas anteriores a la app`, que lee
`scripts/tarjetas-<año>.json` y escribe la colección `gb_histcards_v1` — aparte
de la comunidad a propósito: son ~15 KB que no cambian nunca, así que se leen
**una sola vez al entrar** y no viajan en el sondeo de cada 15 segundos. La misma
acción con `BORRAR` las quita.

Esas fechas entran como rondas **solo tarjeta**: alimentan estadísticas pero
**nunca la plata**. La money list, el ranking, el pozo y el balance del perfil
las excluyen explícitamente, porque el dinero ya vive en `historico` y está
cuadrado contra la planilla. Tampoco aparecen en **Resultados**, porque de ellas
no tenemos los grupos, las parejas ni el desglose de cómo se ganó.

Se carga con la acción `Cargar temporada anterior a la app` (pestaña Actions),
que lee `scripts/historico-<año>.json`. Ese archivo lleva **solo los ids internos
de cada jugador, nunca nombres**, porque el repositorio es público. La misma
acción con `BORRAR` deshace la carga. Escribe únicamente el bloque
`historico.<año>` de la comunidad: las fechas ya guardadas no se tocan.

Los **invitados no entran**: no acumulan money list ni ranking, así que su plata
de esas fechas queda fuera de la carga y la money list de la temporada no suma
cero. Si alguien crea su cuenta después de la carga inicial, la misma acción
suma **un solo jugador** con `jugador_id`, `jugador_soles` y `jugador_fechas`.

Al cargar hay que **excluir las fechas que ya estén dentro de la app**, o se
contarían dos veces. La carga de 2026 trae las 10 fechas del 11/04 al 23/07; la
del 01/08 quedó fuera porque esa ya se jugó y consolidó en la app.

## Ranking y pozo de la comunidad

Dentro de cada comunidad, además de la Money List:

- **Ranking**: combina la money list con la asistencia. Cada componente se
  normaliza entre el mejor y el peor de la tabla (0 a 100) y se pondera; por
  defecto 50% y 50%, editable por los administradores en **⚙️ Reglas**. Solo
  entran los miembros (no los invitados) y solo las fechas de **2 grupos o
  más** — una fecha de un grupo suma a la Money List pero no al ranking.
  En la **tabla** solo aparecen los miembros con **al menos una fecha**: quien
  todavía no juega no figura hasta su primer registro. Su 0 **sí cuenta para
  normalizar**, igual que la hoja `Normalizacion`, que corre el cálculo sobre el
  padrón completo — sacarlos también de la cuenta subía el mínimo de
  participación y movía 6 de las 28 posiciones.
  La tabla se puede ordenar por ranking, por money list o por participación.
- **Pozo** (solo administradores): por fecha, toma lo que ganaron los
  ganadores de ese día y aplica los conceptos configurados —Mesa 35%, Prop 5%
  y Caja 10% por defecto, con nombres y porcentajes editables— más el
  acumulado de la temporada.

- **Cara a cara**: un **match play entre los dos**, con hándicap y nunca por
  plata. Los strokes salen de **esos dos jugadores**: el de hándicap más bajo
  juega scratch y el otro recibe la diferencia de sus hándicaps ajustados al % de
  la comunidad, repartida por stroke index. Hándicap 0 contra 12 al 75% = **9
  strokes**, en los índices 1 a 9. No depende de quién más jugó esa fecha.
  **Cada fecha la gana quien ganó más hoyos**, no quien tuvo mejor neto total.
  Se ven las fechas ganadas, los hoyos ganados acumulados, el promedio de neto y
  de gross y el mejor neto; y cada fecha se abre en la tira de los 18 hoyos con el
  neto del match, el gross, un punto dorado donde recibe stroke y el marcador
  acumulado (AS = empate).

Ambos cálculos replican las hojas `Normalizacion` y `POZO` de la planilla que
el grupo llevaba en Excel.

En el perfil, además de las tarjetas y el hándicap, están el **rendimiento
hoyo por hoyo** (promedio contra el par en cada cancha, para ver qué hoyos
cuestan más) y el **historial del Medal**.

## Borrar todos los datos (volver a cero)

La acción `Borrar datos de la app` (pestaña Actions en GitHub) vacía la tabla
`collections` de Supabase; hay que escribir `BORRAR` para confirmar. No toca
las cuentas de usuario ni la estructura de la base. Alternativa manual: en el
SQL Editor de Supabase, `delete from public.collections;`

## Dos modos de funcionamiento

**Modo local (así viene por defecto):** los datos se guardan en el navegador
de cada usuario. Sirve para probar; nada se comparte entre dispositivos.

**Modo nube (recomendado para usarla con tu grupo):** cuentas reales y datos
compartidos entre todos, usando [Supabase](https://supabase.com) (gratis).

### Cómo activar el modo nube

1. Crea una cuenta en [supabase.com](https://supabase.com) y un proyecto
   nuevo (el plan Free basta).
2. En el panel del proyecto, abre **SQL Editor** y corre los archivos de
   `supabase/migrations/` **en orden**: primero `20260718000000_init.sql`
   (la tabla) y después `20261102000000_permisos_por_comunidad.sql` (los
   permisos). Si te salteas el segundo, cualquiera que inicie sesión puede
   leer los datos de todas las comunidades.
3. En **Authentication → Sign In / Up → Email**, desactiva
   **"Confirm email"** (para que tus amigos entren sin paso de confirmación).
4. En **Project Settings → API** copia la **Project URL** y la clave
   **anon public**, y pégalas en `frontend/src/config.js`.
5. Vuelve a publicar la app (`npm run build` o el deploy automático).

El primer usuario que se registre queda como administrador de la comunidad
Korn Ferry Boys.

## Cómo están guardados los datos

Cada comunidad guarda lo suyo en su propia fila de la tabla `collections`:

| Fila | Qué lleva | Quién la puede leer |
|---|---|---|
| `gb_rounds_v2:<id de comunidad>` | las fechas jugadas de esa comunidad | solo sus miembros |
| `gb_events_v1:<id de comunidad>` | sus eventos | solo sus miembros |
| `gb_histcards_v1:<id de comunidad>` | las tarjetas de las fechas previas a la app | solo sus miembros |
| `gb_historico_v1:<id de comunidad>` | la plata de las fechas previas a la app, temporada por temporada | solo sus miembros |
| `gb_rounds_v2:libre:<id>`, `gb_events_v1:libre:<id>` | **una ronda casual** (no es de ninguna comunidad) | solo quien la jugó |
| `gb_players_v2` | la lista de jugadores (sin correos) | cualquiera con cuenta |
| `gb_comm_v2` | las comunidades, para poder buscarlas y postular (sin plata: la de antes de la app va en `gb_historico_v1`) | cualquiera con cuenta |
| `gb_courses_v2` | el catálogo de canchas | cualquiera con cuenta |

Quién puede leer qué **lo decide el servidor**, no la app: ver
`supabase/migrations/20261102000000_permisos_por_comunidad.sql`. La app sigue
trabajando con una sola lista de fechas en memoria; el reparto pasa solo al
guardar y al leer.

**Varios celulares guardan a la vez** la misma fila (un anotador por grupo). Por eso
nadie sobrescribe: cada uno lee lo último, lo junta con lo suyo y guarda **solo si la
fila sigue como la leyó**; si otro guardó en el medio, vuelve a leer y a juntar. Al
juntar, los golpes se combinan hoyo por hoyo, y en qué grupo juega cada uno se decide
por el último cambio de cada jugador (`lugarAt`, con su hora), no por el celular que
más anotó: así, quien fue sacado no reaparece porque otro siguiera anotando. Y en
cada puesta al día, si a la nube le falta algo que ese celular tiene, lo vuelve a
subir.

Con la gente de una comunidad es igual. Las postulaciones y los bloqueos de todos los
celulares **se suman**, para que ninguna postulación se pierda; pero sobre cada persona
manda la última decisión de un administrador (`decididoAt`, con su hora). Sin esa hora
no había cómo quitar a nadie: al rechazado y al desbloqueado los devolvía, a los pocos
segundos, la lista vieja de otro celular. La hora la guarda la base solo si viene de un
administrador; postular no lleva hora, y por eso el rechazado puede volver a postular.

Las rondas de una comunidad se filtran preguntando quién es miembro. Una ronda
casual no tiene comunidad a la que preguntarle, así que va **sola en su fila** y
la regla mira la ronda misma: la ve quien la creó, quien está inscrito, quien
aparece en los resultados o en algún grupo, y el anotador.

Antes todo vivía en una fila por colección (`gb_rounds_v2` a secas). Esas filas
siguen en la base, congeladas como respaldo: nadie las lee ni las escribe, y
los permisos no las entregan a nadie. El flujo **Separar los datos por
comunidad** es el que hizo el reparto, y se puede volver a lanzar sin riesgo
(no pisa una fila que ya exista). Para comprobar en cualquier momento que los
permisos siguen haciendo lo que deben, el flujo **Permisos por comunidad** en
modo `probar` lo revisa haciendo de cuenta que es cada persona, sin tocar nada;
en modo `REVERTIR` vuelve a dejar todo abierto.

## Publicación automática (GitHub Pages)

Cada vez que se sube un cambio a GitHub, la acción
`.github/workflows/deploy.yml` construye la app y la publica en
`https://<usuario>.github.io/golf-app/`.

Solo hace falta activarlo una vez: en GitHub, **Settings → Pages →
Build and deployment → Source: "GitHub Actions"**.

## Estructura

- `frontend/` — la web app (React + Vite). Toda la lógica está en `frontend/src/App.jsx`.
- `frontend/src/config.js` — credenciales de Supabase (vacías = modo local).
- `frontend/public/videos/` — los videos de «Cómo se usa», con su portada; `scripts/videos/` los vuelve a grabar.
- `supabase/migrations/` — el esquema de la base de datos para el modo nube.
- `backend/` — esqueleto de servidor Express (no se usa; Supabase lo reemplaza).
