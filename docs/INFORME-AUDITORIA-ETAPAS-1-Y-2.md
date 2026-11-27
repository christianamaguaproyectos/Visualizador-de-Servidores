# Informe para Auditoría — Etapa 1 (Seguridad) y Etapa 2 (Dependencias e Impacto de servicios)

- **Sistema:** Visualizador de Servidores (inventario de racks físicos, servidores virtuales, monitoreo, usuarios e impacto de servicios).
- **Fecha de corte:** 2026-11-27.
- **Alcance:** todo el trabajo realizado en las dos etapas del proyecto, los controles de seguridad vigentes, la evidencia de verificación y los puntos pendientes.
- **Qué NO contiene este informe:** contraseñas, secretos, direcciones IP, nombres de equipos, nombres de usuarios ni datos del inventario de la empresa. Los valores sensibles se manejan fuera del repositorio (ver sección 6).

---

## 1. Resumen ejecutivo

| Etapa | Qué se hizo | Estado |
| :--- | :--- | :--- |
| **Etapa 1 — Seguridad** | Auditoría integral con **25 hallazgos** (9 críticos, 10 altos y 6 medios) y su corrección completa en 5 fases (0 a 4). | **Terminada.** Revisada y fusionada en la rama principal (`main`), PRs #19 a #23. |
| **Etapa 2 — Dependencias, modernización e Impacto de servicios** | Módulo de relaciones entre servidores, modernización visual de la plataforma, monitoreo en tiempo real y, por decisión del área usuaria, reemplazo del mapa de dependencias por la página **Impacto de servicios**. | **Terminada a nivel de desarrollo y probada sobre una copia de la base real.** Ramas publicadas en GitHub; **pendiente de revisión y fusión**. Nada de esta etapa está aún en producción. |

**Evidencia al cierre (2026-11-27, rama `feat/impacto-servicios`):**

| Control | Resultado |
| :--- | :--- |
| `npm audit --omit=dev` (dependencias de producción) | **0 vulnerabilidades** |
| `npm run lint` (ESLint 9) | **0 errores** (solo avisos de estilo) |
| `npm test` (unitarias + integración con PostgreSQL 17) | **97 de 97 pruebas correctas** |
| `npx prisma validate` | Esquema válido |
| Archivos sensibles versionados (`git ls-files "*.sql" "*.env*" "*users.json" "*.dump"`) | Solo los scripts de esquema de `scripts/sql/` y la plantilla `.env.docker.example` (sin valores reales) |
| Pruebas funcionales en navegador (Playwright) sobre una copia local de la base real | Sin errores de consola en todas las páginas revisadas |

---

## 2. Etapa 1 — Auditoría y plan de seguridad (Fases 0 a 4)

Documento base: [AUDITORIA-SEGURIDAD-Y-PLAN-MEJORA-2026.md](AUDITORIA-SEGURIDAD-Y-PLAN-MEJORA-2026.md), que tiene el detalle de cada hallazgo y la lista de verificación marcada.

**Forma de trabajo (trazabilidad):**
- Una rama por fase, creada siempre desde `main` ya actualizado.
- Un commit por ítem del plan.
- Un Pull Request por fase, revisado por el dueño del repositorio antes de fusionarse.
- Los ajustes pedidos en la revisión se hicieron en la misma rama y quedan como commits propios ("ajustes de revisión").

| Fase | PR | Commit de fusión |
| :--- | :--- | :--- |
| Fase 0 — Secretos, Git y Docker | #19 | `cd946c2` |
| Fase 1 — Seguridad backend | #20 | `579bf92` |
| Fase 2 — Seguridad frontend y errores críticos | #21 | `fed1e51` |
| Fase 3 — Base de datos, monitoreo y sesiones | #22 | `3fec31a` |
| Fase 4 — Endurecimiento, CSP y pruebas automáticas | #23 | `4e79051` |

### 2.1 Fase 0 — Higiene de secretos, Git y contenedores

| Ítem | Hallazgo | Corrección aplicada |
| :--- | :--- | :--- |
| 0.1 | SEC-CRIT-01: volcado completo de la base versionado en Git | El volcado salió del control de versiones y `.gitignore` bloquea volcados (`*.sql` fuera de `scripts/sql/`, `*.sql.gz`, `*.bak`, cargas de archivos). |
| 0.2 | SEC-CRIT-02: la imagen Docker incluía secretos y archivos locales | `.dockerignore` excluye `.env*`, archivos de usuarios, cargas, datos locales, volcados y hojas de cálculo. |
| 0.3 | SEC-CRIT-05: credenciales por defecto y secreto de sesión predecible | Se eliminaron las contraseñas y secretos por defecto del código, de `docker-compose.yml`, de los scripts y de la plantilla de entorno, que ahora solo tiene marcadores. El administrador ya no se crea solo con una clave fija: el primero se crea con un comando seguro. |
| 0.4 | SEC-CRIT-08: la tarea programada de Windows corría con privilegios elevados | El arranque automático corre sin privilegios de administrador y sin rutas personales escritas en el código. |

