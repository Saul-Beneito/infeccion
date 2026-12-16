import {
    TOTAL_CASILLAS, crearTablero, contarCasillas, duenoDe, reaccionar
} from './tablero.js';

// REGLAS DE LA PARTIDA
//
// Todos los tiempos son milisegundos desde que empieza la partida.
// Aquí no se consulta el reloj ni se usa el azar: con la misma lista de
// movimientos, el resultado es siempre el mismo en cualquier navegador.

export const DURACION = 120000;

export const ENERGIA_MAXIMA = 5;
export const RECARGA = 1200; // tiempo que tarda en recuperarse 1 de energía

// Una cadena da puntos a partir de la quinta explosión, con un máximo
export const COMBO_DESDE = 5;
export const COMBO_MAXIMO = 3;

export const rivalDe = (jugador) => 3 - jugador;

export function crearEstado() {
    const jugador = { energia: ENERGIA_MAXIMA, desde: 0, combo: 0 };

    return {
        tablero: crearTablero(),
        jugadores: { 1: { ...jugador }, 2: { ...jugador } },
        ms: 0,
        eliminado: 0 // número del jugador que se ha quedado sin casillas
    };
}

// ENERGÍA
// No hay ningún temporizador: se calcula a partir del tiempo que ha pasado.
// "progreso" va de 0 a 1 y dice cuánto falta para la siguiente unidad.
export function calcularEnergia(estado, jugador, ms) {
    const { energia, desde } = estado.jugadores[jugador];
    const pasado = Math.max(0, ms - desde);
    const recuperada = Math.floor(pasado / RECARGA);

    if (energia + recuperada >= ENERGIA_MAXIMA) {
        return { energia: ENERGIA_MAXIMA, desde: ms, progreso: 0 };
    }

    return {
        energia: energia + recuperada,
        desde: desde + recuperada * RECARGA,
        progreso: (pasado % RECARGA) / RECARGA
    };
}

// COMBO
export function puntosDeCombo(explosiones) {
    if (explosiones < COMBO_DESDE) return 0;
    return Math.min(explosiones - COMBO_DESDE + 1, COMBO_MAXIMO);
}

// Devuelve el motivo por el que no se puede mover, o null si se puede.
// "enCamino" es la energía de los movimientos enviados que aún no han vuelto.
export function motivoInvalido(estado, { jugador, casilla, ms }, enCamino = 0) {
    if (estado.eliminado || ms < 0 || ms >= DURACION) return 'tiempo';
    if (!Number.isInteger(casilla) || casilla < 0 || casilla >= TOTAL_CASILLAS) return 'fuera';
    if (duenoDe(estado.tablero[casilla]) !== jugador) return 'ajena';
    if (calcularEnergia(estado, jugador, ms).energia - enCamino < 1) return 'energia';
    return null;
}

// MOVER
// Un movimiento es { jugador, casilla, ms }. Si no es válido se ignora y el
// estado no cambia: así las trampas de un cliente no afectan al otro.
export function mover(estado, movimiento) {
    // Los relojes nunca van hacia atrás
    const ms = Math.max(movimiento.ms, estado.ms);
    const { jugador, casilla } = movimiento;

    if (motivoInvalido(estado, { jugador, casilla, ms })) {
        return { estado, valido: false, olas: [], explosiones: 0, combo: 0 };
    }

    const { tablero, olas } = reaccionar(estado.tablero, casilla, jugador);
    const explosiones = olas.reduce((suma, ola) => suma + ola.explotan.length, 0);
    const combo = puntosDeCombo(explosiones);
    const { energia, desde } = calcularEnergia(estado, jugador, ms);
    const rival = rivalDe(jugador);

    const nuevoEstado = {
        tablero,
        jugadores: {
            ...estado.jugadores,
            [jugador]: {
                energia: energia - 1,
                desde,
                combo: estado.jugadores[jugador].combo + combo
            }
        },
        ms,
        eliminado: contarCasillas(tablero, rival) === 0 ? rival : 0
    };

    return { estado: nuevoEstado, valido: true, olas, explosiones, combo };
}

// PUNTOS: casillas + combos. Al eliminado no le queda nada.
export function calcularPuntos(estado, jugador) {
    if (estado.eliminado === jugador) return 0;
    return contarCasillas(estado.tablero, jugador) + estado.jugadores[jugador].combo;
}

export function haTerminado(estado, ms) {
    return estado.eliminado !== 0 || ms >= DURACION;
}

// ganador: 1, 2 o 0 si hay empate
export function calcularResultado(estado) {
    const puntos1 = calcularPuntos(estado, 1);
    const puntos2 = calcularPuntos(estado, 2);

    let ganador = 0;
    if (puntos1 > puntos2) ganador = 1;
    if (puntos2 > puntos1) ganador = 2;

    return { puntos1, puntos2, ganador };
}
