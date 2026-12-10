/**
 * /impacto — Monitoreo de servicios y servidores.
 *
 * Muestra cada servicio con sus servidores, la función de cada uno y qué le pasa al servicio
 * si cae; el estado actual según Monitoreo; y una simulación de caídas (no modifica nada).
 * Vistas: tarjetas, servicios en 3D y el centro de datos en 3D con todos los servidores del
 * inventario (físicos en sus racks y virtuales como computadoras) y su ficha técnica.
 * Los administradores registran servicios, los servidores de cada servicio y servidores nuevos.
 * También descarga el reporte de caídas reales en Excel.
 * El DOM se construye con nodos de texto (nunca innerHTML con datos).
 */
import { apiJson } from '../dominios/ui-system/apiFetch.js';
import { confirmAction } from '../dominios/ui-system/modalConfirm.js';
import { pedirTexto } from '../dominios/ui-system/modalTexto.js';
import { rackNumeradoDesdeArriba } from '../dominios/hosts/gabineteRack.js';
import { conectarSugerencias } from '../dominios/ui-system/sugerencias.js';

const $ = (sel) => document.querySelector(sel);
const toast = (msg, tipo = 'info', ms) => window.showToast?.(msg, tipo, ms);
const enc = encodeURIComponent;
const INTERVALO_MS = 30000;

const NIVEL = {
  TOTAL: { texto: 'Deja de funcionar', largo: 'Si cae, el servicio deja de funcionar', clase: 'total' },
  PARCIAL: { texto: 'Funciona parcial', largo: 'Si cae, el servicio funciona parcialmente', clase: 'parcial' },
  NINGUNO: { texto: 'Sigue funcionando', largo: 'Si cae, el servicio sigue funcionando', clase: 'ninguno' },
  SIN_DEFINIR: { texto: 'Por definir', largo: 'Falta confirmar qué pasa si cae', clase: 'sin-definir' },
};
const ESTADO_SERVICIO = {
  FUNCIONA: { texto: 'Funciona', clase: 'funciona' },
  PARCIAL: { texto: 'Funciona parcial', clase: 'parcial' },
  NO_FUNCIONA: { texto: 'Deja de funcionar', clase: 'no-funciona' },
  REVISAR: { texto: 'Revisar', clase: 'revisar' },
};

/** Elemento DOM: h('p', { class: 'x', onClick: fn }, 'texto', otroNodo) */
function h(tag, attrs = {}, ...hijos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  const agregar = (lista) => {
    for (const x of lista) {
      if (x === null || x === undefined || x === false) continue;
      if (Array.isArray(x)) agregar(x);
      else e.append(x instanceof Node ? x : document.createTextNode(String(x)));
    }
  };
  agregar(hijos);
  return e;
}

const json = (metodo, cuerpo) => ({
  method: metodo,
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
  body: JSON.stringify(cuerpo ?? {}),
});

const st = {
  esAdmin: false,
  datos: null, // respuesta de GET /api/impacto
  servidorPorId: new Map(),
  idPorEtiqueta: new Map(),
  servicioSel: null,
  simulados: [],
  simulacion: null,
  vista: leerVista(), // 'centro' (centro de datos 3D) | '3d' (servicios 3D)
  vista3d: null, // instancia de impacto3d.js
  el3d: null, // contenedor persistente de la vista 3D
  sel3d: null, // { serviceId, componentId } elegido en 3D
  editando: null, // { tipo: 'servicio'|'componente', id }
  // Centro de datos 3D
  inventario: null, // { fisicos: {racks, servers}, virtuales: {racks, servers} } de /api/data
  inventarioEn: 0,
  centro3d: null,
  elCentro: null,
  selCentro: null, // id del servidor con la ficha abierta
};

// ── Utilidades de datos ────────────────────────────────────────────────────
const servidor = (id) => st.servidorPorId.get(String(id));
const nombre = (id) => servidor(id)?.name || `#${id}`;

/** Etiqueta única de un servidor para los buscadores: NOMBRE · IP · host/rack */
function etiquetaServidor(s) {
  const ip = String(s.ip || '').split(/[\s,;]+/).find(Boolean);
  return [s.name, ip, s.type === 'fisicos' ? (s.rack || 'Físico') : (s.rack ? `VM en ${s.rack}` : 'VM')].filter(Boolean).join(' · ');
}

function idDesdeTexto(texto) {
  const t = String(texto || '').trim();
  if (st.idPorEtiqueta.has(t)) return st.idPorEtiqueta.get(t);
  const coincidencias = st.datos.servers.filter((s) => s.name.toLowerCase() === t.toLowerCase());
  return coincidencias.length === 1 ? coincidencias[0].id : null;
}

function ubicacion(s) {
  if (!s) return '';
  if (s.type === 'fisicos') return s.rack ? `Físico · ${s.rack}` : 'Físico';
  const host = st.datos.hosts[s.id];
  return s.rack ? `VM en ${s.rack}${host ? '' : ' (ese host no está en Físicos)'}` : 'VM sin host';
}

// Todos los servidores se muestran en línea: la página sirve para simular caídas
function pildoraEnLinea() {
  return h('span', { class: 'imp-mon imp-mon--up' }, h('span', { class: 'imp-mon__punto', 'aria-hidden': 'true' }), 'En línea');
}

function pildoraNivel(nivel) {
  const n = NIVEL[nivel] || NIVEL.SIN_DEFINIR;
  return h('span', { class: `imp-nivel imp-nivel--${n.clase}`, title: n.largo }, n.texto);
}

const MOTIVO = {
  CAIDO: () => 'caído',
  HOST: (por) => `cae con su host ${nombre(por)}`,
  ARRASTRE: (por) => `cae con ${nombre(por)}`,
};
const textoCaida = (c) => (MOTIVO[c.motivo] || MOTIVO.CAIDO)(c.por);

// ── Carga ──────────────────────────────────────────────────────────────────
async function cargar({ silencioso = false } = {}) {
  try {
    const d = await apiJson('/api/impacto');
    st.datos = d;
    st.servidorPorId = new Map(d.servers.map((s) => [String(s.id), s]));
    rellenarBuscador();
    if (!st.servicioSel || !d.services.some((s) => s.id === st.servicioSel)) st.servicioSel = d.services[0]?.id || null;
    $('#imp-hora').textContent = `Monitoreo ${new Date(d.generatedAt).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false })} · EN TIEMPO REAL`;
    render();
    if (st.simulados.length) await simular();
    if (st.vista === 'centro') { await cargarInventario(); actualizarCentro(); }
  } catch (err) {
    if (silencioso) return;
    $('#imp-detalle').replaceChildren(h('p', { class: 'imp-error' }, err?.message || 'No se pudo cargar la información'));
  }
}

/** Opciones de los buscadores: cada servidor con su tipo, IP y ubicación */
function rellenarBuscador() {
  st.idPorEtiqueta = new Map();
  st.opcionesServidores = [];
  const vistas = new Set();
  for (const s of [...st.datos.servers].sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))) {
    let etq = etiquetaServidor(s);
    if (vistas.has(etq)) etq = `${etq} · #${s.id}`;
    vistas.add(etq);
    st.idPorEtiqueta.set(etq, s.id);
    st.opcionesServidores.push({ valor: etq, nombre: s.name, detalle: [s.type === 'fisicos' ? 'Servidor físico' : 'Máquina virtual', ...etq.split(' · ').slice(1)].join(' · ') });
  }
}
const opcionesServidores = () => st.opcionesServidores || [];

/** Mesas del centro de datos (los letreros): llevan la cámara a sus computadoras */
function opcionesMesas() {
  st.mesaPorEtiqueta = new Map();
  if (!st.inventario) return [];
  return hostsVirtuales().map((m) => {
    const valor = `Mesa ${m.name}`;
    st.mesaPorEtiqueta.set(valor, m);
    return { valor, nombre: m.name, detalle: `Mesa · ${m.vms.length} máquina${m.vms.length === 1 ? '' : 's'} virtual${m.vms.length === 1 ? '' : 'es'}` };
  });
}

// ── Render ─────────────────────────────────────────────────────────────────
function render() {
  renderDetalle();
  if (st.vista === '3d') actualizar3D();
  if (st.vista === 'centro') actualizarCentro();
}

/**
 * Barra de servicios (reemplaza la lista lateral): elegir el servicio, ver cuántos servidores tiene
 * y cómo queda con la simulación, y para administradores crear, editar, eliminar y agregar servidores.
 */
function barraServicios() {
  if (!st.esAdmin) return null;
  // En Servicios 3D el servicio se elige con clic en su rack o con «Acercar a un servicio»
  const s = st.vista === '3d' ? st.datos.services.find((x) => x.id === st.servicioSel) : null;
  return h('div', { class: 'imp-barra-servicios' },
    h('div', { class: 'imp-acciones imp-barra-servicios__acciones' },
      h('button', { type: 'button', class: 'btn btn-primary imp-btn-sm', onClick: () => abrirServicio(null) }, '+ Nuevo servicio'),
      s ? h('button', { type: 'button', class: 'btn btn-secondary imp-btn-sm', onClick: () => abrirServicio(s) }, 'Editar') : null,
      s ? h('button', { type: 'button', class: 'btn btn-danger imp-btn-sm', onClick: () => eliminarServicio(s) }, 'Eliminar') : null,
      s ? h('button', { type: 'button', class: 'btn btn-secondary imp-btn-sm', onClick: () => abrirComponente(s, null) }, '+ Agregar servidor') : null));
}

