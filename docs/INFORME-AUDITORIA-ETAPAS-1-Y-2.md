# Informe para Auditoría — Visualizador de Servidores

**Etapa 1:** Seguridad (Fases 0 a 4)
**Etapa 2:** Impacto de servicios y mejora de la plataforma

| Dato | Valor |
| :--- | :--- |
| **Sistema** | Visualizador de Servidores: inventario de racks físicos, servidores virtuales, monitoreo, impacto de servicios y usuarios. |
| **Fecha de corte** | 2026-12-10 |
| **Versión revisada** | Rama `feat/impacto-servicios`. La Etapa 1 ya está en la rama principal (`main`). |
| **Alcance** | Trabajo realizado en las dos etapas, controles de seguridad vigentes, evidencia de verificación, manejo de datos y pendientes. |
| **Exclusiones** | Este documento no contiene contraseñas, secretos, direcciones IP, nombres de equipos, nombres de usuarios ni datos del inventario de la empresa. |

---

## 1. Resumen ejecutivo

| Etapa | Objetivo | Resultado | Estado |
| :--- | :--- | :--- | :--- |
| **1 — Seguridad** | Auditar el sistema completo y corregir lo encontrado. | Se encontraron **25 hallazgos** (9 críticos, 10 altos, 6 medios) y se corrigieron todos en 5 fases. | **Cerrada.** Revisada y fusionada en `main` (PRs #19 a #23). |
| **2 — Impacto de servicios y mejora** | Saber, por cada servicio de negocio, qué pasa si cae cada uno de sus servidores, y mejorar la operación diaria de la plataforma. | Página **Monitoreo de servicios y servidores** (antes *Impacto de servicios*) con simulación de caídas, centro de datos 3D y reporte de caídas en Excel. Mejoras en Servidores Físicos, Servidores Virtuales y Monitoreo. Todo probado sobre una copia de la base real. | **Desarrollo terminado.** Pendiente de revisión y fusión. **Nada de esta etapa está todavía en producción.** |

### Evidencia al 2026-12-10

| Control | Resultado |
| :--- | :--- |
| Pruebas automáticas (`npm test`): unitarias y de integración con PostgreSQL 17 | **104 de 104 correctas**, ninguna omitida |
| Análisis estático (`npm run lint`, ESLint 9) | **0 errores y 0 avisos** |
| Esquema de base de datos (`npx prisma validate`) | **Válido** |
| Actualización de la base sobre un **respaldo de producción** restaurado en un contenedor desechable | `actualizar-bd.js --aplicar` agregó solo lo que faltaba (tablas de servicios, simulaciones y sesiones, con sus índices). **No cambió el número de filas** de ninguna tabla. Una segunda ejecución no encontró nada pendiente. La aplicación arrancó sobre esa base y sus páginas abrieron sin errores. El contenedor se eliminó al terminar. |
| Dependencias (`npm audit --omit=dev`) | **8 avisos** (1 crítico, 2 altos, 5 moderados) en librerías de terceros, ya presentes en `main`. Ninguno es explotable en el uso actual: ver pendiente 1 de la sección 7. |
| Archivos sensibles en el repositorio (`git ls-files "*.sql" "*.env*" "*users.json" "*.dump"`) | Solo los scripts de esquema de `scripts/sql/` y la plantilla `.env.docker.example`, sin valores reales. |
| Carga: 20 usuarios a la vez durante 2,5 minutos (navegación, refrescos automáticos y conexión en vivo) | **0 errores** en 616 peticiones; la mayoría responde en menos de 40 ms y la más pesada en menos de 0,7 s; 20 recargas simultáneas de la página más pesada en 0,66 s; la aplicación usó como máximo 11 % de CPU y 110 MB de memoria. |
| Botones (Playwright): 87 botones de las 6 páginas pulsados uno por uno, cancelando lo que borra o guarda | **Ningún error** de JavaScript ni petición fallida. |
| Pruebas en navegador (Playwright) sobre una copia local de la base real | Sin errores de consola en Inicio, Físicos, Virtuales, Monitoreo, Monitoreo de servicios y servidores y Usuarios. Sin sesión, la API responde 401 y las páginas redirigen al inicio de sesión. |

---

## 2. Etapa 1 — Seguridad (Fases 0 a 4)

El detalle de cada hallazgo y la lista de verificación marcada están en [AUDITORIA-SEGURIDAD-Y-PLAN-MEJORA-2026.md](AUDITORIA-SEGURIDAD-Y-PLAN-MEJORA-2026.md).

### 2.1 Forma de trabajo

- Una rama por fase, creada siempre desde `main` actualizado.
- Un commit por punto del plan, para poder seguir cada cambio hasta su hallazgo.
- Un Pull Request por fase, revisado y aprobado por el responsable del repositorio antes de fusionarse.
- Los ajustes pedidos en la revisión se hicieron en la misma rama, como commits propios.

| Fase | Tema | PR | Commit de fusión |
| :--- | :--- | :---: | :--- |
| 0 | Secretos, Git y Docker | #19 | `cd946c2` |
| 1 | Seguridad del backend | #20 | `579bf92` |
| 2 | Seguridad del frontend y errores críticos | #21 | `fed1e51` |
| 3 | Base de datos, monitoreo y sesiones | #22 | `3fec31a` |
| 4 | Endurecimiento, CSP y pruebas automáticas | #23 | `4e79051` |

### 2.2 Qué se corrigió

| Fase | Hallazgos | Corrección |
| :--- | :--- | :--- |
| **0** | Volcado de la base versionado en Git. Secretos dentro de la imagen Docker. Contraseñas por defecto. Tarea programada con privilegios elevados. | El volcado salió del repositorio y `.gitignore` bloquea volcados y respaldos. `.dockerignore` excluye `.env`, credenciales y datos. Sin contraseñas por defecto: el primer administrador se crea con un comando. El arranque automático corre sin privilegios. |
| **1** | Configuración cargada en mal orden. Errores que tumbaban el proceso. Control de acceso incompleto. SSRF e inyección en `ping`. Fijación de sesión, CORS abierto, sin CSRF. 20 vulnerabilidades en dependencias. Correo sin TLS verificado. Fórmulas peligrosas en Excel. | Configuración validada al arrancar. Manejador central de errores e identificadores validados. Toda la API exige sesión; escribir exige administrador; Usuarios es solo para el superadministrador. Validador de red contra SSRF. Sesión regenerada al entrar, CORS restringido, CSRF y límite de peticiones. 0 vulnerabilidades al cierre. TLS verificado. Exportación a Excel sin fórmulas ejecutables. |
| **2** | XSS almacenado y reflejado. Edición de servidor que perdía datos. Recuperación de contraseña insegura. Permisos de pantalla permisivos ante fallos. | Todo texto de datos se escapa antes de mostrarse. Un solo módulo para el formulario de servidor. Recuperación con formulario seguro, sin el enlace en la barra de direcciones. Mientras no se confirma el rol, la interfaz es de solo lectura. |
| **3** | Conexiones a la base sin control. Incidentes duplicados. Sesiones en memoria. Errores internos visibles. | Un solo grupo de conexiones. Planificador de chequeos con concurrencia y tiempos de espera. Transacciones. Sesiones guardadas en PostgreSQL. Errores de la base ocultos al usuario. |
| **4** | Contenedor con privilegios. CSP solo informativa. Sin pruebas automáticas. | Imagen sin compiladores, usuario sin privilegios y código de solo lectura. La base solo escucha en el propio servidor. **CSP activa y estricta**, sin código en línea ni servicios externos. Pruebas automáticas e integración continua en GitHub. |

### 2.3 Resultado de la Etapa 1

| Indicador | Antes | Después |
| :--- | :--- | :--- |
| Hallazgos abiertos (críticos / altos / medios) | 9 / 10 / 6 | **0 / 0 / 0** |
| Vulnerabilidades en dependencias | 20 | **0** al cierre (16-nov-2026) |
| Política de seguridad de contenido (CSP) | Solo informativa | **Activa y estricta** |
| Protección CSRF | No | **Sí** |
| Pruebas automáticas e integración continua | No | **Sí** |

---

## 3. Etapa 2 — Impacto de servicios y mejora de la plataforma

### 3.1 Antecedente y decisión del área usuaria

- La etapa empezó como un **mapa de dependencias** entre servidores (sala 3D y editor 2D).
- Al revisarlo, el área usuaria indicó que **no respondía a su necesidad real**. La necesidad es saber, **por cada servicio de negocio, qué le pasa si cae cada uno de sus servidores**.
- Por eso, el **26-nov-2026** el mapa se retiró por completo y se reemplazó por la página **Impacto de servicios**.
- El historial del mapa queda en Git como evidencia del trabajo, pero **no forma parte del producto** a revisar.

### 3.2 Página Impacto de servicios

**Qué registra.** Para cada servicio de negocio se registran sus servidores. De cada servidor se guarda:
- su **función** en el servicio;
- qué pasa si cae: **Deja de funcionar** (cae todo el servicio), **Sigue funcionando** o **Por definir** (el área responsable aún no lo confirma);
- qué deja de funcionar;
- qué otros servidores del mismo servicio caen con él.

**Cómo simula.** El botón **Simular caída** calcula el efecto sin modificar datos ni enviar alertas:
1. Una máquina virtual cae junto con su host físico.
2. Se aplican los arrastres registrados.
3. El servicio toma el peor estado de sus servidores.
4. Si el servicio cae por completo, aparece el aviso **Interrupción total del servicio**.

**Cómo se ve.**
- Hay dos vistas: **tarjetas** y **maqueta 3D** de racks. Las dos usan la **misma función** para decidir el color de cada servidor, así que siempre coinciden.
- En la maqueta 3D, cada servicio es un rack con un switch y cables hacia sus equipos, conectados a un nodo central de red.
- Los cables son **ilustrativos**: no representan el cableado físico real.
- La animación se pausa cuando la maqueta no está en pantalla, cuando la pestaña no está visible o cuando el equipo pide reducir el movimiento.

**Semaforización** (leyenda visible en la página):

| Color | Significado |
| :--- | :--- |
| Verde | Operativo: sigue funcionando |
| Amarillo | Operación degradada: funciona con limitaciones |
| Rojo | Fuera de servicio: deja de funcionar |
| Azul | Caída simulada: el servidor que se está probando |

> **Aviso para la auditoría:** Impacto de servicios es una **herramienta de simulación y análisis**, no un monitor del estado real.
> - Por decisión del área usuaria, la lista muestra los servicios como "En funcionamiento" y los servidores como "En línea".
> - Los colores solo cambian cuando se simula una caída.
> - El estado real de cada equipo se consulta en **Monitoreo**.

### 3.3 Mejoras de la plataforma (del 27-nov al 10-dic de 2026)

Todas las mejoras se pidieron y validaron con el área usuaria sobre la copia de la base real.

| Página | Mejora |
| :--- | :--- |
| **Servidores Físicos** | Racks de **42 unidades** más anchos y con aspecto realista (placa metálica, bahías, ventilación). Es CSS estático, sin animaciones. |
| | Numeración: el Rack 1 va de 1 (arriba) a 42; los demás, de 42 (arriba) a 1. Solo cambia la etiqueta del costado; la ubicación de los equipos es la misma. |
| | **Organizar Racks → Abrir**: tabla para indicar en qué espacio empieza cada servidor y cuántos ocupa. Valida cruces entre equipos y que el equipo quepa en el rack antes de guardar. Solo administradores. |
| | La criticidad "Crítico" ya no se pinta de rojo, porque se confundía con un equipo apagado. Ahora es verde con una marca discreta. El estado en vivo se consulta en Monitoreo. |
| **Servidores Virtuales** | **Buscador con sugerencias**: muestra resultados mientras se escribe. Busca solo máquinas virtuales y solo dentro de la vista abierta. Se usa con teclado o mouse. |
| | El buscador y el filtro de criticidad aparecen solo dentro de una vista, no en el menú inicial. |
| | **Editar** y **Eliminar** con texto en las tarjetas del menú, en los clústeres, en los hosts y en **cada máquina virtual**, en todas las vistas. Toda eliminación pide confirmación. |
| | Botón **Crear nuevo servidor virtual**. Cada tarjeta del menú muestra cuántos hosts y VMs tiene, según el inventario. |
| **Monitoreo de servicios y servidores** (antes *Impacto de servicios*) | **Centro de datos 3D** con **todos** los servidores del inventario: los físicos en sus racks (mismo orden, posiciones y numeración que Servidores Físicos) y las máquinas virtuales como computadoras agrupadas por host. La simulación pinta de rojo todo lo que cae. |
| | **Detalles de servidor**: búsqueda por nombre o IP; la cámara se acerca y se abre una ficha con qué hace en cada servicio, ubicación, VMs que aloja, datos técnicos del inventario y estado de Monitoreo, con **Simular caída**. |
| | **+ Nuevo servidor** (solo administradores): registra un servidor físico o virtual en el inventario, validando que el espacio del rack esté libre. |
| | **Reporte de caídas (Excel)**: caídas reales de Monitoreo y **simulaciones registradas** (cada simulación guarda inicio, fin, quién la hizo y todo lo que cae con ella), con columna y filtro **Origen**; fecha, hora, duración, servidor, tipo (físico/virtual), función, servicio afectado, efecto, modelo y detalles técnicos; filtros por columna y hoja de resumen. Por defecto, el día de hoy. |
| **Centro de datos 3D** (del 4 al 10-dic) | Sala de oficina que crece con el inventario; conexiones de energía en racks y mesas; el Rack 4 se dibuja como fila de switches (solo el dibujo: las posiciones guardadas no cambian). Las piezas fijas se agrupan para consumir menos recursos. |
| | Nombres de las mesas como letreros 3D; los nombres de las máquinas virtuales solo se muestran al mirar hacia las mesas. Pantalla completa propia de la página, sin la del navegador. |
| | Buscadores con sugerencias propias (escapadas) en toda la página; el buscador 3D también encuentra las mesas. |
| | **Lista de servicios**: al elegir uno, sus servidores se marcan con un color y una línea aérea. Es solo visual: no guarda nada. |
| | Para administradores: **Mover a otra mesa** (cambia el host de una máquina virtual), **Editar nombre** y **Editar «Qué hace»**. Usan los mismos endpoints de inventario que ya existían (`PUT /api/servers/:id` y `PUT /api/servers/:id/move`) y piden confirmación. |
| **Servidores Virtuales** | La tarjeta *Clusters Danec* tiene **Editar** y **Eliminar** como las demás (Eliminar pide confirmación y no borra hosts ni VMs). |
| **Servidores Físicos** | En el rack numerado de arriba hacia abajo, el espacio que se escribe al crear o editar es el que se ve en el rack. |
| **Usuarios** | Título técnico de la página: *Gestión de Identidades y Accesos (IAM)*. |
| **Limpieza** | Se retiraron 12 scripts y archivos sin uso, entre ellos arreglos de una sola vez y semillas de datos de ejemplo, y código sin uso (incluida una función que generaba métricas aleatorias). |
| **Monitoreo** | El indicador **Latencia promedio** excluye mediciones imposibles: más de 60 s, que ocurren cuando el equipo que mide estuvo suspendido. Además se muestra en un formato legible (ms o s) que no se sale de su tarjeta. |
| | El resto de la página se mantuvo sin cambios, por decisión del área usuaria. |

### 3.4 Controles de seguridad de la Etapa 2

- **Permisos:**
  - todas las rutas nuevas exigen sesión iniciada;
  - crear, editar o eliminar exige rol administrador;
  - la protección CSRF de la Etapa 1 se aplica también aquí;
  - las acciones nuevas de la interfaz se desactivan para el usuario de solo lectura;
  - la validación final siempre la hace el servidor.
- **Validación de datos:**
  - los servidores de un servicio deben existir en el inventario y no se repiten;
  - un servidor no puede arrastrarse a sí mismo ni a servidores de otro servicio;
  - los textos se limpian;
  - las consultas a la base usan parámetros, sin armar SQL con texto del usuario.
- **Contenido seguro:**
  - todo texto que viene de datos se escapa antes de mostrarse, incluidas las sugerencias del buscador;
  - la CSP estricta se mantiene: no se agregó código en línea ni servicios externos;
  - la librería 3D se sirve desde una lista cerrada de archivos (cualquier otra ruta responde 404, comprobado por una prueba automática).
- **Reporte de caídas y registro de simulaciones:**
  - exigen sesión iniciada; el reporte solo lee datos y el registro de una simulación solo agrega filas (con su autor) y la protección CSRF;
  - valida las fechas (formato, orden y máximo 366 días) y el tipo, y limita el número de filas;
  - neutraliza en las celdas los textos que Excel podría ejecutar como fórmula.
- **Inicio de sesión con varias personas en la misma red:** el límite de 10 intentos cada 15 minutos ahora cuenta **por usuario y por IP** (antes solo por IP, lo que podía bloquear a toda una oficina que sale por la misma IP). Se añadió un tope de 100 intentos por IP para frenar a quien prueba muchas cuentas. Cubierto por una prueba automática.
- **Acciones nuevas del centro de datos 3D** (mover, renombrar, editar «Qué hace»):
  - no agregan endpoints: usan los de inventario existentes, que exigen rol administrador y CSRF;
  - la interfaz no permite un nombre que ya tenga otro equipo, porque Monitoreo identifica los equipos por nombre;
  - los colores por servicio se aplican con CSSOM, compatible con la CSP estricta.
- **Base de datos:**
  - las tablas nuevas tienen claves foráneas y restricciones;
  - la herramienta `scripts/actualizar-bd.js` solo **agrega** lo que falta, nunca borra datos.

---

## 4. Manejo de datos y del entorno productivo

1. **Solo datos reales:**
   - no se inventaron servidores, relaciones ni valores para que algo funcione;
   - lo que el área responsable no ha confirmado queda como **Por definir**;
   - los datos inconsistentes del inventario se reportan para corregirlos en el origen, sin parches.
2. **Producción no se modificó:**
   - todo el desarrollo y las pruebas de la Etapa 2 se hicieron sobre una **copia local restaurada** de la base real, en contenedores aislados;
   - los ajustes de inventario pedidos por el área usuaria durante las pruebas se aplicaron **solo en esa copia**, con respaldo previo.
3. **Respaldos:**
   - se hicieron con `pg_dump` antes de las pruebas y antes de cada cambio de datos;
   - se guardan **fuera del repositorio y fuera de carpetas sincronizadas en la nube**.
4. **Credenciales:**
   - no se escriben en el código, en la documentación ni en los commits;
   - la copia local usa usuarios propios que no existen en producción.
5. **Documentación:**
   - el repositorio solo tiene documentación técnica genérica;
   - la información con datos reales se guarda aparte, fuera del repositorio.

---

## 5. Procedimiento para llevar la Etapa 2 a producción

Solo después de que el revisor apruebe y fusione los cambios. Producción corre con Docker Compose; los comandos exactos están en [GUIA-BASE-DATOS-REAL.md](GUIA-BASE-DATOS-REAL.md).

1. **Respaldo** completo de la base productiva con `pg_dump`, guardado fuera del servidor de aplicación.
2. **Actualizar el código** a la versión aprobada y reconstruir la imagen de la aplicación (`docker compose build app`).
3. **Poner al día la base sin perder datos** (probado sobre un respaldo de producción, ver sección 1):
   - `docker compose run --rm tools node scripts/actualizar-bd.js` muestra qué falta, sin cambiar nada;
   - `docker compose run --rm tools node scripts/actualizar-bd.js --aplicar` crea lo que falta: tablas de servicios, de simulaciones y de sesiones, con sus índices.
4. **Reiniciar** la aplicación (`docker compose up -d app`) y comprobar:
   - que las páginas abren sin errores;
   - que `/api/impacto` responde solo con sesión iniciada;
   - que un usuario de solo lectura recibe `403` al intentar modificar.
5. **Cargar los datos de la copia revisada** (servicios y sus servidores, y los ajustes de inventario validados con el área) con el script de datos preparado para el despliegue. Ese script se guarda **fuera del repositorio** porque contiene datos de la empresa. Va en una sola transacción, se puede ejecutar más de una vez sin duplicar y **no sobrescribe** un equipo que se haya cambiado en producción después del respaldo usado para prepararlo: lo informa para revisarlo a mano. Se probó sobre la copia desechable del respaldo de producción y el resultado coincidió con la copia revisada.
6. **Comprobar** en *Monitoreo de servicios y servidores* que aparecen los servicios con sus servidores.
7. **Si algo falla:** restaurar el respaldo del paso 1 y volver a la imagen anterior.

Los valores de conexión y los secretos se configuran en el archivo de entorno del servidor, que no se versiona.

---

## 6. Cómo reproducir la evidencia

Sin credenciales reales; las pruebas crean su propia base temporal:

```bash
npm ci
npm audit --omit=dev
npm run lint
TEST_POSTGRES_URL=<base PostgreSQL temporal de pruebas> npm test
npx prisma validate --schema=backend/prisma/schema.prisma
git ls-files "*.sql" "*.env*" "*users.json" "*.dump"
```

---

## 7. Pendientes y riesgos conocidos

| # | Tema | Responsable sugerido | Riesgo si no se atiende |
| :---: | :--- | :--- | :--- |
| 1 | **Avisos de dependencias** (ya presentes en `main`): `cross-spawn` (crítico: inyección de comandos **solo en Windows**) llega por herramientas de desarrollo (Prisma CLI y ESLint), que no van en la imagen de producción. `exceljs` y `unzipper` (altos: escritura de archivos al **leer** un .zip/.xlsx malicioso): la aplicación solo **genera** Excel; la lectura la usa únicamente el script manual de importación, con archivos del propio administrador. El arreglo que propone `npm audit` baja `exceljs` a una versión mayor antigua, así que no se aplica. | Desarrollador y revisor | Bajo en el uso actual. Vigilar nuevas versiones de `exceljs` y de las herramientas de desarrollo. |
| 2 | **Purgar del historial de Git** el volcado de base retirado en la Fase 0. | Responsable del repositorio | Exposición de datos históricos a quien tenga acceso al repositorio. |
| 3 | **Rotar las contraseñas** de la base de datos y de las cuentas de servidor que existieron antes de la Fase 0 o que se compartieron durante el trabajo. | Responsable de infraestructura | Acceso con credenciales antiguas. |
| 4 | Producción corre una **versión anterior** a la Etapa 2 (le faltan tablas y la tabla de sesiones). | Revisor e infraestructura | Ninguno mientras no se despliegue; el procedimiento de la sección 5 está probado en la copia. |
| 5 | **Ajustes de inventario hechos en la copia** (posiciones y estados de algunos equipos): se llevan con el script de datos del paso 5 de la sección 5. | Desarrollador | Diferencias entre la copia revisada y producción si no se ejecuta el script. |
| 6 | **Inconsistencias del inventario real**: equipos sin IP o con IP de relleno, nombres repetidos, hosts de monitoreo duplicados, un registro con caracteres mal codificados de origen y equipos físicos sin monitoreo. | Área de TI (dueños del inventario) | Monitoreo y simulación incompletos para esos equipos. |
| 7 | **Impactos sin confirmar**: algunos servidores siguen como *Por definir*. | Área de TI | La simulación de esos servicios puede quedar incompleta. |
| 8 | **Crecimiento de la tabla de resultados de chequeos** (millones de filas en la copia revisada). | Infraestructura | Más uso de disco y respaldos más lentos; conviene definir cuánto tiempo se guardan esos datos. |
| 9 | La Etapa 2 **no tiene Pull Request abierto** y los últimos cambios aún no se suben. | Desarrollador y revisor | Ninguno en producción; queda pendiente la revisión formal. |
| 10 | **Datos de servicios en producción**: se cargan con el script del paso 5 de la sección 5. | Desarrollador | Si no se ejecuta, la simulación y el reporte no muestran a qué servicio afecta cada caída. |

---

## 8. Documentos de referencia

| Tema | Documento |
| :--- | :--- |
| Hallazgos de la Etapa 1, plan y verificación | [AUDITORIA-SEGURIDAD-Y-PLAN-MEJORA-2026.md](AUDITORIA-SEGURIDAD-Y-PLAN-MEJORA-2026.md) |
| Capas de seguridad vigentes | [RESUMEN-SEGURIDAD.md](RESUMEN-SEGURIDAD.md), [SEGURIDAD-RED.md](SEGURIDAD-RED.md), [AUTENTICACION.md](AUTENTICACION.md) |
| Arquitectura y tablas | [ARQUITECTURA.md](ARQUITECTURA.md), [MIGRACION-POSTGRESQL.md](MIGRACION-POSTGRESQL.md) |
| API (incluye `/api/impacto`) | [API-REST.md](API-REST.md) |
| Uso de cada página | [GUIA-USUARIO.md](GUIA-USUARIO.md) |
| Uso de la base real y su actualización | [GUIA-BASE-DATOS-REAL.md](GUIA-BASE-DATOS-REAL.md) |
| Atención de incidentes | [RUNBOOK-INCIDENTES.md](RUNBOOK-INCIDENTES.md) |
