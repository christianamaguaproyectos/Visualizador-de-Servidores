// Límite de intentos de inicio de sesión: por usuario y por IP (varias personas pueden entrar desde la misma IP)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../../backend/src/middleware/rateLimitMiddleware.js';

const limitador = () => createRateLimiter({
  windowMs: 60_000,
  maxRequests: 10,
  keyGenerator: (req) => `${req.ip}|${String(req.body?.username || '').trim().toLowerCase()}`,
});

/** Llama al middleware y dice si dejó pasar (true) o respondió 429 (false) */
function intentar(mw, ip, username) {
  let paso = false;
  let estado = 200;
  const res = { setHeader() {}, status(c) { estado = c; return this; }, json() { return this; } };
  mw({ ip, path: '/api/auth/login', body: { username } }, res, () => { paso = true; });
  return paso && estado === 200;
}

test('20 personas desde la misma IP pueden iniciar sesión (cada una con su cupo)', () => {
  const mw = limitador();
  for (let i = 1; i <= 20; i++) assert.equal(intentar(mw, '10.0.0.5', `usuario${i}`), true, `usuario${i} bloqueado`);
});

test('una misma cuenta queda frenada después de 10 intentos desde la misma IP', () => {
  const mw = limitador();
  for (let i = 0; i < 10; i++) assert.equal(intentar(mw, '10.0.0.5', 'admin'), true);
  assert.equal(intentar(mw, '10.0.0.5', 'admin'), false);
  assert.equal(intentar(mw, '10.0.0.5', ' ADMIN '), false, 'mayúsculas o espacios no saltan el límite');
  assert.equal(intentar(mw, '10.0.0.6', 'admin'), true, 'otra IP tiene su propio cupo');
});
