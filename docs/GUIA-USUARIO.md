# 📖 Guía de Usuario — Diagrama de Servidores

> **Última actualización:** Marzo 2026

---

## Descripción General

**Diagrama de Servidores** es una plataforma web para gestionar el inventario de servidores físicos y virtuales de la organización. Ofrece una visualización de racks interactiva, gestión de usuarios con roles, sistema de monitoreo en tiempo real y alertas por correo electrónico.

---

## Acceso al Sistema

### Inicio de Sesión

1. Abre el navegador y dirígete a la URL del sistema (ej. `http://192.168.0.108:3000`).
2. Ingresa tu **usuario** y **contraseña**.
3. Haz clic en **Iniciar Sesión**.

> 💡 Si es tu primera vez y recibiste un **email de invitación**, haz clic en el enlace del correo para establecer tu contraseña antes de iniciar sesión.

### Roles de Usuario

| Rol        | Permisos                                                            |
|------------|---------------------------------------------------------------------|
| **Admin**  | Lectura y escritura: crear, editar, mover y eliminar servidores     |
| **Viewer** | Solo lectura: consultar datos, no puede modificar nada              |
| **Superadmin** | Todo lo anterior + gestionar usuarios                          |

### Recuperación de Contraseña

1. En la pantalla de login, haz clic en **"¿Olvidaste tu contraseña?"**.
2. Ingresa tu usuario o email.
3. Recibirás un correo con un enlace para restablecer tu contraseña (válido por 30 minutos).

---

## Navegación Principal

La aplicación tiene las siguientes secciones accesibles desde el menú de navegación:

| Página              | Descripción                                                    |
|---------------------|----------------------------------------------------------------|
| 🏠 **Inicio**       | Dashboard principal con resumen general                        |
| 🖥️ **Racks Físicos** | Visualización y gestión de servidores físicos en racks         |
| 💻 **Virtuales**      | Gestión de máquinas virtuales agrupadas por host/cluster       |
| 👥 **Usuarios**       | Gestión de usuarios del sistema (solo superadmin)              |
| ⚠️ **Impacto de servicios** | Qué le pasa a cada servicio (por ejemplo, JD Edwards) si cae uno de sus servidores |
| 📡 **Monitoreo**      | Panel de monitoreo con checks de disponibilidad y alertas      |

---

## Racks Físicos

### Vista General

Al ingresar a **Servidores Físicos** (`/fisicos`) se muestran, de arriba abajo:

- **Barra superior**: buscador, filtro de criticidad y los botones *Agregar Servidor*, *Agregar Rack*, *Exportar Excel*, *Mostrar detalles técnicos*, *Usuarios* (solo superadmin) y *Actualizar datos*.
- **Resumen**: total de racks y servidores, y conteo de servidores críticos, no críticos y en mantenimiento.
- **Paginación** y botón **🔧 Organizar Racks**.
- **Leyenda** de la criticidad de inventario.
- **Racks dibujados como gabinetes de 42U**: marco, rieles con la numeración de cada unidad (U), unidades libres como tapas de relleno y cada servidor ocupando sus U reales (un equipo de 2U ocupa dos unidades). Cada equipo se dibuja como una placa metálica con orejas atornilladas, rejilla de ventilación (1U) o bahías de disco (2U o más); es un dibujo estático, sin animaciones, para no consumir recursos. Sobre la tarjeta de cada rack se ven su nombre, cuántos servidores tiene, las unidades ocupadas (`N/42U`), una barra de ocupación y el conteo por criticidad.
- **Numeración de las unidades**: el **Rack 1** se numera del **1 (arriba) al 42 (abajo)**; los demás racks, del **42 (arriba) al 1 (abajo)**. Solo cambia la etiqueta del costado: la ubicación de los equipos es la misma.

Cada servidor del gabinete muestra su **nombre**, su **IP** y su **criticidad** (dato del inventario, campo *Estado*), con un cuadrado ■ y una franja de color en el borde izquierdo:

| Criticidad | Cómo se ve |
|------------|------------|
| **No crítico** | Cuadrado y franja verdes. |
| **Crítico** | Cuadrado y franja verdes (el equipo está en operación) con un **aro lila** alrededor del cuadrado y la etiqueta discreta `CRÍTICO`. No se usa rojo, para no confundir "crítico" con "apagado". |
| **Mantenimiento** | Cuadrado y franja ámbar y la etiqueta `MANT.`. |
| **Inactivo** | Cuadrado y franja grises y la etiqueta `INACTIVO`. |

