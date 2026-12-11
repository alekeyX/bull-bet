# Bull Bets 🤠

Apuestas entre amigos para una noche de **toro mecánico**: 10–20 personas apuestan cuánto aguantará cada jinete (y a preguntas de Sí/No como «¿Pierde el sombrero?»). Cada tipo de apuesta tiene su propio pozo, que se reparte entre quienes aciertan en proporción a lo que apostó cada uno, y el ranking se proyecta en la TV.

> **Modo DEMO únicamente.** Todo funciona con **créditos simulados en Bs** sin valor monetario. La aplicación no recibe, custodia, transfiere ni paga dinero real y no integra pasarelas de pago. La base de datos rechaza cualquier evento que no sea `DEMO` (restricción `CHECK`), así que operar con dinero real exige cambiar el esquema a propósito. Eso queda bloqueado hasta verificar los requisitos legales y de autorización aplicables en Bolivia.

---

## Índice

1. [Qué incluye](#qué-incluye)
2. [Requisitos](#requisitos)
3. [Instalación local](#instalación-local)
4. [Configurar Supabase](#configurar-supabase)
5. [Variables de entorno](#variables-de-entorno)
6. [Ejecutar](#ejecutar)
7. [Pruebas](#pruebas)
8. [Despliegue gratuito (Vercel o Netlify)](#despliegue-gratuito-vercel-o-netlify)
9. [Guía para la noche del evento](#guía-para-la-noche-del-evento)
10. [Reglas del juego](#reglas-del-juego)
11. [Seguridad y modelo de datos](#seguridad-y-modelo-de-datos)
12. [Estructura del código](#estructura-del-código)
13. [Limitaciones conocidas](#limitaciones-conocidas)

---

## Qué incluye

| Pantalla | Para quién | Qué hace |
|---|---|---|
| **Inicio** `/` | Todos | Saldo propio, ronda actual con su pozo en vivo, últimos resultados y top 5. |
| **Registro** `/registro` | Todos | Registro propio: la persona escribe su nombre, recibe sus créditos DEMO y queda dentro en ese celular. Solo funciona mientras el organizador tenga el registro abierto. |
| **Apostar** `/apostar` | Participantes registrados | Quien no está registrado ve primero el formulario de registro. Luego: elegir una categoría de tiempo o el Sí/No de una apuesta especial, ver la cuota en vivo y cuánto cobraría si acierta, elegir el monto (mín. Bs 5) y confirmar. La validación definitiva la hace el servidor. |
| **Resultados** `/resultados` | Todos | Tiempo de cada ronda y, por cada tipo de apuesta, la respuesta ganadora, cuánto pagó y su podio con premios; también tus apuestas. `?tv=1` para la TV. |
| **Ranking** `/ranking` | Todos | Clasificación por saldo, aciertos y premios. `?tv=1` para la TV (dos columnas con más de 10 personas). |
| **Organizador** `/admin` | Organizador | Registro propio (abrir o cerrar, y su QR), participantes con QR, saldo inicial, rondas, abrir y cerrar apuestas, tiempo, vista previa, liquidación, pozos sin ganadores, cancelación con reembolso, movimientos y cuadre del libro. |

- **Tiempo real:** los pozos, cierres y resultados se actualizan solos (Supabase Realtime). Si la conexión se pierde, la app consulta el estado cada 15 s y se resincroniza al volver.
- **Acceso sin cuentas:** cada participante entra escaneando su **QR personal**. El organizador entra con una contraseña.

## Requisitos

- **Node.js 20.19+ o 22.12+** (comprueba con `node -v`).
- Una cuenta gratuita de **Supabase** (https://supabase.com).
- Para publicar la app, una cuenta gratuita de **Vercel** o **Netlify**.

## Instalación local

```bash
cd D:\frontend\dh-app
npm install
copy .env.example .env      # en macOS/Linux: cp .env.example .env
```

Completa `.env` como se explica en [Variables de entorno](#variables-de-entorno). Sin `.env`, la app arranca igual y muestra una pantalla con las instrucciones de configuración.

## Configurar Supabase

### 1. Crear el proyecto

1. En https://supabase.com/dashboard crea un proyecto nuevo (plan Free). Elige la región más cercana, por ejemplo *South America (São Paulo)*.
2. Guarda la contraseña de la base de datos que te pide. Bull Bets no la usa, pero la CLI sí.

### 2. Aplicar las migraciones

Las migraciones están en `supabase/migrations/` y deben aplicarse **en este orden**:

| Orden | Archivo | Contenido |
|---|---|---|
| 1 | `20261211000100_bull_bets_schema.sql` | Tablas, restricciones, índices y disparadores de integridad. |
| 2 | `20261211000200_bull_bets_security.sql` | RLS, permisos y políticas de solo lectura. |
| 3 | `20261211000300_bull_bets_functions.sql` | Funciones RPC (apostar, liquidar, panel…) y señales de tiempo real. |

**Opción A: SQL Editor (sin instalar nada).** En el panel de Supabase abre **SQL Editor → New query**. Pega el contenido completo del archivo 1 y pulsa **Run**. Repite con el 2 y el 3.

**Opción B: Supabase CLI.**

```bash
npx supabase login
npx supabase init            # solo la primera vez; crea supabase/config.toml
npx supabase link --project-ref TU_PROJECT_REF   # el ref aparece en la URL del panel
npx supabase db push
```

### 3. Crear el evento y la contraseña del organizador

1. Abre `supabase/scripts/bootstrap-event.sql`.
2. **Cambia el nombre del evento y la contraseña.** La contraseña debe tener al menos 10 caracteres.
3. Ejecuta el script en el **SQL Editor**:

```sql
select private.bootstrap_event(
  p_name               => 'Noche de Toro Mecánico',
  p_admin_password     => 'una-clave-larga-y-secreta',
  p_initial_balance_bs => 100,   -- créditos DEMO por participante
  p_minimum_bet_bs     => 5
);
```

La contraseña se guarda cifrada con bcrypt. Para cambiarla más adelante: `select private.set_admin_password('otra-clave-larga');`. Esto cierra todas las sesiones del panel.

### 4. Comprobar Realtime

Bull Bets usa **Broadcast** en un canal público llamado `bull-bets`, que la propia base de datos emite con `realtime.send`. No hay que activar la replicación de tablas. Solo verifica en **Realtime → Settings** que el acceso público a canales siga permitido (*Allow public access*, activado por defecto). Si lo desactivas, la app sigue funcionando, pero cada pantalla se actualiza solo cada 15 s.

### 5. Copiar las claves públicas

En **Project Settings → API Keys** (o **Data API**) copia:

- **Project URL** → `SUPABASE_URL`
- **anon key** (formato antiguo) o **publishable key** (`sb_publishable_…`) → `SUPABASE_ANON_KEY`

> ⛔ **Nunca** uses la clave `service_role` ni una `sb_secret_…`. El script `npm run env` aborta si detecta una. La app no la necesita, porque todo pasa por funciones RPC que validan en el servidor.

## Variables de entorno

| Variable | Obligatoria | Descripción |
|---|---|---|
| `SUPABASE_URL` | Sí | URL del proyecto, por ejemplo `https://abcd1234.supabase.co`. |
| `SUPABASE_ANON_KEY` | Sí | Clave anon o publishable. Es **pública** por diseño. También se acepta el nombre `SUPABASE_PUBLISHABLE_KEY`. |
| `PUBLIC_APP_URL` | No | URL pública de la app. Se usa en los enlaces y QR personales. Si falta, se usa la dirección desde la que el organizador abre el panel. |

`npm start`, `npm run build` y `npm test` ejecutan primero `scripts/generate-env.mjs`. Ese script lee `.env` (o las variables del sistema o del hosting) y genera `src/environments/environment.ts`, que está fuera de git.

## Ejecutar

```bash
npm start            # http://localhost:4200
npm run start:lan    # accesible desde los celulares de la misma Wi-Fi
```

Con `start:lan`, abre el panel en tu PC con `http://IP-DE-TU-PC:4200` (por ejemplo `http://192.168.1.20:4200`). Así los QR personales apuntan a esa dirección. Si Windows lo pregunta, permite el acceso de Node en el firewall para redes privadas.

## Pruebas

```bash
npm test          # pruebas unitarias del frontend (Vitest): dinero, validaciones, señales, estado
npm run test:db   # pruebas de integración del backend: migraciones reales sobre PostgreSQL (PGlite)
npm run verify    # todo lo anterior + build de producción
```

`test:db` levanta un PostgreSQL en memoria que simula los roles de Supabase (`anon`, permisos y RLS) y recorre los flujos completos:

- reparto proporcional por tipo de apuesta, centavos del redondeo por hora y número de secuencia, y especiales de Sí/No con pozo propio;
- pozos sin ganadores (reembolso o adjudicación), cancelación con reembolso e idempotencia de apuestas;
- límites de inicio de sesión, inmutabilidad del libro, cuadre global y scripts de `supabase/scripts/`.

## Despliegue gratuito (Vercel o Netlify)

El proyecto ya incluye `vercel.json` y `netlify.toml`: comando `npm run build`, carpeta `dist/bull-bets/browser`, redirección SPA y cabeceras de seguridad.

1. Sube el proyecto a un repositorio de GitHub, GitLab o Bitbucket. Hoy la carpeta no es un repositorio git: `git init`, primer commit y push.
2. **Vercel:** *Add New → Project* e importa el repositorio. **Netlify:** *Add new site → Import an existing project*.
3. En **Environment Variables** agrega `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `PUBLIC_APP_URL`. Para la última usa el dominio final, por ejemplo `https://bull-bets.vercel.app`.
4. Despliega. Si cambias una variable, vuelve a desplegar: los valores quedan dentro del build.

> Proyecto Supabase Free: se pausa tras ~7 días sin actividad. **Ábrelo el día anterior** al evento y haz una prueba.

## Guía para la noche del evento

### Antes (la víspera)

1. **Ensayo:** registra 2–3 participantes de prueba, juega una ronda completa y una cancelada.
2. **Borrar el ensayo:** ejecuta `supabase/scripts/reset-event.sql` (⚠️ borra **todo**) y vuelve a ejecutar `bootstrap-event.sql`.
3. Abre la app publicada, toca **Organizador** al pie del Inicio y entra con tu contraseña.
4. En **Evento** revisa el saldo inicial y la apuesta mínima. El saldo inicial solo puede cambiarse mientras no haya apuestas.

### Al llegar la gente

1. **Registro propio (lo más rápido):** en **Participantes → Registro propio** toca **Mostrar QR** y muéstralo en la TV, o comparte el enlace por WhatsApp. Cada persona lo escanea, escribe su nombre y queda dentro con su saldo, sin cuentas ni contraseñas. Recién entonces puede apostar.
   - Los nombres no se repiten (sin distinguir mayúsculas): si ya existe, la app pide otro, por ejemplo con el apellido.
   - Cuando ya estén todos, toca **Cerrar registro**: así nadie se suma a mitad de la noche ni crea una segunda cuenta para tener más créditos. Si alguien llega tarde, añádelo tú.
   - El acceso queda guardado en el celular, aunque se cierre el navegador o se reinicie el teléfono.
   - **Volver a entrar en otro celular:** en Inicio, **Mi acceso** (o «Guardar mi acceso», junto a su nombre) muestra su QR y enlace personal. Puede escanearlo con el celular nuevo o enviárselo a sí mismo por WhatsApp. Es su llave: quien tenga ese enlace puede apostar como esa persona.
   - Si ya no tiene el celular anterior ni guardó el enlace, **no** debe registrarse de nuevo: dale un QR nuevo (ícono de QR en su fila). El anterior deja de funcionar.
2. **Alta por el organizador (alternativa):** en **Participantes**, escribe el nombre y toca **Añadir**. Aparece su **QR personal**; la persona lo escanea y queda dentro. Funciona aunque el registro esté cerrado.
   - El QR personal se muestra **una sola vez**. También se puede **Copiar** o **Compartir** el enlace por WhatsApp.
   - Si alguien pierde el acceso, toca el ícono de QR (*Nuevo QR de acceso*) en su fila. El QR anterior deja de funcionar.
   - **Desactivar** (ícono de papelera) no borra nada: la persona ya no puede entrar ni apostar y sale del ranking. Sus movimientos se conservan y se puede reactivar.
3. En la TV o el proyector abre `https://TU-APP/ranking?tv=1` y pulsa **Pantalla completa**. Para alternar, usa `.../resultados?tv=1`.

### Cada ronda

1. **Ronda → Nueva ronda:** elige al jinete de la lista, u «Otra persona» si no apuesta. La ronda hereda las categorías de la anterior (por defecto `<10`, `10–20`, `20–30`, `≥30` s).
2. Si quieres, cambia los **Cortes de tiempo en segundos** (por ejemplo `8, 15, 25`) o añade hasta 5 **apuestas especiales de Sí/No** («¿Pierde el sombrero?»). También se pueden añadir con las apuestas abiertas, y quitar mientras nadie haya apostado a ellas.
3. **Abrir apuestas.** Los celulares avisan, y los pozos y las cuotas se actualizan en vivo. El jinete no puede apostar en su propia ronda.
4. Cuando el jinete se sube al toro: **Cerrar apuestas**. Desde ese momento el servidor rechaza cualquier apuesta.
5. Escribe el **tiempo que aguantó** (por ejemplo `14.2`) y marca **Sí o No** en cada especial (es obligatorio). Luego pulsa **Calcular ganadores**: la vista previa muestra, por cada tipo de apuesta, quién gana y cuánto, **sin guardar nada**.
6. **Confirmar y liquidar.** Los premios se acreditan de una vez y quedan anotados en el libro. Resultados y Ranking se actualizan en todas las pantallas.
7. Si nadie acertó en un tipo de apuesta, **ese pozo** queda **pendiente de tu decisión**, con un aviso en el panel; los demás pozos de la ronda se pagan normalmente. Para cada pozo pendiente puedes elegir **Devolver cada apuesta a quien la hizo** o **Entregar el pozo a un participante**, con una nota. Nunca se reparte solo.
8. Si algo sale mal (el toro falla, alguien se lesiona): **Cancelar y reembolsar**, con un motivo. Funciona con la ronda pendiente, abierta o cerrada y devuelve cada apuesta.

### Al terminar

- **Evento → Finalizar evento** congela el ranking final. Antes hay que liquidar o cancelar las rondas en curso. Las pendientes se cancelan.
- **Movimientos** muestra el libro completo y el cuadre global (*Libro cuadrado*: emitido = saldos + dinero en pozos abiertos).

## Reglas del juego

- **Categorías de tiempo** con intervalos semiabiertos `[mín, máx)` que cubren de 0 s a infinito sin huecos ni solapes, garantizado por la base de datos. Con cortes 10/20/30: *Menos de 10 s* = 0,00–9,99; *Entre 10 y 20 s* = 10,00–19,99; …; *30 s o más*. Un tiempo de exactamente 10,00 s cae en «Entre 10 y 20 s».
- **Tipos de apuesta:** cada ronda tiene «¿Cuánto aguantará?» (las categorías de tiempo) y hasta 5 **apuestas especiales de Sí/No**. **Cada tipo tiene su propio pozo** y se liquida por separado: al liquidar, el organizador indica el tiempo y si cada especial se cumplió.
- **Apuesta mínima Bs 5** y siempre en centavos enteros. Se permiten varias apuestas por persona y ronda, en el mismo o en distintos tipos, pero ninguna se puede editar ni borrar.
- **Pozo** de un tipo de apuesta = suma de todo lo apostado a sus opciones. Lo «en juego» de la ronda es la suma de sus pozos.
- **Premios (apuesta mutua):** el pozo de cada tipo se reparte entre **todas las apuestas acertadas**, en proporción a lo apostado. Premio = pozo × tu apuesta ÷ total apostado a la opción ganadora.
  - Ejemplo: el pozo del tiempo es Bs 100 y a «Entre 10 y 20 s» se apostaron Bs 55 (Carla Bs 30, Beto Bs 15, Dani Bs 10). Si el jinete aguanta 12,5 s, cobran Bs 54,54, Bs 27,28 y Bs 18,18: cada Bs apostado pagó ×1,8.
  - Se redondea hacia abajo al centavo. Los centavos sobrantes van, de uno en uno, a las apuestas acertadas confirmadas primero (por **hora del servidor** y, ante un empate exacto, por **número de secuencia**). Siempre se reparte el pozo completo.
  - Mientras las apuestas están abiertas, cada opción muestra su **cuota en vivo** («Paga ×1,8» = pozo ÷ lo apostado a esa opción) y la pantalla Apostar estima cuánto cobrarías. Es orientativa: el reparto definitivo se calcula con el pozo final.
  - Una persona puede ganar en varios tipos de apuesta de la misma ronda. Apostar antes no da ventaja, y apostar más da una parte mayor del pozo.
- **Sin ganadores en un tipo de apuesta:** ese pozo queda pendiente hasta que el organizador decida (reembolso o adjudicación). Los demás tipos se pagan normalmente.
- **Estados de una ronda:** `PENDING` → `OPEN` → `CLOSED` → `FINISHED`, o `CANCELLED` desde cualquiera de los tres primeros. Una ronda terminada o cancelada ya no se puede modificar.

## Seguridad y modelo de datos

- **Sin `service_role` en el navegador.** Angular solo usa la clave anon o publishable. Todas las escrituras pasan por funciones RPC `SECURITY DEFINER` con `search_path` vacío, que validan en el servidor: token, estado de la ronda, monto, saldo y permisos del organizador.
- **RLS en todas las tablas.**
  - El público solo puede **leer** evento, participantes, rondas, opciones y resultados.
  - `bets` y `transactions` no tienen políticas, así que solo se accede por RPC: cada participante consulta únicamente sus propias apuestas.
  - Las credenciales viven en el esquema `private`, que no se expone.
- **Tokens:** cada participante tiene un token aleatorio de 192 bits, del que en la base solo se guarda su SHA-256. Viaja en el fragmento `#` del enlace, que el navegador no envía al hosting, y desaparece de la barra de direcciones al entrar. Las sesiones del organizador duran 24 h y el inicio de sesión limita los intentos por IP y en total.
- **Libro de movimientos (`transactions`):** es la **única fuente del saldo**, porque el saldo es la suma de los movimientos de cada persona. Es de solo inserción, con `UPDATE` y `DELETE` bloqueados por disparador, y un disparador rechaza cualquier saldo negativo.
  - Índices únicos impiden un doble cobro, un doble premio por apuesta, un doble reembolso, una doble adjudicación de un pozo o un doble saldo inicial.
  - Cada apuesta lleva una clave de idempotencia: reintentar por mala red devuelve la misma apuesta sin cobrar dos veces.
- **Atomicidad y concurrencia:** apostar, liquidar, reembolsar y cancelar ocurren cada uno en una sola transacción.
  - Los bloqueos siguen siempre el mismo orden para evitar interbloqueos: primero la ronda (`FOR SHARE` al apostar, `FOR UPDATE` al cerrar o liquidar) y después el participante.
  - Con eso, una apuesta y un cierre simultáneos se serializan: la apuesta entra antes del cierre o se rechaza.
  - La liquidación ocurre una sola vez, garantizado por la máquina de estados y por índices únicos.
- **Auditoría:** cada movimiento guarda tipo, monto con signo, referencia (apuesta o ronda), descripción y hora. El panel verifica en vivo que lo emitido sea igual a los saldos más el dinero en pozos.

```
events ─┬─ players ── private.player_credentials (hash del token)
        ├─ rounds ─┬─ markets (TIME / SPECIAL: un pozo por tipo de apuesta)
        │          │    ├─ betting_options (TIME_RANGE · YES / NO)
        │          │    └─ market_results (snapshot inmutable de cada pozo y su resolución)
        │          └─ bets (inmutables salvo su estado; el premio de cada una es un PRIZE del libro)
        ├─ transactions (libro: INITIAL_CREDIT, ADJUSTMENT, BET, PRIZE, REFUND, POOL_AWARD)
        └─ private.admin_credentials / admin_sessions / admin_login_attempts
```

## Estructura del código

```
supabase/
  migrations/          esquema, seguridad y funciones RPC (aplicar en orden)
  scripts/             bootstrap-event.sql (crear evento) · reset-event.sql (borrar ensayo)
  tests/               pruebas de integración sobre PostgreSQL real (PGlite)
scripts/generate-env.mjs   genera environment.ts y bloquea claves secretas
src/app/
  core/
    config/            configuración pública (URL y clave anon)
    models/            tipos de las respuestas del backend
    domain/            reglas puras: rondas, rangos de tiempo, validación de apuestas
    services/          Supabase, estado del juego (signals), sesión, tiempo real, panel
    utils/             dinero en centavos, errores en español, enlaces de acceso
  shared/              componentes visuales, íconos y pipes (Bs, segundos, plurales)
  features/            dashboard · betting · results · leaderboard · event (QR) · admin
```

Stack: Angular 21 (standalone, signals, OnPush, zoneless, formularios reactivos), Supabase (PostgreSQL, RPC, RLS y Realtime Broadcast), sin NgRx.

## Limitaciones conocidas

- La concurrencia real entre varias conexiones no se puede reproducir en PGlite, que tiene una sola conexión. La corrección ante apuestas simultáneas depende del orden de bloqueos y de los índices únicos descritos arriba. Conviene hacer un ensayo con varios celulares a la vez.
- Realtime se probó con la interfaz contra el backend real en PGlite y con el sondeo de respaldo de 15 s, no contra un proyecto Supabase en la nube. Verifica las actualizaciones en vivo durante el ensayo.
- Bull Bets gestiona **un único evento** por proyecto de Supabase. Para otra fiesta, usa `reset-event.sql` o crea otro proyecto.
- Dinero real: **no implementado y bloqueado** a propósito (ver aviso al inicio).