### 2.2 Fase 1 — Seguridad crítica del backend

| Ítem | Hallazgo | Corrección aplicada |
| :--- | :--- | :--- |
| 1.1 | ARCH-HIGH-07: la configuración no se cargaba en el orden correcto | Primero se carga `.env`, luego se valida. El secreto de sesión debe tener 32 caracteres o más y `APP_URL` debe ser una URL válida; si no, la aplicación no arranca. |
| 1.2 | SEC-CRIT-06 / ARCH-HIGH-08: un error en una ruta podía tumbar todo el proceso (DoS) | Todas las rutas pasan los errores al manejador central. Los identificadores se validan antes de usarlos. Las rutas se cargan antes del manejador de errores. Se corrigió `/api/meta`, que siempre fallaba. |
| 1.3 | SEC-CRIT-03: control de acceso roto en Monitoreo y en la página de Usuarios | Toda la API exige sesión iniciada. Crear, editar o borrar exige rol administrador. La página de Usuarios solo la abre el superadministrador. |
| 1.4 | SEC-CRIT-04 / SEC-HIGH-04: SSRF (el monitoreo podía usarse para sondear la red interna) e inyección de parámetros en `ping` | Validador de red estricto: se bloquean direcciones locales, de enlace local y de metadatos, salvo las subredes permitidas por configuración. Sin redirecciones HTTP automáticas y sin guardar cabeceras completas. `ping` en Windows se verifica de verdad. Hay límites de frecuencia, tiempo de espera y reintentos. |
| 1.5 | SEC-HIGH-01 / SEC-HIGH-02: fijación de sesión, inyección de cabecera Host, CORS abierto y sin CSRF | La sesión se regenera al iniciar sesión y la cookie se borra al salir. Los enlaces de recuperación solo usan `APP_URL`. Contraseña de 8 caracteres como mínimo. CORS solo para los orígenes configurados. Límite de 256 KB en el cuerpo de las peticiones. Protección CSRF (cabecera `X-CSRF-Token`) en toda petición que modifica datos. Límite de peticiones con tope de memoria. |
| 1.6 | SEC-HIGH-03 / 05 / 06: 20 vulnerabilidades en dependencias, correo sin verificación TLS y fórmulas peligrosas en Excel | Se actualizaron las dependencias y la librería de Excel se cambió por `exceljs`; resultado: 0 vulnerabilidades. Las exportaciones a Excel neutralizan fórmulas (`= + - @`). El correo verifica TLS y escapa el HTML. Se corrigió la comparación de la dirección local IPv6. |

**Ajustes de la revisión (Fase 1):** antes de validar un chequeo de monitoreo se completa la IP del host, y `APP_URL` se agregó a los orígenes válidos para CSRF.

### 2.3 Fase 2 — Seguridad del frontend y errores críticos

| Ítem | Hallazgo | Corrección aplicada |
| :--- | :--- | :--- |
| 2.1 | SEC-CRIT-07: XSS almacenado y reflejado en monitoreo, inventario, clústeres y notificaciones | Todo texto que viene de datos se escapa con una función central antes de mostrarse. El autor de un incidente se toma de la sesión, no del navegador. |
| 2.2 | BUG-CRIT-09: el botón Editar servidor no funcionaba y se enviaba dos veces, perdiendo 16 campos | Un solo módulo maneja el formulario de servidor: una sola petición y todos los campos conservados. |
| 2.3 | FE-HIGH-10: recuperación de contraseña insegura, permisos del cliente que dejaban pasar si fallaban, fugas de memoria | El enlace de recuperación ya no queda en la barra de direcciones ni se envía a otros sitios. Se usa un formulario con campos de contraseña en lugar de `prompt()`. Mientras no se confirma el rol, la interfaz trata al usuario como de solo lectura. Al cerrar sesión se limpia el estado y se corta la conexión en vivo. Se corrigieron los listeners duplicados y el observador costoso. |

**Ajuste de la revisión (Fase 2):** se quitó un doble escape en un aviso.

### 2.4 Fase 3 — Base de datos, monitoreo y sesiones