En esta página no se muestra el LED de monitoreo: el estado en vivo de cada equipo se consulta en **Monitoreo**. Al pasar el mouse sobre un servidor aparece un recuadro con nombre, IP, unidades y criticidad; sobre una unidad libre, su número de U.

Si un rack tiene más servidores de los que caben en 42U, o varios con la misma posición, su tarjeta muestra el aviso **⚠ N servidores no caben en el rack o no tienen posición libre**; al desplegarlo se listan para abrirlos y corregir su ubicación. Los servidores del inventario **sin rack** aparecen debajo de los racks en el bloque **Sin rack asignado** (y se cuentan en el resumen). Los racks sin tipo que contienen servidores físicos también se muestran.

**Mostrar detalles técnicos** añade en cada rack la ocupación detallada (U ocupadas y libres) y los modelos instalados, y en los equipos de 2U o más el modelo y su rango de U.

### Buscador y filtros

El **buscador** resalta los servidores cuyo nombre, hostname, IP, etiqueta, modelo o rango de U contiene el texto, y atenúa el resto. El menú **"Todos"** filtra por criticidad:

| Filtro             | Muestra                                                 |
|--------------------|----------------------------------------------------------|
| **Todos**          | Todos los servidores                                     |
| **Críticos**       | Solo servidores marcados como críticos                   |
| **No Críticos**    | Servidores que no son críticos ni en mantenimiento        |
| **En Mantenimiento** | Solo servidores en mantenimiento                        |

### Paginación y orden de los racks

El selector **Racks por página** (4, 5, 6, 8, 10 o 12) y los botones *Primera*, *Anterior*, *Siguiente* y *Última* recorren las páginas. **🔧 Organizar Racks** permite cambiar el orden de los racks (arrastrando o con ▲▼), guardarlo o restablecer el orden original; el orden se recuerda en el navegador.

### Espacios de cada servidor (Organizar Racks → Abrir)

En **🔧 Organizar Racks**, el botón **Abrir** de cada rack muestra todos sus servidores en una tabla:

| Columna | Qué es |
|---------|--------|
| **Empieza en** | Espacio donde está la parte de arriba del equipo, con la misma numeración que se ve en ese rack. |
| **Ocupa** | Cuántos espacios ocupa el equipo (de 1 a 12), contados hacia abajo. |
| **Queda** | Se calcula solo: por ejemplo, *Del 11 al 13*. |

- Si dos equipos quedarían en el mismo espacio, las dos filas se marcan en rojo con *Se cruza con…*; tampoco se acepta un equipo que se salga del rack. Mientras haya un error, **Guardar cambios** queda desactivado.
- **Guardar cambios** guarda solo las filas modificadas y actualiza el dibujo del rack. **← Volver a la lista de racks** regresa sin guardar.
- Solo un administrador puede cambiar los valores; el usuario de solo lectura los ve.

### Ver Detalle de un Rack

Haz clic en la tarjeta de un rack (fuera de los servidores) para abrir su vista de detalle:
- El **gabinete en grande**, con nombre, IP, criticidad, modelo y rango de U de cada servidor.
- La **lista del inventario** del rack con la criticidad de cada servidor y los botones ✏️ editar y 🗑️ eliminar.
- Botón **"🗑️ Eliminar Rack"** (pide confirmación; si el rack tiene servidores, avisa que también se eliminarán).
- Botón **"← Volver"** para regresar a la vista general.

Un clic sobre un servidor (en el gabinete o en la lista) abre su ficha.

### Mover Servidores (Drag & Drop)

Arrastra un servidor y suéltalo:
- sobre una **U libre** (se ilumina al pasar por encima) para colocarlo en esa posición, en el mismo rack o en otro;
- sobre **otro servidor** para intercambiar sus posiciones;
- sobre la tarjeta de **otro rack** para moverlo a ese rack.

La vista se actualiza sola después de cada movimiento. Los usuarios de solo lectura ven los racks, el buscador y los filtros, pero no pueden abrir el detalle, editar ni mover servidores.

---

## Gestión de Servidores

### Agregar un Servidor

