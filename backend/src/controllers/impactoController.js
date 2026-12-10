/**
 * Impacto Controller — Impacto de servicios.
 * Delgado: valida la entrada (dtos/impactoDto.js) → delega en impactoService → responde JSON.
 * Todo error va a next(err): el errorHandler nunca expone mensajes crudos de PostgreSQL.
 */

import impactoService from '../services/impactoService.js';
import { CONTENT_TYPE_XLSX, libroReporte } from '../services/reporteCaidasService.js';
import {
  exigirObjeto, parseComponenteCambios, parseComponenteNuevo, parseFiltroReporte, parseId, parseListaIds,
  parseServicioCambios, parseServicioNuevo, usuarioSesion,
} from '../dtos/impactoDto.js';
import { ValidationError } from '../middleware/errorHandler.js';

/** Envuelve un manejador async: cualquier error va al errorHandler */
const manejar = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (error) {
    next(error);
  }
};

class ImpactoController {
  /** GET /api/impacto/servidores — estado de monitoreo de cada servidor */
  servidores = manejar(async (req, res) => {
    res.json({ servers: await impactoService.listarServidores() });
  });

  /** GET /api/impacto — servicios, componentes y estado actual */
  panorama = manejar(async (req, res) => {
    res.json(await impactoService.panorama());
  });

  /** GET /api/impacto/simular?ids=1,2 — qué pasaría si cayeran esos servidores */
  simular = manejar(async (req, res) => {
    const ids = parseListaIds(req.query.ids);
    if (!ids.length) throw new ValidationError('Indique al menos un servidor en ids');
    res.json(await impactoService.simular(ids));
  });

  /** POST /api/impacto/simulaciones { serverId } — registra una simulación de caída (para el reporte) */
  registrarSimulacion = manejar(async (req, res) => {
    exigirObjeto(req.body);
    const r = await impactoService.registrarSimulacion(parseId(req.body.serverId, 'serverId'), usuarioSesion(req));
    res.status(201).json({ simulation: r });
  });

  /** PUT /api/impacto/simulaciones/:id/fin — la simulación se quitó */
  finalizarSimulacion = manejar(async (req, res) => {
    await impactoService.finalizarSimulacion(parseId(req.params.id));
    res.status(204).end();
  });

  /** GET /api/impacto/reporte-caidas?desde&hasta&tipo&origen — Excel de caídas reales y simuladas (con detalles técnicos) */
  reporteCaidas = manejar(async (req, res) => {
    const filtro = parseFiltroReporte(req.query);
    const buffer = await libroReporte(filtro);
    const dia = (d) => new Date(d.getTime() - 5 * 3600000).toISOString().slice(0, 10); // fecha de Ecuador
    res.setHeader('Content-Type', CONTENT_TYPE_XLSX);
    res.setHeader('Content-Disposition', `attachment; filename="reporte_caidas${filtro.origen === 'todos' ? '' : filtro.origen === 'real' ? '_reales' : '_simulaciones'}_${dia(filtro.desde)}_a_${dia(new Date(filtro.hasta - 1))}.xlsx"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  });

  crearServicio = manejar(async (req, res) => {
    res.status(201).json({ service: await impactoService.crearServicio(parseServicioNuevo(req.body), usuarioSesion(req)) });
  });

  editarServicio = manejar(async (req, res) => {
    res.json({ service: await impactoService.editarServicio(parseId(req.params.id), parseServicioCambios(req.body)) });
  });

  eliminarServicio = manejar(async (req, res) => {
    await impactoService.eliminarServicio(parseId(req.params.id));
    res.status(204).end();
  });

  agregarComponente = manejar(async (req, res) => {
    const comp = await impactoService.agregarComponente(parseId(req.params.id), parseComponenteNuevo(req.body), usuarioSesion(req));
    res.status(201).json({ component: comp });
  });

  editarComponente = manejar(async (req, res) => {
    res.json({ component: await impactoService.editarComponente(parseId(req.params.id), parseComponenteCambios(req.body)) });
  });

  eliminarComponente = manejar(async (req, res) => {
    await impactoService.eliminarComponente(parseId(req.params.id));
    res.status(204).end();
  });
}

export default new ImpactoController();
