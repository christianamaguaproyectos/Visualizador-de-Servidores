/**
 * reporteCaidasService.js — Reporte de caídas de servidores (Excel).
 *
 * Junta las caídas REALES registradas por Monitoreo (monitoring.incidents) y las SIMULACIONES
 * registradas desde Monitoreo de servicios y servidores (inventory.simulations), con la columna
 * «Origen» para distinguirlas, y las cruza con el inventario (qué servidor es, si es físico o virtual, su modelo y ubicación) y con
 * Impacto de servicios (a qué se dedica y qué servicio afecta). Solo lectura.
 *
 * El cruce host de monitoreo → servidor del inventario usa la MISMA regla que impactoService
 * (nombre exacto y, si no, IP limpia); si varios servidores apuntan al mismo host se toma el de
 * menor id. Una caída sin servidor en el inventario se informa igual, con los datos del host.
 */
import ExcelJS from 'exceljs';
import { withClient } from '../config/db.js';
import impactoService from './impactoService.js';
import { hostsDeVms } from './impactoCalculo.js';
import { sanitizarCeldaExcel } from '../controllers/exportController.js';

export const CONTENT_TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const ZONA = 'America/Guayaquil';
export const MAX_DIAS = 366;
const MAX_CAIDAS = 20000;

const EFECTO = { TOTAL: 'Deja de funcionar', PARCIAL: 'Funciona parcial', NINGUNO: 'Sigue funcionando', SIN_DEFINIR: 'Por definir' };
const TIPO = { fisicos: 'Físico', virtuales: 'Virtual' };

const SQL_CAIDAS = `
  SELECT i.id::text AS id, i.host_id::text AS host_id, i.severity::text AS severidad, i.state::text AS estado,
         i.opened_at, i.closed_at, i.last_event_at, i.summary,
         h.name AS host_nombre, host(h.ip) AS host_ip, h.type::text AS host_tipo, h.rack AS host_rack
  FROM monitoring.incidents i
  JOIN monitoring.hosts h ON h.id = i.host_id
  WHERE i.opened_at >= $1 AND i.opened_at < $2
  ORDER BY i.opened_at DESC
  LIMIT ${MAX_CAIDAS}`;

const SQL_INVENTARIO = `
  SELECT id::text AS id, type::text AS type, nombre, hostname, ip, rack_norm, rack_position, rack_units,
         marca, modelo, tipo, serie, so, ram_gb, procesadores_logicos, discos, estado, activo, software
  FROM inventory.servers WHERE id = ANY($1::bigint[])`;