function renderDetalle() {
  const cont = $('#imp-detalle');
  if (st.vista === 'centro') {
    // El centro de datos muestra todo el inventario: no depende del servicio elegido
    const partesCentro = [
      h('div', { class: 'imp-seccion__cabecera' },
        h('h3', {}, 'Centro de datos', st.inventario ? h('span', { class: 'imp-detalle__desc' }, ` · ${contarInventario()}`) : null),
        h('div', { class: 'imp-acciones' }, selectorVista())),
      barraServicios(),
      bloqueCentro(),
    ].filter(Boolean);
    if (st.elCentro.parentElement === cont) {
      for (const n of [...cont.childNodes]) if (n !== st.elCentro) n.remove();
      st.elCentro.before(...partesCentro.slice(0, -1));
    } else {
      cont.replaceChildren(...partesCentro);
    }
    return;
  }
  const partes = [
    h('div', { class: 'imp-seccion__cabecera' },
      h('h3', {}, 'Servicios 3D', h('span', { class: 'imp-detalle__desc' }, ' · cada servicio es un rack con sus servidores')),
      h('div', { class: 'imp-acciones' }, selectorVista())),
    barraServicios(),
    bloqueVista3D(),
  ].filter(Boolean);
  // La vista 3D no se saca de la página al redibujar: así no se mueve la pantalla,
  // no se pierde la pantalla completa y la escena sigue tal cual
  const i = partes.indexOf(st.el3d);
  if (i >= 0 && st.el3d.parentElement === cont) {
    for (const n of [...cont.childNodes]) if (n !== st.el3d) n.remove();
    st.el3d.before(...partes.slice(0, i));
    st.el3d.after(...partes.slice(i + 1));
  } else {
    cont.replaceChildren(...partes);
  }
}

/** Resultado de la simulación para un servicio (null si no se simula nada) */
const simulacionDe = (serviceId) => st.simulacion?.servicios.find((x) => x.serviceId === serviceId) || null;

/** Aviso sobre las tarjetas: cómo queda el servicio con la caída simulada */
function bloqueSimulacionServicio(s) {
  const sim = simulacionDe(s.id);
  if (!sim) return null;
  const e = ESTADO_SERVICIO[sim.estado] || ESTADO_SERVICIO.FUNCIONA;
  // Qué sigue en pie del servicio (si el servicio no cae del todo)
  const idsCaidos = new Set(sim.componentesCaidos.map((c) => String(c.serverId)));
  const arrastrados = sim.estado === 'NO_FUNCIONA' ? [] : sim.componentesCaidos.filter((c) => c.caida.motivo === 'ARRASTRE');
  const enPie = sim.estado === 'NO_FUNCIONA' ? [] : (s.components || []).filter((c) => !idsCaidos.has(String(c.serverId)));
  const titulo = {
    NO_FUNCIONA: `${s.name} deja de funcionar`,
    PARCIAL: `${s.name} sigue funcionando, con limitaciones`,
    REVISAR: `${s.name}: falta confirmar el efecto de esta caída`,
    FUNCIONA: `${s.name} sigue funcionando`,
  }[sim.estado] || s.name;
  return h('div', { class: `imp-sim-aviso imp-sim-aviso--${e.clase}`, role: 'status' },
    h('p', { class: 'imp-sim-aviso__titulo' }, h('span', { class: 'imp-sim-aviso__etq' }, 'Simulación'), titulo),
    sim.componentesCaidos.length
      ? h('p', { class: 'imp-sim-aviso__texto' }, `Por la caída de ${sim.componentesCaidos.filter((c) => c.caida.motivo !== 'ARRASTRE').map((c) => nombre(c.serverId)).join(', ')}.`)
      : h('p', { class: 'imp-sim-aviso__texto' }, 'Ningún servidor de este servicio cae con la simulación.'),
    arrastrados.length ? h('p', { class: 'imp-sim-aviso__texto' }, h('strong', {}, 'Dejan de funcionar: '), arrastrados.map((c) => nombre(c.serverId)).join(', '), '.') : null,
    enPie.length ? h('p', { class: 'imp-sim-aviso__texto' }, h('strong', {}, 'Siguen funcionando: '), enPie.map((c) => nombre(c.serverId)).join(', '), '.') : null,
    h('button', { type: 'button', class: 'imp-enlace', onClick: () => quitarSimulaciones() }, 'Quitar simulación'));
}

/** Nombres de servidores a partir de ids de componentes del servicio */
function nombresComponentes(s, ids) {
  return ids.map((id) => s.components.find((x) => String(x.id) === String(id))).filter(Boolean).map((x) => nombre(x.serverId)).join(', ');
}

/**
 * Estado de un servidor del servicio con la simulación. Lo usan las tarjetas y la vista 3D,
 * así las dos muestran siempre lo mismo:
 *   azul el simulado, rojo lo que deja de funcionar (todo si el servicio cae) y verde lo que sigue.
 */
function estadoSimulacion(s, c) {
  const sim = simulacionDe(s.id);
  if (!sim) return { estado: 'ok', clase: '', etiqueta: null, soloEstado: false };
  if (st.simulados.includes(String(c.serverId))) return { estado: 'simulado', clase: ' es-simulado', etiqueta: 'Caída simulada', soloEstado: false };
  const caida = sim.componentesCaidos.find((x) => String(x.serverId) === String(c.serverId));
  if (caida || sim.estado === 'NO_FUNCIONA') {
    const etiqueta = caida && caida.caida.motivo === 'HOST' ? `Deja de funcionar · ${textoCaida(caida.caida)}` : 'Deja de funcionar';
    return { estado: 'caido', clase: ' es-caido', etiqueta, soloEstado: true };
  }
  return { estado: 'ok', clase: ' es-funciona', etiqueta: 'Sigue funcionando', soloEstado: true };
}

// ── Vista 3D ───────────────────────────────────────────────────────────────
function leerVista() {
  try {
    return localStorage.getItem('impacto.vista') === '3d' ? '3d' : 'centro';
  } catch { return 'centro'; }
}

function cambiarVista(v) {
  if (pantallaCompleta) ponerPantallaCompleta(false);
  cancelarMover();
  st.vista = v;
  try { localStorage.setItem('impacto.vista', v); } catch { /* sin almacenamiento: no se recuerda */ }
  render();
}

function selectorVista() {
  const boton = (v, texto) => h('button', {
    type: 'button', class: `imp-vista__op${st.vista === v ? ' es-activa' : ''}`, 'aria-pressed': st.vista === v ? 'true' : 'false',
    onClick: () => { if (st.vista !== v) cambiarVista(v); },
  }, texto);
  return h('div', { class: 'imp-vista', role: 'group', 'aria-label': 'Forma de ver los servidores' },
    boton('centro', 'Centro de datos 3D'), boton('3d', 'Servicios 3D'));
}

const hayWebgl = () => {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(gl);
  } catch { return false; }
};

/** Contenedor persistente: el lienzo WebGL se crea una sola vez y se reutiliza */
function bloqueVista3D() {
  if (!st.el3d) {
    st.el3d = h('div', { class: 'imp3d' },
      h('div', { class: 'imp3d__escena', id: 'imp3d-escena' }),
      h('div', { class: 'imp3d__barra' },
        h('button', { type: 'button', class: 'imp3d__btn', onClick: () => st.vista3d?.encuadrar() }, 'Vista general'),
        // Lista de servicios: al elegir uno se selecciona y la cámara se acerca a su rack
        h('select', {
          class: 'imp3d__btn imp3d__ir', id: 'imp3d-ir', 'aria-label': 'Acercar a un servicio',
          onChange: (ev) => {
            const s = st.datos?.services.find((x) => String(x.id) === ev.currentTarget.value);
            ev.currentTarget.value = '';
            if (!s) return;
            st.servicioSel = s.id; st.sel3d = null; render(); st.vista3d?.enfocarServicio(s.id);
          },
        }),
        h('button', {
          type: 'button', class: 'imp3d__btn', 'aria-pressed': 'false',
          onClick: (ev) => { const on = st.vista3d?.alternarEtiquetas(); ev.currentTarget.setAttribute('aria-pressed', on ? 'true' : 'false'); },
        }, 'Todos los nombres'),
        h('button', {
          type: 'button', class: 'imp3d__btn imp3d__btn--completa', id: 'imp3d-completa', 'aria-pressed': 'false',
          onClick: () => alternarPantallaCompleta(),
        }, 'Pantalla completa'),
        botonDejarSimular()),
      botonVerCaidos(),
      h('div', { class: 'imp3d__aviso-sim', id: 'imp3d-aviso' }),
      h('p', { class: 'imp3d__ayuda' }, 'Arrastra para girar · rueda para acercar · clic en un equipo para ver sus opciones'),
      h('div', { class: 'imp3d__panel', id: 'imp3d-panel', hidden: true }));
    iniciar3D();
  }
  return st.el3d;
}

async function iniciar3D() {
  const escena = st.el3d.querySelector('#imp3d-escena');
  if (!hayWebgl()) {
    escena.replaceChildren(h('p', { class: 'imp3d__aviso' }, 'Este equipo no puede mostrar gráficos 3D (WebGL). Ábrelo desde otro navegador o equipo.'));
    return;
  }
  escena.replaceChildren(h('p', { class: 'imp3d__aviso' }, 'Cargando vista 3D…'));
  try {
    const { crearVista3D } = await import('./impacto3d.js');
    escena.replaceChildren();
    st.vista3d = crearVista3D(escena, {
      onServicio: (id) => { st.servicioSel = id; st.sel3d = null; render(); st.vista3d.enfocarServicio(id); },
      onServidor: (serviceId, componentId) => { st.servicioSel = serviceId; st.sel3d = { serviceId, componentId }; render(); },
      onVacio: () => { if (st.sel3d) { st.sel3d = null; render(); } },
    });
    actualizar3D();
  } catch (err) {
    escena.replaceChildren(h('p', { class: 'imp3d__aviso' }, 'No se pudo cargar la vista 3D. Ábrelo desde otro navegador o equipo.'));
    console.error('[impacto] vista 3D:', err);
  }
}

