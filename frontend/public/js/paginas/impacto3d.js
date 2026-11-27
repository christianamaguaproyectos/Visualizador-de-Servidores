/**
 * Vista 3D de Impacto de servicios: un pasillo de racks.
 *
 * Cada servicio es un rack (con contorno de acento, barra de estado y resplandor en el piso del
 * color del servicio) y cada servidor del servicio un equipo montado en él. El frente de
 * cada equipo lleva el color de la semaforización (verde operativo, rojo fuera de servicio, azul
 * caída simulada) y la franja del zócalo, el estado del servicio (amarillo = operación degradada).
 * Los arcos delante del rack son «si cae, también se caen»; las líneas punteadas del suelo unen
 * el mismo servidor cuando está en varios servicios.
 *
 * Este módulo solo dibuja y avisa de los clics: los datos y los estados los calcula impacto.js
 * (la misma fuente que las tarjetas). Para gastar pocos recursos se dibuja solo cuando algo
 * cambia (cámara, datos, una animación corta); el bucle continuo existe solo mientras hay una
 * caída simulada (el frente azul pulsa) y la pestaña está visible.
 */
import * as THREE from '/vendor/three/three.module.js';
import { OrbitControls } from '/vendor/three/addons/controls/OrbitControls.js';

export const COLORES = Object.freeze({
  ok: 0x12b76a, // Operativo
  limitado: 0xf79009, // Operación degradada
  caido: 0xf04438, // Fuera de servicio
  simulado: 0x2f6fe6, // Caída simulada
});
const COLOR_ENLACE = 0x94a3b8;
const COLOR_COMPARTIDO = 0x84adff;

// Medidas del rack y de cada equipo (unidades de escena)
const RACK_ANCHO = 1.9;
const RACK_FONDO = 1.3;
const EQUIPO_ALTO = 0.34;
const EQUIPO_PASO = 0.42;
const SEPARACION = 3.4;
const POR_FILA = 8;

/** Textura de lienzo: degradado radial blanco → transparente (resplandor bajo cada rack) */
function texturaResplandor() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  const d = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  d.addColorStop(0, 'rgba(255,255,255,0.9)');
  d.addColorStop(0.45, 'rgba(255,255,255,0.35)');
  d.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = d;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Textura del frente de un equipo: bisel, rejillas de ventilación y una franja de brillo */