const fecha = new Intl.DateTimeFormat('es-EC', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' });
const hora = new Intl.DateTimeFormat('es-EC', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const fechaHora = (d) => (d ? `${fecha.format(d)} ${hora.format(d)}` : '');

/** «2 h 05 min», «45 min», «30 s» */
export function duracionLegible(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${String(min % 60).padStart(2, '0')} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

// «N/A», «-» o vacío cuentan como sin dato
const texto = (v) => {
  const t = v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim();
  return /^(n\/?a|-+|ninguno)$/i.test(t) ? '' : t;
};
const oGuion = (v) => texto(v) || '—';

const SQL_SIMULACIONES = `
  SELECT s.id::text AS id, s.started_at, s.ended_at, s.created_by, s.server_id::text AS simulado_id,
         f.server_id::text AS server_id, f.reason, f.caused_by::text AS caused_by
  FROM inventory.simulations s
  JOIN inventory.simulation_falls f ON f.simulation_id = s.id
  WHERE s.started_at >= $1 AND s.started_at < $2
  ORDER BY s.started_at DESC, (f.reason = 'SIMULADO') DESC, f.server_id
  LIMIT ${MAX_CAIDAS}`;

/** Por qué cae un servidor en una simulación */
function motivoSimulacion(reason, causa, simulado) {
  if (reason === 'SIMULADO') return 'Caída simulada de este servidor';
  if (reason === 'HOST') return `Cae con su host ${causa || ''}`.trim();
  if (reason === 'SERVICIO') return `Su servicio deja de funcionar por la caída simulada de ${simulado || 'otro servidor'}`;
  return `Cae con ${causa || 'otro servidor'} (si cae, también se cae)`;
}

/**
 * Filas del reporte (sin formato de Excel): una por caída real de Monitoreo y una por cada
 * servidor que cae en una simulación registrada.
 * @param {{ desde: Date, hasta: Date, tipo: 'todos'|'fisicos'|'virtuales', origen?: 'todos'|'real'|'simulacion' }} filtro
 */
export async function filasReporte({ desde, hasta, tipo, origen = 'todos' }) {
  const [panorama, caidas, simulaciones] = await Promise.all([
    impactoService.panorama(),
    origen === 'simulacion' ? [] : withClient(async (client) => (await client.query(SQL_CAIDAS, [desde, hasta])).rows),
    origen === 'real' ? [] : withClient(async (client) => (await client.query(SQL_SIMULACIONES, [desde, hasta])).rows),
  ]);
  // Host de monitoreo → servidor del inventario (el de menor id si hay varios)
  const servidorDeHost = new Map();
  for (const s of [...panorama.servers].sort((a, b) => Number(a.id) - Number(b.id))) {
    const h = s.monitoring?.hostId;
    if (h != null && !servidorDeHost.has(String(h))) servidorDeHost.set(String(h), s);
  }
  // Servicios en los que participa cada servidor (con su función y el efecto si cae)
  const papeles = new Map();
  for (const sv of panorama.services) {
    for (const c of sv.components) {
      const k = String(c.serverId);
      if (!papeles.has(k)) papeles.set(k, []);
      papeles.get(k).push({ servicio: sv.name, funcion: c.role, efecto: EFECTO[c.impact] || EFECTO.SIN_DEFINIR });
    }
  }
  const hostDeVm = hostsDeVms(panorama.servers);
  const porId = new Map(panorama.servers.map((s) => [String(s.id), s]));
  const ids = [...new Set([
    ...caidas.map((c) => servidorDeHost.get(String(c.host_id))?.id),
    ...simulaciones.map((x) => x.server_id),
  ].filter(Boolean))];
  const inventario = new Map();
  if (ids.length) {
    await withClient(async (client) => {
      for (const r of (await client.query(SQL_INVENTARIO, [ids])).rows) inventario.set(r.id, r);
    });
  }
  // VMs que aloja cada físico (para el detalle técnico)
  const vmsPorHost = new Map();
  for (const host of hostDeVm.values()) vmsPorHost.set(host, (vmsPorHost.get(host) || 0) + 1);

  const ahora = Date.now();
  /** Columnas comunes de un servidor que cayó entre inicio y fin */
  const fila = ({ s, inv, tipoServidor, ini, fin, enCurso, extra }) => {
    const p = s ? papeles.get(String(s.id)) || [] : [];
    const host = s && tipoServidor === 'virtuales' ? porId.get(hostDeVm.get(String(s.id))) : null;
    return {
      inicio: ini,
      fecha: fecha.format(ini),
      hora: hora.format(ini),
      recuperacion: fin ? fechaHora(fin) : enCurso,
      duracion: duracionLegible((fin ?? new Date(ahora)) - ini) + (fin ? '' : ' (en curso)'),
      duracionMin: Math.round(((fin ?? new Date(ahora)) - ini) / 60000),
      ip: texto(inv?.ip),
      tipo: TIPO[tipoServidor] || 'Sin dato',
      funcion: p.map((x) => x.funcion).filter(Boolean).join(' · ') || texto(s?.application) || 'Sin función registrada',
      servicios: p.map((x) => x.servicio).join(' · ') || 'Ninguno registrado',
      efecto: p.map((x) => `${x.servicio}: ${x.efecto}`).join(' · ') || '—',
      modelo: [texto(inv?.marca), texto(inv?.modelo)].filter(Boolean).join(' ') || '—',
      ubicacion: tipoServidor === 'virtuales'
        ? `Host ${oGuion(inv?.rack_norm)}${host ? ` (físico ${host.name})` : ''}`
        : oGuion(inv?.rack_norm),
      // Detalles técnicos
      hostname: oGuion(inv?.hostname),
      posicion: tipoServidor === 'fisicos' && inv?.rack_position ? `U${inv.rack_position}${inv.rack_units > 1 ? `–U${inv.rack_position - inv.rack_units + 1}` : ''} (${inv.rack_units || 1}U)` : '—',
      serie: oGuion(inv?.serie),
      equipo: oGuion(inv?.tipo),
      so: oGuion(inv?.so),
      ram: oGuion(inv?.ram_gb),
      cpu: oGuion(inv?.procesadores_logicos),
      discos: oGuion(inv?.discos),
      criticidad: oGuion(inv?.estado),
      software: oGuion(inv?.software),
      vms: tipoServidor === 'fisicos' && s ? String(vmsPorHost.get(String(s.id)) || 0) : '—',
      ...extra,
    };
  };
  const pasaTipo = (t) => tipo === 'todos' || t === tipo;

  const filas = [];
  for (const c of caidas) {
    const s = servidorDeHost.get(String(c.host_id));
    const inv = s ? inventario.get(String(s.id)) : null;
    const tipoServidor = inv?.type || s?.type || (c.host_tipo === 'virtual' ? 'virtuales' : c.host_tipo === 'fisico' ? 'fisicos' : '');
    if (!pasaTipo(tipoServidor)) continue;
    const f = fila({
      s, inv, tipoServidor, ini: new Date(c.opened_at), fin: c.closed_at ? new Date(c.closed_at) : null, enCurso: 'En curso',
      extra: {
        origen: 'Caída real',
        estado: (c.estado === 'resolved' || c.estado === 'closed') ? 'Recuperado' : c.estado === 'ack' ? 'Reconocido' : 'En curso',
        servidor: s?.name || texto(c.host_nombre) || `Host #${c.host_id}`,
        severidad: c.severidad === 'critical' ? 'Crítica' : c.severidad === 'warning' ? 'Advertencia' : texto(c.severidad),
        detalle: oGuion(c.summary),
        registradoPor: 'Monitoreo',
        ultimoEvento: fechaHora(c.last_event_at ? new Date(c.last_event_at) : null),
        idIncidente: `Incidente ${c.id}`,
      },
    });
    if (!f.ip) f.ip = texto(c.host_ip);
    if (f.ubicacion === '—' && c.host_rack) f.ubicacion = texto(c.host_rack);
    filas.push(f);
  }
  for (const x of simulaciones) {
    const s = porId.get(x.server_id);
    const inv = inventario.get(x.server_id);
    const tipoServidor = inv?.type || s?.type || '';
    if (!pasaTipo(tipoServidor)) continue;
    const nombre = (id) => porId.get(String(id))?.name || '';
    filas.push(fila({
      s, inv, tipoServidor, ini: new Date(x.started_at), fin: x.ended_at ? new Date(x.ended_at) : null, enCurso: 'Simulación activa',
      extra: {
        origen: 'Simulación',
        estado: x.ended_at ? 'Simulación terminada' : 'Simulación activa',
        servidor: s?.name || `Servidor #${x.server_id}`,
        severidad: x.reason === 'SIMULADO' ? 'Simulada' : 'Por la simulación',
        detalle: motivoSimulacion(x.reason, nombre(x.caused_by), nombre(x.simulado_id)),
        registradoPor: oGuion(x.created_by),
        ultimoEvento: fechaHora(x.ended_at ? new Date(x.ended_at) : null),
        idIncidente: `Simulación ${x.id}`,
      },
    }));
  }
  return filas.sort((a, b) => b.inicio - a.inicio);
}

const COLUMNAS_BASE = [
  ['N.º', 'n', 6], ['Origen', 'origen', 13], ['Fecha', 'fecha', 12], ['Hora de caída', 'hora', 13], ['Recuperación / fin', 'recuperacion', 20],
  ['Duración', 'duracion', 18], ['Estado', 'estado', 18], ['Servidor', 'servidor', 24], ['IP', 'ip', 16],
  ['Tipo', 'tipo', 9], ['Función (a qué se dedica)', 'funcion', 36], ['Servicio afectado', 'servicios', 26],
  ['Efecto en el servicio', 'efecto', 32], ['Modelo', 'modelo', 26], ['Ubicación (rack / host)', 'ubicacion', 26],
  ['Severidad', 'severidad', 15], ['Detalle / motivo', 'detalle', 44],
];
const COLUMNAS_TECNICAS = [
  ['Hostname', 'hostname', 22], ['Posición en rack', 'posicion', 16], ['Tipo de equipo', 'equipo', 16], ['Serie', 'serie', 18],
  ['Sistema operativo', 'so', 22], ['RAM (GB)', 'ram', 10], ['Procesadores lógicos', 'cpu', 12], ['Discos', 'discos', 30],
  ['Criticidad (inventario)', 'criticidad', 16], ['Software', 'software', 30], ['VMs que aloja', 'vms', 10],
  ['Registrado por', 'registradoPor', 16], ['Fin registrado', 'ultimoEvento', 20], ['Referencia', 'idIncidente', 16],
];

const AZUL = 'FF1F3A5F';
const GRIS = 'FFF2F4F7';
const borde = { style: 'thin', color: { argb: 'FFD0D5DD' } };

/** Encabezado de la hoja: título, periodo y fecha de generación */
const ORIGEN = { todos: 'caídas reales y simulaciones', real: 'solo caídas reales', simulacion: 'solo simulaciones' };

function cabecera(hoja, titulo, { desde, hasta, tipo, origen = 'todos', ancho }) {
  hoja.mergeCells(1, 1, 1, ancho);
  hoja.getCell(1, 1).value = titulo;
  hoja.getCell(1, 1).font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } };
  hoja.getCell(1, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
  hoja.getCell(1, 1).alignment = { vertical: 'middle' };
  hoja.getRow(1).height = 26;
  hoja.mergeCells(2, 1, 2, ancho);
  const hastaVisible = new Date(hasta.getTime() - 1);
  hoja.getCell(2, 1).value = `Periodo: ${fecha.format(desde)} al ${fecha.format(hastaVisible)} · Servidores: ${tipo === 'todos' ? 'físicos y virtuales' : TIPO[tipo].toLowerCase() + 'es'} · Origen: ${ORIGEN[origen]} · Generado: ${fechaHora(new Date())} (hora de Ecuador)`;
  hoja.getCell(2, 1).font = { italic: true, size: 10, color: { argb: 'FF475467' } };
}

function estiloEncabezado(fila) {
  fila.height = 30;
  fila.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F6FE6' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = { top: borde, bottom: borde, left: borde, right: borde };
  });
}

