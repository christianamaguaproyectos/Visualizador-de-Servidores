/**
 * /impacto — Impacto de servicios.
 *
 * Muestra cada servicio con sus servidores, la función de cada uno y qué le pasa al servicio
 * si cae; el estado actual según Monitoreo; y una simulación de caídas (no modifica nada).
 * Los administradores registran servicios y los servidores de cada servicio.
 * El DOM se construye con nodos de texto (nunca innerHTML con datos).
 */
import { apiJson } from '../dominios/ui-system/apiFetch.js';
import { confirmAction } from '../dominios/ui-system/modalConfirm.js';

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
  vista: leerVista(), // 'tarjetas' | '3d'
  vista3d: null, // instancia de impacto3d.js
  el3d: null, // contenedor persistente de la vista 3D
  sel3d: null, // { serviceId, componentId } elegido en 3D
  editando: null, // { tipo: 'servicio'|'componente', id }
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

function pildoraEstado(estado) {
  const e = ESTADO_SERVICIO[estado] || ESTADO_SERVICIO.FUNCIONA;
  return h('span', { class: `imp-estado imp-estado--${e.clase}` }, e.texto);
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
  } catch (err) {
    if (silencioso) return;
    $('#imp-detalle').replaceChildren(h('p', { class: 'imp-error' }, err?.message || 'No se pudo cargar la información'));
  }
}

function rellenarBuscador() {
  st.idPorEtiqueta = new Map();
  const vistas = new Set();
  const opciones = [];
  for (const s of [...st.datos.servers].sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))) {
    let etq = etiquetaServidor(s);
    if (vistas.has(etq)) etq = `${etq} · #${s.id}`;
    vistas.add(etq);
    st.idPorEtiqueta.set(etq, s.id);
    opciones.push(h('option', { value: etq }));
  }
  $('#imp-lista-servidores').replaceChildren(...opciones);
}

// ── Render ─────────────────────────────────────────────────────────────────
function render() {
  renderLista();
  renderDetalle();
  if (st.vista === '3d') actualizar3D();
}

function renderLista() {
  const lista = $('#imp-lista-servicios');
  if (!st.datos.services.length) {
    lista.replaceChildren(h('li', { class: 'imp-vacio' }, st.esAdmin ? 'Aún no hay servicios. Crea el primero con «+ Nuevo».' : 'Aún no hay servicios registrados.'));
    return;
  }
  lista.replaceChildren(...st.datos.services.map((s) => {
    const sim = st.simulacion?.servicios.find((x) => x.serviceId === s.id);
    return h('li', {},
      h('button', {
        type: 'button', class: `imp-servicio${s.id === st.servicioSel ? ' es-activo' : ''}`, 'aria-current': s.id === st.servicioSel ? 'true' : null,
        onClick: () => { st.servicioSel = s.id; st.sel3d = null; render(); if (st.vista === '3d') st.vista3d?.enfocarServicio(s.id); },
      },
      h('span', { class: 'imp-servicio__nombre' }, s.name),
      h('span', { class: 'imp-servicio__meta' }, `${s.components.length} servidor${s.components.length === 1 ? '' : 'es'}`),
      // La página es para simular: fuera de la simulación todo servicio se muestra en funcionamiento
      h('span', { class: 'imp-servicio__estados' }, h('span', { class: 'imp-estado imp-estado--funciona' }, 'En funcionamiento'),
        sim && sim.estado !== 'FUNCIONA' ? h('span', { class: 'imp-servicio__sim' }, 'Simulación: ', pildoraEstado(sim.estado)) : null)));
  }));
}