1. Haz clic en **"➕ Agregar Servidor"** en la barra superior.
2. Completa el formulario:
   - **Nombre** (requerido): ej. `SRV-WEB-01`
   - **Rack** (requerido): selecciona el rack destino
   - **Unidades de Rack**: tamaño en U del servidor (por defecto 2U)
   - **Posición en Rack**: unidad inicial (opcional, autoasigna si se deja vacío)
   - **IP / Hostname**: datos de red del servidor
   - **Marca/Modelo/Tipo/Serie**: datos de hardware
   - **RAM / Socket / N° por Socket / Procesadores Lógicos**: specs de hardware
   - **Discos**: agregá discos dinámicamente con el botón "Agregar Disco"
   - **Sistema Operativo / Software**: datos de software
   - **Estado (Prioridad)**:
     - 🔴 **CRÍTICO** — Servidor de alta importancia
     - 🟢 **NO CRÍTICO** — Servidor normal
     - 🛠️ **EN MANTENIMIENTO** — Servidor temporal fuera de servicio
   - **Backup / Fechas**: información de respaldo
3. Haz clic en **"Guardar"**.

### Editar un Servidor

1. Ve al detalle de un rack.
2. Haz clic en **✏️ Editar** junto al servidor.
3. Modifica los campos necesarios.
4. Haz clic en **"Guardar"**.

### Eliminar un Servidor

1. Ve al detalle de un rack.
2. Haz clic en **🗑️ Eliminar** junto al servidor.
3. Confirma la acción.

> ⚠️ **Esta acción es permanente** y no se puede deshacer.

### Ver Detalle de un Servidor

Haz clic en cualquier servidor dentro de un rack para abrir su ficha completa con toda la información registrada. En servidores físicos, bajo el nombre se muestran su **criticidad** (■) y su **estado de monitoreo**.

---

## Servidores Virtuales

**Servidores Virtuales** (`/virtuales`) — *Gestión de VMs y contenedores con inventario y estado operativo consolidado* — organiza las máquinas virtuales por **host** y agrupa los hosts en **vistas**.

### Barra superior

Botones *Agregar VM* (dentro de un host), *Agregar Host*, *Exportar Excel*, *Usuarios* (solo superadmin) y *Actualizar datos*. El **buscador** y el **filtro de criticidad** solo aparecen al entrar a una vista (no en el menú inicial).

### Buscador con sugerencias

- Busca **solo máquinas virtuales** y **solo dentro de la vista abierta** (por ejemplo, en *Clusters Danec* no muestra resultados de *Power IBM* ni de racks físicos). El texto del campo indica dónde se busca: *Buscar VM en Clusters Danec…*.
- Mientras se escribe se despliega una lista de sugerencias con el **nombre** (la parte que coincide, resaltada), la **IP** y el **host** de cada VM. Se elige con el mouse o con las flechas ↑↓ y `Enter`; `Esc` la cierra.
- Al elegir una sugerencia, la página lleva a esa VM y la resalta. Con texto en el buscador, los hosts sin coincidencias se ocultan.
- Busca en el nombre, hostname, IP, sistema operativo y etiqueta de la VM.
- El filtro **Todos / Críticos / No Críticos / Mantenimiento** se combina con el buscador. Al cambiar de vista, el buscador y el filtro se limpian.

### Vistas

Al entrar se elige una vista. Cada tarjeta muestra cuántos hosts y VMs tiene, según el inventario:

- **Clusters Danec**: un bloque por clúster con sus hosts y las VMs de cada host. Cada clúster tiene los botones **Editar clúster** y **Eliminar clúster** (con confirmación); **Ver detalle del clúster** permite además **agregar o quitar hosts**.
- **VMware vSphere**: los hosts dedicados a vSphere. Su tarjeta tiene **Editar** (cambiar el nombre) y **Eliminar**.
- **Todos los hosts**: todos los hosts del inventario, estén o no en un clúster, con el resumen de monitoreo de todas las VMs; debajo, el bloque **VMs sin host asignado** con las VMs que no tienen host. Se arma sola con el inventario, por eso no tiene Editar ni Eliminar.
- **Grupos propios** (por ejemplo, *Power IBM*): cada tarjeta tiene **Editar** y **Eliminar** (con confirmación).
- **Crear nuevo servidor virtual**: abre el formulario para registrar una VM nueva (se elige su host).
- **Crear grupo de hosts**: abre la ventana **Nueva vista** para crear un grupo como *Power IBM*; escribe el nombre y pulsa **Crear** (o `Enter`); **Cancelar**, **×** o `Esc` cierran sin crear.
- **← Volver** regresa al menú de vistas.

### Inventario y estado operativo consolidado

- **Leyenda** arriba de cada vista con el número de VMs en cada estado de monitoreo (UP, DOWN, DEGRADED, MAINT, sin datos); se actualiza sola cada 30 segundos.
- Cada **VM** muestra un LED de monitoreo con los mismos colores que en Servidores Físicos.
- Cada **host** muestra el estado del servidor físico que lo aloja (*Host UP/DOWN…*) y el resumen de sus VMs por estado; cada **clúster**, el resumen de todas sus VMs.

