/**
 * Sugerencias de búsqueda (reemplaza el <datalist> del navegador, que se ve oscuro y no se puede
 * estilizar). Mientras se escribe muestra una lista clara con lo que coincide; con clic, Enter o
 * las flechas se elige. Al elegir, el campo toma el valor y se dispara «change», igual que con el
 * datalist, así que el código que ya escuchaba ese evento sigue funcionando.
 *
 * @param {HTMLInputElement} campo
 * @param {() => Array<{ valor: string, nombre?: string, detalle?: string }>} obtener opciones al momento
 */
const MAX = 40;

const normalizar = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const escapar = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Resalta las palabras buscadas dentro del texto */
function resaltar(texto, palabras) {
  let html = escapar(texto);
  for (const p of palabras) {
    if (!p) continue;
    const i = normalizar(texto).indexOf(p);
    if (i < 0) continue;
    const parte = escapar(texto.slice(i, i + p.length));
    html = html.replace(parte, `<mark>${parte}</mark>`);
  }
  return html;
}

export function conectarSugerencias(campo, obtener) {
  if (!campo || campo.dataset.sugerencias) return;
  campo.dataset.sugerencias = '1';
  campo.removeAttribute('list');
  campo.setAttribute('autocomplete', 'off');
  campo.setAttribute('role', 'combobox');
  campo.setAttribute('aria-autocomplete', 'list');
  const lista = document.createElement('ul');
  lista.className = 'sug-lista';
  lista.setAttribute('role', 'listbox');
  lista.id = `${campo.id || 'campo'}-sugerencias`;
  lista.hidden = true;
  campo.setAttribute('aria-controls', lista.id);
  let actuales = [];
  let activo = -1;

  // Dentro del diálogo si el campo está en uno (para quedar por encima); si no, en <body>
  const contenedor = () => campo.closest('dialog') || document.body;

  const ubicar = () => {
    const r = campo.getBoundingClientRect();
    lista.style.left = `${r.left}px`;
    lista.style.top = `${r.bottom + 6}px`;
    lista.style.width = `${Math.max(r.width, 260)}px`;
  };

  const cerrar = () => { lista.hidden = true; activo = -1; campo.setAttribute('aria-expanded', 'false'); };

  const marcar = (i) => {
    activo = i;
    [...lista.children].forEach((li, k) => li.setAttribute('aria-selected', k === i ? 'true' : 'false'));
    lista.children[i]?.scrollIntoView({ block: 'nearest' });
  };

  const elegir = (op) => {
    campo.value = op.valor;
    cerrar();
    campo.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const mostrar = () => {
    const palabras = normalizar(campo.value).split(/\s+/).filter(Boolean);
    if (!palabras.length) { cerrar(); return; }
    actuales = (obtener() || [])
      .filter((op) => { const t = normalizar(op.valor); return palabras.every((p) => t.includes(p)); })
      .sort((a, b) => Number(normalizar(b.nombre || b.valor).startsWith(palabras[0])) - Number(normalizar(a.nombre || a.valor).startsWith(palabras[0])))
      .slice(0, MAX);
    if (!actuales.length) {
      lista.innerHTML = '<li class="sug-vacio">Sin coincidencias</li>';
    } else {
      lista.innerHTML = actuales.map((op, i) => `
        <li class="sug-item" role="option" data-i="${i}" aria-selected="false">
          <span class="sug-nombre">${resaltar(op.nombre || op.valor, palabras)}</span>
          ${op.detalle ? `<span class="sug-detalle">${resaltar(op.detalle, palabras)}</span>` : ''}
        </li>`).join('');
    }
    const c = contenedor();
    if (lista.parentElement !== c) c.append(lista);
    ubicar();
    lista.hidden = false;
    campo.setAttribute('aria-expanded', 'true');
    activo = -1;
  };

  campo.addEventListener('input', mostrar);
  campo.addEventListener('focus', () => { if (campo.value.trim()) mostrar(); });
  campo.addEventListener('blur', () => setTimeout(cerrar, 150));
  campo.addEventListener('keydown', (ev) => {
    if (lista.hidden || !actuales.length) return;
    if (ev.key === 'ArrowDown') { ev.preventDefault(); marcar(Math.min(activo + 1, actuales.length - 1)); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); marcar(Math.max(activo - 1, 0)); }
    else if (ev.key === 'Enter') {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      elegir(actuales[activo >= 0 ? activo : 0]);
    } else if (ev.key === 'Escape') { ev.stopPropagation(); cerrar(); }
  }, true); // en captura: va antes que los Enter que ya tenía el campo
  // mousedown (antes del blur) para que el clic alcance a elegir
  lista.addEventListener('mousedown', (ev) => {
    const li = ev.target.closest('.sug-item');
    if (!li) return;
    ev.preventDefault();
    elegir(actuales[Number(li.dataset.i)]);
  });
  window.addEventListener('resize', () => { if (!lista.hidden) ubicar(); });
  window.addEventListener('scroll', () => { if (!lista.hidden) ubicar(); }, true);
}