/** «Dejar de simular caída»: junto a Pantalla completa, solo mientras hay una simulación */
function botonDejarSimular() {
  return h('button', { type: 'button', class: 'imp3d__btn imp3d__btn--peligro', 'data-dejar-sim': '', hidden: true, onClick: () => quitarSimulaciones() }, 'Dejar de simular caída');
}

/** Botón a la izquierda: lleva la cámara a los servidores caídos en la simulación */
function botonVerCaidos() {
  return h('button', { type: 'button', class: 'imp3d__ir-caidos', 'data-ver-caidos': '', hidden: true, onClick: () => verCaidos() }, 'Ver servidores caídos');
}

/** Ids de todo lo que cae con la simulación (incluidos los simulados) */
function idsCaidos() {
  const { estados } = estadosCentro();
  return [...estados.keys()];
}

function verCaidos() {
  if (st.vista === 'centro') {
    st.selCentro = null;
    actualizarCentro();
    st.centro3d?.enfocarVarios(idsCaidos());
  } else {
    const afectado = st.simulacion?.servicios.find((x) => x.estado !== 'FUNCIONA');
    if (afectado) { st.servicioSel = afectado.serviceId; st.sel3d = null; render(); st.vista3d?.enfocarServicio(afectado.serviceId); }
  }
}

/** Muestra u oculta los botones de simulación de una vista 3D */
function actualizarBotonesSim(el) {
  if (!el) return;
  const activa = st.simulados.length > 0;
  const n = activa ? idsCaidos().length : 0;
  el.querySelector('[data-dejar-sim]')?.toggleAttribute('hidden', !activa);
  const ver = el.querySelector('[data-ver-caidos]');
  if (ver) {
    ver.hidden = !activa;
    ver.textContent = `Ver servidores caídos (${n})`;
  }
}

/** Pantalla completa de la vista 3D (el mismo botón entra y sale) */
// Se pone en pantalla completa toda la página y la maqueta la cubre: así las ventanas de
// Editar/Quitar, las confirmaciones y las notificaciones se ven encima sin salir de ella
let pantallaCompleta = false;
function alternarPantallaCompleta() {
  ponerPantallaCompleta(!pantallaCompleta);
}
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape' || document.querySelector('dialog[open], .ui-confirm-overlay')) return;
  if (st.moviendo) { cancelarMover(); return; }
  if (pantallaCompleta) ponerPantallaCompleta(false);
});
function ponerPantallaCompleta(dentro) {
  pantallaCompleta = dentro;
  document.body.classList.toggle('imp3d-abierta', dentro);
  for (const el of [st.el3d, st.elCentro]) {
    el?.classList.toggle('es-completa', dentro && el.isConnected);
    const boton = el?.querySelector('#imp3d-completa, [data-completa]');
    if (boton) {
      boton.textContent = dentro ? 'Salir de pantalla completa' : 'Pantalla completa';
      boton.setAttribute('aria-pressed', dentro ? 'true' : 'false');
    }
  }
}

/** Estado de una tarjeta para la vista 3D (misma función que las tarjetas) */
const estadoTarjeta = (s, c) => estadoSimulacion(s, c).estado;
const ESTADO_RACK = { NO_FUNCIONA: 'caido', PARCIAL: 'limitado', REVISAR: 'limitado', FUNCIONA: 'ok' };

function actualizar3D() {
  if (!st.vista3d || !st.datos) return;
  st.vista3d.actualizar({
    servicioSel: st.servicioSel,
    componenteSel: st.sel3d?.componentId || null,
    servicios: st.datos.services.map((s) => {
      const sim = simulacionDe(s.id);
      return {
        id: s.id,
        name: s.name,
        seleccionado: s.id === st.servicioSel,
        estado: sim ? ESTADO_RACK[sim.estado] || 'ok' : 'ok',
        componentes: [...s.components]
          .sort((a, b) => nombre(a.serverId).localeCompare(nombre(b.serverId), 'es', { numeric: true }))
          .map((c) => ({ id: c.id, serverId: String(c.serverId), nombre: nombre(c.serverId), alsoFails: c.alsoFails || [], estado: estadoTarjeta(s, c) })),
      };
    }),
  });
  renderPanel3D();
  actualizarBotonesSim(st.el3d);
  const ir = st.el3d?.querySelector('#imp3d-ir');
  if (ir) {
    ir.replaceChildren(h('option', { value: '' }, 'Acercar a servicio…'),
      ...st.datos.services.map((x) => h('option', { value: String(x.id) }, x.name)));
    ir.value = '';
  }
  const aviso = st.el3d?.querySelector('#imp3d-aviso');
  const s = st.datos.services.find((x) => x.id === st.servicioSel);
  if (aviso) aviso.replaceChildren(...[s ? bloqueSimulacionServicio(s) : null].filter(Boolean));
}

/** Panel con las mismas opciones que la tarjeta del servidor elegido */
function renderPanel3D() {
  const panel = st.el3d?.querySelector('#imp3d-panel');
  if (!panel) return;
  const s = st.datos.services.find((x) => x.id === st.sel3d?.serviceId);
  const c = s?.components.find((x) => String(x.id) === String(st.sel3d?.componentId));
  if (!c) { panel.hidden = true; panel.replaceChildren(); return; }
  const sv = servidor(c.serverId);
  const simulado = st.simulados.includes(String(c.serverId));
  const { estado, etiqueta, soloEstado } = estadoSimulacion(s, c);
  panel.hidden = false;
  // Node.replaceChildren escribiría «null» como texto: solo se pasan nodos
  panel.replaceChildren(...[
    h('div', { class: 'imp3d__panel-cabecera' },
      h('div', {},
        h('p', { class: 'imp3d__panel-servicio' }, s.name),
        h('h4', { class: 'imp3d__panel-nombre' }, nombre(c.serverId))),
      h('button', { type: 'button', class: 'imp3d__cerrar', 'aria-label': 'Cerrar', onClick: () => { st.sel3d = null; render(); } }, '×')),
    h('p', { class: 'imp-comp__sub' }, [String(sv?.ip || '').split(/[\s,;]+/)[0], ubicacion(sv)].filter(Boolean).join(' · ')),
    h('div', { class: 'imp3d__panel-estados' },
      etiqueta ? h('span', { class: `imp3d__estado imp3d__estado--${estado}` }, etiqueta) : null,
      pildoraEnLinea()),
    h('p', { class: 'imp-comp__rol' }, c.role || 'Función sin describir'),
    // Igual que la tarjeta: durante la simulación, rojo y verde solo muestran su estado
    soloEstado ? null : h('div', { class: 'imp-comp__si-cae' }, h('span', { class: 'imp-comp__etq' }, 'Si cae:'), pildoraNivel(c.impact)),
    !soloEstado && c.impactDetail ? h('p', { class: 'imp-comp__texto' }, c.impactDetail) : null,
    !soloEstado && c.impact !== 'TOTAL' && c.alsoFails?.length
      ? h('p', { class: 'imp-comp__texto' }, h('strong', {}, 'Si cae, también se caen: '), nombresComponentes(s, c.alsoFails)) : null,
    h('div', { class: 'imp-comp__acciones' },
      h('button', {
        type: 'button', class: `btn ${simulado ? 'btn-danger' : 'btn-secondary'} imp-btn-sm`, 'aria-pressed': simulado ? 'true' : 'false',
        onClick: () => alternarSimulado(c.serverId),
      }, simulado ? 'Quitar simulación' : 'Simular caída'),
      st.esAdmin ? h('button', { type: 'button', class: 'imp-enlace', onClick: () => abrirComponente(s, c) }, 'Editar') : null,
      st.esAdmin ? h('button', { type: 'button', class: 'imp-enlace imp-enlace--peligro', onClick: () => eliminarComponente(c) }, 'Quitar') : null),
  ].filter(Boolean));
}

// ── Centro de datos 3D ─────────────────────────────────────────────────────
const CONTENT_TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const RECARGA_INVENTARIO_MS = 60000;
const vacio = (v) => v === null || v === undefined || /^\s*(n\/?a|-+|ninguno)?\s*$/i.test(String(v));

/** Inventario completo (posiciones, marca, modelo, SO…) de Físicos y Virtuales */
async function cargarInventario({ forzar = false } = {}) {
  if (!forzar && st.inventario && Date.now() - st.inventarioEn < RECARGA_INVENTARIO_MS) return;
  const [fisicos, virtuales] = await Promise.all([apiJson('/api/data?type=fisicos'), apiJson('/api/data?type=virtuales')]);
  st.inventario = { fisicos, virtuales };
  st.inventarioEn = Date.now();
}

/** Servidor del inventario (con todos sus campos) por id */
function servidorInventario(id) {
  const k = String(id);
  for (const lista of [st.inventario?.fisicos?.servers, st.inventario?.virtuales?.servers]) {
    const s = (lista || []).find((x) => String(x.id) === k);
    if (s) return s;
  }
  return null;
}

function contarInventario() {
  const f = st.inventario?.fisicos?.servers?.length || 0;
  const v = st.inventario?.virtuales?.servers?.length || 0;
  return `${f} servidores físicos y ${v} máquinas virtuales`;
}

/** Racks en el orden guardado en «Organizar Racks» (Servidores Físicos) y los servidores sin rack */
function racksOrdenados() {
  const racks = [...(st.inventario?.fisicos?.racks || [])].sort((a, b) => String(a.name).localeCompare(String(b.name), 'es', { numeric: true }));
  let orden = null;
  try { orden = JSON.parse(localStorage.getItem('physicalRackOrder') || 'null'); } catch { orden = null; }
  if (Array.isArray(orden)) {
    const pos = new Map(orden.map((n, i) => [n, i]));
    racks.sort((a, b) => (pos.get(a.name) ?? 1e6) - (pos.get(b.name) ?? 1e6));
  }
  const sinRack = (st.inventario?.fisicos?.servers || []).filter((s) => s.rackId == null || s.rackId === '');
  return sinRack.length ? [...racks, { name: 'Sin rack asignado', servers: sinRack }] : racks;
}

