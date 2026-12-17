import { LADO, TOTAL_CASILLAS, duenoDe, valorDe } from '../juego/tablero.js';
import { crear } from './dom.js';

const TIEMPO_OLA = 130;

const sinAnimaciones = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// DIBUJO DEL TABLERO
//
//    nombres   cómo se llama a cada jugador al leer la casilla en voz alta
//    recorte   { fila, columna, lado } para enseñar solo un trozo del tablero
//    alPulsar  si no se indica, el tablero es solo para mirar
export function crearTableroVista({
    nombres = { 1: 'virus', 2: 'bacteria' },
    recorte = { fila: 0, columna: 0, lado: LADO },
    alPulsar = null
}) {
    const casillas = new Map(); // posición -> botón
    const pintadas = new Map(); // posición -> número dibujado
    const cola = [];            // olas que faltan por animar
    let animando = null;

    const elemento = crear('div', {
        class: 'tablero',
        style: `--lado: ${recorte.lado}`,
        role: 'group',
        'aria-label': 'Tablero'
    });

    for (let posicion = 0; posicion < TOTAL_CASILLAS; posicion++) {
        const fila = Math.floor(posicion / LADO) - recorte.fila;
        const columna = (posicion % LADO) - recorte.columna;
        if (Math.min(fila, columna) < 0 || Math.max(fila, columna) >= recorte.lado) continue;

        const boton = crear('button', {
            type: 'button',
            class: 'casilla',
            tabindex: casillas.size === 0 && alPulsar ? 0 : -1,
            'data-posicion': posicion,
            // Cada microbio está girado de una manera, para que no parezcan copias
            style: `--giro: ${posicion * 11 % 29 - 14}deg`,
            // pointerdown responde antes que click: en este juego importa
            onpointerdown: (evento) => evento.button === 0 && pulsar(posicion),
            onkeydown: (evento) => usarTeclado(evento, posicion)
        }, crear('span', { class: 'celula' }));

        casillas.set(posicion, boton);
        elemento.append(boton);
    }

    function pulsar(posicion) {
        if (!alPulsar) return;
        enfocar(posicion);
        alPulsar(posicion);
    }

    // Solo una casilla entra en el orden del tabulador; dentro se usan las flechas
    function enfocar(posicion) {
        casillas.forEach((boton, otra) => { boton.tabIndex = otra === posicion ? 0 : -1; });
        casillas.get(posicion).focus({ preventScroll: true });
    }

    function usarTeclado(evento, posicion) {
        const pasos = { ArrowUp: -LADO, ArrowDown: LADO, ArrowLeft: -1, ArrowRight: 1 };
        const esPulsar = evento.key === 'Enter' || evento.key === ' ';
        if (!alPulsar || (!esPulsar && !pasos[evento.key])) return;

        evento.preventDefault();
        if (esPulsar) {
            if (!evento.repeat) pulsar(posicion);
            return;
        }

        const destino = posicion + pasos[evento.key];
        const saltaDeFila = Math.abs(pasos[evento.key]) === 1
            && Math.floor(destino / LADO) !== Math.floor(posicion / LADO);
        if (casillas.has(destino) && !saltaDeFila) enfocar(destino);
    }

    // Solo se tocan las casillas que han cambiado desde el último dibujo
    function dibujar(tablero, explotan = []) {
        casillas.forEach((boton, posicion) => {
            const numero = tablero[posicion];
            if (pintadas.get(posicion) === numero) return;
            pintadas.set(posicion, numero);

            const dueno = duenoDe(numero);
            const valor = valorDe(numero);
            boton.dataset.dueno = dueno;
            boton.dataset.valor = valor;
            boton.firstChild.textContent = valor || '';

            const lugar = `Fila ${Math.floor(posicion / LADO) + 1}, columna ${posicion % LADO + 1}`;
            const contenido = dueno ? `${nombres[dueno]}, ${valor}` : 'vacía';
            boton.setAttribute('aria-label', `${lugar}: ${contenido}`);

            latir(boton, 'crece');
        });

        explotan.filter((posicion) => casillas.has(posicion))
            .forEach((posicion) => latir(casillas.get(posicion), 'explota'));
    }

    // Reinicia una animación CSS quitando y poniendo su clase
    function latir(boton, clase) {
        boton.classList.remove(clase);
        void boton.offsetWidth;
        boton.classList.add(clase);
    }

    // Pone un tablero sin animar, por ejemplo al cargar la partida
    function pintar(tablero) {
        detener();
        dibujar(tablero);
    }

    // Anima una reacción ola a ola. Si se acumulan, va más rápido.
    function animar(olas) {
        if (sinAnimaciones()) {
            pintar(olas.at(-1).tablero);
            return;
        }
        cola.push(...olas);
        if (!animando) siguienteOla();
    }

    function siguienteOla() {
        const ola = cola.shift();
        if (!ola) {
            animando = null;
            return;
        }
        dibujar(ola.tablero, ola.explotan);
        animando = setTimeout(siguienteOla, Math.max(25, TIEMPO_OLA - cola.length * 12));
    }

    function detener() {
        clearTimeout(animando);
        animando = null;
        cola.length = 0;
    }

    // Señala una casilla (en el tutorial) o la sacude si no se puede pulsar
    const senalar = (posicion) =>
        casillas.forEach((boton, otra) => boton.classList.toggle('senalada', otra === posicion));
    const sacudir = (posicion) => latir(casillas.get(posicion), 'sacudida');

    return { elemento, pintar, animar, detener, senalar, sacudir };
}
