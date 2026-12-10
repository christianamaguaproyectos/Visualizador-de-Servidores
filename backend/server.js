import express from 'express';
import cors from 'cors';
import session from 'express-session';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Validación de entorno (debe ejecutarse primero)
import env from './src/config/env.js';

// Configuración y constantes
import { APP_CONFIG } from './src/config/constants.js';

// Servicios
import sseService from './src/services/sseService.js';
import networkSecurityService from './src/services/networkSecurityService.js';

// Controladores
import dataController from './src/controllers/dataController.js';
import rackController from './src/controllers/rackController.js';
import metaController from './src/controllers/metaController.js';
import authController from './src/controllers/authController.js';
import userController from './src/controllers/userController.js';
import clusterRoutes from './src/routes/clusterRoutes.js';
import impactoRouter from './src/routes/impactoRoutes.js';
import vendorThreeRoutes from './src/routes/vendorThreeRoutes.js';

// Middleware
import { requireAuth, requireAdmin, requireSuperAdmin, injectUser } from './src/middleware/authMiddleware.js';
import { createRateLimiter } from './src/middleware/rateLimitMiddleware.js';
import { attachRequestContext, structuredApiRequestLogger } from './src/middleware/requestContextMiddleware.js';
import { securityHeadersMiddleware } from './src/middleware/securityHeadersMiddleware.js';
import { errorHandler } from './src/middleware/errorHandler.js';
import { createCsrfProtection, getCsrfToken } from './src/middleware/csrfMiddleware.js';
import { crearSessionStore } from './src/services/sessionStoreService.js';

// Utilidades
import Logger from './src/utils/logger.js';
// Monitoreo (carga condicional)
import monitoringConfig from './src/monitoring/config/monitoringConfig.js';

/**
 * Aplicación principal
 * Inicializa el servidor Express y configura todos los servicios
 */
class Application {
  constructor() {
    this.app = express();
    this.port = process.env.PORT || APP_CONFIG.DEFAULT_PORT;
    this.authRateLimiter = createRateLimiter({
      windowMs: 15 * 60 * 1000,
      maxRequests: 10,
      message: 'Demasiados intentos de autenticacion. Espere 15 minutos e intente nuevamente.'
    });
    // Inicio de sesión: 10 intentos por usuario y por IP. Si varias personas entran desde la misma IP
    // (oficina detrás de un NAT o un proxy), cada una tiene su propio cupo y no se bloquean entre sí;
    // quien prueba contraseñas de una cuenta sigue frenado. Un tope por IP frena a quien prueba muchas cuentas.
    this.loginPorUsuarioRateLimiter = createRateLimiter({
      windowMs: 15 * 60 * 1000,
      maxRequests: 10,
      keyGenerator: (req) => `${req.ip}|${String(req.body?.username || '').trim().toLowerCase().slice(0, 100)}`,
      message: 'Demasiados intentos de autenticacion. Espere 15 minutos e intente nuevamente.'
    });
    this.loginPorIpRateLimiter = createRateLimiter({
      windowMs: 15 * 60 * 1000,
      maxRequests: 100,
      message: 'Demasiados intentos de autenticacion. Espere 15 minutos e intente nuevamente.'
    });
  }

  /**
   * Inicializa la configuración y servicios
   */
  async initialize() {
    Logger.success('Modo PostgreSQL: Sistema completamente basado en BD');

    // Configurar middleware
    this._setupMiddleware();

    // Configurar rutas (async: carga routers dinámicos antes del errorHandler)
    await this._setupRoutes();

    // Iniciar monitoreo si está habilitado
    if (monitoringConfig.enabled) {
      Logger.info('Monitoreo habilitado, iniciando scheduler...');
      try {
        const { default: scheduler } = await import('./src/monitoring/scheduler/scheduler.js');
        this.scheduler = scheduler; // referencia para detenerlo en el apagado limpio
        // El scheduler ejecuta los checks directamente (el antiguo worker BullMQ ya no existe)
        scheduler.start().catch((e) => Logger.error('Error iniciando scheduler:', e.message));
      } catch (e) { Logger.error('Error iniciando scheduler:', e.message); }
    } else {
      Logger.info('Monitoreo deshabilitado (establece MONITORING_ENABLED=1 para activarlo).');
    }
  }