- **3.1:**
  - Un solo grupo de conexiones a PostgreSQL, sin conexiones que quedaban abiertas.
  - El planificador de chequeos tiene control de concurrencia y tiempos de espera.
  - Apagado limpio de la aplicación.
- **3.2:**
  - Se respeta el estado de mantenimiento.
  - El orden de las rutas está corregido y los identificadores se validan.
  - Ciclo de incidentes sin duplicados y con fecha de cierre.
  - Transacciones en las operaciones compuestas.
  - Los mensajes de error de la base no se muestran al usuario.
- **3.3:**
  - Las sesiones se guardan en PostgreSQL, así que sobreviven a reinicios, y se invalidan al cambiar la contraseña.
  - Se quitó el reinicio cada hora.
  - Los scripts SQL están alineados con el esquema de Prisma.
  - Las herramientas de línea de comandos están reparadas.

### 2.5 Fase 4 — Endurecimiento, CSP y pruebas automáticas

- **4.1 Contenedor:**
  - Imagen en varias etapas, sin compiladores y con el código en solo lectura.
  - La base de datos solo escucha en el propio servidor.
  - Límites de recursos y rotación de registros.
  - Capacidades del sistema mínimas.
  - El identificador de petición se valida y los datos sensibles se ocultan en los registros.
- **4.2 Navegador:**
  - Política de seguridad de contenido (CSP) **activa y estricta**, sin código en línea.
  - Fuentes alojadas en el propio servidor, sin servicios externos.
  - Peticiones con tiempo de espera.
- **4.3 Calidad:**
  - `npm run lint` y `npm test`, con pruebas de sesión, permisos, CSRF, anti-SSRF, XSS y operaciones de inventario.
  - Integración continua en GitHub (`.github/workflows/ci.yml`).

---

## 3. Etapa 2 — Dependencias, modernización e Impacto de servicios

Plan base: [PLAN-DEPENDENCIAS-Y-TOPOLOGIA-SERVIDORES.md](PLAN-DEPENDENCIAS-Y-TOPOLOGIA-SERVIDORES.md).

**Forma de trabajo:**
- Igual que en la Etapa 1: ramas encadenadas por fase y un commit por ítem.
- En cada fase hubo un paso de implementación y otro de control de calidad (revisión, pruebas y aprobación) antes de cerrarla.

### 3.1 Cronología

| Fase / bloque | Rama | Contenido |
| :--- | :--- | :--- |
| Fase 1 — Backend de dependencias | `feat/dependencias-fase1-backend` | Tablas de relaciones entre servidores y API REST con permisos (lectura con sesión, escritura solo administrador más CSRF). Cálculo de impacto en cascada con detección de ciclos, cruce con el monitoreo y pruebas de rendimiento. |
| Fase 2 — Mapa visual | `feat/dependencias-fase2-canvas-drawio` | Página con vista 3D y editor 2D. La librería gráfica (three.js) está alojada en el propio servidor, para cumplir la CSP sin servicios externos. |
| Fase 3 — Impacto, vistas y detalle | `feat/dependencias-fase3-impacto-vistas-export` | Vistas guardadas, bloque de impacto en la ficha del servidor y sala de racks. |
| Modernización de la plataforma | `feat/modernizacion-plataforma-ui` | Ver detalle abajo. |
| Impacto de servicios (actual) | `feat/impacto-servicios` | Ver la sección 3.2. |

**Modernización de la plataforma, en detalle:**
- Diseño visual común y barra lateral.
- Monitoreo en tiempo real por rack, con panel de telemetría.
- Racks físicos dibujados como gabinetes, con criticidad y estado.
- Estado consolidado en Servidores Virtuales.
- Ventanas propias del sistema en lugar de `prompt()` y `confirm()` del navegador.
- Herramienta `scripts/actualizar-bd.js` para poner al día una base existente **sin borrar datos**.
- Guía para usar la base real: [GUIA-BASE-DATOS-REAL.md](GUIA-BASE-DATOS-REAL.md).

**Decisión del área usuaria (2026-11-26):** el mapa de dependencias (sala 3D, editor 2D y relaciones por tipo) **se retiró** porque no respondía a la necesidad real. La necesidad real es saber, **por cada servicio de negocio, qué pasa si cae cada uno de sus servidores**. Por eso se reemplazó por la página **Impacto de servicios**. El historial de las fases 1 a 3 queda en Git como evidencia del trabajo, pero el producto a revisar es la rama `feat/impacto-servicios`.

### 3.2 Página Impacto de servicios — qué hace