/** Hosts de VMs: cada host virtual con sus VMs y el servidor físico que lo aloja */
function hostsVirtuales() {
  const hostDe = st.datos?.hosts || {};
  const hosts = (st.inventario?.virtuales?.racks || []).map((r) => {
    const vms = [...(r.servers || [])].sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es', { numeric: true }));
    const conHost = vms.find((v) => hostDe[v.id]);
    return { name: r.name, fisicoId: conHost ? String(hostDe[conHost.id]) : null, vms };
  });
  const sinHost = (st.inventario?.virtuales?.servers || []).filter((s) => s.rackId == null || s.rackId === '');
  if (sinHost.length) hosts.push({ name: 'VMs sin host', fisicoId: null, vms: sinHost });
  return hosts;
}

/** Estado de cada servidor con la simulación: simulado, caído (y por qué) u operativo */
function estadosCentro() {
  const estados = new Map();
  const motivos = new Map();
  if (st.simulacion) {
    for (const c of st.simulacion.servidoresCaidos || []) { estados.set(String(c.id), 'caido'); motivos.set(String(c.id), c); }
    // Igual que las tarjetas: si un servicio deja de funcionar, todos sus servidores quedan en rojo
    for (const sim of st.simulacion.servicios || []) {
      if (sim.estado !== 'NO_FUNCIONA') continue;
      const s = st.datos.services.find((x) => x.id === sim.serviceId);
      for (const c of s?.components || []) if (!estados.has(String(c.serverId))) estados.set(String(c.serverId), 'caido');
    }
  }
  for (const id of st.simulados) estados.set(String(id), 'simulado');
  return { estados, motivos };
}

function bloqueCentro() {
  if (!st.elCentro) {
    st.elCentro = h('div', { class: 'imp3d imp3d--centro' },
      h('div', { class: 'imp3d__escena', id: 'imp-centro-escena' }),
      h('div', { class: 'imp3d__barra' },
        h('button', { type: 'button', class: 'imp3d__btn', onClick: () => st.centro3d?.encuadrar() }, 'Vista general'),
        h('input', {
          class: 'imp3d__btn imp3d__buscar', id: 'imp-centro-buscar', placeholder: 'Buscar servidor o mesa…',
          'aria-label': 'Buscar un servidor o una mesa', autocomplete: 'off',
          onChange: (ev) => {
            if (!ev.currentTarget.value.trim()) return;
            const mesa = st.mesaPorEtiqueta?.get(ev.currentTarget.value.trim());
            if (mesa) {
              ev.currentTarget.value = '';
              st.selCentro = null;
              actualizarCentro();
              st.centro3d?.enfocarVarios(mesa.vms.map((v) => v.id));
              return;
            }
            const id = idDesdeTexto(ev.currentTarget.value);
            if (!id) { toast('Elige el servidor de la lista', 'warning'); return; }
            ev.currentTarget.value = '';
            abrirFichaCentro(id);
          },
        }),
        h('button', {
          type: 'button', class: 'imp3d__btn', 'aria-pressed': 'false',
          onClick: (ev) => { const on = st.centro3d?.alternarEtiquetas(); ev.currentTarget.setAttribute('aria-pressed', on ? 'true' : 'false'); },
        }, 'Todos los nombres'),
        h('button', { type: 'button', class: 'imp3d__btn imp3d__btn--completa', 'data-completa': '', 'aria-pressed': 'false', onClick: () => alternarPantallaCompleta() }, 'Pantalla completa'),
        h('button', {
          type: 'button', class: 'imp3d__btn', id: 'imp-centro-btn-servicios', 'aria-pressed': 'false', 'aria-controls': 'imp-centro-servicios',
          onClick: () => alternarListaServicios(),
        }, 'Lista de servicios'),
        botonDejarSimular()),
      h('div', { class: 'imp3d__servicios', id: 'imp-centro-servicios', hidden: true, role: 'region', 'aria-label': 'Lista de servicios' }),
      botonVerCaidos(),
      h('div', { class: 'imp3d__leyenda' },
        h('span', {}, h('i', { class: 'imp3d__punto imp3d__punto--ok' }), 'Operativo'),
        h('span', {}, h('i', { class: 'imp3d__punto imp3d__punto--caido' }), 'Fuera de servicio (simulación)'),
        h('span', {}, h('i', { class: 'imp3d__punto imp3d__punto--simulado' }), 'Caída simulada'),
        h('span', {}, 'Racks: servidores físicos · Computadoras: máquinas virtuales')),
      h('p', { class: 'imp3d__ayuda' }, 'Arrastra para girar · rueda para acercar · clic en un servidor o computadora para ver sus detalles'),
      h('aside', { class: 'imp3d__ficha', id: 'imp-centro-ficha', hidden: true, 'aria-label': 'Detalles del servidor' }),
      h('div', { class: 'imp3d__mover', id: 'imp-centro-mover', hidden: true, role: 'status' },
        h('p', { class: 'imp3d__mover-texto', id: 'imp-centro-mover-texto' }),
        h('input', {
          class: 'imp-input imp3d__mover-buscar', id: 'imp-centro-mover-buscar', placeholder: 'o escribe la mesa…', autocomplete: 'off',
          'aria-label': 'Buscar la mesa de destino',
          onChange: (ev) => {
            const nombreMesa = ev.currentTarget.value.replace(/^Mesa /, '').trim();
            ev.currentTarget.value = '';
            if (destinosMover().some((m) => m.name === nombreMesa)) { st.centro3d?.resaltarMesa(nombreMesa); confirmarMover(nombreMesa); }
            else if (nombreMesa) toast('Elige la mesa de la lista', 'warning');
          },
        }),
        h('button', { type: 'button', class: 'btn btn-secondary imp-btn-sm', onClick: () => cancelarMover() }, 'Cancelar')));
    conectarSugerencias(st.elCentro.querySelector('#imp-centro-mover-buscar'), () => destinosMover().map((m) => ({
      valor: `Mesa ${m.name}`, nombre: m.name, detalle: `Mesa · ${m.vms.length} máquina${m.vms.length === 1 ? '' : 's'} virtual${m.vms.length === 1 ? '' : 'es'}`,
    })));
    conectarSugerencias(st.elCentro.querySelector('#imp-centro-buscar'), () => [...opcionesMesas(), ...opcionesServidores()]);
    iniciarCentro();
  }
  return st.elCentro;
}

async function iniciarCentro() {
  const escena = st.elCentro.querySelector('#imp-centro-escena');
  if (!hayWebgl()) {
    escena.replaceChildren(h('p', { class: 'imp3d__aviso' }, 'Este equipo no puede mostrar gráficos 3D (WebGL). Ábrelo desde otro navegador o equipo.'));
    return;
  }
  escena.replaceChildren(h('p', { class: 'imp3d__aviso' }, 'Cargando el centro de datos…'));
  try {
    const [{ crearCentroDatos3D }] = await Promise.all([import('./centroDatos3d.js'), cargarInventario()]);
    escena.replaceChildren();
    st.centro3d = crearCentroDatos3D(escena, {
      onServidor: (id) => abrirFichaCentro(id),
      onVacio: () => { if (st.selCentro) { st.selCentro = null; actualizarCentro(); } },
    });
    renderDetalle();
    actualizarCentro();
  } catch (err) {
    escena.replaceChildren(h('p', { class: 'imp3d__aviso' }, 'No se pudo cargar el centro de datos. Ábrelo desde otro navegador o equipo.'));
    console.error('[impacto] centro de datos:', err);
  }
}

function actualizarCentro() {
  if (!st.centro3d || !st.inventario || !st.datos) return;
  st.centro3d.actualizar({ racks: racksOrdenados(), hosts: hostsVirtuales(), estados: estadosCentro().estados, seleccion: st.selCentro });
  aplicarMarcaServicio();
  if (!st.elCentro.querySelector('#imp-centro-servicios').hidden) pintarListaServicios();
  renderFichaCentro();
  actualizarBotonesSim(st.elCentro);
}

// ── Lista de servicios: al elegir uno, sus servidores se marcan con su color y un cable aéreo ──
const COLORES_SERVICIO = ['#a855f7', '#f97316', '#06b6d4', '#ec4899', '#eab308', '#14b8a6', '#6366f1', '#84cc16', '#f43f5e', '#0ea5e9'];
const colorServicio = (s) => COLORES_SERVICIO[Math.max(0, st.datos.services.findIndex((x) => x.id === s.id)) % COLORES_SERVICIO.length];
const idsServicio = (s) => [...new Set(s.components.map((c) => String(c.serverId)))];

function alternarListaServicios() {
  const panel = st.elCentro.querySelector('#imp-centro-servicios');
  panel.hidden = !panel.hidden;
  st.elCentro.querySelector('#imp-centro-btn-servicios').setAttribute('aria-pressed', panel.hidden ? 'false' : 'true');
  if (!panel.hidden) pintarListaServicios();
}

function pintarListaServicios() {
  const panel = st.elCentro.querySelector('#imp-centro-servicios');
  const servicios = st.datos?.services || [];
  panel.replaceChildren(
    h('div', { class: 'imp3d__servicios-cabecera' },
      h('strong', {}, `Servicios (${servicios.length})`),
      st.servicioMarcado ? h('button', { type: 'button', class: 'imp-enlace', onClick: () => marcarServicio(null) }, 'Quitar marca') : null),
    servicios.length
      ? h('ul', { class: 'imp3d__servicios-lista' }, servicios.map((s) => {
        const n = idsServicio(s).length;
        const activo = st.servicioMarcado === s.id;
        const boton = h('button', {
          type: 'button', class: 'imp3d__servicio-item', 'aria-pressed': activo ? 'true' : 'false',
          onClick: () => marcarServicio(activo ? null : s.id),
        },
        h('i', { class: 'imp3d__servicio-color', 'aria-hidden': 'true' }),
        h('span', { class: 'imp3d__servicio-nombre' }, s.name),
        h('span', { class: 'imp3d__servicio-n' }, `${n} servidor${n === 1 ? '' : 'es'}`));
        boton.style.setProperty('--color-servicio', colorServicio(s)); // por CSSOM: lo permite la CSP
        return h('li', {}, boton);
      }))
      : h('p', { class: 'imp-comp__texto' }, 'No hay servicios registrados.'));
}

