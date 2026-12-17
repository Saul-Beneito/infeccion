import {
    DURACION, ENERGIA_MAXIMA, calcularEnergia, calcularPuntos
} from '../../juego/partida.js';
import { crearPractica } from '../../juego/practica.js';
import { contarCasillas } from '../../juego/tablero.js';
import { crearPartidaOnline } from '../../servidor/partidaOnline.js';
import { crearMicrobio } from '../dibujos.js';
import { crear } from '../dom.js';
import { crearTableroVista } from '../tableroVista.js';

// PANTALLA DEL JUEGO
// Es la misma para practicar y para jugar en línea: solo cambia de dónde
// vienen los movimientos.

export const vistaPractica = (contexto) =>
    vistaPartida(contexto, (avisos) => crearPractica(avisos), {
        otraVez: () => contexto.irA('/practica')
    });

export function vistaOnline(contexto, id) {
    const { api, realtime, irA, avisar, fallar } = contexto;

    if (!api?.leerSesion()) {
        irA('/entrar');
        return { elemento: crear('p', {}, 'Tienes que entrar para jugar.') };
    }

    return vistaPartida(
        contexto,
        (avisos) => crearPartidaOnline({ api, realtime, id, ...avisos }),
        {
            otraVez: () => irA('/'),
            // Con el enlace de una partida en espera también se puede entrar
            unirse: () => api.unirse(id).catch(fallar),
            async copiarEnlace() {
                try {
                    await navigator.clipboard.writeText(location.href);
                    avisar('Enlace copiado.');
                } catch {
                    avisar('No se ha podido copiar. Copia la dirección del navegador.');
                }
            }
        }
    );
}

const MOTIVOS = {
    ajena: 'Esa no es tuya',
    energia: 'Sin energía'
};