function texturaFrente() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 256, 32);
  const brillo = g.createLinearGradient(0, 0, 0, 32);
  brillo.addColorStop(0, 'rgba(255,255,255,0.0)');
  brillo.addColorStop(0.5, 'rgba(0,0,0,0.0)');
  brillo.addColorStop(1, 'rgba(0,0,0,0.28)');
  g.fillStyle = brillo;
  g.fillRect(0, 0, 256, 32);
  g.fillStyle = 'rgba(0,0,0,0.38)';
  for (let x = 14; x < 150; x += 7) g.fillRect(x, 8, 3, 16);
  g.fillStyle = 'rgba(0,0,0,0.5)';
  g.fillRect(0, 0, 256, 2);
  g.fillRect(0, 30, 256, 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Fondo: degradado vertical azul noche */
function texturaFondo() {
  const c = document.createElement('canvas');
  c.width = 2; c.height = 256;
  const g = c.getContext('2d');
  const d = g.createLinearGradient(0, 0, 0, 256);
  d.addColorStop(0, '#060b16');
  d.addColorStop(0.6, '#0d1a30');
  d.addColorStop(1, '#0b1220');
  g.fillStyle = d;
  g.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Firma de la estructura: si no cambia, solo se recolorea */
const firma = (servicios) => JSON.stringify(servicios.map((s) => [s.id, s.componentes.map((c) => [c.id, c.serverId, c.alsoFails])]));

/**
 * @param {HTMLElement} contenedor elemento con tamaño (el lienzo lo ocupa entero)
 * @param {{ onServicio: (serviceId) => void, onServidor: (serviceId, componentId) => void, onVacio: () => void }} eventos
 */
export function crearVista3D(contenedor, eventos) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.domElement.className = 'imp3d-lienzo';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  contenedor.append(renderer.domElement);

  const capaEtiquetas = document.createElement('div');
  capaEtiquetas.className = 'imp3d-etiquetas';
  contenedor.append(capaEtiquetas);

  const escena = new THREE.Scene();
  const fondo = texturaFondo();
  escena.background = fondo;
  escena.fog = new THREE.Fog(0x0b1220, 28, 85);

  const camara = new THREE.PerspectiveCamera(42, 1, 0.1, 300);

  escena.add(new THREE.HemisphereLight(0xdbe7ff, 0x0b1220, 1.0));
  const sol = new THREE.DirectionalLight(0xffffff, 1.5);
  sol.position.set(8, 18, 14);
  escena.add(sol);
  // Luz de contorno fría desde atrás: separa los racks del fondo
  const contraluz = new THREE.DirectionalLight(0x6ea8ff, 0.6);
  contraluz.position.set(-10, 8, -14);
  escena.add(contraluz);

  // Piso técnico satinado con una rejilla tenue encima
  const piso = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshStandardMaterial({ color: 0x0c1424, roughness: 0.85, metalness: 0.1 }));
  piso.rotation.x = -Math.PI / 2;
  escena.add(piso);
  const rejilla = new THREE.GridHelper(120, 120, 0x22406e, 0x15223a);
  rejilla.position.y = 0.002;
  rejilla.material.transparent = true;
  rejilla.material.opacity = 0.45;
  escena.add(rejilla);

  const controles = new OrbitControls(camara, renderer.domElement);
  controles.enableDamping = false;
  controles.maxPolarAngle = Math.PI * 0.48;
  controles.minDistance = 3;
  controles.maxDistance = 70;
  controles.addEventListener('change', () => pedirDibujo());

  // Geometrías y materiales compartidos
  const geoChasis = new THREE.BoxGeometry(RACK_ANCHO - 0.24, EQUIPO_ALTO, RACK_FONDO - 0.2);
  const geoFrente = new THREE.BoxGeometry(RACK_ANCHO - 0.34, EQUIPO_ALTO - 0.08, 0.04);
  const geoLed = new THREE.SphereGeometry(0.035, 10, 8);
  const geoResplandor = new THREE.PlaneGeometry(RACK_ANCHO * 2.4, RACK_FONDO * 2.6);
  const texFrente = texturaFrente();
  const texResplandor = texturaResplandor();
  const matChasis = new THREE.MeshStandardMaterial({ color: 0x2a3446, roughness: 0.5, metalness: 0.6 });
  const matMarco = new THREE.MeshStandardMaterial({ color: 0x151c2a, roughness: 0.45, metalness: 0.75 });
  const matArista = new THREE.LineBasicMaterial({ color: 0x3b5b8f, transparent: true, opacity: 0.8 });
  const matFrente = Object.fromEntries(Object.entries(COLORES).map(([k, c]) => [k, new THREE.MeshStandardMaterial({
    color: c, map: texFrente, emissive: c, emissiveMap: texFrente, emissiveIntensity: 0.45, roughness: 0.3, metalness: 0.15,
  })]));
  // LED de cada equipo: verde operativo, rojo fuera de servicio, azul simulado
  const matLed = Object.fromEntries(Object.entries(COLORES).map(([k, c]) => [k, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).lerp(new THREE.Color(0xffffff), 0.35) })]));
  const matZocalo = Object.fromEntries(Object.entries(COLORES).map(([k, c]) => [k, new THREE.MeshBasicMaterial({ color: c })]));

  let grupo = new THREE.Group();
  escena.add(grupo);
  let firmaActual = '';
  let equipos = []; // { chasis, frente, led, serviceId, componentId, etiqueta }
  let racks = []; // { malla (cuerpo clicable), zocalo, serviceId, centro, alto, etiqueta }
  let enlaces = []; // { linea, hasta, serviceId }
  let datos = { servicios: [] };
  let encuadrado = false;

  // ── Dibujo bajo demanda ──
  let pendiente = false;
  let bucle = false;
  let animacion = null;
  function pedirDibujo() {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(cuadro);
  }
  function cuadro(t) {
    pendiente = false;
    if (animacion) {
      const k = Math.min(1, (t - animacion.t0) / animacion.ms);
      const e = 1 - (1 - k) ** 3;
      camara.position.lerpVectors(animacion.desde.pos, animacion.hasta.pos, e);
      controles.target.lerpVectors(animacion.desde.obj, animacion.hasta.obj, e);
      controles.update();
      if (k >= 1) animacion = null;
    }
    // El frente del equipo simulado «respira»
    if (bucle) {
      const f = 0.5 + 0.5 * Math.sin(t / 260);
      matFrente.simulado.emissiveIntensity = 0.45 + 0.5 * f;
      matLed.simulado.color.setHex(f > 0.5 ? 0xc7d7fe : COLORES.simulado);
    }
    let moviendo = false;
    for (const e of equipos) {
      const dif = e.salidaObjetivo - e.salida;
      if (Math.abs(dif) > 0.002) { e.salida += dif * 0.18; moviendo = true; } else e.salida = e.salidaObjetivo;
      e.chasis.position.z = e.zf - RACK_FONDO / 2 + e.salida;
      e.frente.position.z = e.zf - 0.08 + e.salida;
      e.led.position.z = e.zf - 0.04 + e.salida;
      e.led2.position.z = e.zf - 0.04 + e.salida;
    }
    renderer.render(escena, camara);
    moverEtiquetas();
    if (animacion || moviendo || (bucle && !document.hidden)) pedirDibujo();
  }

  function volarA(pos, obj, ms = 650) {
    animacion = { desde: { pos: camara.position.clone(), obj: controles.target.clone() }, hasta: { pos, obj }, t0: performance.now(), ms };
    pedirDibujo();
  }

  // ── Construcción ──
  function limpiar() {
    escena.remove(grupo);
    grupo.traverse((o) => {
      if (o.userData.propia) o.geometry.dispose();
      if (o.userData.materialPropio) o.material.dispose();
    });
    grupo = new THREE.Group();
    escena.add(grupo);
    capaEtiquetas.replaceChildren();
    equipos = []; racks = []; enlaces = [];
  }

  function etiqueta(texto, clase) {
    const e = document.createElement('div');
    e.className = `imp3d-etq ${clase}`;
    e.textContent = texto;
    capaEtiquetas.append(e);
    return e;
  }

  const caja = (w, h, d, mat, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.userData.propia = true;
    m.position.set(x, y, z);
    grupo.add(m);
    return m;
  };

  function construirRack(s, cx, cz) {
    const n = Math.max(s.componentes.length, 4);
    const alto = 0.5 + n * EQUIPO_PASO + 0.3;
    const zf = cz + RACK_FONDO / 2; // frente del rack

    // Marco: zócalo, techo, dos laterales y fondo (frente abierto para ver los equipos)
    caja(RACK_ANCHO + 0.1, 0.18, RACK_FONDO + 0.1, matMarco, cx, 0.09, cz);
    caja(RACK_ANCHO + 0.1, 0.1, RACK_FONDO + 0.1, matMarco, cx, alto, cz);
    caja(0.08, alto, RACK_FONDO, matMarco, cx - RACK_ANCHO / 2, alto / 2, cz);
    caja(0.08, alto, RACK_FONDO, matMarco, cx + RACK_ANCHO / 2, alto / 2, cz);
    caja(RACK_ANCHO, alto, 0.06, matMarco, cx, alto / 2, cz - RACK_FONDO / 2);
    const contorno = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(RACK_ANCHO + 0.1, alto + 0.05, RACK_FONDO + 0.1)), matArista);
    contorno.userData.propia = true;
    contorno.position.set(cx, alto / 2 + 0.02, cz);
    grupo.add(contorno);
    // Barra de estado del servicio arriba del frente
    const barra = new THREE.Mesh(new THREE.BoxGeometry(RACK_ANCHO - 0.1, 0.05, 0.04), matZocalo.ok);
    barra.userData.propia = true;
    barra.position.set(cx, alto - 0.1, zf + 0.02);
    grupo.add(barra);
    // Resplandor del color del servicio en el piso
    const resplandor = new THREE.Mesh(geoResplandor, new THREE.MeshBasicMaterial({
      map: texResplandor, color: COLORES.ok, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    resplandor.userData.materialPropio = true;
    resplandor.rotation.x = -Math.PI / 2;
    resplandor.position.set(cx, 0.012, cz + 0.3);
    grupo.add(resplandor);
    // Cuerpo invisible para poder elegir el rack con un clic
    const cuerpo = new THREE.Mesh(new THREE.BoxGeometry(RACK_ANCHO, alto, RACK_FONDO), new THREE.MeshBasicMaterial({ visible: false }));
    cuerpo.userData.propia = true;
    cuerpo.userData.materialPropio = true;
    cuerpo.position.set(cx, alto / 2, cz);
    grupo.add(cuerpo);
    // Franja de estado del servicio en el piso, delante del rack
    const zocalo = new THREE.Mesh(new THREE.BoxGeometry(RACK_ANCHO + 0.1, 0.02, 0.16), matZocalo.ok);
    zocalo.userData.propia = true;
    zocalo.position.set(cx, 0.01, zf + 0.22);
    grupo.add(zocalo);

    const rack = { malla: cuerpo, zocalo, barra, resplandor, serviceId: s.id, centro: new THREE.Vector3(cx, alto / 2, cz), alto, etiqueta: etiqueta(s.name, 'imp3d-etq--servicio') };
    racks.push(rack);

    // Equipos de abajo hacia arriba
    const porComp = new Map();
    s.componentes.forEach((c, i) => {
      const y = 0.3 + i * EQUIPO_PASO + EQUIPO_ALTO / 2;
      const chasis = new THREE.Mesh(geoChasis, matChasis);
      chasis.position.set(cx, y, cz);
      const frente = new THREE.Mesh(geoFrente, matFrente.ok);
      frente.position.set(cx, y, zf - 0.08);
      const led = new THREE.Mesh(geoLed, matLed.ok);
      led.position.set(cx + RACK_ANCHO / 2 - 0.32, y + 0.05, zf - 0.04);
      const led2 = new THREE.Mesh(geoLed, matLed.ok);
      led2.position.set(cx + RACK_ANCHO / 2 - 0.32, y - 0.05, zf - 0.04);
      grupo.add(chasis, frente, led, led2);
      const eq = { chasis, frente, led, led2, salida: 0, salidaObjetivo: 0, serviceId: s.id, componentId: c.id, serverId: c.serverId, y, zf, etiqueta: etiqueta(c.nombre, 'imp3d-etq--servidor') };
      eq.etiqueta.dataset.servicio = s.name;
      equipos.push(eq);
      porComp.set(c.id, eq);
    });

    // «Si cae, también se caen»: arco delante del rack
    for (const c of s.componentes) {
      for (const destino of c.alsoFails || []) {
        const a = porComp.get(c.id);
        const b = porComp.get(String(destino));
        if (!a || !b) continue;
        const pa = new THREE.Vector3(cx - RACK_ANCHO / 2 + 0.25, a.y, zf);
        const pb = new THREE.Vector3(cx - RACK_ANCHO / 2 + 0.25, b.y, zf);
        const medio = new THREE.Vector3(cx - RACK_ANCHO / 2 - 0.2, (a.y + b.y) / 2, zf + 0.5 + Math.abs(a.y - b.y) * 0.35);
        const curva = new THREE.QuadraticBezierCurve3(pa, medio, pb);
        const linea = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curva.getPoints(24)),
          new THREE.LineBasicMaterial({ color: COLOR_ENLACE, transparent: true, opacity: 0.75 }));
        linea.userData.propia = true;
        linea.userData.materialPropio = true;
        grupo.add(linea);
        enlaces.push({ linea, hasta: String(destino), serviceId: s.id });
      }
    }
  }

  function construir() {
    limpiar();
    const servicios = datos.servicios;
    const filas = Math.ceil(servicios.length / POR_FILA) || 1;
    servicios.forEach((s, i) => {
      const fila = Math.floor(i / POR_FILA);
      const enFila = Math.min(POR_FILA, servicios.length - fila * POR_FILA);
      const col = i % POR_FILA;
      // Filas enfrentadas como un pasillo de centro de datos
      const cx = (col - (enFila - 1) / 2) * SEPARACION;
      const cz = (fila - (filas - 1) / 2) * -5.5;
      construirRack(s, cx, cz);
    });

    // Mismo servidor en varios servicios: línea punteada por el piso
    const porServidor = new Map();
    for (const e of equipos) {
      if (!porServidor.has(e.serverId)) porServidor.set(e.serverId, []);
      porServidor.get(e.serverId).push(e);
    }
    for (const lista of porServidor.values()) {
      for (let k = 1; k < lista.length; k++) {
        const pa = new THREE.Vector3(lista[k - 1].chasis.position.x, 0.03, lista[k - 1].zf + 0.45);
        const pb = new THREE.Vector3(lista[k].chasis.position.x, 0.03, lista[k].zf + 0.45);
        const linea = new THREE.Line(new THREE.BufferGeometry().setFromPoints([pa, pb]),
          new THREE.LineDashedMaterial({ color: COLOR_COMPARTIDO, dashSize: 0.3, gapSize: 0.2, transparent: true, opacity: 0.6 }));
        linea.computeLineDistances();
        linea.userData.propia = true;
        linea.userData.materialPropio = true;
        grupo.add(linea);
      }
    }
    if (!encuadrado) { encuadrar(false); encuadrado = true; }
  }

  function pintar() {
    const porServicio = new Map(datos.servicios.map((s) => [s.id, s]));
    let haySimulado = false;
    for (const r of racks) {
      const s = porServicio.get(r.serviceId);
      r.zocalo.material = matZocalo[s.estado] || matZocalo.ok;
      r.barra.material = matZocalo[s.estado] || matZocalo.ok;
      r.resplandor.material.color.setHex(COLORES[s.estado] || COLORES.ok);
      r.resplandor.material.opacity = s.seleccionado ? 0.75 : 0.45;
      r.etiqueta.classList.toggle('es-sel', Boolean(s.seleccionado));
      r.etiqueta.dataset.estado = s.estado;
    }
    const estadoComp = new Map();
    for (const s of datos.servicios) for (const c of s.componentes) estadoComp.set(`${s.id}:${c.id}`, c.estado);
    for (const e of equipos) {
      const estado = estadoComp.get(`${e.serviceId}:${e.componentId}`) || 'ok';
      e.frente.material = matFrente[estado] || matFrente.ok;
      // El equipo simulado sale un poco del rack, como al extraerlo (se anima en cuadro())
      e.salidaObjetivo = estado === 'simulado' ? 0.35 : 0;
      e.led.material = matLed[estado] || matLed.ok;
      e.led2.material = matLed[estado] || matLed.ok;
      if (estado === 'simulado') haySimulado = true;
      e.etiqueta.dataset.estado = estado;
      e.etiqueta.classList.toggle('es-sel', e.componentId === datos.componenteSel && e.serviceId === datos.servicioSel);
      // Los nombres solo con «Todos los nombres»; si no, al pasar el mouse o al elegir el equipo
      e.etiqueta.classList.toggle('es-visible', Boolean(datos.etiquetasTodas));
    }
    for (const l of enlaces) {
      const cae = estadoComp.get(`${l.serviceId}:${l.hasta}`) === 'caido';
      l.linea.material.color.setHex(cae ? COLORES.caido : COLOR_ENLACE);
      l.linea.material.opacity = cae ? 1 : 0.75;
    }
    bucle = haySimulado;
    if (!bucle) matFrente.simulado.emissiveIntensity = 0.45;
    pedirDibujo();
  }

  // ── Etiquetas HTML ──
  const v = new THREE.Vector3();
  const p = new THREE.Vector3();
  function moverEtiquetas() {
    const w = contenedor.clientWidth;
    const h = contenedor.clientHeight;
    const colocar = (el, pos, ancla) => {
      v.copy(pos).project(camara);
      const fuera = v.z > 1 || v.x < -1.2 || v.x > 1.2 || v.y < -1.2 || v.y > 1.2;
      el.style.display = fuera ? 'none' : '';
      if (!fuera) el.style.transform = `${ancla} translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
    };
    for (const r of racks) colocar(r.etiqueta, p.set(r.centro.x, r.alto + 0.35, r.centro.z), 'translate(-50%, -100%)');
    for (const e of equipos) colocar(e.etiqueta, p.set(e.chasis.position.x + RACK_ANCHO / 2 + 0.1, e.y, e.zf), 'translate(0, -50%)');
  }

  // ── Clics y cursor ──
  const rayo = new THREE.Raycaster();
  const puntero = new THREE.Vector2();
  let abajo = null;
  function tocar(ev) {
    const r = renderer.domElement.getBoundingClientRect();
    puntero.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    rayo.setFromCamera(puntero, camara);
    // Primero los equipos (el cuerpo invisible del rack los envuelve); si no, el rack
    const [eq] = rayo.intersectObjects(equipos.flatMap((e) => [e.chasis, e.frente]), false);
    if (eq) return equipos.find((e) => e.chasis === eq.object || e.frente === eq.object);
    const [rk] = rayo.intersectObjects(racks.map((x) => x.malla), false);
    return rk ? racks.find((x) => x.malla === rk.object) : null;
  }
  renderer.domElement.addEventListener('pointerdown', (ev) => { abajo = { x: ev.clientX, y: ev.clientY }; });
  renderer.domElement.addEventListener('pointerup', (ev) => {
    if (!abajo || Math.hypot(ev.clientX - abajo.x, ev.clientY - abajo.y) > 5) return;
    abajo = null;
    const obj = tocar(ev);
    if (!obj) { eventos.onVacio?.(); return; }
    if (obj.componentId) eventos.onServidor?.(obj.serviceId, obj.componentId);
    else eventos.onServicio?.(obj.serviceId);
  });
  let ultimoHover = 0;
  renderer.domElement.addEventListener('pointermove', (ev) => {
    if (ev.buttons || performance.now() - ultimoHover < 50) return;
    ultimoHover = performance.now();
    const obj = tocar(ev);
    renderer.domElement.style.cursor = obj ? 'pointer' : 'grab';
    for (const e of equipos) e.etiqueta.classList.toggle('es-hover', obj === e);
  });

  // ── Tamaño ──
  const ajustar = () => {
    const w = contenedor.clientWidth || 1;
    const h = contenedor.clientHeight || 1;
    renderer.setSize(w, h, false);
    camara.aspect = w / h;
    camara.updateProjectionMatrix();
    pedirDibujo();
  };
  const observador = new ResizeObserver(ajustar);
  observador.observe(contenedor);
  const alVolver = () => { if (!document.hidden && bucle) pedirDibujo(); };
  document.addEventListener('visibilitychange', alVolver);
  ajustar();

  /** Vista general del pasillo */
  function encuadrar(animar = true) {
    // Distancia para que el ancho y el alto del pasillo quepan en el campo de visión
    const limites = new THREE.Box3().setFromObject(grupo);
    if (limites.isEmpty()) limites.set(new THREE.Vector3(-4, 0, -2), new THREE.Vector3(4, 3, 2));
    const centro = limites.getCenter(new THREE.Vector3());
    const tam = limites.getSize(new THREE.Vector3());
    const vfov = THREE.MathUtils.degToRad(camara.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camara.aspect);
    const d = Math.max((tam.x / 2) / Math.tan(hfov / 2), (tam.y / 2) / Math.tan(vfov / 2)) * 0.98 + tam.z / 2;
    const pos = centro.clone().add(new THREE.Vector3(0.12, 0.32, 1).normalize().multiplyScalar(d));
    if (animar) volarA(pos, centro);
    else { camara.position.copy(pos); controles.target.copy(centro); controles.update(); pedirDibujo(); }
  }

  return {
    /** Datos nuevos: reconstruye solo si cambió la estructura; si no, recolorea */
    actualizar(nuevos) {
      datos = { ...nuevos, etiquetasTodas: datos.etiquetasTodas };
      const f = firma(nuevos.servicios);
      if (f !== firmaActual) { firmaActual = f; construir(); }
      pintar();
    },
    encuadrar,
    /** Acerca la cámara al rack de un servicio */
    enfocarServicio(serviceId) {
      const r = racks.find((x) => x.serviceId === serviceId);
      if (!r) return;
      const vfov = THREE.MathUtils.degToRad(camara.fov);
      const d = Math.max(6, ((r.alto + 1.2) / 2) / Math.tan(vfov / 2) * 1.25);
      volarA(new THREE.Vector3(r.centro.x + d * 0.3, r.centro.y + d * 0.2, r.centro.z + d), r.centro.clone());
    },
    alternarEtiquetas() {
      datos.etiquetasTodas = !datos.etiquetasTodas;
      pintar();
      return datos.etiquetasTodas;
    },
    destruir() {
      observador.disconnect();
      document.removeEventListener('visibilitychange', alVolver);
      controles.dispose();
      limpiar();
      [geoChasis, geoFrente, geoLed, geoResplandor, piso.geometry].forEach((g) => g.dispose());
      [matChasis, matMarco, matArista, piso.material, ...Object.values(matLed), ...Object.values(matFrente), ...Object.values(matZocalo)].forEach((m) => m.dispose());
      [texFrente, texResplandor, fondo].forEach((t) => t.dispose());
      renderer.dispose();
      renderer.domElement.remove();
      capaEtiquetas.remove();
    },
  };
}