function marcarServicio(serviceId) {
  st.servicioMarcado = serviceId;
  aplicarMarcaServicio();
  const s = st.datos.services.find((x) => x.id === serviceId);
  if (s) {
    const ids = idsServicio(s);
    if (!ids.length) toast(`${s.name} todavía no tiene servidores`, 'info');
    else if (!st.centro3d?.enfocarVarios(ids)) toast(`Los servidores de ${s.name} no están en el centro de datos`, 'warning');
  }
  pintarListaServicios();
}

/** Vuelve a dibujar la marca (por si el servicio cambió o se eliminó) */
function aplicarMarcaServicio() {
  const s = st.servicioMarcado ? st.datos.services.find((x) => x.id === st.servicioMarcado) : null;
  if (!s) st.servicioMarcado = null;
  st.centro3d?.marcarServicio(s ? idsServicio(s) : null, s ? colorServicio(s) : null);
}

/** «Detalles de servidor»: acerca la cámara y abre la ficha al costado */
function abrirFichaCentro(id) {
  st.selCentro = String(id);
  actualizarCentro();
  if (!st.centro3d?.enfocar(id)) toast('Ese servidor no está en el centro de datos', 'warning');
}

// ── Editar el nombre de un servidor o máquina virtual ──────────────────────
// Se guarda en el inventario (como al editar en Servidores Físicos o Virtuales): cambia en todo el sistema.
async function renombrarServidor(id) {
  const inv = servidorInventario(id);
  if (!inv) return;
  const actual = inv.nombre || nombre(id);
  const nuevo = (await pedirTexto({ titulo: 'Editar nombre', etiqueta: `Nuevo nombre de «${actual}»`, valor: actual, textoAceptar: 'Guardar', maxLength: 120 }))?.trim();
  if (!nuevo || nuevo === actual) return;
  // Nombres repetidos confunden a Monitoreo (busca cada equipo por su nombre)
  const repetido = st.datos.servers.find((x) => String(x.id) !== String(id) && x.name.toLowerCase() === nuevo.toLowerCase());
  if (repetido) { toast(`Ya existe un equipo llamado ${repetido.name}`, 'warning'); return; }
  const hostDe = st.datos.hosts || {};
  const vmsAntes = Object.values(hostDe).filter((h) => String(h) === String(id)).length;
  const datos = { nombre: nuevo };
  if (inv.serverLabel && inv.serverLabel === actual) datos.server_label = nuevo;
  try {
    await apiJson(`/api/servers/${enc(id)}`, json('PUT', datos));
    await cargarInventario({ forzar: true });
    await cargar({ silencioso: true });
    toast(`Nombre cambiado: ${actual} → ${nuevo}`, 'success', 3000);
    // Las VMs reconocen a su servidor físico por el nombre o el hostname del host
    const vmsDespues = Object.values(st.datos.hosts || {}).filter((h) => String(h) === String(id)).length;
    if (vmsDespues < vmsAntes) toast(`Sus máquinas virtuales tienen como host «${actual}»: ya no coinciden con el nuevo nombre`, 'warning', 7000);
  } catch (err) {
    toast(err?.message || 'No se pudo cambiar el nombre', 'error');
  }
}

/** «Qué hace» de un equipo que no está en ningún servicio: su descripción (Software) en el inventario */
async function editarQueHace(id) {
  const inv = servidorInventario(id);
  if (!inv) return;
  const actual = vacio(inv.software) ? '' : String(inv.software);
  const nuevo = (await pedirTexto({
    titulo: 'Qué hace', etiqueta: `Qué hace ${inv.nombre || nombre(id)}`, valor: actual, textoAceptar: 'Guardar', maxLength: 300,
  }))?.trim();
  if (!nuevo || nuevo === actual) return;
  try {
    await apiJson(`/api/servers/${enc(id)}`, json('PUT', { software: nuevo }));
    await cargarInventario({ forzar: true });
    await cargar({ silencioso: true });
    toast('Se guardó qué hace', 'success', 3000);
  } catch (err) {
    toast(err?.message || 'No se pudo guardar', 'error');
  }
}

// ── Mover una máquina virtual a otra mesa (otro host) ──────────────────────
// Se guarda en el inventario (igual que arrastrarla en Servidores Virtuales), así que cambia en
// todo el sistema: Servidores Virtuales, los servicios y quién cae con cada host.
const destinosMover = () => (st.moviendo ? hostsVirtuales().filter((m) => m.name !== st.moviendo.origen && m.name !== 'VMs sin host') : []);

function iniciarMover(id) {
  const inv = servidorInventario(id);
  if (!inv || !st.centro3d) return;
  if (!st.elCentro.querySelector('#imp-centro-servicios').hidden) alternarListaServicios();
  st.moviendo = { id: String(id), origen: inv.rackNorm || inv.rack || 'VMs sin host', nombre: inv.nombre || nombre(id) };
  const barra = st.elCentro.querySelector('#imp-centro-mover');
  st.elCentro.querySelector('#imp-centro-mover-texto').replaceChildren(
    'Mover ', h('strong', {}, st.moviendo.nombre), ` (ahora en ${st.moviendo.origen}): haz clic en la mesa de destino`);
  barra.hidden = false;
  st.centro3d.mover(st.moviendo.origen, (destino) => confirmarMover(destino));
  renderFichaCentro();
}

function cancelarMover() {
  if (!st.moviendo) return;
  st.moviendo = null;
  st.elCentro?.querySelector('#imp-centro-mover')?.setAttribute('hidden', '');
  st.centro3d?.cancelarMover();
  renderFichaCentro();
}

async function confirmarMover(destino) {
  const m = st.moviendo;
  if (!m || st.guardandoMover) return;
  const ok = await confirmAction({
    title: 'Mover máquina virtual',
    message: `¿Mover ${m.nombre} de ${m.origen} a ${destino}? Se actualiza en todo el sistema (Servidores Virtuales y servicios).`,
    confirmText: 'Mover',
  });
  if (!ok) { st.centro3d?.resaltarMesa(null); return; }
  st.guardandoMover = true;
  try {
    await apiJson(`/api/servers/${enc(m.id)}/move`, json('PUT', { rack_norm: destino, rack_raw: destino }));
    cancelarMover();
    await cargarInventario({ forzar: true });
    await cargar({ silencioso: true });
    abrirFichaCentro(m.id);
    toast(`${m.nombre} ahora está en ${destino}`, 'success', 3000);
  } catch (err) {
    toast(err?.message || 'No se pudo mover la máquina virtual', 'error');
  } finally {
    st.guardandoMover = false;
  }
}

const ESTADO_MONITOREO = { UP: 'En línea', DOWN: 'Caído', DEGRADED: 'Degradado', MAINTENANCE: 'Mantenimiento', UNKNOWN: 'Sin monitoreo' };

/** Rango de espacios con la numeración que se ve en el rack («Del 11 al 13») */
function espaciosTexto(s) {
  const pos = Number(s.rackPosition);
  const uds = Math.max(1, Number(s.rackUnits) || 2);
  if (!pos) return 'Sin posición registrada';
  const asc = rackNumeradoDesdeArriba(s.rackNorm || s.rack);
  const arriba = asc ? 43 - pos : pos;
  const abajo = asc ? arriba + uds - 1 : arriba - uds + 1;
  return uds === 1 ? `Espacio ${arriba} (1 espacio)` : `Del ${arriba} al ${abajo} (${uds} espacios)`;
}

