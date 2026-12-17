import { crearMenu, crearMicrobio, crearNombre } from '../dibujos.js';
import { crear } from '../dom.js';

// PÁGINA PRINCIPAL: portada si no hay sesión, y sala y ranking si la hay
export const vistaInicio = (contexto) =>
    (contexto.api?.leerSesion() ? vistaSala(contexto) : vistaPortada());

// ---------- PORTADA ----------

const vistaPortada = () => ({
    elemento: crear('section', { class: 'portada' },
        crear('div', {},
            crear('h1', {}, ...crearNombre()),
            crear('p', { class: 'entrada' },
                'Carga tus células, hazlas explotar y contagia el tablero antes que tu rival.')),
        crearMenu())
});

// ---------- SALA Y RANKING ----------

function vistaSala({ api, realtime, irA, fallar }) {
    const yo = api.leerSesion();
    const sala = crear('ul', { class: 'sala' });
    const ranking = crear('ol', { class: 'ranking' });
    const botonCrear = crear('button', {
        class: 'boton brote', type: 'button', onclick: () => entrarEn(() => api.crearPartida())
    }, 'Crear partida');

    const elemento = crear('div', { class: 'principal' },
        crear('section', {},
            crear('h1', {}, `Hola, ${yo.nombre}`),
            botonCrear,
            crear('h2', {}, 'Esperan rival'),
            sala),
        crear('section', { class: 'hoja' },
            crear('h2', {}, 'Los más contagiosos'),
            ranking,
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
            crearMicrobio(1), // quien crea la partida juega con el virus
            crear('span', { class: 'nombre' }, partida.nombre),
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
        const maximo = Math.max(1, ...jugadores.map((jugador) => jugador.puntos));
        const filas = jugadores.map((jugador) =>
            crear('li', { class: jugador.id === yo.id ? 'yo' : null },
                crear('span', { class: 'nombre' }, jugador.nombre,
                    crear('small', {}, `${jugador.victorias} de ${jugador.jugadas} ganadas`)),
                crearCadena(jugador.puntos / maximo),
                crear('strong', {}, String(jugador.puntos),
                    crear('span', { class: 'oculto' }, ' puntos'))));

        ranking.replaceChildren(...(filas.length ? filas : [
            crear('li', { class: 'vacio' }, 'Todavía no ha terminado ninguna partida.')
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

// Una fila de células: cuantos más puntos, más larga
const CELULAS = 14;
const crearCadena = (parte) => crear('span', { class: 'cadena', 'aria-hidden': 'true' },
    ...Array.from({ length: Math.ceil(parte * CELULAS) }, (_, indice) =>
        crear('i', { style: `--tam: ${(0.8 + Math.sin(indice * 2.3) * 0.25).toFixed(2)}` })));
