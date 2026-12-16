import { calcularResultado, crearEstado, haTerminado, motivoInvalido, mover } from './partida.js';
import { elegirCasilla } from './bot.js';

export const CUENTA_ATRAS = 3000;
export const RITMO_ROBOT = 1500;

// PARTIDA DE PRÁCTICA contra el ordenador, sin servidor.
// Tiene las mismas funciones que crearPartidaOnline, así la pantalla del juego
// sirve para las dos.
export function crearPractica({ alCambiar, alMover, reloj = Date.now, azar = Math.random }) {
    let partida = { estado: 'jugando', uno: { nombre: 'Tú' }, dos: { nombre: 'Robot' } };
    let estado = crearEstado();
    let comienzo = 0;
    let temporizadores = [];

    const ms = () => reloj() - comienzo;
    const cerrar = () => temporizadores.forEach(clearInterval);

    function iniciar() {
        comienzo = reloj() + CUENTA_ATRAS;
        temporizadores = [
            setInterval(() => {
                if (haTerminado(estado, ms())) terminar();
            }, 100),
            setInterval(() => intentar(2, elegirCasilla(estado.tablero, 2, azar)), RITMO_ROBOT)
        ];
        alCambiar();
    }

    // Devuelve el motivo si no se puede mover, o null si se ha movido
    function intentar(jugador, casilla) {
        const movimiento = { jugador, casilla, ms: ms() };
        const motivo = motivoInvalido(estado, movimiento);
        if (motivo) return motivo;

        const jugada = mover(estado, movimiento);
        estado = jugada.estado;
        alMover({ ...jugada, movimiento });
        if (estado.eliminado) terminar();
        return null;
    }

    function terminar(cambios = {}) {
        cerrar();
        partida = { ...partida, estado: 'terminada', ...calcularResultado(estado), ...cambios };
        alCambiar();
    }

    return {
        iniciar, cerrar, ms,
        pulsar: (casilla) => intentar(1, casilla),
        rendirse: () => terminar({ ganador: 2 }),
        miJugador: () => 1,
        enCamino: () => 0,
        leerPartida: () => partida,
        leerEstado: () => estado
    };
}
