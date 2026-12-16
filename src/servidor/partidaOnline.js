import {
    calcularResultado, crearEstado, haTerminado, motivoInvalido, mover, rivalDe
} from '../juego/partida.js';
import { crearSincronizador } from './sincronizador.js';

export const SENAL_ESPERA = 10000; // cada cuánto se avisa de "sigo esperando"
export const REPASO = 4000;        // por si se ha perdido algún aviso
export const MARGEN_FINAL = 1000;  // para que lleguen los últimos movimientos

// PARTIDA CONTRA OTRA PERSONA
//
// Une las reglas, la API y el WebSocket. Avisa a la pantalla con:
//    alCambiar()      han cambiado los datos de la partida
//    alMover(jugada)  se ha aplicado un movimiento
//    alFallar(error)  el servidor ha rechazado algo
export function crearPartidaOnline({
    api, realtime, id, alCambiar, alMover, alFallar, reloj = Date.now
}) {
    let partida = null;
    let estado = crearEstado();
    let desfase = 0;       // diferencia con el reloj del servidor
    let enviando = 0;      // movimientos enviados que todavía no han vuelto
    let terminando = false;
    let cerrada = false;
    let temporizadores = [];
    let dejarDeEscuchar = () => {};

    const sincronizador = crearSincronizador({
        pedirDesde: (numero) => api.pedirMovimientos(id, numero),
        aplicar(movimiento) {
            const jugada = mover(estado, movimiento);
            estado = jugada.estado;
            alMover({ ...jugada, movimiento });
            if (estado.eliminado) terminar();
        }
    });

    // 1 o 2, o 0 si solo estoy mirando
    function miJugador() {
        const yo = api.leerSesion()?.id ?? 'nadie';
        if (yo === partida?.jugador1) return 1;
        if (yo === partida?.jugador2) return 2;
        return 0;
    }

    // Milisegundos de partida. Durante la cuenta atrás es negativo.
    function ms() {
        if (!partida?.empezada_en) return -Infinity;
        return reloj() + desfase - Date.parse(partida.empezada_en);
    }

    // Pide la partida y los movimientos que falten
    async function actualizar() {
        const nueva = await api.pedirPartida(id);
        if (cerrada) return;
        partida = nueva;
        await sincronizador.ponerseAlDia();
        alCambiar();
    }

    const repasar = () => actualizar().catch(() => null);

    async function iniciar() {
        desfase = await api.medirDesfase();
        await actualizar();
        if (cerrada) return;

        dejarDeEscuchar = realtime.suscribir(`partida:${id}`, {
            alUnirse: repasar,
            alRecibir(evento, datos) {
                if (evento === 'movimiento') sincronizador.recibir(datos);
                else repasar();
            }
        });

        temporizadores = [
            setInterval(() => {
                if (partida.estado !== 'terminada') repasar();
            }, REPASO),
            setInterval(() => {
                if (esperoRival()) api.seguirEsperando(id).catch(() => null);
            }, SENAL_ESPERA),
            setInterval(() => {
                if (haTerminado(estado, ms() - MARGEN_FINAL)) terminar();
            }, 1000)
        ];
    }

    const esperoRival = () => partida?.estado === 'esperando' && miJugador() === 1;

    // Devuelve el motivo si no se puede pulsar, o null si se ha enviado
    async function pulsar(casilla) {
        const jugador = miJugador();
        if (!jugador || partida.estado !== 'jugando') return 'tiempo';

        const motivo = motivoInvalido(estado, { jugador, casilla, ms: ms() }, enviando);
        if (motivo) return motivo;

        enviando += 1;
        try {
            sincronizador.recibir(await api.mover(id, casilla));
        } catch (error) {
            alFallar(error);
        }
        enviando -= 1;
        return null;
    }

    // Guarda el resultado. Lo intentan los dos, por si uno ha cerrado la página.
    async function terminar(cambios = {}) {
        if (terminando || cerrada || partida.estado !== 'jugando' || !miJugador()) return;
        terminando = true;
        try {
            await sincronizador.ponerseAlDia();
            await api.terminarPartida(id, { ...calcularResultado(estado), ...cambios });
            await actualizar();
        } catch (error) {
            alFallar(error);
        }
        terminando = false;
    }

    function cerrar() {
        cerrada = true;
        temporizadores.forEach(clearInterval);
        dejarDeEscuchar();
        // Si me voy mientras espero, la partida desaparece de la sala
        if (esperoRival()) api.cancelarPartida(id).catch(() => null);
    }

    return {
        iniciar, pulsar, cerrar, ms, miJugador,
        rendirse: () => terminar({ ganador: rivalDe(miJugador()) }),
        enCamino: () => enviando,
        leerPartida: () => partida,
        leerEstado: () => estado
    };
}
