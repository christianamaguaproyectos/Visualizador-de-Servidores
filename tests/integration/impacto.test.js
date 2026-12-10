// Integración de Impacto de servicios contra la app REAL + PostgreSQL.
// Se omite si no hay TEST_POSTGRES_URL (tests/helpers/appDePrueba.js).
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {
  CREDENCIALES, URL_BD, clienteHttp, crearUsuarios, iniciarApp, motivoParaOmitir, prepararBaseDeDatos,
} from '../helpers/appDePrueba.js';

const omitir = motivoParaOmitir();

describe('Impacto de servicios (integración)', { skip: omitir || false }, () => {
  let app;
  let admin;
  let lector;
  const S = {};
  let servicio;

  async function crearServidor(type, nombre, ip, rack) {
    const r = await admin.api('POST', '/api/servers', {
      body: { type, nombre, rack_norm: rack, rack_raw: rack, ip, estado: 'NO_CRITICO', activo: 'SI' },
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const id = r.data?.server?.id ?? r.data?.id ?? r.data?.data?.id;
    assert.ok(id, 'la respuesta debe traer el id');
    return String(id);
  }

  async function sql(texto, valores = []) {
    const cliente = new pg.Client({ connectionString: URL_BD });
    await cliente.connect();
    try {
      return await cliente.query(texto, valores);
    } finally {
      await cliente.end();
    }
  }

  before(async () => {
    await prepararBaseDeDatos();
    crearUsuarios();
    app = await iniciarApp();
    admin = clienteHttp(app.base);
    lector = clienteHttp(app.base);
    assert.equal((await admin.login(CREDENCIALES.admin)).status, 200);
    assert.equal((await lector.login(CREDENCIALES.lector)).status, 200);
    assert.equal((await admin.api('POST', '/api/racks', { body: { name: 'RACK-IMP', raw_name: 'RACK-IMP' } })).status, 201);
    S.host = await crearServidor('fisicos', 'IMP-HOST', '198.51.100.21', 'RACK-IMP');
    S.seg = await crearServidor('virtuales', 'IMP-SEG', '198.51.100.22', 'imp host');
    S.bdd = await crearServidor('virtuales', 'IMP-BDD', '198.51.100.23', 'IMP-HOST');
    S.nodo1 = await crearServidor('virtuales', 'IMP-NODO1', '198.51.100.24', 'OTRO');
    S.nodo2 = await crearServidor('virtuales', 'IMP-NODO2', '198.51.100.25', 'OTRO');
    // El sync crea un host de monitoreo por servidor: se desactivan sus checks para que el
    // scheduler real no cambie el estado durante la prueba
    await sql(`UPDATE monitoring.checks SET enabled = FALSE
               WHERE host_id IN (SELECT id FROM monitoring.hosts WHERE host(ip) LIKE '198.51.100.%')`);
    await sql("UPDATE monitoring.hosts SET estado_actual = 'UP' WHERE host(ip) LIKE '198.51.100.%'");
  });

  after(async () => {
    if (app) {
      const codigo = await app.detener();
      assert.equal(codigo, 0, `apagado limpio con SIGTERM (código ${codigo})`);
    }
  });

  test('sin sesión -> 401; el lector no puede escribir', async () => {
    const anon = clienteHttp(app.base);
    assert.equal((await anon.api('GET', '/api/impacto')).status, 401);
    assert.equal((await lector.api('POST', '/api/impacto/servicios', { body: { name: 'X' } })).status, 403);
  });

  test('registra el servicio y sus servidores', async () => {
    const r = await admin.api('POST', '/api/impacto/servicios', { body: { name: 'ERP Prueba', description: 'Servicio de prueba' } });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    servicio = r.data.service.id;
    const dup = await admin.api('POST', '/api/impacto/servicios', { body: { name: 'ERP Prueba' } });
    assert.equal(dup.status, 409);

    const comp = (body) => admin.api('POST', `/api/impacto/servicios/${servicio}/componentes`, { body });
    assert.equal((await comp({ serverId: S.seg, role: 'Seguridad', impact: 'TOTAL' })).status, 201);
    assert.equal((await comp({ serverId: S.bdd, role: 'Base de datos', impact: 'TOTAL' })).status, 201);
    assert.equal((await comp({ serverId: S.nodo1, impact: 'NINGUNO' })).status, 201);
    assert.equal((await comp({ serverId: S.nodo2, impact: 'PARCIAL', impactDetail: 'Sin reportes' })).status, 201);
    assert.equal((await comp({ serverId: S.seg })).status, 409, 'el mismo servidor dos veces');
    assert.equal((await comp({ serverId: '999999999' })).status, 404);
  });

  test('panorama: estado actual con Monitoreo y VMs unidas a su host', async () => {
    const r = await lector.api('GET', '/api/impacto');
    assert.equal(r.status, 200);
    const s = r.data.services.find((x) => x.id === servicio);
    assert.equal(s.components.length, 4);
    assert.equal(r.data.hosts[S.seg], S.host, 'el Host "imp host" coincide con el físico IMP-HOST');
    assert.equal(r.data.actual.servicios.find((x) => x.serviceId === servicio).estado, 'FUNCIONA');

    // Caída real: IMP-BDD en DOWN según Monitoreo
    await sql("UPDATE monitoring.hosts SET estado_actual = 'DOWN' WHERE host(ip) = '198.51.100.23'");
    const r2 = await lector.api('GET', '/api/impacto');
    const actual = r2.data.actual.servicios.find((x) => x.serviceId === servicio);
    assert.equal(actual.estado, 'NO_FUNCIONA');
    assert.equal(actual.componentesCaidos[0].serverId, S.bdd);
    await sql("UPDATE monitoring.hosts SET estado_actual = 'UP' WHERE host(ip) = '198.51.100.23'");
  });

  test('simulación: efecto de cada servidor y caída del host', async () => {
    const uno = await lector.api('GET', `/api/impacto/simular?ids=${S.nodo1}`);
    assert.equal(uno.status, 200);
    assert.equal(uno.data.servicios.find((x) => x.serviceId === servicio).estado, 'FUNCIONA', 'NINGUNO: sigue');
    const dos = await lector.api('GET', `/api/impacto/simular?ids=${S.nodo2}`);
    assert.equal(dos.data.servicios.find((x) => x.serviceId === servicio).estado, 'PARCIAL');

    // Cae el host: caen SEG y BDD (VMs alojadas en él)
    const host = await lector.api('GET', `/api/impacto/simular?ids=${S.host}`);
    const caidos = new Map(host.data.servidoresCaidos.map((c) => [c.id, c]));
    assert.equal(caidos.get(S.seg).motivo, 'HOST');
    assert.equal(caidos.get(S.bdd).motivo, 'HOST');
    assert.equal(caidos.has(S.nodo2), false);
    assert.equal(host.data.servicios.find((x) => x.serviceId === servicio).estado, 'NO_FUNCIONA');

    assert.equal((await lector.api('GET', '/api/impacto/simular')).status, 400);
    assert.equal((await lector.api('GET', '/api/impacto/simular?ids=abc')).status, 400);
    assert.equal((await admin.api('POST', '/api/impacto/requisitos', { body: {} })).status, 404, 'ya no existen requisitos');
  });

  test('«si cae, también caen»: guardar, simular y validar', async () => {
    const r = await admin.api('GET', '/api/impacto');
    const comps = r.data.services.find((x) => x.id === servicio).components;
    const idDe = (srv) => comps.find((x) => x.serverId === srv).id;
    const nodo1 = idDe(S.nodo1);
    const ed = await admin.api('PUT', `/api/impacto/componentes/${nodo1}`, { body: { alsoFails: [idDe(S.nodo2)] } });
    assert.equal(ed.status, 200, JSON.stringify(ed.data));
    assert.deepEqual(ed.data.component.alsoFails, [idDe(S.nodo2)]);

    const sim = await lector.api('GET', `/api/impacto/simular?ids=${S.nodo1}`);
    const x = sim.data.servicios.find((y) => y.serviceId === servicio);
    assert.deepEqual(x.componentesCaidos.map((c) => c.serverId).sort(), [S.nodo1, S.nodo2].sort());
    assert.equal(x.estado, 'PARCIAL', 'arrastra a NODO2 (PARCIAL)');

    assert.equal((await admin.api('PUT', `/api/impacto/componentes/${nodo1}`, { body: { alsoFails: [nodo1] } })).status, 400, 'a sí mismo');
    const otro = await admin.api('POST', '/api/impacto/servicios', { body: { name: 'Otro servicio' } });
    const ajeno = await admin.api('POST', `/api/impacto/servicios/${otro.data.service.id}/componentes`, { body: { serverId: S.host } });
    assert.equal((await admin.api('PUT', `/api/impacto/componentes/${nodo1}`, { body: { alsoFails: [ajeno.data.component.id] } })).status, 400, 'de otro servicio');
    assert.equal((await admin.api('DELETE', `/api/impacto/servicios/${otro.data.service.id}`)).status, 204);
    assert.equal((await admin.api('PUT', `/api/impacto/componentes/${nodo1}`, { body: { alsoFails: [] } })).data.component.alsoFails.length, 0);
  });

  test('reporte de caídas en Excel: caída real cruzada con el inventario y el servicio', async () => {
    // Una caída de IMP-BDD (VM, «Base de datos» de ERP Prueba) de 10 minutos, ya recuperada
    await sql(`INSERT INTO monitoring.incidents (host_id, severity, state, opened_at, last_event_at, closed_at, summary)
               SELECT id, 'critical', 'resolved', NOW() - INTERVAL '20 minutes', NOW() - INTERVAL '10 minutes', NOW() - INTERVAL '10 minutes', 'IMP-BDD - Host caído'
               FROM monitoring.hosts WHERE host(ip) = '198.51.100.23' ORDER BY id LIMIT 1`);
    const pedir = (q, cookie = lector.cookie) => fetch(`${app.base}/api/impacto/reporte-caidas${q}`, { headers: cookie ? { cookie } : {}, redirect: 'manual' });
    assert.equal((await pedir('', '')).status, 401, 'sin sesión');
    assert.equal((await pedir('?desde=2026-02-30')).status, 400, 'fecha inválida');
    assert.equal((await pedir('?tipo=otro')).status, 400, 'tipo inválido');

    const leer = async (q) => {
      const res = await pedir(q);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /spreadsheetml/);
      const { default: ExcelJS } = await import('exceljs');
      const libro = new ExcelJS.Workbook();
      await libro.xlsx.load(Buffer.from(await res.arrayBuffer()));
      const hoja = libro.getWorksheet('Caídas');
      const titulos = hoja.getRow(4).values.slice(1);
      const filas = [];
      hoja.eachRow((fila, n) => { if (n > 4) filas.push(Object.fromEntries(titulos.map((t, i) => [t, fila.getCell(i + 1).value]))); });
      return { titulos, filas, resumen: libro.getWorksheet('Resumen') };
    };
    const { titulos, filas, resumen } = await leer('?tipo=virtuales');
    const fila = filas.find((x) => x.Servidor === 'IMP-BDD');
    assert.ok(fila, 'la caída aparece en el reporte');
    assert.equal(fila.Tipo, 'Virtual');
    assert.equal(fila['Función (a qué se dedica)'], 'Base de datos');
    assert.equal(fila['Servicio afectado'], 'ERP Prueba');
    assert.equal(fila['Efecto en el servicio'], 'ERP Prueba: Deja de funcionar');
    assert.equal(fila.Estado, 'Recuperado');
    assert.equal(fila['Duración'], '10 min');
    assert.ok(titulos.includes('Sistema operativo'), 'siempre con detalles técnicos');
    assert.ok(resumen, 'hoja de resumen');
    const soloFisicos = await leer('?tipo=fisicos');
    assert.ok(!soloFisicos.filas.some((x) => x.Servidor === 'IMP-BDD'), 'el filtro por tipo la excluye');
  });

  test('simulaciones registradas: entran al reporte con origen «Simulación» y se filtran', async () => {
    // Cualquier usuario con sesión puede simular; se registra quién y cuándo
    const r = await lector.api('POST', '/api/impacto/simulaciones', { body: { serverId: S.host } });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.ok(r.data.simulation.caidos >= 2, 'cae el host y su VM');
    assert.equal((await lector.api('POST', '/api/impacto/simulaciones', { body: { serverId: '999999999' } })).status, 404);
    assert.equal((await lector.api('POST', '/api/impacto/simulaciones', { body: {} })).status, 400);
    const anonimo = clienteHttp(app.base);
    assert.equal((await anonimo.api('POST', '/api/impacto/simulaciones', { body: { serverId: S.host } })).status, 401);

    const { default: ExcelJS } = await import('exceljs');
    const leer = async (q) => {
      const res = await fetch(`${app.base}/api/impacto/reporte-caidas${q}`, { headers: { cookie: lector.cookie } });
      assert.equal(res.status, 200);
      const libro = new ExcelJS.Workbook();
      await libro.xlsx.load(Buffer.from(await res.arrayBuffer()));
      const hoja = libro.getWorksheet('Caídas');
      const titulos = hoja.getRow(4).values.slice(1);
      const filas = [];
      hoja.eachRow((fila, n) => { if (n > 4) filas.push(Object.fromEntries(titulos.map((t, i) => [t, fila.getCell(i + 1).value]))); });
      return filas;
    };
    let sims = (await leer('?origen=simulacion')).filter((x) => x.Servidor === 'IMP-HOST' || x.Servidor === 'IMP-BDD');
    const host = sims.find((x) => x.Servidor === 'IMP-HOST');
    const vm = sims.find((x) => x.Servidor === 'IMP-BDD');
    assert.equal(host.Origen, 'Simulación');
    assert.equal(host['Detalle / motivo'], 'Caída simulada de este servidor');
    assert.equal(host.Estado, 'Simulación activa');
    assert.equal(vm['Detalle / motivo'], 'Cae con su host IMP-HOST');
    assert.equal(vm['Servicio afectado'], 'ERP Prueba');

    // Al quitarla se registra el fin; quitarla dos veces no falla
    assert.equal((await lector.api('PUT', `/api/impacto/simulaciones/${r.data.simulation.id}/fin`, { body: {} })).status, 204);
    assert.equal((await lector.api('PUT', `/api/impacto/simulaciones/${r.data.simulation.id}/fin`, { body: {} })).status, 204);
    assert.equal((await lector.api('PUT', '/api/impacto/simulaciones/999999999/fin', { body: {} })).status, 404);
    sims = await leer('?origen=simulacion');
    assert.equal(sims.find((x) => x.Servidor === 'IMP-HOST').Estado, 'Simulación terminada');

    // Filtro por origen: las reales no incluyen simulaciones y viceversa
    assert.ok((await leer('?origen=real')).every((x) => x.Origen === 'Caída real'));
    assert.ok(sims.every((x) => x.Origen === 'Simulación'));
    const todas = await leer('');
    assert.ok(todas.some((x) => x.Origen === 'Caída real') && todas.some((x) => x.Origen === 'Simulación'));
    assert.equal((await lector.api('GET', '/api/impacto/reporte-caidas?origen=otro')).status, 400);
  });

  test('editar y quitar', async () => {
    const r = await admin.api('GET', '/api/impacto');
    const c = r.data.services.find((x) => x.id === servicio).components.find((x) => x.serverId === S.bdd);
    const ed = await admin.api('PUT', `/api/impacto/componentes/${c.id}`, { body: { impact: 'PARCIAL', impactDetail: 'Solo consultas' } });
    assert.equal(ed.status, 200, JSON.stringify(ed.data));
    assert.equal(ed.data.component.impact, 'PARCIAL');
    assert.equal((await admin.api('PUT', `/api/impacto/componentes/${c.id}`, { body: { serverId: S.seg } })).status, 400);
    assert.equal((await admin.api('DELETE', `/api/impacto/componentes/${c.id}`)).status, 204);
    assert.equal((await admin.api('DELETE', `/api/impacto/servicios/${servicio}`)).status, 204);
    assert.equal((await admin.api('DELETE', `/api/impacto/servicios/${servicio}`)).status, 404);
  });

  test('three.js para la vista 3D: con sesión, lista cerrada y sin especificador desnudo', async () => {
    const anon = clienteHttp(app.base);
    assert.notEqual((await anon.api('GET', '/vendor/three/three.module.js')).status, 200, 'sin sesión no se sirve');
    const modulo = await lector.api('GET', '/vendor/three/three.module.js');
    assert.equal(modulo.status, 200);
    assert.match(modulo.headers.get('content-type'), /javascript/);
    const controles = await lector.api('GET', '/vendor/three/addons/controls/OrbitControls.js');
    assert.equal(controles.status, 200);
    assert.match(controles.data, /from\s*['"]\/vendor\/three\/three\.module\.js['"]/);
    assert.doesNotMatch(controles.data, /from\s*['"]three['"]/);
    assert.equal((await lector.api('GET', '/vendor/three/../package.json')).status, 404);
    assert.equal((await lector.api('GET', '/vendor/three/addons/renderers/CSS2DRenderer.js')).status, 404);
  });

  test('estado de monitoreo por servidor (lo usan Físicos y Virtuales)', async () => {
    const r = await lector.api('GET', '/api/impacto/servidores');
    assert.equal(r.status, 200);
    const s = r.data.servers.find((x) => x.id === S.host);
    assert.equal(s.status, 'UP');
    assert.equal(s.monitoring.enabled, true);
  });
});
