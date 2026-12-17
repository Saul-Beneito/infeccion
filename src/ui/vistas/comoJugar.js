import { LADO, TOTAL_CASILLAS, crearCasilla, reaccionar } from '../../juego/tablero.js';
import {
    COMBO_DESDE, COMBO_MAXIMO, DURACION, ENERGIA_MAXIMA, RECARGA
} from '../../juego/partida.js';
import { crear } from '../dom.js';
import { crearTableroVista } from '../tableroVista.js';

// CÓMO JUGAR: un tutorial para pulsar y, debajo, las reglas.
// El tutorial usa la misma función reaccionar() que el juego de verdad.

// Las lecciones se dibujan como texto: A es tuya, R es del rival y .. vacía
const LECCIONES = [
    {
        titulo: 'Carga',
        texto: 'Los virus verdes son tuyos. Pulsa el que está señalado para sumarle 1.',
        despues: 'Ha pasado de 2 a 3. Con un 3 tiembla: está a punto de explotar.',
        pulsar: 5,
        dibujo: ['.. .. .. ..', '.. A2 .. ..', '.. .. .. ..', '.. .. .. ..']
    },
    {
        titulo: 'Explota',
        texto: 'Al llegar a 4, una casilla explota. Púlsala.',
        despues: 'Se ha vaciado y ha contagiado a sus cuatro vecinas, que ahora son tuyas.',
        pulsar: 5,
        dibujo: ['.. .. .. ..', '.. A3 .. ..', '.. .. .. ..', '.. .. .. ..']
    },
    {
        titulo: 'Contagia',
        texto: 'Las explosiones también roban casillas al rival: las bacterias rosas.',
        despues: 'La bacteria que tenía un 2 ahora es un virus tuyo, y con un 3.',
        pulsar: 5,
        dibujo: ['.. .. .. ..', '.. A3 R2 ..', '.. .. .. ..', '.. .. .. ..']
    },
    {
        titulo: 'Encadena',
        texto: 'Si una vecina llega a 4 también explota, y así sucesivamente.',
        despues: 'Has contagiado a todas las bacterias de un solo toque. Ojo: un 3 tuyo al lado '
            + 'del rival también puede explotar a su favor.',
        pulsar: 5,
        dibujo: ['.. A1 .. ..', '.. A3 R3 R1', '.. A2 R3 ..', '.. .. R1 ..']
    }
];

// El dibujo ocupa la esquina superior izquierda de un tablero normal
const TAMANO = 4;
const aPosicion = (indice) => Math.floor(indice / TAMANO) * LADO + indice % TAMANO;

function leerDibujo(dibujo) {
    const tablero = new Array(TOTAL_CASILLAS).fill(0);
    dibujo.join(' ').split(' ').forEach(([letra, valor], indice) => {
        if (letra !== '.') {
            tablero[aPosicion(indice)] = crearCasilla(letra === 'A' ? 1 : 2, Number(valor));
        }
    });
    return tablero;
}

export function vistaComoJugar() {
    let numero = 0;
    let hecha = false;

    const vista = crearTableroVista({
        nombres: { 1: 'tuya', 2: 'del rival' },
        recorte: { fila: 0, columna: 0, lado: TAMANO },
        alPulsar
    });

    const paso = crear('p', { class: 'nota' });
    const titulo = crear('h2');
    const texto = crear('p', { class: 'explicacion', role: 'status' });
    const siguiente = crear('button', { class: 'boton', type: 'button', onclick: avanzar });
    const repetir = crear('button', {
        class: 'enlace', type: 'button', onclick: () => mostrar(numero)
    }, 'Repetir');

    function mostrar(nuevo) {
        numero = nuevo;
        hecha = false;
        const leccion = LECCIONES[numero];

        paso.textContent = `Lección ${numero + 1} de ${LECCIONES.length}`;
        titulo.textContent = leccion.titulo;
        texto.textContent = leccion.texto;
        siguiente.textContent = numero < LECCIONES.length - 1 ? 'Siguiente' : 'Practicar';
        siguiente.disabled = true;
        repetir.hidden = true;

        vista.pintar(leerDibujo(leccion.dibujo));
        vista.senalar(aPosicion(leccion.pulsar));
    }

    function alPulsar(posicion) {
        const leccion = LECCIONES[numero];
        if (hecha) return;
        if (posicion !== aPosicion(leccion.pulsar)) {
            vista.sacudir(posicion);
            return;
        }

        hecha = true;
        vista.senalar(null);
        vista.animar(reaccionar(leerDibujo(leccion.dibujo), posicion, 1).olas);
        texto.textContent = leccion.despues;
        siguiente.disabled = false;
        repetir.hidden = false;
    }

    function avanzar() {
        if (numero < LECCIONES.length - 1) mostrar(numero + 1);
        else location.hash = '/practica';
    }

    mostrar(0);

    const regla = (nombre, descripcion) => [crear('dt', {}, nombre), crear('dd', {}, descripcion)];

    const elemento = crear('div', { class: 'como-jugar' },
        crear('h1', {}, 'Cómo jugar'),
        crear('section', { class: 'tutorial' },
            vista.elemento,
            crear('div', {}, paso, titulo, texto,
                crear('div', { class: 'acciones' }, siguiente, repetir))),
        crear('section', {},
            crear('h2', {}, 'Las reglas'),
            crear('dl', { class: 'reglas' },
                ...regla('Sin turnos', 'Los dos jugáis a la vez en el mismo tablero. Si pulsáis '
                    + 'al mismo tiempo, cuenta primero el toque que llega antes al servidor.'),
                ...regla('Energía', `Cada toque gasta 1. Puedes guardar hasta ${ENERGIA_MAXIMA} y `
                    + `recuperas 1 cada ${(RECARGA / 1000).toLocaleString('es')} segundos, así que `
                    + 'pulsar sin pensar no sirve.'),
                ...regla('Solo tus casillas', 'No puedes pulsar las vacías ni las del rival. La única '
                    + 'manera de conquistar es explotar.'),
                ...regla('Bordes', 'Lo que una explosión lanza fuera del tablero se pierde.'),
                ...regla('Combo', `Una cadena de ${COMBO_DESDE} explosiones da 1 punto extra, y cada `
                    + `explosión más, otro. El máximo por cadena es ${COMBO_MAXIMO}.`),
                ...regla('Final', `A los ${DURACION / 60000} minutos se suman tus casillas y tus `
                    + 'combos. Si dejas al rival sin casillas, ganas en el acto.'))),
        crear('section', {},
            crear('h2', {}, 'Para ganar'),
            crear('ul', { class: 'consejos' },
                crear('li', {}, 'Explota pronto: con más casillas tienes más sitios donde elegir.'),
                crear('li', {}, 'Junta varios 3 lejos del rival y hazlos saltar de golpe.'),
                crear('li', {}, 'Busca sus 3: si explotas al lado, la cadena pasa a ser tuya.'),
                crear('li', {}, 'No gastes toda la energía. Guarda 1 o 2 para responder.'))));

    return { elemento, cerrar: vista.detener };
}