  /**
   * Configura el middleware de Express
   */
  _setupMiddleware() {
    // Detrás de un reverse proxy, permite que req.ip / req.protocol usen X-Forwarded-*
    // (configurable con TRUST_PROXY; por defecto desactivado)
    this.app.set('trust proxy', env.TRUST_PROXY);

    // CORS: solo los orígenes listados en CORS_ORIGINS (vacío = solo el mismo origen)
    this.app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
    this.app.use(securityHeadersMiddleware);
    // Límite explícito del cuerpo JSON para evitar cuerpos enormes
    this.app.use(express.json({ limit: '256kb' }));
    this.app.use(attachRequestContext);
    
    // Middleware de sesiones
    this.app.use(session({
      // Sesiones en PostgreSQL (sobreviven a reinicios y se pueden invalidar por usuario)
      store: crearSessionStore(),
      secret: env.SESSION_SECRET,
      resave: false,
      saveUninitialized: false,
      cookie: {
        maxAge: 24 * 60 * 60 * 1000, // 24 horas
        httpOnly: true,
        // En produccion usa deteccion automatica (https => secure, http => no secure)
        // para no romper sesiones en despliegues on-prem sin TLS terminado en la app.
        secure: process.env.NODE_ENV === 'production' ? 'auto' : false,
        sameSite: 'lax'
      }
    }));
    
    // Protección CSRF para POST/PUT/PATCH/DELETE (origen + token X-CSRF-Token)
    // APP_URL incluida: detrás de un proxy que no reenvía el Host original, el navegador
    // manda Origin = APP_URL mientras req.get('host') es interno (ej. localhost:3000)
    this.app.use(createCsrfProtection({ allowedOrigins: [env.APP_URL, ...env.CORS_ORIGINS] }));

    // Inyectar información de usuario en todas las vistas
    this.app.use(injectUser);
    this.app.use(structuredApiRequestLogger);
    
    // Middleware de seguridad de red
    // Solo aplica restricciones si estamos en red pública
    this.app.use(networkSecurityService.createSecurityMiddleware());
  }