### Acciones

- Cada **VM**, en cualquier vista, tiene debajo los botones **Editar** (abre el formulario con sus datos) y **Eliminar** (pide confirmación). Al pasar el mouse indican *Editar servidor virtual…* / *Eliminar servidor virtual…*.
- Clic en una **VM**: abre su ficha (con *Editar*, *Eliminar* y *Volver*).
- Clic en un **host**: abre su vista con *➕ Agregar VM*, *🗑️ Eliminar Rack* y *← Volver*. En la tarjeta del host, **Editar host** cambia su nombre y **Eliminar host** lo elimina (avisa si tiene VMs).
- Los usuarios de solo lectura ven las vistas, los estados y el buscador, pero no pueden crear, editar ni abrir el detalle.

---

## Monitoreo de servicios y servidores

Menú lateral → **Monitoreo de servicios y servidores** (o la tarjeta del mismo nombre en Inicio; antes se llamaba *Impacto de servicios*). Responde a una pregunta concreta: **si cae este servidor, ¿qué le pasa al servicio?** (por ejemplo, JD Edwards).

### Servicios y sus servidores

- Para administradores, arriba de la vista 3D está el botón **+ Nuevo servicio**. En **Servicios 3D**, al elegir un servicio (clic en su rack o con **Acercar a servicio…**) aparecen además **Editar**, **Eliminar** y **+ Agregar servidor**.
- Cada servidor de un servicio tiene (se ve en su ficha o en el panel de *Servicios 3D*):
  - **Función** en el servicio (por ejemplo, *Base de datos de JD Edwards*);
  - **Si cae**: *Deja de funcionar* (cae todo el servicio), *Sigue funcionando* o *Por definir* (falta confirmarlo con el equipo responsable);
  - **Qué deja de funcionar**;
  - **Si cae, también se caen**: otros servidores que caen junto con este;
  - **En línea**: todos los servidores se muestran en línea; la página sirve para simular caídas.
- **Máquinas virtuales y su host:** una VM cae con el servidor físico donde corre. El host se reconoce porque el campo **Host** de la VM coincide con el nombre de un servidor de **Servidores Físicos** (sin distinguir mayúsculas, guiones ni espacios). Si no coincide, la tarjeta lo indica (*ese host no está en Físicos*).

### Servicios 3D

- Con el selector **Centro de datos 3D | Servicios 3D** (la página abre en *Centro de datos 3D*), **Servicios 3D** se cambia a una vista en 3D con forma de **pasillo de racks**: cada servicio es un rack y cada servidor del servicio, un equipo montado en él. El frente de cada equipo usa los mismos colores de la semaforización, y la franja del piso delante de cada rack muestra el estado del servicio.
- Las líneas delante de un rack son *si cae, también se caen*; las líneas punteadas del piso unen el mismo servidor cuando está en varios servicios.
- Cada rack tiene arriba un switch y cada equipo un cable hasta él: indican que esos equipos forman parte del mismo servicio (no es el cableado físico real). Si el equipo funciona, por su cable viajan pulsos de luz y sus luces parpadean; si cae, el cable se pone **rojo** y los pulsos se cortan; el equipo con caída simulada sale del rack y su cable queda **gris**, desconectado. Al costado del pasillo está el equipo **Red Danec**: de él sale un cable por la bandeja de arriba hasta el switch de cada rack (se pone rojo y deja de llevar datos si ese servicio deja de funcionar). La **baliza** de arriba del rack parpadea en rojo si el servicio deja de funcionar y en ámbar si queda con limitaciones. Si el equipo tiene activado *reducir movimiento*, los colores se muestran sin animación.
- Arrastra para girar y usa la rueda para acercar. **Vista general** muestra todos los racks; **Acercar a servicio…** despliega la lista de servicios: al elegir uno, la cámara se acerca a su rack y queda seleccionado; **Todos los nombres** muestra los nombres de todos los equipos (si no, el nombre aparece al pasar el mouse o al elegir el equipo). **Pantalla completa** muestra la maqueta en toda la pantalla y todo sigue funcionando ahí (simular, Editar, Quitar y los avisos); el mismo botón (*Salir de pantalla completa*) o la tecla Esc la devuelven a su tamaño.
- En la vista 3D, el aviso de la simulación aparece dentro de la escena (abajo a la izquierda), así la página no se mueve al simular.
- Al hacer clic en un equipo se abre un panel con las mismas opciones que su tarjeta: **Simular caída**, **Editar** y **Quitar**. Al hacer clic en un rack se elige ese servicio.
- La vista 3D se actualiza sola con los mismos datos de la página (cada 30 segundos o al recargar). Si el equipo no puede mostrar gráficos 3D, la página lo indica.

