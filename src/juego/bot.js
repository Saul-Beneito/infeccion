import { contarCasillas, duenoDe, reaccionar, valorDe } from './tablero.js';
import { rivalDe } from './partida.js';

// EL RIVAL DE LAS PRÁCTICAS
//
// Prueba cada una de sus casillas y se queda con la que le deja más ventaja.
// Si varias empatan prefiere la más cargada, y si siguen empatando, al azar.
export function elegirCasilla(tablero, jugador, azar = Math.random) {
    const opciones = [...tablero.keys()]
        .filter((posicion) => duenoDe(tablero[posicion]) === jugador)
        .map((posicion) => ({ posicion, nota: puntuar(tablero, posicion, jugador) }));

    if (opciones.length === 0) return null;

    const mejorNota = Math.max(...opciones.map((opcion) => opcion.nota));
    const mejores = opciones.filter((opcion) => opcion.nota === mejorNota);

    return mejores[Math.floor(azar() * mejores.length)].posicion;
}

function puntuar(tablero, posicion, jugador) {
    const final = reaccionar(tablero, posicion, jugador).tablero;
    const ventaja = contarCasillas(final, jugador) - contarCasillas(final, rivalDe(jugador));

    return ventaja * 10 + valorDe(tablero[posicion]);
}