function renderFichaCentro() {
  const ficha = st.elCentro?.querySelector('#imp-centro-ficha');
  if (!ficha) return;
  const inv = st.selCentro ? servidorInventario(st.selCentro) : null;
  if (!inv) { ficha.hidden = true; ficha.replaceChildren(); return; }
  // Mientras se elige la mesa de destino, la ficha se oculta para ver todas las mesas
  if (st.moviendo) { ficha.hidden = true; return; }
  const id = String(inv.id);
  const resumen = servidor(id);
  const fisico = inv.type ? inv.type === 'fisicos' : (st.inventario.fisicos.servers || []).some((x) => String(x.id) === id);
  const { estados, motivos } = estadosCentro();
  const estado = estados.get(id) || 'ok';
  const simulado = st.simulados.includes(id);
  const motivo = motivos.get(id);
  const textoEstado = { simulado: 'Caída simulada', caido: motivo ? `Deja de funcionar · ${textoCaida(motivo)}` : 'Deja de funcionar', ok: st.simulacion ? 'Sigue funcionando' : 'Operativo' }[estado];
  // Qué hace: su papel en cada servicio registrado
  const papeles = st.datos.services.flatMap((s) => s.components.filter((c) => String(c.serverId) === id).map((c) => ({ s, c })));
  const fila = (etq, valor) => (vacio(valor) ? null : h('div', { class: 'imp-ficha__fila' }, h('dt', {}, etq), h('dd', {}, String(valor))));
  const hostDe = st.datos.hosts || {};
  const vmsAlojadas = fisico ? (st.inventario.virtuales.servers || []).filter((v) => String(hostDe[v.id]) === id) : [];
  const hostFisico = !fisico && hostDe[id] ? servidor(hostDe[id]) : null;
  ficha.hidden = false;
  ficha.replaceChildren(...[
    h('div', { class: 'imp3d__panel-cabecera' },
      h('div', {},
        h('p', { class: 'imp3d__panel-servicio' }, fisico ? 'Servidor físico' : 'Máquina virtual'),
        h('h4', { class: 'imp3d__panel-nombre' }, resumen?.name || inv.nombre || `#${id}`),
        st.esAdmin ? h('button', { type: 'button', class: 'imp-enlace imp-ficha__renombrar', onClick: () => renombrarServidor(id) }, 'Editar nombre') : null),
      h('button', { type: 'button', class: 'imp3d__cerrar', 'aria-label': 'Cerrar detalles', onClick: () => { st.selCentro = null; actualizarCentro(); } }, '×')),
    h('div', { class: 'imp3d__panel-estados' },
      h('span', { class: `imp3d__estado imp3d__estado--${estado}` }, textoEstado),
      h('span', { class: `imp-mon imp-mon--${String(resumen?.status || 'UNKNOWN').toLowerCase()}` }, h('span', { class: 'imp-mon__punto', 'aria-hidden': 'true' }),
        `Monitoreo: ${ESTADO_MONITOREO[resumen?.status] || 'Sin monitoreo'}`)),
    h('div', { class: 'imp-comp__acciones' },
      h('button', {
        type: 'button', class: `btn ${simulado ? 'btn-danger' : 'btn-secondary'} imp-btn-sm`, 'aria-pressed': simulado ? 'true' : 'false',
        onClick: () => alternarSimulado(id),
      }, simulado ? 'Quitar simulación' : 'Simular caída'),
      st.esAdmin && st.datos.services.length ? h('select', {
        class: 'imp-input imp-ficha__servicio', 'aria-label': 'Agregar este servidor a un servicio',
        onChange: (ev) => {
          const s = st.datos.services.find((x) => String(x.id) === ev.currentTarget.value);
          ev.currentTarget.value = '';
          if (s) abrirComponente(s, null, id);
        },
      }, h('option', { value: '' }, 'Agregar a un servicio…'), ...st.datos.services.map((s) => h('option', { value: String(s.id) }, s.name))) : null,
      st.esAdmin && !fisico ? h('button', {
        type: 'button', class: `btn ${st.moviendo?.id === id ? 'btn-primary' : 'btn-secondary'} imp-btn-sm`, 'aria-pressed': st.moviendo?.id === id ? 'true' : 'false',
        onClick: () => (st.moviendo?.id === id ? cancelarMover() : iniciarMover(id)),
      }, 'Mover a otra mesa') : null),
    simulado ? h('button', {
      type: 'button', class: 'imp-enlace', onClick: () => descargarReporte({ origen: 'simulacion' }),
    }, 'Descargar reporte de simulaciones (Excel)') : null,
    h('div', { class: 'imp-ficha__titulo-fila' },
      h('h5', { class: 'imp-ficha__titulo' }, 'Qué hace'),
      // Sin servicios, «qué hace» es su descripción (campo Software del inventario)
      st.esAdmin && !papeles.length ? h('button', { type: 'button', class: 'imp-enlace imp-ficha__editar', onClick: () => editarQueHace(id) }, 'Editar') : null),
    papeles.length
      ? h('ul', { class: 'imp-ficha__papeles' }, papeles.map(({ s, c }) => h('li', {},
        h('strong', {}, s.name), ` · ${c.role || 'Función sin describir'} · `, pildoraNivel(c.impact),
        // En un servicio, «qué hace» es su función ahí: se edita en el formulario de ese servicio
        st.esAdmin ? h('button', { type: 'button', class: 'imp-enlace imp-ficha__editar', onClick: () => abrirComponente(s, c) }, 'Editar') : null,
        c.impactDetail ? h('p', { class: 'imp-comp__texto' }, c.impactDetail) : null)))
      : h('p', { class: 'imp-comp__texto' }, vacio(inv.software) ? 'No está registrado en ningún servicio.' : `${inv.software} (no está registrado en ningún servicio)`),
    h('h5', { class: 'imp-ficha__titulo' }, 'Ubicación'),
    h('dl', { class: 'imp-ficha__datos' }, ...[
      fisico ? fila('Rack', inv.rackNorm || inv.rack || 'Sin rack') : fila('Host', inv.rackNorm || inv.rack || 'Sin host'),
      fisico ? fila('Espacios', espaciosTexto(inv)) : fila('Servidor físico', hostFisico ? hostFisico.name : 'No está en Servidores Físicos'),
      fisico ? fila('VMs que aloja', vmsAlojadas.length ? `${vmsAlojadas.length}: ${vmsAlojadas.map((v) => v.nombre).join(', ')}` : 'Ninguna') : null,
    ].filter(Boolean)),
    h('h5', { class: 'imp-ficha__titulo' }, 'Detalles técnicos'),
    h('dl', { class: 'imp-ficha__datos' }, ...[
      fila('IP', inv.ip), fila('Hostname', inv.hostname), fila('Marca', inv.marca), fila('Modelo', inv.modelo), fila('Tipo de equipo', inv.tipo),
      fila('Serie', inv.serie), fila('MTM', inv.mtm), fila('Sistema operativo', inv.so), fila('RAM (GB)', inv.ramGb), fila('Sockets', inv.socket),
      fila('Núcleos por socket', inv.noPorSocket), fila('Procesadores lógicos', inv.procesadoresLogicos), fila('Discos', inv.discos),
      fila('Datastore', inv.datastore), fila('Conexión', inv.conexion), fila('Storage', inv.storage), fila('Software', inv.software),
      fila('Criticidad', { CRITICO: 'Crítico', NO_CRITICO: 'No crítico', MANTENIMIENTO: 'Mantenimiento' }[inv.estado] || inv.estado),
      fila('Activo', inv.activo), fila('Usuario / responsable', inv.usuario), fila('Backup', inv.backup), fila('Fecha de backup', inv.fechaBackup),
      fila('Fecha de instalación', inv.fechaInstalacion), fila('Fecha de mantenimiento', inv.fechaMantenimiento),
    ].filter(Boolean)),
  ].filter(Boolean));
}

// ── Nuevo servidor del inventario (administradores) ────────────────────────
let alCrearServidor = null; // si se abrió desde «Agregar servidor» de un servicio, se completa ese campo

async function abrirNuevoServidor(alTerminar = null) {
  alCrearServidor = alTerminar;
  try { await cargarInventario(); } catch { toast('No se pudo leer el inventario', 'error'); return; }
  $('#imp-form-servidor').reset();
  $('#imp-srv-unidades').value = '2';
  prepararUbicacion();
  abrirDialogo($('#imp-dialogo-servidor'));
}

function prepararUbicacion() {
  const fisico = $('#imp-srv-tipo').value === 'fisicos';
  $('#imp-srv-ubicacion-etq').textContent = fisico ? 'Rack' : 'Host (dónde corre la VM)';
  const lista = (fisico ? st.inventario.fisicos.racks : st.inventario.virtuales.racks) || [];
  $('#imp-srv-ubicacion').replaceChildren(...[...lista].sort((a, b) => String(a.name).localeCompare(String(b.name), 'es', { numeric: true }))
    .map((r) => h('option', { value: r.name }, r.name)));
  $('#imp-srv-espacios').hidden = !fisico;
  actualizarAyudaEspacio();
}

function actualizarAyudaEspacio() {
  const ayuda = $('#imp-srv-espacio-ayuda');
  if ($('#imp-srv-tipo').value !== 'fisicos') { ayuda.textContent = ''; return; }
  const asc = rackNumeradoDesdeArriba($('#imp-srv-ubicacion').value);
  ayuda.textContent = `En este rack el ${asc ? '1 está arriba y el 42 abajo' : '42 está arriba y el 1 abajo'}. El equipo ocupa hacia abajo desde ese espacio. Vacío: se ubica en el primer hueco libre.`;
}
$('#imp-srv-tipo').addEventListener('change', prepararUbicacion);
$('#imp-srv-ubicacion').addEventListener('change', actualizarAyudaEspacio);

/** Espacios que ocupa un servidor, contados desde arriba (1 = arriba) */
function ocupacion(pos, uds) {
  const arriba = 43 - pos;
  return Array.from({ length: Math.max(1, uds) }, (_, i) => arriba + i);
}

$('#imp-form-servidor').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const tipo = $('#imp-srv-tipo').value;
  const rack = $('#imp-srv-ubicacion').value;
  const nombreNuevo = $('#imp-srv-nombre').value.trim();
  if (!nombreNuevo || !rack) { toast('Completa el nombre y la ubicación', 'warning'); return; }
  const datos = {
    type: tipo, nombre: nombreNuevo, server_label: nombreNuevo, rack_norm: rack, rack_raw: rack,
    ip: $('#imp-srv-ip').value.trim(), hostname: $('#imp-srv-hostname').value.trim(),
    marca: $('#imp-srv-marca').value.trim(), modelo: $('#imp-srv-modelo').value.trim(), so: $('#imp-srv-so').value.trim(),
    software: $('#imp-srv-software').value.trim(), estado: $('#imp-srv-estado').value, activo: 'SI',
  };
  if (tipo === 'fisicos') {
    const uds = Math.min(12, Math.max(1, Number($('#imp-srv-unidades').value) || 2));
    datos.rack_units = uds;
    const espacio = Number($('#imp-srv-espacio').value);
    if (espacio) {
      if (espacio < 1 || espacio > 42) { toast('El espacio debe ser de 1 a 42', 'warning'); return; }
      const asc = rackNumeradoDesdeArriba(rack);
      const pos = asc ? 43 - espacio : espacio;
      if (pos - uds + 1 < 1) { toast('El equipo no cabe en el rack desde ese espacio', 'warning'); return; }
      // No pisar a otro equipo del rack
      const nuevos = new Set(ocupacion(pos, uds));
      const r = st.inventario.fisicos.racks.find((x) => x.name === rack);
      const choque = (r?.servers || []).find((s) => Number(s.rackPosition) && ocupacion(Number(s.rackPosition), Number(s.rackUnits) || 2).some((u) => nuevos.has(u)));
      if (choque) { toast(`Ese espacio ya lo ocupa ${choque.nombre}`, 'warning'); return; }
      datos.rack_position = pos;
    }
  }
  try {
    const r = await apiJson('/api/servers', json('POST', datos));
    $('#imp-dialogo-servidor').close();
    toast(`${nombreNuevo} se agregó al inventario`, 'success', 3000);
    await cargarInventario({ forzar: true });
    await cargar();
    const nuevoId = r?.server?.id ?? r?.id;
    if (alCrearServidor && nuevoId) alCrearServidor(String(nuevoId));
    else if (nuevoId && st.vista === 'centro') abrirFichaCentro(String(nuevoId));
  } catch (err) { toast(err?.message || 'No se pudo crear el servidor', 'error'); }
});

