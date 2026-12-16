// Crea un elemento HTML. Los textos se añaden siempre como texto, nunca como
// HTML, así que un nombre de usuario con etiquetas no puede colar código.
//
//    crear('button', { class: 'boton', onclick: jugar }, 'Jugar')
export function crear(etiqueta, atributos = {}, ...hijos) {
    const elemento = document.createElement(etiqueta);

    Object.entries(atributos).forEach(([nombre, valor]) => {
        if (nombre.startsWith('on')) elemento[nombre] = valor;
        else if (valor === true) elemento.setAttribute(nombre, '');
        else if (valor !== false && valor != null) elemento.setAttribute(nombre, valor);
    });

    elemento.append(...hijos.filter((hijo) => hijo != null));
    return elemento;
}