function renderDetalle() {
  const cont = $('#imp-detalle');
  const s = st.datos.services.find((x) => x.id === st.servicioSel);
  if (!s) {
    cont.replaceChildren(h('p', { class: 'imp-vacio' }, 'Elige un servicio de la lista.'));
    return;
  }
  const comps = [...s.components].sort((a, b) => nombre(a.serverId).localeCompare(nombre(b.serverId), 'es', { numeric: true }));

  const partes = [
    h('div', { class: 'imp-detalle__cabecera' },
      h('div', {},
        h('h2', {}, s.name),
        s.description ? h('p', { class: 'imp-detalle__desc' }, s.description) : null),
      st.esAdmin ? h('div', { class: 'imp-acciones' },
        h('button', { type: 'button', class: 'btn btn-secondary imp-btn-sm', onClick: () => abrirServicio(s) }, 'Editar'),
        h('button', { type: 'button', class: 'btn btn-danger imp-btn-sm', onClick: () => eliminarServicio(s) }, 'Eliminar')) : null),
    h('div', { class: 'imp-seccion__cabecera' },
      h('h3', {}, `Servidores (${comps.length})`),
      h('div', { class: 'imp-acciones' },
        selectorVista(),
        st.esAdmin ? h('button', { type: 'button', class: 'btn btn-primary imp-btn-sm', onClick: () => abrirComponente(s, null) }, '+ Agregar servidor') : null)),
    st.vista === '3d' ? null : bloqueSimulacionServicio(s),
    st.vista === '3d' ? bloqueVista3D() : null,
    st.vista !== '3d' && comps.length ? tablaComponentes(s, comps) : null,
    st.vista !== '3d' && !comps.length ? h('p', { class: 'imp-vacio' }, 'Este servicio todavía no tiene servidores.') : null,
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
    h('button', { type: 'button', class: 'imp-enlace', onClick: () => { st.simulados = []; simular(); } }, 'Quitar simulación'));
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

/** Una tarjeta por servidor: qué hace, qué pasa si cae y cómo está ahora */
function tablaComponentes(s, comps) {
  return h('ul', { class: 'imp-comps' }, comps.map((c) => {
    const sv = servidor(c.serverId);
    const simulado = st.simulados.includes(String(c.serverId));
    const { clase: claseSim, etiqueta: etiquetaSim, soloEstado } = estadoSimulacion(s, c);
    return h('li', { class: `imp-comp imp-comp--${(NIVEL[c.impact] || NIVEL.SIN_DEFINIR).clase}${claseSim}` },
      etiquetaSim ? h('p', { class: 'imp-comp__sim' }, etiquetaSim) : null,
      h('div', { class: 'imp-comp__cabecera' },
        h('div', {},
          h('h4', { class: 'imp-comp__nombre' }, nombre(c.serverId)),
          h('p', { class: 'imp-comp__sub' }, [String(sv?.ip || '').split(/[\s,;]+/)[0], ubicacion(sv)].filter(Boolean).join(' · '))),
        pildoraEnLinea()),
      h('p', { class: 'imp-comp__rol' }, c.role || 'Función sin describir'),
      // Con la simulación, las tarjetas rojas y verdes solo muestran su estado (la etiqueta de arriba)
      soloEstado ? null : h('div', { class: 'imp-comp__si-cae' },
        h('span', { class: 'imp-comp__etq' }, 'Si cae:'), pildoraNivel(c.impact)),
      !soloEstado && c.impactDetail ? h('p', { class: 'imp-comp__texto' }, c.impactDetail) : null,
      !soloEstado && c.impact !== 'TOTAL' && c.alsoFails?.length
        ? h('p', { class: 'imp-comp__texto' }, h('strong', {}, 'Si cae, también se caen: '), nombresComponentes(s, c.alsoFails))
        : null,
      h('div', { class: 'imp-comp__acciones' },
        h('button', {
          type: 'button', class: `btn ${simulado ? 'btn-danger' : 'btn-secondary'} imp-btn-sm`, 'aria-pressed': simulado ? 'true' : 'false',
          onClick: () => alternarSimulado(c.serverId),
        }, simulado ? 'Quitar simulación' : 'Simular caída'),
        st.esAdmin ? h('button', { type: 'button', class: 'imp-enlace', onClick: () => abrirComponente(s, c) }, 'Editar') : null,
        st.esAdmin ? h('button', { type: 'button', class: 'imp-enlace imp-enlace--peligro', onClick: () => eliminarComponente(c) }, 'Quitar') : null));
  }));
}

// ── Vista 3D ───────────────────────────────────────────────────────────────
function leerVista() {
  try { return localStorage.getItem('impacto.vista') === '3d' ? '3d' : 'tarjetas'; } catch { return 'tarjetas'; }
}

function cambiarVista(v) {
  if (v !== '3d' && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  st.vista = v;
  try { localStorage.setItem('impacto.vista', v); } catch { /* sin almacenamiento: no se recuerda */ }
  render();
}

function selectorVista() {
  const boton = (v, texto) => h('button', {
    type: 'button', class: `imp-vista__op${st.vista === v ? ' es-activa' : ''}`, 'aria-pressed': st.vista === v ? 'true' : 'false',
    onClick: () => { if (st.vista !== v) cambiarVista(v); },
  }, texto);
  return h('div', { class: 'imp-vista', role: 'group', 'aria-label': 'Forma de ver los servidores' }, boton('tarjetas', 'Tarjetas'), boton('3d', 'Vista 3D'));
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
        }, 'Pantalla completa')),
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
    escena.replaceChildren(h('p', { class: 'imp3d__aviso' }, 'Este equipo no puede mostrar gráficos 3D (WebGL). Usa la vista de Tarjetas.'));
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
    escena.replaceChildren(h('p', { class: 'imp3d__aviso' }, 'No se pudo cargar la vista 3D. Usa la vista de Tarjetas.'));
    console.error('[impacto] vista 3D:', err);
  }
}

