# Infección

Juego web para dos jugadores en tiempo real. Cargas tus casillas hasta que explotan, contagian a las vecinas y le quitan territorio al rival. No hay turnos.

- **Frontend:** JavaScript sin frameworks, con Vite.
- **Backend:** Supabase (usuarios, base de datos y WebSocket), sin usar su SDK.
- **Tests:** Vitest, con el 100 % de la lógica y de la comunicación cubierto.

## Reglas

1. El tablero tiene 8x8 casillas. Cada una tiene un número y puede ser tuya, del rival o estar vacía. Uno juega con virus verdes y el otro con bacterias rosas.
2. Cada jugador empieza con una sola casilla, con un 3, cerca de su esquina.
3. Al pulsar una casilla tuya le sumas 1. No puedes pulsar las vacías ni las del rival.
4. Al llegar a **4 explota**: se vacía y suma 1 a sus vecinas de arriba, abajo, izquierda y derecha, que pasan a ser tuyas con el número que tuvieran. Si alguna llega a 4, también explota.
5. Lo que sale del tablero se pierde.
6. **Energía:** cada toque gasta 1. Se guardan hasta 5 y se recupera 1 cada 1,2 segundos.
7. **Combo:** una cadena de 5 explosiones da 1 punto extra, una de 6 da 2, y de 7 en adelante, 3.
8. A los **2 minutos** se suman casillas y combos, y gana quien tenga más. Si dejas al rival sin casillas, ganas en el acto.

Un ejemplo. El virus (A) pulsa su casilla A3 y con un solo toque contagia a todas las bacterias (R):

```
   ANTES                  DESPUÉS
 .   R2  .   .         .   A3  A1  .
 A1 [A3] R3  .         A2  A1  .   A1
 .   .   R1  .         .   A1  A2  .
```

## Puesta en marcha

Hace falta Node 22.12 o superior, o Node 24.

### 1. Supabase