function vistaPartida({ irA, fallar }, crearPartida, acciones) {
    const tablero = crearTableroVista({ alPulsar });

    // ---------- ELEMENTOS ----------

    const marcador = (jugador) => {
        const nombre = crear('span', { class: 'nombre' });
        const puntos = crear('strong');
        return {
            nombre,
            puntos,
            elemento: crear('div', { class: 'jugador', 'data-dueno': jugador },
                crearMicrobio(jugador), nombre, puntos)
        };
    };
    const marcadores = { 1: marcador(1), 2: marcador(2) };

    const reloj = crear('time', { class: 'reloj' });
    const territorio = crear('div', { class: 'territorio', 'aria-hidden': 'true' },
        crear('span', { 'data-dueno': 1 }), crear('span', { 'data-dueno': 2 }));
    const unidades = Array.from({ length: ENERGIA_MAXIMA }, () => crear('i'));
    const energia = crear('div', { class: 'energia', role: 'meter', 'aria-label': 'Energía',
        'aria-valuemin': 0, 'aria-valuemax': ENERGIA_MAXIMA }, ...unidades);
    const mensaje = crear('p', { class: 'mensaje', role: 'status' });
    const panel = crear('div', { class: 'panel', role: 'status', hidden: true });
    const rendirse = crear('button', {
        class: 'enlace',
        type: 'button',
        onclick: () => confirm('¿Seguro que quieres rendirte?') && partida.rendirse()
    }, 'Rendirse');

    const elemento = crear('section', { class: 'partida' },
        crear('h1', { class: 'oculto' }, 'Partida'),
        crear('div', { class: 'marcador' },
            marcadores[1].elemento, reloj, marcadores[2].elemento),
        territorio,
        crear('div', { class: 'zona-tablero' }, tablero.elemento, panel),
        crear('div', { class: 'pie' }, energia, mensaje, rendirse));

    // ---------- PARTIDA ----------

    let panelActual = '';
    let cargada = false;

    const partida = crearPartida({
        alCambiar() {
            // La primera vez llega con los movimientos ya jugados: sin animar
            if (!cargada) tablero.pintar(partida.leerEstado().tablero);
            cargada = true;
            refrescar();
        },
        alMover({ valido, olas, combo, movimiento }) {
            if (!valido || !cargada) return;
            tablero.animar(olas);
            if (combo > 0 && movimiento.jugador === partida.miJugador()) {
                decir(`Combo: +${combo}`);
            }
            refrescar();
        },
        alFallar: fallar
    });

    async function alPulsar(posicion) {
        const motivo = await partida.pulsar(posicion);
        if (!motivo) return;
        tablero.sacudir(posicion);
        if (MOTIVOS[motivo]) decir(MOTIVOS[motivo]);
    }

    let borrarMensaje = null;
    function decir(texto) {
        mensaje.textContent = texto;
        clearTimeout(borrarMensaje);
        borrarMensaje = setTimeout(() => { mensaje.textContent = ''; }, 1600);
    }

    // ---------- DIBUJO ----------

    // Se llama diez veces por segundo, para el reloj y la energía
    function refrescar() {
        const datos = partida.leerPartida();
        if (!datos) return;

        const estado = partida.leerEstado();
        const ms = partida.ms();
        const yo = partida.miJugador();
        const terminada = datos.estado === 'terminada';

        [1, 2].forEach((jugador) => {
            const { nombre, puntos } = marcadores[jugador];
            const perfil = jugador === 1 ? datos.uno : datos.dos;
            nombre.textContent = (perfil?.nombre ?? '...')
                + (yo === jugador && perfil?.nombre !== 'Tú' ? ' (tú)' : '');
            puntos.textContent = terminada
                ? datos[`puntos${jugador}`]
                : calcularPuntos(estado, jugador);
            territorio.children[jugador - 1].style.flexGrow = contarCasillas(estado.tablero, jugador);
        });

        const segundos = Math.ceil((DURACION - Math.min(DURACION, Math.max(0, ms))) / 1000);
        reloj.textContent = `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`;
        reloj.classList.toggle('urgente', segundos <= 10 && !terminada);

        pintarEnergia(estado, yo, ms);
        rendirse.hidden = !yo || datos.estado !== 'jugando' || ms < 0;
        pintarPanel(datos, yo, ms);
    }

    function pintarEnergia(estado, yo, ms) {
        energia.hidden = !yo;
        if (!yo) return;

        const actual = calcularEnergia(estado, yo, Math.max(0, ms));
        const disponible = Math.max(0, actual.energia - partida.enCamino());

        energia.dataset.dueno = yo;
        energia.setAttribute('aria-valuenow', disponible);
        unidades.forEach((unidad, indice) => {
            let llena = indice < disponible ? 1 : 0;
            if (indice === disponible) llena = actual.progreso;
            unidad.style.setProperty('--llena', llena);
        });
    }

    // El panel tapa el tablero: esperando, cuenta atrás o resultado
    function pintarPanel(datos, yo, ms) {
        let clave = '';
        if (datos.estado === 'esperando') clave = yo ? 'esperando' : 'libre';
        else if (datos.estado === 'terminada') clave = 'final';
        else if (ms < 0) clave = `cuenta-${Math.ceil(-ms / 1000)}`;
        else if (ms >= DURACION) clave = 'contando';

        if (clave === panelActual) return;
        panelActual = clave;
        panel.hidden = !clave;
        panel.className = `panel ${clave.split('-')[0]}`;
        panel.dataset.dueno = clave === 'final' ? datos.ganador : 0;
        panel.replaceChildren(...contenidoDelPanel(clave, datos, yo));
    }

    const boton = (texto, onclick, clase = 'boton') =>
        crear('button', { class: clase, type: 'button', onclick }, texto);

    function contenidoDelPanel(clave, datos, yo) {
        if (clave === 'esperando') {
            return [
                crear('h2', {}, 'Esperando rival'),
                crear('p', {}, 'Tu partida ya aparece en la pantalla de los demás.'),
                boton('Copiar enlace', acciones.copiarEnlace),
                boton('Cancelar', () => irA('/'), 'enlace')
            ];
        }
        if (clave === 'libre') {
            return [
                crear('h2', {}, `${datos.uno.nombre} busca rival`),
                boton('Jugar', acciones.unirse)
            ];
        }
        if (clave.startsWith('cuenta')) {
            return [
                crear('strong', { class: 'numero' }, clave.split('-')[1]),
                yo && crear('p', {}, yo === 1 ? 'Eres el virus verde' : 'Eres la bacteria rosa')
            ].filter(Boolean);
        }
        if (clave === 'contando') return [crear('h2', {}, '¡Tiempo!')];
        if (clave === 'final') {
            return [
                crear('h2', {}, tituloFinal(datos, yo)),
                crear('p', { class: 'resultado' }, textoResultado(datos, yo)),
                boton(yo ? 'Jugar otra' : 'Volver', acciones.otraVez),
                boton('Ver el tablero', () => { panel.hidden = true; }, 'enlace')
            ];
        }
        return [];
    }

    function tituloFinal({ ganador, uno, dos }, yo) {
        if (ganador === 0) return 'Empate';
        if (!yo) return `Gana ${(ganador === 1 ? uno : dos).nombre}`;
        return ganador === yo ? '¡Contagio total!' : 'Te han contagiado';
    }

    // Primero van los puntos de quien mira la pantalla
    function textoResultado({ ganador, puntos1, puntos2 }, yo) {
        const puntos = yo === 2 ? `${puntos2} a ${puntos1}` : `${puntos1} a ${puntos2}`;
        if (!yo || ganador === 0) return puntos;
        return `Has ${ganador === yo ? 'ganado' : 'perdido'} ${puntos}`;
    }

    // ---------- INICIO Y FINAL ----------

    const temporizador = setInterval(refrescar, 100);
    Promise.resolve(partida.iniciar()).catch((error) => {
        fallar(error);
        if (error.codigo === 'no_existe') irA('/');
    });

    return {
        elemento,
        cerrar() {
            clearInterval(temporizador);
            clearTimeout(borrarMensaje);
            tablero.detener();
            partida.cerrar();
        }
    };
}