- **Servicios:** se registran los servicios de negocio y, para cada uno, los servidores que lo componen, su función y qué le pasa al servicio si ese servidor cae:
  - **Deja de funcionar:** cae todo el servicio.
  - **Sigue funcionando.**
  - **Por definir:** el área responsable aún no lo confirmó.
- **Arrastre:** por cada servidor se puede indicar "si este se cae, también se caen estos" (otros servidores del mismo servicio).
- **Simulación:** el botón **Simular caída** de cada servidor calcula el efecto:
  - una máquina virtual cae con su host;
  - se aplican los arrastres declarados;
  - el servicio queda en el peor estado de sus servidores.
  - Si un servicio queda totalmente caído, aparece un aviso breve: "Interrupción total del servicio".
- **Vistas:** tarjetas o maqueta 3D de racks. Las dos usan **la misma función** para decidir el color de cada servidor, así que siempre muestran lo mismo; se verificó comparando 6 simulaciones.
- **Semaforización** (leyenda visible en la página):

| Color | Significado |
| :--- | :--- |
| Verde | Operativo: sigue funcionando |
| Amarillo | Operación degradada: funciona con limitaciones |
| Rojo | Fuera de servicio: deja de funcionar |
| Azul | Caída simulada: el servidor que se está simulando |

> **Aviso importante para la auditoría:** Impacto de servicios es una **herramienta de simulación y análisis**, no un monitor del estado real.
> - Por decisión del área usuaria, la lista muestra todos los servicios como "En funcionamiento" y todos los servidores como "En línea". Los colores solo cambian cuando el usuario simula una caída.
> - El estado real de cada equipo se consulta en la página **Monitoreo**.
> - La hora del encabezado ("Monitoreo HH:MM · EN TIEMPO REAL") indica cuándo se cargaron los datos.

### 3.3 Controles de seguridad de la Etapa 2

- **Permisos y CSRF:**
  - Todas las rutas nuevas (`/api/impacto`, `/impacto`, `/vendor/three`) exigen sesión iniciada.
  - Crear, editar o borrar exige rol administrador.
  - La protección CSRF de la Etapa 1 aplica también aquí.
- **Validación de datos:**
  - Los servidores de un servicio deben existir en el inventario y no se pueden repetir.
  - Un servidor no puede "arrastrarse" a sí mismo ni a servidores de otro servicio (se rechaza con error 400).
  - Los textos se limpian de caracteres de control.
  - Las consultas a la base usan parámetros: no se arma SQL con texto del usuario.
- **CSP intacta:**
  - No se agregó ningún servicio externo ni código en línea.
  - La librería 3D se sirve desde una **lista cerrada** de archivos: cualquier otra ruta responde 404, y hay una prueba automática que lo comprueba.
- **Iconos y estilos:** son archivos propios del servidor. No se cargan imágenes ni fuentes externas.
- **Base de datos:**
  - Las tablas nuevas tienen claves foráneas con borrado en cascada y restricciones, por ejemplo "un servidor no se arrastra a sí mismo".
  - `scripts/actualizar-bd.js` solo **agrega** lo que falta y no borra datos.
  - Antes de cada cambio estructural se hizo un respaldo.

---

## 4. Manejo de datos y del entorno productivo

1. **Solo datos reales:**
   - No se inventaron servidores, relaciones ni valores para que algo "funcione".
   - Lo que el área responsable no ha confirmado queda como **Por definir**.
   - Los datos inconsistentes del inventario se reportan para que se corrijan en el origen; no se parchean.
2. **Producción no se modificó:**
   - Todo el desarrollo y las pruebas de la Etapa 2 se hicieron en una **copia local restaurada** de la base real, en contenedores aislados.
   - En la copia se creó un usuario exclusivo para pruebas, que no existe en producción.
3. **Respaldos:** se hicieron con `pg_dump` antes de las pruebas y antes de cambios estructurales. Se guardan **fuera del repositorio y fuera de carpetas sincronizadas en la nube**.
4. **Documentación privada:**
   - Lo que incluye datos reales (textos de PR con detalle interno, notas operativas) se guarda fuera del repositorio.
   - El repositorio solo tiene documentación genérica.
5. **Credenciales:**
   - No se escriben en el código, en la documentación ni en los mensajes de commit.
   - La plantilla `.env.docker.example` solo tiene marcadores.

---

## 5. Procedimiento para llevar la Etapa 2 a producción

Solo después de que el revisor apruebe y fusione los PRs:

1. **Respaldo** completo de la base productiva (`pg_dump`), guardado fuera del servidor de aplicación.
2. **Actualizar el código** en el servidor y ejecutar `npm install`, que agrega `three@0.170.0` para la vista 3D.
3. **Poner al día la base sin perder datos:**
   - `node scripts/actualizar-bd.js`: muestra qué falta, sin cambiar nada.
   - `node scripts/actualizar-bd.js --aplicar`: crea las tablas que faltan, entre ellas `service_component_falls`.
