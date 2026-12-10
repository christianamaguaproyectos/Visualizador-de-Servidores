// Reporte de caídas: validación del filtro y duración legible (sin base de datos).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFiltroReporte } from '../../backend/src/dtos/impactoDto.js';
import { duracionLegible } from '../../backend/src/services/reporteCaidasService.js';

test('parseFiltroReporte: días completos en hora de Ecuador, tipo y origen', () => {
  const f = parseFiltroReporte({ desde: '2026-11-01', hasta: '2026-11-30', tipo: 'fisicos' });
  assert.equal(f.desde.toISOString(), '2026-11-01T05:00:00.000Z');
  assert.equal(f.hasta.toISOString(), '2026-12-01T05:00:00.000Z', '«hasta» incluye todo ese día');
  assert.equal(f.tipo, 'fisicos');
  assert.equal(f.origen, 'todos');
  assert.equal(parseFiltroReporte({ origen: 'simulacion' }).origen, 'simulacion');
  const def = parseFiltroReporte({});
  assert.equal(def.tipo, 'todos');
  assert.equal(def.origen, 'todos');
  assert.equal(Math.round((def.hasta - def.desde) / 86400000), 1, 'por defecto, solo el día de hoy');
});

test('parseFiltroReporte: rechaza fechas inválidas, orden invertido, periodo largo y tipo desconocido', () => {
  for (const q of [{ desde: '2026-02-30' }, { desde: '01/11/2026' }, { desde: '2026-12-05', hasta: '2026-12-01' },
    { desde: '2024-01-01', hasta: '2026-01-01' }, { tipo: 'otro' }, { origen: 'inventado' }]) {
    assert.throws(() => parseFiltroReporte(q), /fecha|formato|anterior|366|tipo|origen/, JSON.stringify(q));
  }
});

test('duracionLegible', () => {
  assert.equal(duracionLegible(30 * 1000), '30 s');
  assert.equal(duracionLegible(45 * 60000), '45 min');
  assert.equal(duracionLegible(125 * 60000), '2 h 05 min');
  assert.equal(duracionLegible(26 * 3600000), '1 d 2 h');
  assert.equal(duracionLegible(-1), '');
});