// ── Reporte de caídas (Excel) ──────────────────────────────────────────────
function diaLocal(d) {
  const x = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return x.toISOString().slice(0, 10);
}

function abrirReporte() {
  const hoy = new Date();
  $('#imp-rep-hasta').value = diaLocal(hoy);
  $('#imp-rep-desde').value = diaLocal(hoy);
  abrirDialogo($('#imp-dialogo-reporte'));
}

/** Descarga el Excel; sin fechas, el día de hoy */
async function descargarReporte({ desde, hasta, tipo = 'todos', origen = 'todos' } = {}) {
  const hoy = diaLocal(new Date());
  const q = new URLSearchParams({ desde: desde || hoy, hasta: hasta || hoy, tipo, origen });
  const res = await fetch(`/api/impacto/reporte-caidas?${q}`, { headers: { Accept: CONTENT_TYPE_XLSX } });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    toast(err.error || 'No se pudo generar el reporte', 'error');
    return false;
  }
  const archivo = await res.blob();
  const nombreArchivo = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'reporte_caidas.xlsx';
  const url = URL.createObjectURL(archivo);
  const a = h('a', { href: url, download: nombreArchivo });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast('Reporte descargado', 'success', 2500);
  return true;
}

$('#imp-form-reporte').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const boton = $('#imp-rep-descargar');
  boton.disabled = true;
  boton.textContent = 'Generando…';
  try {
    const ok = await descargarReporte({
      desde: $('#imp-rep-desde').value, hasta: $('#imp-rep-hasta').value, tipo: $('#imp-rep-tipo').value,
      origen: $('#imp-rep-origen').value,
    });
    if (ok) $('#imp-dialogo-reporte').close();
  } finally {
    boton.disabled = false;
    boton.textContent = 'Descargar Excel';
  }
});
// ── Simulación ─────────────────────────────────────────────────────────────
/**
 * Cada caída simulada queda registrada (inicio, fin y todo lo que cae con ella) para el reporte
 * de caídas en Excel, con origen «Simulación». El registro no bloquea la simulación: si falla,
 * se avisa y la simulación sigue igual.
 */
const registroSim = new Map(); // id de servidor → id de la simulación registrada

async function registrarInicioSimulacion(serverId) {
  try {
    const r = await apiJson('/api/impacto/simulaciones', json('POST', { serverId }));
    registroSim.set(serverId, r.simulation.id);
  } catch (err) {
    toast(err?.message ? `La simulación no se registró en el reporte: ${err.message}` : 'La simulación no se registró en el reporte', 'warning');
  }
}

function registrarFinSimulacion(serverId) {
  const id = registroSim.get(serverId);
  if (!id) return;
  registroSim.delete(serverId);
  apiJson(`/api/impacto/simulaciones/${enc(id)}/fin`, json('PUT', {})).catch(() => {});
}

function alternarSimulado(id) {
  const k = String(id);
  if (st.simulados.includes(k)) {
    st.simulados = st.simulados.filter((x) => x !== k);
    registrarFinSimulacion(k);
  } else {
    st.simulados = [...st.simulados, k];
    registrarInicioSimulacion(k);
  }
  simular();
}

function quitarSimulaciones() {
  for (const k of st.simulados) registrarFinSimulacion(k);
  st.simulados = [];
  simular();
  // De vuelta a la vista general de todo
  st.selCentro = null;
  st.centro3d?.encuadrar();
  st.vista3d?.encuadrar();
}

// Si se cierra o recarga la página con una simulación activa, se registra su fin igual
window.addEventListener('pagehide', () => {
  for (const id of registroSim.values()) {
    fetch(`/api/impacto/simulaciones/${enc(id)}/fin`, { ...json('PUT', {}), keepalive: true }).catch(() => {});
  }
  registroSim.clear();
});

let peticionSim = 0;
async function simular() {
  const mia = ++peticionSim;
  if (!st.simulados.length) {
    st.simulacion = null;
    render();
    return;
  }
  try {
    const r = await apiJson(`/api/impacto/simular?ids=${enc(st.simulados.join(','))}`);
    if (mia !== peticionSim) return;
    // Aviso breve por cada servicio que queda totalmente caído (solo la primera vez, no en cada recarga)
    const yaCaidos = new Set((st.simulacion?.servicios || []).filter((x) => x.estado === 'NO_FUNCIONA').map((x) => x.serviceId));
    st.simulacion = r;
    for (const x of r.servicios) {
      if (x.estado === 'NO_FUNCIONA' && !yaCaidos.has(x.serviceId)) {
        toast(`Interrupción total del servicio · ${x.name} fuera de línea`, 'error', 3500);
      }
    }
    render();
  } catch (err) {
    if (mia === peticionSim) toast(err?.message || 'No se pudo simular', 'error');
  }
}

// ── Formularios (administradores) ──────────────────────────────────────────
function abrirDialogo(dialogo) {
  dialogo.showModal();
  dialogo.querySelector('input, select, textarea')?.focus();
}
document.querySelectorAll('.imp-dialogo [data-cerrar]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

/**
 * Servidores elegidos en el formulario de servicio: { serverId, impact, componentId? }.
 * Al guardar: los nuevos se agregan, los quitados se eliminan del servicio y a los que cambian de
 * «si cae» se les actualiza (función, detalle y arrastres se editan después en cada servidor).
 */
let elegidos = [];

function pintarElegidos() {
  const lista = $('#imp-servicio-elegidos');
  if (!elegidos.length) {
    lista.replaceChildren(h('li', { class: 'imp-ayuda' }, 'Todavía no hay servidores elegidos.'));
    return;
  }
  lista.replaceChildren(...elegidos.map((e, i) => {
    const sv = servidor(e.serverId);
    return h('li', { class: 'imp-elegido' },
      h('span', { class: 'imp-elegido__nombre' }, nombre(e.serverId),
        h('small', {}, ` · ${sv?.type === 'fisicos' ? 'Físico' : 'Virtual'}${sv?.ip ? ` · ${String(sv.ip).split(/[\s,;]+/)[0]}` : ''}`)),
      h('select', {
        class: 'imp-input imp-elegido__impacto', 'aria-label': `Si cae ${nombre(e.serverId)}`,
        onChange: (ev) => { e.impact = ev.currentTarget.value; },
      }, [['TOTAL', 'Si cae: deja de funcionar'], ['NINGUNO', 'Si cae: sigue funcionando'], ['SIN_DEFINIR', 'Si cae: por definir'], ...(e.impact === 'PARCIAL' ? [['PARCIAL', 'Si cae: funciona parcial']] : [])]
        .map(([v, t]) => h('option', { value: v, ...(v === e.impact ? { selected: '' } : {}) }, t))),
      h('button', { type: 'button', class: 'imp3d__cerrar', 'aria-label': `Quitar ${nombre(e.serverId)}`, onClick: () => { elegidos.splice(i, 1); pintarElegidos(); } }, '×'));
  }));
}

function agregarElegido() {
  const campo = $('#imp-servicio-buscar');
  if (!campo.value.trim()) return;
  const id = idDesdeTexto(campo.value);
  if (!id) { toast('Elige el servidor de la lista', 'warning'); return; }
  if (elegidos.some((e) => String(e.serverId) === String(id))) { toast('Ese servidor ya está en el servicio', 'info'); campo.value = ''; return; }
  elegidos.push({ serverId: String(id), impact: 'SIN_DEFINIR' });
  campo.value = '';
  pintarElegidos();
  campo.focus();
}
$('#imp-servicio-agregar').addEventListener('click', agregarElegido);
$('#imp-servicio-buscar').addEventListener('change', agregarElegido);
$('#imp-servicio-buscar').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); agregarElegido(); } });

function abrirServicio(s) {
  st.editando = { tipo: 'servicio', id: s?.id || null };
  $('#imp-dialogo-servicio-titulo').textContent = s ? 'Editar servicio' : 'Nuevo servicio';
  $('#imp-servicio-nombre').value = s?.name || '';
  $('#imp-servicio-desc').value = s?.description || '';
  $('#imp-servicio-buscar').value = '';
  elegidos = (s?.components || []).map((c) => ({ serverId: String(c.serverId), impact: c.impact, componentId: c.id, original: c.impact }))
    .sort((a, b) => nombre(a.serverId).localeCompare(nombre(b.serverId), 'es', { numeric: true }));
  pintarElegidos();
  abrirDialogo($('#imp-dialogo-servicio'));
}

