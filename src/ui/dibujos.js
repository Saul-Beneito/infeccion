import { crear } from './dom.js';
import letraO from './dibujos/letra-o.svg?raw';
import menu from './dibujos/menu.svg?raw';

// Los SVG van dentro de la página, y no como imagen, para que sus enlaces
// funcionen y usen la letra y los colores de la web.
const leerSvg = (texto) =>
    document.importNode(new DOMParser().parseFromString(texto, 'image/svg+xml').documentElement, true);

export const crearMenu = () => leerSvg(menu);

// El microbio de cada jugador: 1 es el virus y 2 la bacteria
export const crearMicrobio = (dueno) =>
    crear('span', { class: 'microbio', 'data-dueno': dueno, 'aria-hidden': 'true' });

// El nombre del juego, con un virus en lugar de la "ó"
export const crearNombre = () => [
    crear('span', { class: 'oculto' }, 'Infección'),
    crear('span', { 'aria-hidden': 'true' }, 'Infecci', leerSvg(letraO), 'n')
];