  /**
   * Configura todas las rutas de la aplicación
   */
  async _setupRoutes() {
    // ========================================
    // RUTAS PÚBLICAS (Sin autenticación)
    // ========================================
    
    // Página de login
    this.app.get('/login', (req, res) => {
      // Si ya está autenticado, redirigir a home
      if (req.session && req.session.user) {
        return res.redirect('/');
      }
      res.sendFile(path.join(__dirname, '..', 'frontend', 'public', 'login.html'));
    });

    // API de autenticación
    this.app.post('/api/auth/login', this.loginPorIpRateLimiter, this.loginPorUsuarioRateLimiter, (req, res, next) => authController.login(req, res, next));
    this.app.post('/api/auth/forgot-password', this.authRateLimiter, (req, res, next) => authController.forgotPassword(req, res, next));
    this.app.post('/api/auth/reset-password', this.authRateLimiter, (req, res, next) => authController.resetPassword(req, res, next));
    this.app.post('/api/auth/logout', (req, res, next) => authController.logout(req, res, next));
    this.app.get('/api/auth/session', (req, res, next) => authController.checkSession(req, res, next));

    // Archivos estáticos públicos (CSS, JS, imágenes)
    // Permitir acceso a archivos de login sin autenticación
    this.app.use('/login-styles.css', express.static(path.join(__dirname, '..', 'frontend', 'public', 'login-styles.css')));
    // Lógica de login (antes inline), fuentes auto-alojadas e icono: necesarios ANTES de iniciar sesión
    this.app.use('/js/paginas/login.js', express.static(path.join(__dirname, '..', 'frontend', 'public', 'js', 'paginas', 'login.js')));
    this.app.use('/fonts', express.static(path.join(__dirname, '..', 'frontend', 'public', 'fonts')));
    // Sistema visual común (tokens, componentes y comportamiento de ventanas): también lo usa el login
    for (const publico of ['css/tokens.css', 'css/ui-system.css', 'js/dominios/ui-system/modales.js', 'js/dominios/ui-system/modalTexto.js']) {
      this.app.use('/' + publico, express.static(path.join(__dirname, '..', 'frontend', 'public', ...publico.split('/'))));
    }
    this.app.use('/css/estilos-sin-inline.css', express.static(path.join(__dirname, '..', 'frontend', 'public', 'css', 'estilos-sin-inline.css')));
    this.app.use('/favicon.jpg', express.static(path.join(__dirname, '..', 'frontend', 'public', 'favicon.jpg')));
    
    // ========================================
    // MIDDLEWARE DE AUTENTICACIÓN
    // Todas las rutas después requieren login
    // ========================================
    this.app.use(requireAuth);

    // ========================================
    // RUTAS PROTEGIDAS (Requieren autenticación)
    // ========================================

    // Rutas de páginas HTML principales
    this.app.get('/', (req, res) => {
      res.sendFile(path.join(__dirname, '..', 'frontend', 'public', 'home.html'));
    });

    this.app.get('/fisicos', (req, res) => {
      res.sendFile(path.join(__dirname, '..', 'frontend', 'public', 'index.html'));
    });

    this.app.get('/virtuales', (req, res) => {
      res.sendFile(path.join(__dirname, '..', 'frontend', 'public', 'virtual.html'));
    });

    // Impacto de servicios: qué le pasa a cada servicio si cae uno de sus servidores
    this.app.get('/impacto', (req, res) => {
      res.sendFile(path.join(__dirname, '..', 'frontend', 'public', 'impacto.html'));
    });

    // three.js auto-alojado para la vista 3D de Impacto (lista cerrada de módulos; ver vendorThreeRoutes.js)
    this.app.use('/vendor/three', vendorThreeRoutes);

    this.app.get('/users', requireSuperAdmin, (req, res) => {
      res.sendFile(path.join(__dirname, '..', 'frontend', 'public', 'users.html'));
    });

    // Página de monitoreo (cualquier usuario autenticado)
    this.app.get('/monitoring.html', (req, res) => {
      res.sendFile(path.join(__dirname, '..', 'frontend', 'public', 'monitoring.html'));
    });

    // La pantalla de usuarios solo para superadmin, también si se pide el archivo directo
    // (debe ir ANTES de express.static, que si no la entregaría a cualquier sesión)
    this.app.use(['/users.html', '/users.js'], requireSuperAdmin);

    // Middleware estático (archivos protegidos)
    this.app.use(express.static(path.join(__dirname, '..', 'frontend', 'public')));

    // API de datos (cualquier usuario autenticado)
    this.app.get('/api/data', (req, res, next) => dataController.getData(req, res, next));
    this.app.get('/api/racks', (req, res, next) => dataController.getRacks(req, res, next));
    this.app.get('/api/servers', (req, res, next) => dataController.getServers(req, res, next));
    
    // API de metadata (cualquier usuario autenticado)
    this.app.get('/api/meta', (req, res, next) => metaController.getMeta(req, res, next));
    
    // API de usuario actual
    this.app.get('/api/auth/user', (req, res, next) => authController.getCurrentUser(req, res, next));

    // Token CSRF de la sesión (lo usa /js/csrf.js para firmar las peticiones que modifican datos)
    this.app.get('/api/auth/csrf', getCsrfToken);

    // API de clusters virtuales
    this.app.use('/api/clusters', clusterRoutes);

    // API de exportación (cualquier usuario autenticado)
    // Se espera (await) la carga para que quede registrada ANTES del errorHandler
    const { default: exportRoutes } = await import('./src/routes/exportRoutes.js');
    this.app.use('/api/export', exportRoutes);

    // API de Impacto de servicios (lectura y simulación: autenticado; escritura: admin dentro del router)
    this.app.use('/api/impacto', impactoRouter);

    // ========================================
    // RUTAS DE ADMINISTRADOR (Solo admin)
    // ========================================

    // CRUD de Servidores (solo admin)
    this.app.post('/api/servers', requireAdmin, (req, res, next) => dataController.createServer(req, res, next));
    this.app.put('/api/servers/:id', requireAdmin, (req, res, next) => dataController.updateServer(req, res, next));
    this.app.delete('/api/servers/:id', requireAdmin, (req, res, next) => dataController.deleteServer(req, res, next));
    this.app.put('/api/servers/:id/move', requireAdmin, (req, res, next) => dataController.moveServer(req, res, next));
    this.app.put('/api/servers/:id/reposition', requireAdmin, (req, res, next) => dataController.repositionServer(req, res, next));
    this.app.post('/api/servers/swap', requireAdmin, (req, res, next) => dataController.swapServers(req, res, next));

    // CRUD de Racks (solo admin)
    this.app.post('/api/racks', requireAdmin, (req, res, next) => rackController.createRack(req, res, next));
    this.app.get('/api/racks/:id', (req, res, next) => rackController.getRackDetails(req, res, next));
    this.app.put('/api/racks/:id', requireAdmin, (req, res, next) => rackController.updateRack(req, res, next));
    this.app.delete('/api/racks/:id', requireAdmin, (req, res, next) => rackController.deleteRack(req, res, next));
    this.app.delete('/api/racks/by-name/:name', requireAdmin, (req, res, next) => rackController.deleteRackByName(req, res, next));

    // CRUD de Usuarios (solo admin)
    this.app.get('/api/users', (req, res, next) => userController.getAllUsers(req, res, next));
    this.app.get('/api/users/me', (req, res, next) => userController.getMyProfile(req, res, next));
    this.app.post('/api/users', (req, res, next) => userController.createUser(req, res, next));
    this.app.put('/api/users/:id', (req, res, next) => userController.updateUser(req, res, next));
    this.app.post('/api/users/:id/change-password', (req, res, next) => userController.changePassword(req, res, next));
    this.app.delete('/api/users/:id', (req, res, next) => userController.deleteUser(req, res, next));
    this.app.delete('/api/users/:id/permanent', (req, res, next) => userController.permanentlyDeleteUser(req, res, next));

    // SSE (Server-Sent Events) - todos los usuarios autenticados
    this.app.get('/events', (req, res, next) => sseService.addClient(req, res, next));

    // ========================================
    // RUTAS DE MONITOREO (opt-in)
    // ========================================
    if (monitoringConfig.enabled) {
      try {
        const { default: monitoringRouter } = await import('./src/monitoring/routes/index.js');
        this.app.use('/api/monitoring', monitoringRouter);
      } catch (err) {
        Logger.error('❌ Error cargando rutas de monitoreo:', err);
      }
    }

    // ========================================
    // 404 JSON para rutas /api inexistentes
    // ========================================
    this.app.use('/api', (req, res) => {
      res.status(404).json({
        error: 'Ruta no encontrada',
        code: 'NOT_FOUND',
        requestId: req.requestId || null,
      });
    });

    // ========================================
    // ERROR HANDLER CENTRALIZADO (debe ir AL FINAL)
    // ========================================
    this.app.use(errorHandler);
   }