1. Crea un proyecto nuevo en [supabase.com](https://supabase.com).
2. En **SQL Editor**, pega todo el contenido de `supabase/esquema.sql` y ejecútalo.
3. En **Authentication > Sign In / Providers**, apartado **User Signups**, desactiva **Confirm email**. Así se puede entrar nada más registrarse.
4. Antes de jugar con toda la clase, sube los límites en **Authentication > Rate Limits** (ver [Muchos jugadores a la vez](#muchos-jugadores-a-la-vez)).

### 2. En local

```
npm install
copy .env.example .env
npm run dev
```

En `.env` hay que poner la URL del proyecto y la clave **pública** (`sb_publishable_...`). Ese archivo no se sube a GitHub.

Para probar una partida entre dos usuarios en el mismo ordenador, abre una ventana normal y otra de incógnito. Sin claves también funciona la práctica contra el robot.

### 3. Vercel

Importa el repositorio y añade en **Settings > Environment Variables** las dos variables del `.env`: `VITE_SUPABASE_URL` y `VITE_SUPABASE_CLAVE`. Lo demás ya está en `vercel.json`.

> La clave pública acaba en el navegador, y es normal: está pensada para eso. Lo que protege los datos son las políticas de seguridad de la base de datos. La clave **secreta** no se usa en ningún sitio.

## Cómo está organizado

```
src/
  juego/               Las reglas. Funciones puras: ni red, ni pantalla, ni reloj
    tablero.js           El tablero y la reacción en cadena
    partida.js           Energía, combos, movimientos válidos y resultado
    bot.js               Cómo elige casilla el robot
    practica.js          Partida contra el robot
  servidor/            La comunicación con Supabase
    api.js               HTTP: usuarios, partidas y movimientos
    realtime.js          WebSocket: canales, latidos y reconexión
    sincronizador.js     Pone los movimientos en orden y pide los que faltan
    partidaOnline.js     Une las reglas, la API y el WebSocket
  ui/                  Las pantallas
    dibujos/             Los SVG: menú, virus y bacteria
supabase/esquema.sql   Tablas, disparadores, permisos y avisos
tests/
```

| Ruta | Pantalla |
|---|---|
| `#/` | Portada, o la sala y el ranking si has entrado |
| `#/entrar` | Entrar y registrarse |
| `#/como-jugar` | Tutorial interactivo y reglas |
| `#/practica` | Partida contra el robot |
| `#/partida/<id>` | Partida en línea |

## Estructura de datos

### El tablero

Es un array plano de 64 números. La casilla de la fila `f` y la columna `c` está en la posición `f * 8 + c`. Cada número guarda dos datos, `dueño * 10 + valor`: `0` está vacía, `13` es del jugador 1 con un 3 y `21` del jugador 2 con un 1.

Leer o cambiar una casilla es inmediato, y al dibujar solo se tocan las que han cambiado.

### Cómo se guardan las partidas

**No se guarda el tablero: se guarda la lista de movimientos.**

| Tabla | Para qué | Columnas principales |
|---|---|---|
| `perfiles` | El nombre de cada usuario | `id`, `nombre` |
| `partidas` | Quién juega, en qué estado está y el resultado | `jugador1`, `jugador2`, `estado`, `empezada_en`, `puntos1`, `puntos2`, `ganador` |
| `movimientos` | Cada toque de cada partida | `partida_id`, `numero`, `jugador`, `casilla`, `ms` |

Además hay dos vistas: `sala` (partidas en espera) y `ranking`.

Las reglas no usan el azar ni el reloj, así que los mismos movimientos en el mismo orden dan siempre el mismo tablero. Cada navegador los repite y llega al mismo resultado. Ventajas:

- **Cada cambio es parcial y pequeño.** Una cadena puede cambiar 30 casillas, pero solo se añade una fila con la casilla pulsada.
- **No se pisan los cambios.** Si los dos jugadores reescribieran el tablero a la vez, uno borraría lo del otro. Añadiendo filas no puede pasar.
- **Se puede recuperar.** Al recargar la página se piden los movimientos y la partida sigue donde estaba.

### Qué pasa al pulsar una casilla

1. El navegador comprueba que el movimiento es válido y envía solo la partida y la casilla.
2. El disparador `numerar_movimiento` bloquea la partida un instante y pone el número, el jugador y el tiempo del servidor. Si los dos pulsan a la vez, uno espera al otro y el orden queda decidido.
3. Otro disparador avisa con `realtime.send()` por el canal privado `partida:<id>`.
4. Cada navegador pasa el movimiento por `sincronizador.js`, que descarta los repetidos, ordena los demás y pide los que falten.
5. Se aplica con `mover()`. Si ya no es válido (por ejemplo, porque te acaban de quitar esa casilla), los dos navegadores lo ignoran.

Por si se pierde algún aviso, además se repasa la partida cada 4 segundos. Si el WebSocket fallara, se podría seguir jugando con retraso.

La cuenta atrás usa la hora del servidor: al entrar se mide cuánto se diferencia del reloj del ordenador.

## Seguridad

El navegador habla directamente con la base de datos, así que los permisos están allí:

- Solo se puede crear, unirse, mover o terminar en nombre propio.
- El número, el jugador y el tiempo de un movimiento los pone el servidor. No se pueden elegir, cambiar ni borrar.
- Los canales son de solo lectura: un usuario no puede enviar un movimiento falso por el WebSocket.
- Antes de tiempo solo se puede ganar si el rival está a 0 puntos.

**Limitación conocida:** las reglas se calculan en el navegador. Un movimiento ilegal no le sirve a un tramposo, porque el rival lo ignora, pero sí podría enviar un **resultado final** falso. Para evitarlo, el servidor tendría que repetir la partida antes de guardar el resultado. Como están todos los movimientos, se podría añadir con una Edge Function que reutilice `partida.js`.

## Tests

```
npm test            # una vez
npm run coverage    # con cobertura; falla si baja del 100 %
```

El informe detallado queda en `coverage/index.html`.

| Archivo | Qué comprueba |
|---|---|
| `tablero.test.js` | Bordes, explosiones, cadenas y que siempre terminan |
| `partida.test.js` | Energía, combos, movimientos no válidos, eliminación y resultado |
| `practica.test.js` | El robot y la partida de práctica |
| `api.test.js` | Cada petición, los errores y la renovación de la sesión |
| `realtime.test.js` | El protocolo, los cortes y la reconexión |
| `sincronizador.test.js` | Movimientos repetidos, desordenados y perdidos |
| `partidaOnline.test.js` | Una partida completa con un servidor de mentira |
| `esquema.test.js` | El SQL de verdad, en un Postgres en memoria: permisos, orden y ranking |

Como `fetch`, el WebSocket, el reloj y el azar entran como parámetros, en los tests se sustituyen por versiones controladas. La interfaz (`src/ui`) no se testea, como indica el enunciado.

## CI/CD

El código pasa tres controles antes de llegar a producción:

1. **En local:** `.husky/pre-push` pasa los tests antes de cada `git push`. Si fallan, no se sube nada.
2. **En GitHub:** `.github/workflows/tests.yml` los repite en una máquina limpia.
3. **En Vercel:** se pasan antes de compilar. Si fallan, sigue publicada la versión anterior.

## Muchos jugadores a la vez

Límites de Supabase que conviene mirar antes de la demostración (consultados en diciembre de 2026):

- **Registros:** por defecto, 30 cada 5 minutos por IP. En clase todos salís por la misma, así que hay que subirlo o registrarse antes.
- **Renovaciones y entradas:** 150 cada 5 minutos por IP.
- **Tiempo real, plan gratuito:** 200 conexiones y 100 mensajes por segundo.

Cada jugador hace de media menos de un movimiento por segundo (lo limita la energía) y cada movimiento son 2 mensajes. Con 15 partidas a la vez salen unos **50 por segundo**, la mitad del límite.