### Centro de datos 3D

**Centro de datos 3D** muestra **todos los servidores del inventario real**, no solo los de un servicio:

- **Servidores físicos:** una fila de racks de 42 espacios con el mismo orden de racks (*Organizar Racks*), las mismas posiciones y la misma numeración que en Servidores Físicos. Cada servidor lleva en su frente su nombre e IP, una franja de estado y un LED.
- **Máquinas virtuales:** detrás de la fila, como **computadoras** sobre mesas ordenadas, una mesa por host (con el nombre del host).
- **Buscar servidor o mesa:** escribe el nombre o la IP en el buscador de la barra; mientras escribes aparecen sugerencias. Si eliges una **mesa** (el letrero con el nombre del host), la cámara va a sus computadoras. Si eliges un servidor (o haces clic en un servidor o computadora), la cámara se acerca al equipo y se abre al costado su ficha:
  - estado de la simulación y estado de **Monitoreo** real;
  - **Qué hace**: su función en cada servicio y qué pasa si cae (o su software, si no está en ningún servicio). Los administradores lo editan con **Editar**: junto a cada servicio abre el formulario de ese servicio (función, qué pasa si cae, qué deja de funcionar); si no está en ningún servicio, cambia su descripción (campo Software del inventario);
  - **Ubicación**: rack y espacios, o host y servidor físico; las VMs que aloja un servidor físico;
  - **Detalles técnicos**: IP, hostname, marca, modelo, serie, sistema operativo, RAM, procesadores, discos, criticidad, backup…;
  - botón **Simular caída** y, para administradores, **Agregar a un servicio** y (en máquinas virtuales) **Mover a otra mesa**.
- **Editar nombre** (administradores, debajo del nombre en la ficha): cambia el nombre del servidor o de la máquina virtual en el inventario, así que cambia en todo el sistema (Servidores Físicos o Virtuales, servicios y Monitoreo). No se permite un nombre que ya tenga otro equipo. Si es un servidor físico con máquinas virtuales y el nombre nuevo ya no coincide con el host que ellas tienen registrado, se avisa.
- **Lista de servicios** (botón junto a *Pantalla completa*): muestra todos los servicios, cada uno con su color y cuántos servidores tiene. Al pulsar uno, sus servidores se marcan con ese color y quedan unidos por un cable del mismo color que va siempre por arriba (sube por el costado del rack o detrás del monitor y cruza por encima del pasillo); la cámara se acerca a ellos. Pulsar el mismo servicio o **Quitar marca** lo quita. Solo marca: no cambia nada.
- **Mover a otra mesa** (administradores): cambia una máquina virtual de host. Las mesas a las que se puede mover se marcan en verde; haz clic en la de destino (o escríbela en el buscador de la barra verde) y confirma. Se guarda en el inventario, así que cambia en todo el sistema (Servidores Virtuales, servicios y quién cae con cada host); los cables, la regleta y el letrero de cada mesa se recalculan solos. **Cancelar** o **Esc** sale sin mover.
- **Durante una simulación** aparecen dos botones: **Dejar de simular caída** (junto a *Pantalla completa*, también en pantalla completa) y, a la izquierda, **Ver servidores caídos (N)**, que acerca la cámara a todo lo que cayó. Al dejar de simular, la vista vuelve a la vista general.
- La simulación es la misma de *Servicios 3D*: el servidor simulado se pinta de **azul** (y sale un poco del rack), lo que deja de funcionar de **rojo** (incluidas las máquinas virtuales de un host caído) y el resto sigue en **verde**.
- Se dibuja solo cuando algo cambia (no tiene animación permanente), para no consumir recursos.

### Simular una caída

Arriba de la página, la **Semaforización** explica los colores: verde *Operativo* (servidor en funcionamiento), amarillo *Operación degradada* (funcionando con limitaciones), rojo *Fuera de servicio* (sin disponibilidad) y azul *Caída simulada* (servidor elegido para la prueba).

- Pulsa **Simular caída** en la tarjeta de un servidor. Se pueden simular varios a la vez.
- Sobre las tarjetas aparece el resultado del servicio (*Deja de funcionar*, *Sigue funcionando*…). El servidor simulado se pinta de **azul**; los que dejan de funcionar por esa caída, de **rojo** (todos, si el servicio deja de funcionar), y los que siguen funcionando, de **verde**. Si un servicio cae por completo aparece unos segundos el aviso *Interrupción total del servicio*. Las tarjetas rojas dicen *Deja de funcionar* y las verdes, *Sigue funcionando*.
- La simulación no modifica datos ni envía alertas. **Quitar simulación** la deshace.