/** Pantalla completa de la vista 3D (el mismo botón entra y sale) */
// Se pone en pantalla completa toda la página y la maqueta la cubre: así las ventanas de
// Editar/Quitar, las confirmaciones y las notificaciones se ven encima sin salir de ella
function alternarPantallaCompleta() {
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  else document.documentElement.requestFullscreen?.().catch(() => toast('El navegador no permitió la pantalla completa', 'warning'));
}
document.addEventListener('fullscreenchange', () => {
  const dentro = Boolean(document.fullscreenElement);
  document.body.classList.toggle('imp3d-abierta', dentro);
  st.el3d?.classList.toggle('es-completa', dentro);
  const boton = st.el3d?.querySelector('#imp3d-completa');
  if (boton) {
    boton.textContent = dentro ? 'Salir de pantalla completa' : 'Pantalla completa';
    boton.setAttribute('aria-pressed', dentro ? 'true' : 'false');
  }
});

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

// ── Simulación ─────────────────────────────────────────────────────────────
function alternarSimulado(id) {
  const k = String(id);
  st.simulados = st.simulados.includes(k) ? st.simulados.filter((x) => x !== k) : [...st.simulados, k];
  simular();
}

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

function abrirServicio(s) {
  st.editando = { tipo: 'servicio', id: s?.id || null };
  $('#imp-dialogo-servicio-titulo').textContent = s ? 'Editar servicio' : 'Nuevo servicio';
  $('#imp-servicio-nombre').value = s?.name || '';
  $('#imp-servicio-desc').value = s?.description || '';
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
    st.servicioSel = r.service.id;
    $('#imp-dialogo-servicio').close();
    toast('Servicio guardado', 'success', 2500);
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

function abrirComponente(s, c) {
  st.editando = { tipo: 'componente', id: c?.id || null, serviceId: s.id };
  $('#imp-dialogo-componente-titulo').textContent = c ? `Editar ${nombre(c.serverId)}` : `Agregar servidor a ${s.name}`;
  const campo = $('#imp-comp-servidor');
  campo.value = c ? [...st.idPorEtiqueta].find(([, id]) => String(id) === String(c.serverId))?.[0] || nombre(c.serverId) : '';
  campo.disabled = Boolean(c);
  $('#imp-comp-rol').value = c?.role || '';
  // «Funciona parcial» ya no se ofrece: solo aparece al editar un servidor que lo tenía guardado
  $('#imp-comp-impacto-parcial').hidden = c?.impact !== 'PARCIAL';
  $('#imp-comp-impacto-parcial').disabled = c?.impact !== 'PARCIAL';
  $('#imp-comp-impacto').value = c?.impact || 'SIN_DEFINIR';
  $('#imp-comp-detalle').value = c?.impactDetail || '';
  // Casillas: los demás servidores del servicio que también caen si cae este
  const otros = s.components.filter((x) => !c || String(x.id) !== String(c.id))
    .sort((a, b) => nombre(a.serverId).localeCompare(nombre(b.serverId), 'es', { numeric: true }));
  const marcados = new Set((c?.alsoFails || []).map(String));
  $('#imp-comp-caen').replaceChildren(...otros.map((x) => h('label', { class: 'imp-caen__opcion' },
    h('input', { type: 'checkbox', value: x.id, ...(marcados.has(String(x.id)) ? { checked: '' } : {}) }),
    nombre(x.serverId))));
  actualizarCaen();
  abrirDialogo($('#imp-dialogo-componente'));
}

/** Con «Deja de funcionar» cae todo el servicio: las casillas no hacen falta */
function actualizarCaen() {
  const total = $('#imp-comp-impacto').value === 'TOTAL';
  const casillas = [...$('#imp-comp-caen').querySelectorAll('input')];
  for (const x of casillas) x.disabled = total;
  $('#imp-comp-caen-ayuda').textContent = total
    ? 'Con «Deja de funcionar» se cae todo el servicio.'
    : casillas.length ? 'Marca los que se caen junto con este. Los demás seguirán funcionando.' : 'Aún no hay otros servidores en este servicio.';
}
$('#imp-comp-impacto').addEventListener('change', actualizarCaen);

$('#imp-form-componente').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const datos = {
    role: $('#imp-comp-rol').value,
    impact: $('#imp-comp-impacto').value,
    impactDetail: $('#imp-comp-detalle').value,
    alsoFails: $('#imp-comp-impacto').value === 'TOTAL' ? []
      : [...$('#imp-comp-caen').querySelectorAll('input:checked')].map((x) => x.value),
  };
  try {
    const { id, serviceId } = st.editando;
    if (id) {
      await apiJson(`/api/impacto/componentes/${enc(id)}`, json('PUT', datos));
    } else {
      const serverId = idDesdeTexto($('#imp-comp-servidor').value);
      if (!serverId) { toast('Elige el servidor de la lista', 'warning'); return; }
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

$('#imp-nuevo-servicio').addEventListener('click', () => abrirServicio(null));

// ── Arranque ───────────────────────────────────────────────────────────────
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