4. **Reiniciar** la aplicación y revisar:
   - que las páginas abran sin errores;
   - que `/api/impacto` responda solo con sesión iniciada;
   - que un usuario de solo lectura reciba `403` al intentar modificar.
5. **Volver atrás si algo falla:** restaurar el respaldo del paso 1 y volver a la versión anterior del código.

Los valores de conexión y los secretos se configuran en el archivo de entorno del servidor, que no se versiona. Los entrega el responsable de la infraestructura por un canal seguro.

---

## 6. Pendientes y riesgos conocidos

| # | Tema | Responsable sugerido | Riesgo si no se atiende |
| :---: | :--- | :--- | :--- |
| 1 | **Purgar del historial de Git** el volcado de base que se versionó antes de la Fase 0. Se dejó de versionar, pero sigue en commits antiguos. | Dueño del repositorio | Exposición de datos históricos a quien tenga acceso al repositorio. |
| 2 | **Rotar las contraseñas** de la base de datos y de las cuentas de servidor que existieron antes de la Fase 0 o que se compartieron durante el trabajo. | Responsable de infraestructura | Acceso con credenciales antiguas. |
| 3 | Producción corre una **versión anterior** a la Etapa 2. Le faltan tablas y la tabla de sesiones (ver la sección 5). | Revisor y responsable de infraestructura | Ninguno mientras no se despliegue; el procedimiento ya está documentado y probado en la copia. |
| 4 | **Inconsistencias del inventario real:** máquinas virtuales duplicadas o sin IP, que generan hosts de monitoreo inválidos; nombres de host que no coinciden con el físico; un registro con caracteres mal codificados de origen. | Área de TI (dueños del inventario) | Monitoreo y cálculo de impacto incompletos para esos equipos. |
| 5 | **Impactos sin confirmar:** algunos servidores siguen "Por definir" o con impacto parcial, en espera de que el área responsable lo confirme. | Área de TI | La simulación de esos servicios puede quedar incompleta. |
| 6 | **Crecimiento de la tabla de resultados de chequeos** del monitoreo (millones de filas en la copia revisada). | Responsable de infraestructura | Más uso de disco y respaldos más lentos; conviene definir cuánto tiempo se guardan esos datos. |
| 7 | La Etapa 2 está en ramas publicadas **sin Pull Request abierto**. Los commits del 2026-11-27 (ajustes de la vista 3D, iconos y fondo) todavía no se suben. | Desarrollador y revisor | Ninguno en producción; pendiente de revisión. |

---

## 7. Dónde está cada cosa (referencias)

| Tema | Documento |
| :--- | :--- |
| Hallazgos de la Etapa 1, plan y protocolo de verificación | [AUDITORIA-SEGURIDAD-Y-PLAN-MEJORA-2026.md](AUDITORIA-SEGURIDAD-Y-PLAN-MEJORA-2026.md) |
| Plan original de la Etapa 2 | [PLAN-DEPENDENCIAS-Y-TOPOLOGIA-SERVIDORES.md](PLAN-DEPENDENCIAS-Y-TOPOLOGIA-SERVIDORES.md) |
| Arquitectura y tablas | [ARQUITECTURA.md](ARQUITECTURA.md), [MIGRACION-POSTGRESQL.md](MIGRACION-POSTGRESQL.md) |
| API (incluye `/api/impacto`) | [API-REST.md](API-REST.md) |
| Uso de cada página (incluye Impacto de servicios y la vista 3D) | [GUIA-USUARIO.md](GUIA-USUARIO.md) |
| Uso de la base real y su actualización | [GUIA-BASE-DATOS-REAL.md](GUIA-BASE-DATOS-REAL.md) |
| Seguridad de red y autenticación | [SEGURIDAD-RED.md](SEGURIDAD-RED.md), [AUTENTICACION.md](AUTENTICACION.md) |
| Atención de incidentes | [RUNBOOK-INCIDENTES.md](RUNBOOK-INCIDENTES.md) |

**Cómo reproducir la evidencia de la sección 1** (sin credenciales reales; las pruebas usan una base temporal propia):

```bash
npm ci
npm audit --omit=dev
npm run lint
TEST_POSTGRES_URL=<base PostgreSQL temporal de pruebas> npm test
npx prisma validate --schema=backend/prisma/schema.prisma
git ls-files "*.sql" "*.env*" "*users.json" "*.dump"
```
