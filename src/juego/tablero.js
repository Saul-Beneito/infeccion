// EL TABLERO
//
// Es un array plano de 64 números (8x8). La casilla de la fila f y la columna c
// está en la posición f * LADO + c, así que leerla o cambiarla es inmediato.
//
// Cada casilla se guarda en un solo número: dueño * 10 + valor
//    0  -> vacía
//    13 -> del jugador 1, con un 3
//    21 -> del jugador 2, con un 1

export const LADO = 8;
export const TOTAL_CASILLAS = LADO * LADO;

// Valor con el que una casilla explota
export const CRITICO = 4;

export const crearCasilla = (dueno, valor) => (valor === 0 ? 0 : dueno * 10 + valor);
export const duenoDe = (casilla) => Math.floor(casilla / 10);
export const valorDe = (casilla) => casilla % 10;

// Cada jugador empieza en una esquina con una casilla a punto de explotar
export function crearTablero() {
    const tablero = new Array(TOTAL_CASILLAS).fill(0);
    tablero[LADO + 1] = crearCasilla(1, 3);
    tablero[TOTAL_CASILLAS - LADO - 2] = crearCasilla(2, 3);
    return tablero;
}

// Posiciones de arriba, abajo, izquierda y derecha, sin salirse del tablero
export function vecinasDe(posicion) {
    const fila = Math.floor(posicion / LADO);
    const columna = posicion % LADO;
    const vecinas = [];

    if (fila > 0) vecinas.push(posicion - LADO);
    if (fila < LADO - 1) vecinas.push(posicion + LADO);
    if (columna > 0) vecinas.push(posicion - 1);
    if (columna < LADO - 1) vecinas.push(posicion + 1);

    return vecinas;
}

export function contarCasillas(tablero, jugador) {
    return tablero.filter((casilla) => duenoDe(casilla) === jugador).length;
}

// Suma 1 a una casilla y la deja en manos del jugador
function contagiar(tablero, posicion, jugador) {
    tablero[posicion] = crearCasilla(jugador, valorDe(tablero[posicion]) + 1);
}

// LA REACCIÓN EN CADENA
//
// El jugador suma 1 a una casilla y se resuelven todas las explosiones.
// No modifica el tablero que recibe. Devuelve:
//    tablero -> cómo queda al final
//    olas    -> los pasos intermedios, para poder animarlos
//
// Siempre termina: explotar no crea unidades (4 que salen, como mucho 4 que
// entran) y en los bordes se pierden, así que la cadena se acaba agotando.
export function reaccionar(tableroInicial, posicion, jugador) {
    const tablero = [...tableroInicial];
    const olas = [];

    contagiar(tablero, posicion, jugador);
    olas.push({ explotan: [], tablero: [...tablero] });

    let explotan = buscarCriticas(tablero);

    while (explotan.length > 0) {
        // 1. Todas las críticas se vacían a la vez
        explotan.forEach((critica) => {
            tablero[critica] = crearCasilla(jugador, valorDe(tablero[critica]) - CRITICO);
        });

        // 2. Y después contagian a sus vecinas
        explotan.flatMap(vecinasDe).forEach((vecina) => contagiar(tablero, vecina, jugador));

        olas.push({ explotan, tablero: [...tablero] });
        explotan = buscarCriticas(tablero);
    }

    return { tablero, olas };
}

function buscarCriticas(tablero) {
    return [...tablero.keys()].filter((posicion) => valorDe(tablero[posicion]) >= CRITICO);
}