### Registrar la información (administradores)

- **+ Nuevo servicio** crea un servicio; **Editar** y **Eliminar** lo modifican. Eliminar un servicio no toca los servidores del inventario.
- En el formulario del servicio, **Servidores del servicio** tiene un buscador (por nombre o IP) con todos los servidores físicos y virtuales: se agregan con **Agregar** o `Enter`, se elige para cada uno *Si cae: deja de funcionar / sigue funcionando / por definir* y se quitan con ×. Al guardar se agregan, actualizan o quitan del servicio.
- **+ Agregar servidor** añade un servidor al servicio: se elige de la lista (nombre · IP · host) y se completan su función, qué pasa si cae y qué deja de funcionar. En **Si este servidor cae, también se caen** hay un buscador con todos los servidores físicos y virtuales: al elegir cada servidor de la lista se agrega solo (con la × se quitan). Si alguno aún no estaba en el servicio, se agrega a él con *Por definir*. Los elegidos caen con él: en la simulación se pintan de rojo y los demás quedan en verde. Con *Deja de funcionar* no hace falta marcar nada: cae todo el servicio.
- El estado de Monitoreo se actualiza solo cada 30 segundos mientras la página está abierta.
- **+ Nuevo servidor** (arriba a la derecha, o *Crear servidor nuevo* dentro de *+ Agregar servidor*) registra un servidor en el inventario: tipo (físico en un rack o máquina virtual en un host), nombre, IP, hostname, espacio donde empieza y cuántos ocupa (con la numeración de ese rack; no acepta un espacio ocupado), marca, modelo, sistema operativo, criticidad y a qué se dedica. Aparece en Servidores Físicos o Virtuales y en el centro de datos.

### Reporte de caídas (Excel)

**Reporte de caídas (Excel)** (arriba a la derecha) descarga las caídas de un periodo, de dos orígenes:

- **Caída real:** la que registra Monitoreo cuando un servidor deja de responder.
- **Simulación:** cada vez que alguien pulsa **Simular caída**, queda registrado el servidor simulado y todo lo que cae con él (sus máquinas virtuales, lo que arrastra y los servidores de un servicio que deja de funcionar), con la hora de inicio y la de fin (al pulsar **Quitar simulación**) y quién la hizo. Desde la ficha de un servidor simulado, **Descargar reporte de simulaciones (Excel)** baja directamente las simulaciones del día.

Detalle del reporte:

- **Filtros:** fechas *Desde* y *Hasta* (por defecto, el día de hoy; máximo 366 días), **Origen** (caídas reales y simulaciones, solo reales o solo simulaciones) y servidores físicos, virtuales o ambos.
- **Hoja *Caídas*:** una fila por servidor caído con origen, fecha, hora de caída, recuperación o fin, duración, estado, servidor, IP, tipo (físico o virtual), función (a qué se dedica), servicio afectado, efecto en el servicio, modelo, ubicación, severidad y detalle o motivo. Siempre incluye los detalles técnicos: hostname, posición en rack, serie, sistema operativo, RAM, procesadores, discos, criticidad, software, VMs que aloja y quién la registró. Cada columna tiene **filtro** de Excel (por ejemplo, la columna *Origen* separa simulaciones de caídas reales) y el encabezado queda fijo.
- **Hoja *Resumen*:** totales (caídas reales, por simulación y en curso), caídas por servidor y por servicio, con el tiempo caído y la última caída.
- Si no hubo nada en el periodo, el reporte sale con el formato y el aviso *No hay caídas ni simulaciones registradas en este periodo*.
- Las horas están en hora de Ecuador. El reporte solo lee datos: no cambia nada.

## Gestión de Usuarios (Solo Superadmin)

### Acceso

Navega a la página **👥 Usuarios** desde el menú de navegación (solo visible para superadmins).

### Crear un Usuario

1. Haz clic en **"➕ Agregar Usuario"**.
2. Completa el formulario:
   - **Usuario** (requerido): nombre único de inicio de sesión.
   - **Nombre Completo** (requerido).
   - **Email**: dirección para recibir la invitación.
   - **Rol**: `Viewer` (solo lectura) o `Admin` (lectura y escritura).
   - **Contraseña** (opcional):
     - Si la dejas vacía, se enviará un **email de invitación** al usuario para que establezca su propia contraseña.
     - Si la completas, el usuario se crea con esa contraseña directamente.
