import { elegirCasilla } from '../../juego/bot.js';
import { crearEstado, haTerminado, mover } from '../../juego/partida.js';
import { crear } from '../dom.js';
import { crearTableroVista } from '../tableroVista.js';

// PÁGINA PRINCIPAL: portada si no hay sesión, y sala y ranking si la hay
export const vistaInicio = (contexto) =>
    (contexto.api?.leerSesion() ? vistaSala(contexto) : vistaPortada());

// ---------- PORTADA ----------

function vistaPortada() {
    const tablero = crearTableroVista({});
    tablero.elemento.inert = true; // es un adorno: ni se pulsa ni se lee

    // Dos robots juegan de fondo. Cada movimiento se hace 1,3 s después del
    // anterior, así siempre tienen energía.
    let estado = crearEstado();
    let turno = 1;
    tablero.pintar(estado.tablero);

    const temporizador = setInterval(() => {
        const ms = estado.ms + 1300;
        if (haTerminado(estado, ms)) {
            estado = crearEstado();
            tablero.pintar(estado.tablero);
            return;
        }
        const jugada = mover(estado, {
            jugador: turno, casilla: elegirCasilla(estado.tablero, turno), ms
        });
        estado = jugada.estado;
        tablero.animar(jugada.olas);
        turno = 3 - turno;
    }, 900);

    const elemento = crear('section', { class: 'portada' },
        crear('div', {},
            crear('h1', {}, 'Carga, explota y contagia'),
            crear('p', { class: 'entrada' }, 'Dos jugadores, un tablero y dos minutos. Sin turnos: '
                + 'gana quien infecte más casillas.'),
            crear('div', { class: 'acciones' },
                crear('a', { class: 'boton', href: '#/entrar' }, 'Jugar en línea'),
                crear('a', { class: 'boton secundario', href: '#/practica' }, 'Practicar')),
            crear('a', { class: 'enlace', href: '#/como-jugar' }, 'Aprender a jugar en un minuto')),
        tablero.elemento);

    return {
        elemento,
        cerrar() {
            clearInterval(temporizador);
            tablero.detener();
        }
    };
}

// ---------- SALA Y RANKING ----------

function vistaSala({ api, realtime, irA, fallar }) {
    const yo = api.leerSesion();
    const sala = crear('ul', { class: 'sala' });
    const ranking = crear('tbody');
    const botonCrear = crear('button', {
        class: 'boton', type: 'button', onclick: () => entrarEn(() => api.crearPartida())
    }, 'Crear partida');

    const elemento = crear('div', { class: 'principal' },
        crear('section', {},
            crear('h1', {}, `Hola, ${yo.nombre}`),
            botonCrear,
            crear('h2', {}, 'Esperan rival'),
            sala),
        crear('section', {},
            crear('h2', {}, 'Ranking'),
            crear('table', { class: 'ranking' },
                crear('thead', {}, crear('tr', {},
                    ...['', 'Jugador', 'Ganadas', 'Jugadas', 'Puntos']
                        .map((texto) => crear('th', { scope: 'col' }, texto)))),
                ranking),
            crear('p', { class: 'nota' }, 'Ganar da 3 puntos y empatar, 1.')));

    async function entrarEn(pedirPartida) {
        elemento.inert = true; // evita pulsar dos veces
        try {
            const { id } = await pedirPartida();
            irA(`/partida/${id}`);
        } catch (error) {
            fallar(error);
            cargar();
        }
        elemento.inert = false;
    }

    function pintarSala(partidas) {
        const ajenas = partidas.filter((partida) => partida.jugador1 !== yo.id);
        const filas = ajenas.map((partida) => crear('li', {},
            crear('span', {}, partida.nombre),
            crear('button', {
                class: 'boton pequeno',
                type: 'button',
                'aria-label': `Jugar contra ${partida.nombre}`,
                onclick: () => entrarEn(() => api.unirse(partida.id))
            }, 'Jugar')));

        sala.replaceChildren(...(filas.length ? filas : [
            crear('li', { class: 'vacio' }, 'No hay nadie esperando. Crea una partida y '
                + 'aparecerá en la pantalla de los demás.')
        ]));
    }

    function pintarRanking(jugadores) {
        const filas = jugadores.map((jugador, indice) =>
            crear('tr', { class: jugador.id === yo.id ? 'yo' : null },
                ...[indice + 1, jugador.nombre, jugador.victorias, jugador.jugadas, jugador.puntos]
                    .map((dato) => crear('td', {}, String(dato)))));

        ranking.replaceChildren(...(filas.length ? filas : [
            crear('tr', {}, crear('td', { colspan: 5, class: 'vacio' },
                'Todavía no ha terminado ninguna partida.'))
        ]));
    }

    async function cargar() {
        try {
            const [partidas, jugadores] = await Promise.all([api.pedirSala(), api.pedirRanking()]);
            pintarSala(partidas);
            pintarRanking(jugadores);
        } catch (error) {
            fallar(error);
        }
    }

    // Si llegan muchos avisos seguidos se recarga una sola vez
    let recarga = null;
    function recargar() {
        clearTimeout(recarga);
        recarga = setTimeout(cargar, 300);
    }

    cargar();
    const dejarDeEscuchar = realtime.suscribir('sala', { alRecibir: recargar, alUnirse: recargar });
    // Quien cierra la página no avisa: se repasa de vez en cuando
    const repaso = setInterval(cargar, 15000);

    return {
        elemento,
        cerrar() {
            dejarDeEscuchar();
            clearInterval(repaso);
            clearTimeout(recarga);
        }
    };
}