$('#imp-form-servicio').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const datos = { name: $('#imp-servicio-nombre').value, description: $('#imp-servicio-desc').value };
  try {
    const id = st.editando?.id;
    const r = id
      ? await apiJson(`/api/impacto/servicios/${enc(id)}`, json('PUT', datos))
      : await apiJson('/api/impacto/servicios', json('POST', datos));
    const servicioId = r.service.id;
    const antes = st.datos.services.find((x) => x.id === servicioId)?.components || [];
    const quedan = new Set(elegidos.filter((e) => e.componentId).map((e) => String(e.componentId)));
    let fallos = 0;
    for (const c of antes) {
      if (!quedan.has(String(c.id))) await apiJson(`/api/impacto/componentes/${enc(c.id)}`, { method: 'DELETE' }).catch(() => { fallos += 1; });
    }
    for (const e of elegidos) {
      if (!e.componentId) {
        await apiJson(`/api/impacto/servicios/${enc(servicioId)}/componentes`, json('POST', { serverId: e.serverId, impact: e.impact })).catch(() => { fallos += 1; });
      } else if (e.impact !== e.original) {
        await apiJson(`/api/impacto/componentes/${enc(e.componentId)}`, json('PUT', { impact: e.impact })).catch(() => { fallos += 1; });
      }
    }
    st.servicioSel = servicioId;
    $('#imp-dialogo-servicio').close();
    toast(fallos ? `Servicio guardado; ${fallos} servidor(es) no se pudieron guardar` : 'Servicio guardado', fallos ? 'warning' : 'success', 3000);
    await cargar();
  } catch (err) { toast(err?.message || 'No se pudo guardar', 'error'); }
});

async function eliminarServicio(s) {
  const ok = await confirmAction({ title: 'Eliminar servicio', message: `¿Eliminar «${s.name}» y la información de sus servidores? Los servidores del inventario no se tocan.`, confirmText: 'Eliminar' });
  if (!ok) return;
  try {
    await apiJson(`/api/impacto/servicios/${enc(s.id)}`, { method: 'DELETE' });
    st.servicioSel = null;
    toast('Servicio eliminado', 'success', 2500);
    await cargar();
  } catch (err) { toast(err?.message || 'No se pudo eliminar', 'error'); }
}

/** Etiqueta del buscador de servidores para un id */
const etiquetaDe = (id) => [...st.idPorEtiqueta].find(([, x]) => String(x) === String(id))?.[0] || nombre(id);

function abrirComponente(s, c, serverIdElegido = null) {
  st.editando = { tipo: 'componente', id: c?.id || null, serviceId: s.id };
  $('#imp-dialogo-componente-titulo').textContent = c ? `Editar ${nombre(c.serverId)}` : `Agregar servidor a ${s.name}`;
  const campo = $('#imp-comp-servidor');
  campo.value = c ? etiquetaDe(c.serverId) : serverIdElegido ? etiquetaDe(serverIdElegido) : '';
  campo.disabled = Boolean(c);
  $('#imp-comp-crear-ayuda').hidden = Boolean(c);
  $('#imp-comp-rol').value = c?.role || '';
  // «Funciona parcial» ya no se ofrece: solo aparece al editar un servidor que lo tenía guardado
  $('#imp-comp-impacto-parcial').hidden = c?.impact !== 'PARCIAL';
  $('#imp-comp-impacto-parcial').disabled = c?.impact !== 'PARCIAL';
  $('#imp-comp-impacto').value = c?.impact || 'SIN_DEFINIR';
  $('#imp-comp-detalle').value = c?.impactDetail || '';
  // Los que también caen (se guardan como servidores; al guardar se pasan a componentes del servicio)
  const compPorId = new Map(s.components.map((x) => [String(x.id), x]));
  caenJunto = (c?.alsoFails || []).map((x) => compPorId.get(String(x))?.serverId).filter(Boolean).map(String);
  $('#imp-comp-caen-buscar').value = '';
  pintarCaen();
  abrirDialogo($('#imp-dialogo-componente'));
}

/** Servidores (ids del inventario) que también se caen si cae el que se edita */
let caenJunto = [];

/** Con «Deja de funcionar» cae todo el servicio: la lista no hace falta */
function pintarCaen() {
  const total = $('#imp-comp-impacto').value === 'TOTAL';
  $('#imp-comp-caen-buscar').disabled = total;
  $('#imp-comp-caen-ayuda').textContent = total
    ? 'Con «Deja de funcionar» se cae todo el servicio.'
    : 'Busca por nombre o IP entre todos los servidores físicos y virtuales y agrégalos uno por uno. Los demás seguirán funcionando.';
  const lista = $('#imp-comp-caen');
  if (!caenJunto.length) {
    lista.replaceChildren(h('li', { class: 'imp-ayuda' }, 'Ninguno elegido.'));
    return;
  }
  lista.replaceChildren(...caenJunto.map((id, i) => {
    const sv = servidor(id);
    return h('li', { class: 'imp-elegido' + (total ? ' es-inactivo' : '') },
      h('span', { class: 'imp-elegido__nombre' }, nombre(id),
        h('small', {}, ` · ${sv?.type === 'fisicos' ? 'Físico' : 'Virtual'}${sv?.ip ? ` · ${String(sv.ip).split(/[\s,;]+/)[0]}` : ''}`)),
      h('button', { type: 'button', class: 'imp3d__cerrar', 'aria-label': `Quitar ${nombre(id)}`, onClick: () => { caenJunto.splice(i, 1); pintarCaen(); } }, '×'));
  }));
}

function agregarCaen() {
  const campo = $('#imp-comp-caen-buscar');
  if (!campo.value.trim()) return;
  const id = idDesdeTexto(campo.value);
  if (!id) { toast('Elige el servidor de la lista', 'warning'); return; }
  const propio = st.editando?.id
    ? st.datos.services.flatMap((x) => x.components).find((x) => String(x.id) === String(st.editando.id))?.serverId
    : idDesdeTexto($('#imp-comp-servidor').value);
  if (String(id) === String(propio)) { toast('Es el mismo servidor', 'info'); campo.value = ''; return; }
  if (caenJunto.includes(String(id))) { toast('Ese servidor ya está en la lista', 'info'); campo.value = ''; return; }
  caenJunto.push(String(id));
  campo.value = '';
  pintarCaen();
  campo.focus();
}
$('#imp-comp-impacto').addEventListener('change', pintarCaen);
$('#imp-comp-caen-buscar').addEventListener('change', agregarCaen);
$('#imp-comp-caen-buscar').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); agregarCaen(); } });

/**
 * Pasa los servidores elegidos a componentes del servicio: los que aún no están se agregan
 * («si cae, el servicio…» queda Por definir, igual que al agregarlos a mano).
 */
async function componentesDeCaen(serviceId, propioServerId) {
  const s = st.datos.services.find((x) => x.id === serviceId);
  const ids = [];
  for (const serverId of caenJunto) {
    if (String(serverId) === String(propioServerId)) continue;
    let comp = s?.components.find((x) => String(x.serverId) === String(serverId));
    if (!comp) {
      const r = await apiJson(`/api/impacto/servicios/${enc(serviceId)}/componentes`, json('POST', { serverId, impact: 'SIN_DEFINIR' }));
      comp = r.component;
    }
    ids.push(String(comp.id));
  }
  return ids;
}

$('#imp-form-componente').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const total = $('#imp-comp-impacto').value === 'TOTAL';
  const datos = {
    role: $('#imp-comp-rol').value,
    impact: $('#imp-comp-impacto').value,
    impactDetail: $('#imp-comp-detalle').value,
  };
  try {
    const { id, serviceId } = st.editando;
    if (id) {
      const propio = st.datos.services.flatMap((x) => x.components).find((x) => String(x.id) === String(id))?.serverId;
      datos.alsoFails = total ? [] : await componentesDeCaen(serviceId, propio);
      await apiJson(`/api/impacto/componentes/${enc(id)}`, json('PUT', datos));
    } else {
      const serverId = idDesdeTexto($('#imp-comp-servidor').value);
      if (!serverId) { toast('Elige el servidor de la lista', 'warning'); return; }
      const s = st.datos.services.find((x) => x.id === serviceId);
      if (s?.components.some((x) => String(x.serverId) === String(serverId))) { toast('Ese servidor ya está en el servicio', 'info'); return; }
      datos.alsoFails = total ? [] : await componentesDeCaen(serviceId, serverId);
      await apiJson(`/api/impacto/servicios/${enc(serviceId)}/componentes`, json('POST', { ...datos, serverId }));
    }
    $('#imp-dialogo-componente').close();
    toast('Servidor guardado', 'success', 2500);
    await cargar();
  } catch (err) { toast(err?.message || 'No se pudo guardar', 'error'); }
});

async function eliminarComponente(c) {
  const ok = await confirmAction({ title: 'Quitar servidor del servicio', message: `¿Quitar ${nombre(c.serverId)} de este servicio? El servidor sigue en el inventario.`, confirmText: 'Quitar' });
  if (!ok) return;
  try {
    await apiJson(`/api/impacto/componentes/${enc(c.id)}`, { method: 'DELETE' });
    await cargar();
  } catch (err) { toast(err?.message || 'No se pudo quitar', 'error'); }
}

$('#imp-btn-reporte').addEventListener('click', () => abrirReporte());
$('#imp-btn-nuevo-servidor').addEventListener('click', () => abrirNuevoServidor(null));
// Desde «Agregar servidor» de un servicio: se crea en el inventario y queda elegido en el formulario
$('#imp-comp-crear').addEventListener('click', () => {
  $('#imp-dialogo-componente').close();
  abrirNuevoServidor((id) => {
    const s = st.datos.services.find((x) => x.id === st.editando?.serviceId);
    if (s) abrirComponente(s, null, id);
  });
});

// ── Arranque ───────────────────────────────────────────────────────────────
for (const id of ['#imp-servicio-buscar', '#imp-comp-servidor', '#imp-comp-caen-buscar']) conectarSugerencias($(id), opcionesServidores);

async function iniciar() {
  try {
    const r = await apiJson('/api/auth/user');
    const u = r?.user;
    st.esAdmin = Boolean(u && (u.role === 'admin' || u.role === 'superadmin' || u.isSuperAdmin));
  } catch { st.esAdmin = false; }
  document.querySelectorAll('.imp-solo-admin').forEach((e) => { e.hidden = !st.esAdmin; });
  await cargar();
  // El estado de Monitoreo se refresca solo mientras la pestaña está visible
  setInterval(() => { if (document.visibilityState === 'visible') cargar({ silencioso: true }); }, INTERVALO_MS);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
else iniciar();