/**
 * Libro de Excel del reporte.
 * @returns {Promise<Buffer>}
 */
export async function libroReporte({ desde, hasta, tipo, origen = 'todos' }) {
  const filas = await filasReporte({ desde, hasta, tipo, origen });
  // Siempre con los detalles técnicos (hostname, posición, serie, sistema operativo…)
  const columnas = [...COLUMNAS_BASE, ...COLUMNAS_TECNICAS];
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Visualizador de Servidores';
  libro.created = new Date();

  // ── Hoja 1: una fila por caída ──
  const hoja = libro.addWorksheet('Caídas', { views: [{ state: 'frozen', ySplit: 4, xSplit: 7 }] });
  columnas.forEach(([, , ancho], i) => { hoja.getColumn(i + 1).width = ancho; });
  cabecera(hoja, 'Reporte de caídas de servidores', { desde, hasta, tipo, origen, ancho: columnas.length });
  const enc = hoja.getRow(4);
  columnas.forEach(([titulo], i) => { enc.getCell(i + 1).value = titulo; });
  estiloEncabezado(enc);
  filas.forEach((f, k) => {
    const fila = hoja.getRow(5 + k);
    columnas.forEach(([, clave], i) => { fila.getCell(i + 1).value = sanitizarCeldaExcel(clave === 'n' ? k + 1 : f[clave]); });
    fila.eachCell((c) => {
      c.alignment = { vertical: 'top', wrapText: true };
      c.border = { bottom: borde };
      if (k % 2) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GRIS } };
    });
    const estado = fila.getCell(columnas.findIndex(([, cl]) => cl === 'estado') + 1);
    estado.font = { bold: true, color: { argb: f.estado === 'Recuperado' || f.estado === 'Simulación terminada' ? 'FF067647' : 'FFB42318' } };
    // Origen: azul las simulaciones, rojo las caídas reales
    const celdaOrigen = fila.getCell(columnas.findIndex(([, cl]) => cl === 'origen') + 1);
    celdaOrigen.font = { bold: true, color: { argb: f.origen === 'Simulación' ? 'FF114BB5' : 'FFB42318' } };
  });
  if (!filas.length) hoja.getCell(5, 1).value = 'No hay caídas ni simulaciones registradas en este periodo.';
  // Filtro en cada columna: permite filtrar por servidor, tipo, servicio, estado, etc.
  hoja.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + Math.max(filas.length, 1), column: columnas.length } };

  // ── Hoja 2: resumen por servidor y por servicio ──
  const res = libro.addWorksheet('Resumen');
  [26, 10, 12, 18, 22].forEach((w, i) => { res.getColumn(i + 1).width = w; });
  cabecera(res, 'Resumen de caídas', { desde, hasta, tipo, origen, ancho: 5 });
  const agrupar = (clave) => {
    const m = new Map();
    for (const f of filas) {
      for (const k of String(f[clave]).split(' · ')) {
        const g = m.get(k) || { nombre: k, tipo: f.tipo, caidas: 0, minutos: 0, ultima: f.inicio };
        g.caidas += 1;
        g.minutos += f.duracionMin;
        if (f.inicio > g.ultima) g.ultima = f.inicio;
        m.set(k, g);
      }
    }
    return [...m.values()].sort((a, b) => b.caidas - a.caidas || b.minutos - a.minutos);
  };
  let r = 4;
  const tabla = (titulo, encabezados, datos) => {
    res.getCell(r, 1).value = titulo;
    res.getCell(r, 1).font = { bold: true, size: 12, color: { argb: AZUL } };
    r += 1;
    const e = res.getRow(r);
    encabezados.forEach((t, i) => { e.getCell(i + 1).value = t; });
    estiloEncabezado(e);
    r += 1;
    for (const d of datos) {
      const fila = res.getRow(r);
      d.forEach((v, i) => { fila.getCell(i + 1).value = sanitizarCeldaExcel(v); fila.getCell(i + 1).border = { bottom: borde }; });
      r += 1;
    }
    if (!datos.length) { res.getCell(r, 1).value = 'Sin datos'; r += 1; }
    r += 1;
  };
  tabla('Totales', ['Indicador', 'Valor'], [
    ['Registros en el periodo', filas.length],
    ['Caídas reales', filas.filter((f) => f.origen === 'Caída real').length],
    ['Caídas por simulación', filas.filter((f) => f.origen === 'Simulación').length],
    ['Caídas reales en curso', filas.filter((f) => f.origen === 'Caída real' && f.estado !== 'Recuperado').length],
    ['Servidores físicos', filas.filter((f) => f.tipo === 'Físico').length],
    ['Servidores virtuales', filas.filter((f) => f.tipo === 'Virtual').length],
  ]);
  tabla('Caídas por servidor', ['Servidor', 'Tipo', 'Caídas', 'Tiempo caído', 'Última caída'],
    agrupar('servidor').map((g) => [g.nombre, g.tipo, g.caidas, duracionLegible(g.minutos * 60000), fechaHora(g.ultima)]));
  tabla('Caídas por servicio afectado', ['Servicio', '', 'Caídas', 'Tiempo caído', 'Última caída'],
    agrupar('servicios').map((g) => [g.nombre, '', g.caidas, duracionLegible(g.minutos * 60000), fechaHora(g.ultima)]));

  return Buffer.from(await libro.xlsx.writeBuffer());
}

export default { filasReporte, libroReporte };