3. Haz clic en **"Guardar"**.

> 💡 Si el SMTP no está configurado o el email falla, el sistema mostrará un **enlace de invitación** en pantalla para compartirlo manualmente.

### Editar un Usuario

1. Haz clic en **✏️ Editar** junto al usuario.
2. Modifica nombre, email o rol.
3. Haz clic en **"Guardar"**.

### Cambiar Contraseña

1. Haz clic en **🔑 Contraseña** junto al usuario.
2. Ingresa la nueva contraseña (mínimo 6 caracteres).
3. Confirma la contraseña.
4. Haz clic en **"Cambiar Contraseña"**.

### Inhabilitar un Usuario

1. Haz clic en **⛔ Inhabilitar** (botón naranja).
2. Confirma la acción.
3. El usuario quedará **inactivo** (no podrá iniciar sesión, pero sus datos se conservan).

### Eliminar Permanentemente un Usuario

1. Haz clic en **🗑️ Eliminar** (botón rojo).
2. Confirma la primera advertencia.
3. Confirma la segunda advertencia (doble confirmación).
4. El usuario se **borra permanentemente** de la base de datos.

> ⚠️ **No se puede deshacer.** Todos los datos del usuario se perderán.

---

## Monitoreo

### Panel de Monitoreo

Accede a **Monitoreo** desde el menú: *telemetría en tiempo real, alertas y comportamiento de incidentes operativos*. El sistema ejecuta checks automáticos de disponibilidad (ping, TCP, HTTP) a los servidores registrados. Esta sección requiere que el monitoreo esté habilitado en el servidor (`MONITORING_ENABLED=1`).

En la parte superior se ven los totales (activos, caídos, degradados, en mantenimiento, incidentes y latencia media) y el indicador **En vivo** con la hora de la última actualización. Los datos se actualizan solos cada 15 segundos mientras la pestaña del navegador está visible; el botón **⟳** actualiza al momento. Si el servidor no responde, el indicador pasa a *Sin conexión* y cada bloque muestra el motivo con un botón **Reintentar**.

### Vista General: estado en tiempo real por rack

- Cada **rack** (o, para las máquinas virtuales, su host o clúster) es una tarjeta con un color según el peor estado de sus servidores y un resumen ("Todo operativo", "2 caídos").
- Cada **servidor** es un punto de estado (verde operativo, ámbar degradado, rojo caído y parpadeando, violeta mantenimiento, gris sin datos) con una **mini-onda** de sus últimos tiempos de respuesta y la última latencia. Los puntos rojos bajo la onda son ejecuciones fallidas.
- **Buscar** filtra por nombre, IP o rack; **Con problemas** deja solo los servidores caídos, degradados o con incidentes.
- Pulsa el nombre del rack o **Ver rack →** para ver todas sus tarjetas de servidor (latencia, disponibilidad, checks e incidentes); la **×** cierra el detalle.
- Pulsa un servidor (punto, fila o tarjeta) para abrir su **panel de telemetría**.

Debajo siguen los incidentes activos, los hosts críticos caídos, la tendencia de 24 h y las métricas de las últimas 2 h.

### Panel de telemetría de un servidor

- **Telemetría en vivo**: estado actual y, por cada check, una gráfica de onda con la latencia (última, media y p95), la disponibilidad y una franja con el resultado de cada ejecución (verde correcto, rojo fallo, ámbar lento o sin respuesta a tiempo). Elige el periodo: 15 min, 1 h, 6 h o 24 h (hasta 120 puntos por check). Incluye la **línea de tiempo de incidentes** (abierto, reconocido, cerrado y duración); pulsa uno para ver su detalle.
- **Resumen**: checks configurados, estadísticas de 24 h y últimas ejecuciones.
- **Historial**: ejecuciones en un rango (hoy, ayer, 6 h, 24 h, 3 días, 7 días o personalizado).
- Administradores: **Poner en mantenimiento** (duración de 1 a 24 h y motivo; durante la ventana no se generan alertas) o **Sacar de mantenimiento**, y **Agregar check**.

### Otras pestañas