  /**
   * Inicia el servidor HTTP
   */
  start() {
    // Obtener binding seguro según tipo de red
    const secureBinding = networkSecurityService.getSecureBindAddress();
    const bindAddress = secureBinding.bindAddress;
    const networkInfo = secureBinding.networkInfo;

    // Mostrar información de seguridad
    networkSecurityService.logSecurityStatus();

    // Guardar la referencia del servidor HTTP para cerrarlo en el apagado limpio
    this.httpServer = this.app.listen(this.port, bindAddress, () => {
      Logger.success(`✅ Servidor iniciado en http://localhost:${this.port}`);
      
      if (bindAddress === '0.0.0.0') {
        if (secureBinding.mode === 'forced-all-interfaces') {
          Logger.success(`🐳 Modo Docker/Contenedor: Accesible en todas las interfaces`);
          Logger.info(`   Acceso habilitado desde: http://<host-ip>:${this.port}`);
        } else if (networkInfo.isTrusted) {
          Logger.success(`🌐 Accesible en red local: http://${networkInfo.currentIP}:${this.port}`);
          Logger.info(`   Otros dispositivos pueden acceder desde http://${networkInfo.currentIP}:${this.port}`);
        }
      } else {
        Logger.warn(`🔒 Modo seguro activado: Solo acceso local`);
        Logger.warn(`   Conéctate a la red corporativa (192.168.100.x) para acceso en red`);
      }
    });
  }

  /**
   * Manejo de cierre graceful
   */
  setupGracefulShutdown() {
    let cerrando = false;

    const shutdown = async (senal) => {
      if (cerrando) return;
      cerrando = true;
      Logger.info(`Cerrando aplicación (${senal})...`);

      // Si algo se cuelga, forzar la salida a los 10 s
      const forzar = setTimeout(() => {
        Logger.error('Apagado forzado: algún recurso no se cerró a tiempo');
        process.exit(1);
      }, 10000);
      forzar.unref();

      try {
        // 1) Desconectar clientes SSE primero: son conexiones abiertas que
        //    impedirían que el servidor HTTP termine de cerrar
        sseService.disconnectAll();
        // 2) Dejar de aceptar conexiones HTTP nuevas y cerrar las inactivas
        if (this.httpServer) {
          const cerrado = new Promise((resolve) => this.httpServer.close(() => resolve()));
          this.httpServer.closeIdleConnections?.();
          await cerrado;
        }
        // 3) Detener el scheduler esperando el tick en curso
        if (this.scheduler) await this.scheduler.stop();
        // 4) Cerrar Prisma y el pool de PostgreSQL compartido
        const [{ default: prisma }, { closePool }] = await Promise.all([
          import('./src/config/prisma.js'),
          import('./src/config/db.js'),
        ]);
        await prisma.$disconnect().catch(() => { });
        await closePool();

        Logger.success('Aplicación cerrada correctamente');
        process.exit(0);
      } catch (e) {
        Logger.error('Error durante el apagado:', e.message);
        process.exit(1);
      }
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  }
}

// Punto de entrada de la aplicación
(async () => {
  try {
    const app = new Application();
    await app.initialize();
    app.setupGracefulShutdown();
    app.start();
  } catch (error) {
    Logger.error('Error fatal al iniciar aplicación:', error);
    process.exit(1);
  }
})();