- **Hosts**: tarjetas con filtros por estado, tipo, rack y criticidad; **Importar Hosts** trae servidores físicos o virtuales del inventario (administradores).
- **Incidentes**: filtros por estado y severidad, búsqueda, y acciones **ACK**, **Resolver**, **Cerrar** y **Agregar nota** (la nota se escribe en una ventana propia).
- **Checks**: búsqueda, **Nuevo Check**, **Check Masivo** (elige varios hosts y crea el mismo tipo de check para todos con la IP de cada uno), ejecutar ahora y eliminar.
- **Mantenimiento** (administradores): estadísticas de almacenamiento, depuración de registros e incidentes antiguos y optimización de la base de datos.
- **Alertas** (administradores): destinatarios de correo (agregar, editar, activar/desactivar, eliminar), estado del SMTP, correo de prueba y simulador de caída o recuperación.

Las acciones que modifican datos piden confirmación en una ventana del sistema. Los usuarios de solo lectura ven la vista en tiempo real, la telemetría, los hosts, los incidentes y los checks, sin botones de modificación.

---

## Actualizaciones en Tiempo Real

El sistema utiliza **Server-Sent Events (SSE)** para sincronizar datos automáticamente:

- 🔄 Al crear, editar, mover o eliminar un servidor, todos los usuarios verán los cambios.
- 🔄 Al crear o eliminar un rack, la vista se actualiza.
- ⚠️ **Impacto de servicios** refleja el estado de Monitoreo cada 30 segundos mientras está abierta.
- 📊 Los contadores de KPIs se recalculan automáticamente.

---

## Exportar Datos

Haz clic en **"📊 Exportar Excel"** en la barra superior de racks físicos o virtuales para descargar el inventario en formato Excel.

---

## Solución de Problemas

| Problema                                      | Solución                                                     |
|-----------------------------------------------|--------------------------------------------------------------|
| El botón "Agregar Servidor" no responde        | Recarga la página (F5). Revisa la consola (F12) para errores |
| No aparecen los racks en el selector           | Verifica que existan racks creados para el tipo seleccionado  |
| Error: "Rack no encontrado"                    | Crea primero el rack con "Agregar Rack"                       |
| Los cambios no se reflejan                     | Haz clic en "🔄 Actualizar" o recarga con Ctrl+F5            |
| El email de invitación no llega                | Verifica la configuración SMTP en `.env`                      |
| Al hacer clic en un rack abre otro             | Limpia la caché del navegador (Ctrl+Shift+Delete)             |

---

## Consejos y Mejores Prácticas

1. **Nomenclatura consistente**: Usa esquemas como `SRV-TIPO-NN` (ej. `SRV-WEB-01`) para servidores y `SRVESXI##` para hosts ESXi.

2. **Datos completos**: Aunque campos como IP y Hostname son opcionales, llenarlos facilita la identificación y el monitoreo.

3. **Estados correctos**: Usa los tres estados disponibles de manera coherente:
   - **Crítico** — Servidores de producción o alta prioridad.
   - **No Crítico** — Servidores auxiliares o de baja prioridad.
   - **En Mantenimiento** — Servidores temporalmente fuera de servicio.

4. **Posición en Rack**: Asignar posiciones exactas ayuda a reflejar la distribución real del datacenter.

5. **Usuarios por invitación**: Crea usuarios sin contraseña para que cada persona establezca su propia credencial de forma segura.

---

## API REST

Documentación técnica completa disponible en [`API-REST.md`](./API-REST.md).

### Endpoints Principales

```
POST   /api/servers              - Crear servidor
GET    /api/servers              - Listar servidores (?type=fisicos|virtuales)
PUT    /api/servers/:id          - Actualizar servidor
DELETE /api/servers/:id          - Eliminar servidor
PUT    /api/servers/:id/move     - Mover servidor a otro rack
PUT    /api/servers/:id/reposition - Cambiar posición en rack

POST   /api/racks                - Crear rack/host
GET    /api/racks                - Listar racks (?type=fisicos|virtuales)
DELETE /api/racks/:id            - Eliminar rack

GET    /api/impacto              - Servicios, sus servidores y estado actual
GET    /api/impacto/simular?ids= - Qué pasaría si cayeran esos servidores
GET    /api/impacto/servidores   - Estado de monitoreo de cada servidor

GET    /api/users                - Listar usuarios
POST   /api/users                - Crear usuario (con invitación)
PUT    /api/users/:id            - Actualizar usuario
DELETE /api/users/:id            - Inhabilitar usuario
DELETE /api/users/:id/permanent  - Eliminar permanentemente
POST   /api/users/:id/change-password - Cambiar contraseña
```

---

## Soporte

Para reportar problemas o sugerencias:
1. Revisa la documentación en `/docs`.
2. Consulta los logs del servidor en `/logs`.
3. Contacta al administrador del sistema.
