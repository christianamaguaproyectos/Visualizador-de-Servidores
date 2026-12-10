/**
 * Centro de datos en 3D: todos los servidores del inventario real.
 *
 *  - Adelante, una fila de racks de 42U (mismo orden y posiciones que Servidores Físicos): cada
 *    servidor físico en sus unidades, con su placa frontal (nombre e IP), oreja de estado y LED.
 *  - Detrás de la fila, las máquinas virtuales como computadoras, agrupadas por su host en
 *    mesas ordenadas (una mesa por host).
 *
 * Colores de estado iguales a la semaforización: verde operativo, rojo fuera de servicio
 * (todo lo que cae con la simulación), azul el servidor con la caída simulada.
 * Solo dibuja y avisa de los clics; los datos y estados los calcula impacto.js.
 * Bajo consumo: se dibuja solo cuando algo cambia (sin animación permanente).
 */
import * as THREE from '/vendor/three/three.module.js';
import { OrbitControls } from '/vendor/three/addons/controls/OrbitControls.js';
import { colocarEnRack, UNIDADES_RACK } from '../dominios/hosts/colocacionRack.js';

const COLOR = { ok: 0x12b76a, caido: 0xf04438, simulado: 0x2f6fe6, limitado: 0xf79009 };

// Medidas (unidades de escena ≈ metros)
const U = 0.06;
const RACK_ALTO = UNIDADES_RACK * U;
const RACK_ANCHO = 0.9;
const RACK_FONDO = 1.1;
const RACK_PASO = 1.3;
const BASE_Y = 0.12;
const VM_PASO_X = 0.62;
const VM_PASO_Z = 0.85;
const VM_COLUMNAS = 4;

/** Lienzo → textura */
function textura(lienzo) {
  const t = new THREE.CanvasTexture(lienzo);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Placa frontal de un servidor: metal oscuro con su nombre e IP */
function texturaPlaca(nombre, ip, unidades) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = Math.min(128, 26 * Math.max(1, unidades));
  const g = c.getContext('2d');
  const fondo = g.createLinearGradient(0, 0, 0, c.height);
  fondo.addColorStop(0, '#3a4352'); fondo.addColorStop(1, '#232a35');
  g.fillStyle = fondo;
  g.fillRect(0, 0, c.width, c.height);
  // Rejilla de ventilación a la derecha
  g.fillStyle = 'rgba(0,0,0,0.45)';
  for (let x = 196; x < 246; x += 5) g.fillRect(x, 4, 2, c.height - 8);
  g.fillStyle = '#f2f4f7';
  const grande = c.height >= 40;
  g.font = `bold ${grande ? 17 : 13}px system-ui, sans-serif`;
  g.textBaseline = 'middle';
  g.fillText(String(nombre).slice(0, 22), 10, grande ? c.height / 2 - 8 : c.height / 2);
  if (grande && ip) {
    g.fillStyle = '#98a2b3';
    g.font = '12px ui-monospace, monospace';
    g.fillText(String(ip).slice(0, 26), 10, c.height / 2 + 10);
  }
  return textura(c);
}

/** Rack de switches: el Rack 4 */
const esRackSwitches = (nombre) => /^rack\s*4$/i.test(String(nombre || '').trim());

/** Frente de un switch: su nombre y filas de bocas de red, cada una con su foquito */
function texturaSwitch(nombre, unidades) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = Math.min(160, 32 * Math.max(1, unidades));
  const g = c.getContext('2d');
  g.fillStyle = '#1f2633';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#e4e7ec';
  g.font = 'bold 15px system-ui, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(String(nombre).slice(0, 14), 10, c.height / 2);
  // Bocas: 24 por fila (dos filas si hay altura), en grupos de 6
  const filas = c.height >= 56 ? 2 : 1;
  const altoFila = c.height / filas;
  for (let fila = 0; fila < filas; fila++) {
    for (let i = 0; i < 24; i++) {
      const x = 140 + i * 14 + Math.floor(i / 6) * 6;
      const y = fila * altoFila + altoFila / 2 - 4;
      g.fillStyle = '#0b0f17';
      g.fillRect(x, y, 11, 9);
      // Foquito de cada boca: la mayoría verde, algunas en ámbar (actividad)
      g.fillStyle = (i * 7 + fila * 3 + String(nombre).length) % 5 === 0 ? '#fbbf24' : '#4ade80';
      g.fillRect(x + 1, y - 4, 4, 2);
    }
  }
  return textura(c);
}

/** Letrero de una mesa: nombre del host y cuántas máquinas virtuales tiene */
function texturaLetrero(nombre, vms) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  const r = 22;
  g.beginPath();
  g.moveTo(r, 2); g.arcTo(510, 2, 510, 126, r); g.arcTo(510, 126, 2, 126, r); g.arcTo(2, 126, 2, 2, r); g.arcTo(2, 2, 510, 2, r);
  const fondo = g.createLinearGradient(0, 0, 0, 128);
  fondo.addColorStop(0, '#1e40af'); fondo.addColorStop(1, '#172554');
  g.fillStyle = fondo; g.fill();
  g.lineWidth = 3; g.strokeStyle = 'rgba(147,197,253,.7)'; g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.font = 'bold 44px system-ui, sans-serif';
  g.fillText(String(nombre).slice(0, 20), 256, 52);
  g.fillStyle = '#bfdbfe';
  g.font = '24px system-ui, sans-serif';
  g.fillText(`${vms} máquina${vms === 1 ? '' : 's'} virtual${vms === 1 ? '' : 'es'}`, 256, 98);
  return textura(c);
}

/** Pantalla de una computadora (VM): su nombre sobre fondo de escritorio */
function texturaPantalla(nombre) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 80;
  const g = c.getContext('2d');
  const fondo = g.createLinearGradient(0, 0, 128, 80);
  fondo.addColorStop(0, '#1e3a8a'); fondo.addColorStop(1, '#0f172a');
  g.fillStyle = fondo;
  g.fillRect(0, 0, 128, 80);
  g.fillStyle = '#e0f2fe';
  g.font = 'bold 13px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const t = String(nombre);
  g.fillText(t.length > 15 ? `${t.slice(0, 14)}…` : t, 64, 34);
  g.fillStyle = '#7dd3fc';
  g.font = '10px system-ui, sans-serif';
  g.fillText('Máquina virtual', 64, 56);
  return textura(c);
}

/** Firma de la estructura: si no cambia, solo se recolorea */
const firma = (d) => JSON.stringify([
  d.racks.map((r) => [r.name, r.servers.map((s) => [s.id, s.rackPosition, s.rackUnits, s.nombre, s.ip])]),
  d.hosts.map((h) => [h.name, h.fisicoId, h.vms.map((v) => [v.id, v.nombre])]),
]);

/**
 * @param {HTMLElement} contenedor
 * @param {{ onServidor: (id: string) => void, onVacio: () => void }} eventos
 */
export function crearCentroDatos3D(contenedor, eventos) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = 'imp3d-lienzo';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  contenedor.append(renderer.domElement);
  const capa = document.createElement('div');
  capa.className = 'imp3d-etiquetas';
  contenedor.append(capa);

  const escena = new THREE.Scene();
  // Oficina clara: fondo y niebla suaves
  escena.background = new THREE.Color(0xdfe4ea);
  escena.fog = new THREE.Fog(0xdfe4ea, 45, 130);
  const camara = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
  escena.add(new THREE.HemisphereLight(0xffffff, 0x9aa3ad, 1.25));
  const sol = new THREE.DirectionalLight(0xffffff, 1.3);
  sol.position.set(6, 14, 10);
  escena.add(sol);
  const contraluz = new THREE.DirectionalLight(0x6ea8ff, 0.55);
  contraluz.position.set(-8, 6, -12);
  escena.add(contraluz);
  // ── Sala de oficina: piso blanco de baldosas y paredes claras ──
  // Tamaño estándar mínimo; crece sola cuando hay más racks o computadoras.
  const SALA_MIN_ANCHO = 22;
  const SALA_MIN_FONDO = 16;
  const SALA_MARGEN = 3;
  const SALA_ALTO = 3;
  const BALDOSA = 0.6; // m
  const texBaldosa = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#f7f8fa'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#d5dae1'; g.lineWidth = 2; g.strokeRect(1, 1, 126, 126);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  })();
  const matPiso = new THREE.MeshStandardMaterial({ map: texBaldosa, roughness: 0.75 });
  // Las paredes solo se ven por dentro: al girar la cámara por fuera no tapan la vista
  const matPared = new THREE.MeshStandardMaterial({ color: 0xeef1f5, roughness: 0.95, emissive: 0x9aa3ae, emissiveIntensity: 0.55 });
  const matZocalo = new THREE.MeshStandardMaterial({ color: 0xb8c0ca, roughness: 0.8 });
  let sala = new THREE.Group();
  escena.add(sala);
  const salaPropios = [];
  function construirSala() {
    escena.remove(sala);
    salaPropios.splice(0).forEach((x) => x.dispose());
    sala = new THREE.Group();
    escena.add(sala);
    const lim = new THREE.Box3().setFromObject(grupo);
    if (lim.isEmpty()) lim.set(new THREE.Vector3(-4, 0, -4), new THREE.Vector3(4, 3, 2));
    const ancho = Math.max(SALA_MIN_ANCHO, lim.max.x - lim.min.x + SALA_MARGEN * 2);
    const fondo = Math.max(SALA_MIN_FONDO, lim.max.z - lim.min.z + SALA_MARGEN * 2);
    const cx = (lim.min.x + lim.max.x) / 2;
    // El frente queda delante de la fila de racks; la sala crece hacia atrás
    const zFrente = lim.max.z + SALA_MARGEN;
    const cz = zFrente - fondo / 2;
    const geoPiso = new THREE.PlaneGeometry(ancho, fondo);
    salaPropios.push(geoPiso);
    const piso = new THREE.Mesh(geoPiso, matPiso);
    piso.rotation.x = -Math.PI / 2;
    piso.position.set(cx, 0, cz);
    texBaldosa.repeat.set(ancho / BALDOSA, fondo / BALDOSA);
    sala.add(piso);
    const pared = (w, x, z, giro) => {
      const geo = new THREE.PlaneGeometry(w, SALA_ALTO);
      const geoZ = new THREE.PlaneGeometry(w, 0.12);
      salaPropios.push(geo, geoZ);
      const m = new THREE.Mesh(geo, matPared);
      m.position.set(x, SALA_ALTO / 2, z);
      m.rotation.y = giro;
      const zocalo = new THREE.Mesh(geoZ, matZocalo);
      zocalo.position.set(x, 0.06, z);
      zocalo.rotation.y = giro;
      // Un poco hacia dentro para que no parpadee con la pared
      zocalo.position.add(new THREE.Vector3(Math.sin(giro), 0, Math.cos(giro)).multiplyScalar(0.005));
      sala.add(m, zocalo);
    };
    pared(ancho, cx, zFrente - fondo, 0); // fondo
    pared(fondo, cx - ancho / 2, cz, Math.PI / 2); // izquierda
    pared(fondo, cx + ancho / 2, cz, -Math.PI / 2); // derecha
  }

  const controles = new OrbitControls(camara, renderer.domElement);
  controles.maxPolarAngle = Math.PI * 0.49;
  controles.minDistance = 0.8;
  controles.maxDistance = 90;
  controles.addEventListener('change', () => pedirDibujo());

  // Materiales y geometrías compartidos
  const matMarco = new THREE.MeshStandardMaterial({ color: 0x151c2a, roughness: 0.45, metalness: 0.7 });
  const matLateral = new THREE.MeshStandardMaterial({ color: 0x1d2635, roughness: 0.6, metalness: 0.4 });
  const matChasis = new THREE.MeshStandardMaterial({ color: 0x2a3446, roughness: 0.5, metalness: 0.55 });
  const matMesa = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.2 });
  const matMonitor = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.4, metalness: 0.5 });
  // Equipo caído (rojo) o con caída simulada (azul): el cuerpo entero se enciende de ese color
  const matCuerpo = Object.fromEntries(['caido', 'simulado'].map((k) => [k, new THREE.MeshStandardMaterial({
    color: COLOR[k], emissive: COLOR[k], emissiveIntensity: 0.55, roughness: 0.45, metalness: 0.2,
  })]));
  const matTapa = new THREE.MeshStandardMaterial({ color: 0x101722, roughness: 0.8 });
  // Energía: cables, regletas, PDU y tomas de piso
  const matCable = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6 });
  const matCableAzul = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.6 });
  const matCableAmarillo = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.6 });
  const matRegleta = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.5 });
  const matEnchufe = new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.5 });
  const matInterruptor = new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xf97316, emissiveIntensity: 0.6 });
  const matToma = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
  const matEstado = Object.fromEntries(Object.entries(COLOR).map(([k, c]) => [k, new THREE.MeshBasicMaterial({ color: c })]));
  const matLed = Object.fromEntries(Object.entries(COLOR).map(([k, c]) => [k, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).lerp(new THREE.Color(0xffffff), 0.3) })]));
  const matSel = new THREE.LineBasicMaterial({ color: 0xfde047 });
  const geoLed = new THREE.SphereGeometry(0.012, 8, 6);
  // Foquitos traseros de los servidores físicos: una geometría y materiales compartidos (sin luces reales)
  const geoFoco = new THREE.BoxGeometry(0.016, 0.01, 0.004);
  const matFocoRed = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
  const matFocoActividad = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

  let grupo = new THREE.Group();
  escena.add(grupo);
  let firmaActual = '';
  let objetos = new Map(); // id → { tipo, cuerpos[], oreja, led, placa|pantalla, salida, salidaObjetivo, foco, etiqueta, estado }
  let etiquetasFijas = []; // { el, pos, volumen }
  // Volúmenes (cajas) de cada rack y cada mesa: tapan los nombres que quedan detrás
  let volumenes = [];
  let volRacks = []; // solo racks
  let volMesas = []; // solo mesas de computadoras
  let datos = { racks: [], hosts: [], estados: new Map(), seleccion: null };
  let etiquetasTodas = false;
  let encuadrado = false;
  const seleccion = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), matSel);
  seleccion.visible = false;
  escena.add(seleccion);
  // Mover una computadora: las mesas de destino se marcan en verde suave; la que está bajo el ratón, más fuerte
  let mesas = []; // { nombre, caja }
  let modoMover = null; // { origen, alElegir }
  const geoResalte = new THREE.BoxGeometry(1, 1, 1);
  const geoResalteBorde = new THREE.EdgesGeometry(geoResalte);
  const matResalte = new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.1, depthWrite: false });
  const matResalteFuerte = new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.28, depthWrite: false });
  const matResalteBorde = new THREE.LineBasicMaterial({ color: 0x16a34a });
  const grupoMover = new THREE.Group();
  escena.add(grupoMover);
  let mesaHover = null;
  // Servicio marcado: sus servidores con una caja de color y un cable que los une por arriba
  // (sube por el costado del rack o detrás del monitor y corre por una bandeja aérea sobre el pasillo)
  let marcaServicio = null; // { ids, color }
  const grupoServicio = new THREE.Group();
  escena.add(grupoServicio);
  const matsServicio = [];
  const geoMarca = new THREE.BoxGeometry(1, 1, 1);
  const geoMarcaBorde = new THREE.EdgesGeometry(geoMarca);
  const geoTramo = new THREE.CylinderGeometry(1, 1, 1, 8);
  const geoUnion = new THREE.SphereGeometry(1, 10, 8);
  const EJE_Y = new THREE.Vector3(0, 1, 0);

  // ── Dibujo bajo demanda ──
  let pendiente = false;
  let animacion = null;
  let respirar = false;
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
    let moviendo = false;
    for (const o of objetos.values()) {
      if (o.tipo !== 'fisico') continue;
      const dif = o.salidaObjetivo - o.salida;
      if (Math.abs(dif) < 0.001) continue;
      o.salida = Math.abs(dif) < 0.002 ? o.salidaObjetivo : o.salida + dif * 0.2;
      for (const m of o.moviles) m.position.z = m.userData.z0 + o.salida;
      moviendo = true;
    }
    if (respirar) {
      const f = 0.5 + 0.5 * Math.sin(t / 260);
      matEstado.simulado.color.setHex(f > 0.5 ? 0x84adff : COLOR.simulado);
    }
    renderer.render(escena, camara);
    moverEtiquetas();
    if (animacion || moviendo || (respirar && !document.hidden)) pedirDibujo();
  }
  function volarA(pos, obj, ms = 700) {
    animacion = { desde: { pos: camara.position.clone(), obj: controles.target.clone() }, hasta: { pos, obj }, t0: performance.now(), ms };
    pedirDibujo();
  }

  // ── Construcción ──
  const propios = []; // geometrías, materiales y texturas propios (se liberan al reconstruir)
  function limpiar() {
    escena.remove(grupo);
    grupo = new THREE.Group();
    escena.add(grupo);
    propios.splice(0).forEach((x) => x.dispose());
    capa.replaceChildren();
    objetos = new Map();
    etiquetasFijas = [];
    volumenes = [];
    volRacks = [];
    volMesas = [];
    mesas = [];
  }
  const caja = (w, h, d, mat, x, y, z, padre = grupo) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    propios.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    padre.add(m);
    return m;
  };
  /** Cable de energía que pasa por los puntos dados */
  const cable = (puntos, grosor = 0.008) => {
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(puntos.map((p) => new THREE.Vector3(...p))), 10, grosor, 5);
    propios.push(geo);
    const m = new THREE.Mesh(geo, matCable);
    grupo.add(m);
    return m;
  };
  /** Toma de piso donde se enchufa una regleta o un PDU */
  const tomaPiso = (x, z) => {
    caja(0.16, 0.04, 0.12, matToma, x, 0.02, z);
    caja(0.05, 0.035, 0.04, matEnchufe, x, 0.045, z); // enchufe conectado
  };
  function etiqueta(texto, clase) {
    const e = document.createElement('div');
    e.className = `imp3d-etq ${clase}`;
    e.textContent = texto;
    capa.append(e);
    return e;
  }
  function construirRack(rack, cx) {
    const zf = RACK_FONDO / 2;
    const techo = BASE_Y + RACK_ALTO;
    // Marco: base, techo, cuatro postes y laterales; frente abierto
    caja(RACK_ANCHO + 0.06, BASE_Y, RACK_FONDO + 0.06, matMarco, cx, BASE_Y / 2, 0);
    caja(RACK_ANCHO + 0.06, 0.05, RACK_FONDO + 0.06, matMarco, cx, techo + 0.025, 0);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) caja(0.04, RACK_ALTO, 0.04, matMarco, cx + sx * (RACK_ANCHO / 2 - 0.02), BASE_Y + RACK_ALTO / 2, sz * (RACK_FONDO / 2 - 0.02));
      caja(0.015, RACK_ALTO, RACK_FONDO - 0.08, matLateral, cx + sx * (RACK_ANCHO / 2), BASE_Y + RACK_ALTO / 2, 0);
    }
    // Tapas ciegas en las unidades libres (un solo panel de fondo detrás de los equipos)
    caja(RACK_ANCHO - 0.1, RACK_ALTO, 0.01, matTapa, cx, BASE_Y + RACK_ALTO / 2, zf - 0.06);
    const volRack = new THREE.Box3(
      new THREE.Vector3(cx - RACK_ANCHO / 2 - 0.03, 0, -RACK_FONDO / 2 - 0.03),
      new THREE.Vector3(cx + RACK_ANCHO / 2 + 0.03, techo + 0.05, RACK_FONDO / 2 + 0.03),
    );
    volumenes.push(volRack);
    volRacks.push(volRack);
    etiquetasFijas.push({ el: etiqueta(rack.name, 'imp3d-etq--servicio'), pos: new THREE.Vector3(cx, techo + 0.3, 0), volumen: volRack });

    const switches = esRackSwitches(rack.name);
    let { bloques } = colocarEnRack(rack.servers || []);
    if (switches) {
      let siguiente = 0; // desde arriba, sin huecos
      bloques = [...bloques].sort((a, b) => a.inicio - b.inicio).map((b) => {
        const n = { ...b, inicio: siguiente };
        siguiente += b.alto;
        return n;
      });
      // Mazo de cables que baja por el costado trasero
      const zMazo = -(RACK_FONDO - 0.2) / 2 - 0.07;
      cable([[cx - RACK_ANCHO / 2 + 0.07, techo - 0.05, zMazo], [cx - RACK_ANCHO / 2 + 0.07, BASE_Y + 0.1, zMazo], [cx - RACK_ANCHO / 2 + 0.07, 0.03, zMazo - 0.3]], 0.022);
    }
    const vistos = new Set();
    // PDU vertical en la parte trasera, enchufado a una toma de piso detrás del rack
    const pduX = cx + RACK_ANCHO / 2 - 0.07;
    const pduZ = -RACK_FONDO / 2 + 0.06;
    caja(0.05, RACK_ALTO - 0.1, 0.05, matRegleta, pduX, BASE_Y + RACK_ALTO / 2, pduZ);
    caja(0.03, 0.03, 0.01, matInterruptor, pduX, BASE_Y + 0.12, pduZ + 0.03);
    const tomaZ = -RACK_FONDO / 2 - 0.45;
    cable([[pduX, BASE_Y + 0.08, pduZ - 0.01], [pduX, BASE_Y + 0.02, pduZ - 0.08], [pduX, 0.03, -RACK_FONDO / 2 - 0.15], [pduX, 0.03, tomaZ + 0.02]], 0.012);
    tomaPiso(pduX, tomaZ);
    for (const b of bloques) {
      const s = b.servidor;
      const id = String(s.id);
      if (vistos.has(id)) continue;
      vistos.add(id);
      const alto = b.alto * U;
      const yTop = techo - b.inicio * U;
      const y = yTop - alto / 2;
      const zFrente = zf - 0.05;
      const chasis = caja(RACK_ANCHO - 0.12, alto - 0.004, RACK_FONDO - 0.2, matChasis, cx, y, 0);
      const nombreEq = s.nombre || s.serverLabel || s.hostname || `#${id}`;
      const tex = switches ? texturaSwitch(nombreEq, b.alto) : texturaPlaca(nombreEq, String(s.ip || '').split(/[\s,;]+/)[0], b.alto);
      const matPlaca = new THREE.MeshBasicMaterial({ map: tex });
      propios.push(tex, matPlaca);
      const geoPlaca = new THREE.PlaneGeometry(RACK_ANCHO - 0.16, alto - 0.008);
      propios.push(geoPlaca);
      const placa = new THREE.Mesh(geoPlaca, matPlaca);
      placa.position.set(cx + 0.01, y, zFrente + 0.001);
      grupo.add(placa);
      const oreja = caja(0.025, alto - 0.006, 0.02, matEstado.ok, cx - RACK_ANCHO / 2 + 0.065, y, zFrente);
      const led = new THREE.Mesh(geoLed, matLed.ok);
      led.position.set(cx + RACK_ANCHO / 2 - 0.09, y + Math.min(alto / 2 - 0.015, 0.02), zFrente + 0.01);
      grupo.add(led);
      // Cable de energía: de la parte trasera del servidor al PDU
      cable([[cx + 0.25, y, -(RACK_FONDO - 0.2) / 2], [cx + 0.3, y - 0.01, pduZ - 0.005], [pduX - 0.03, y, pduZ]], 0.006);
      caja(0.02, 0.018, 0.02, matEnchufe, pduX - 0.03, y, pduZ);
      // Foquitos traseros: dos de red (enlace y actividad) y uno de estado, como el del frente
      const zAtras = -(RACK_FONDO - 0.2) / 2 - 0.003;
      const foco = (mat, x) => { const m = new THREE.Mesh(geoFoco, mat); m.position.set(x, y, zAtras); grupo.add(m); return m; };
      const focoRed = foco(matFocoRed, cx - 0.3);
      const focoActividad = foco(matFocoActividad, cx - 0.275);
      const ledTrasero = foco(matLed.ok, cx - 0.2);
      if (switches) {
        const zSw = -(RACK_FONDO - 0.2) / 2;
        const ladoX = cx - RACK_ANCHO / 2 + 0.07;
        for (let k = 0; k < 4; k++) {
          const xs = cx - 0.12 + k * 0.08;
          const m = cable([[xs, y, zSw], [xs, y - 0.02, zSw - 0.06], [ladoX + 0.04, y - 0.05 - k * 0.01, zSw - 0.08], [ladoX, y - 0.12, zSw - 0.07]], 0.005);
          m.material = k % 2 ? matCableAmarillo : matCableAzul;
        }
      }
      const moviles = [chasis, placa, oreja, led, focoRed, focoActividad, ledTrasero];
      for (const m of moviles) m.userData.z0 = m.position.z;
      objetos.set(id, {
        tipo: 'fisico', id, cuerpos: [chasis, placa], moviles, oreja, led, ledTrasero, placa, salida: 0, salidaObjetivo: 0,
        foco: new THREE.Vector3(cx, y, zf),
        etiqueta: etiqueta(s.nombre || `#${id}`, 'imp3d-etq--servidor'), posEtiqueta: new THREE.Vector3(cx + RACK_ANCHO / 2 + 0.05, y, zf),
        volumen: volRack,
        estado: 'ok',
      });
    }
  }

  /** Mesa de computadoras (VMs) de un host */
  function construirHost(host, x0, z0) {
    const filas = Math.max(1, Math.ceil(host.vms.length / VM_COLUMNAS));
    const ancho = VM_COLUMNAS * VM_PASO_X;
    const fondo = filas * VM_PASO_Z;
    const cx = x0 + ancho / 2;
    // Mesa con el nombre del host al frente
    caja(ancho, 0.03, fondo, matMesa, cx, 0.45, z0 - fondo / 2);
    for (const sx of [-1, 1]) for (const sz of [0, 1]) caja(0.03, 0.45, 0.03, matMesa, cx + sx * (ancho / 2 - 0.03), 0.225, z0 - 0.03 - sz * (fondo - 0.06));
    const volMesa = new THREE.Box3(new THREE.Vector3(cx - ancho / 2, 0, z0 - fondo), new THREE.Vector3(cx + ancho / 2, 0.93, z0));
    volumenes.push(volMesa);
    volMesas.push(volMesa);
    // Para elegirla al mover: incluye el letrero de arriba
    mesas.push({ nombre: host.name, caja: new THREE.Box3(volMesa.min.clone(), new THREE.Vector3(volMesa.max.x, 1.6, volMesa.max.z)) });
    // Letrero sobre la mesa: dos postes y un cartel con el nombre (por delante y por detrás)
    const yLetrero = 1.38;
    for (const sx of [-1, 1]) caja(0.025, yLetrero - 0.465, 0.025, matMesa, cx + sx * 0.55, (yLetrero + 0.465) / 2, z0 - 0.05);
    const texL = texturaLetrero(host.name, host.vms.length);
    const matL = new THREE.MeshBasicMaterial({ map: texL });
    const geoL = new THREE.PlaneGeometry(1.4, 0.35);
    propios.push(texL, matL, geoL);
    for (const giro of [0, Math.PI]) {
      const cartel = new THREE.Mesh(geoL, matL);
      cartel.position.set(cx, yLetrero, z0 - 0.05 + (giro ? -0.004 : 0.004));
      cartel.rotation.y = giro;
      grupo.add(cartel);
    }
    // Regleta en el piso, al centro bajo la mesa, enchufada a una toma junto a una pata
    const largoRegleta = Math.min(ancho - 0.4, 0.5 + host.vms.length * 0.05);
    const regZ = z0 - fondo / 2;
    const regX0 = cx - largoRegleta / 2;
    if (host.vms.length) {
      caja(largoRegleta, 0.035, 0.07, matRegleta, cx, 0.0175, regZ);
      caja(0.03, 0.02, 0.03, matInterruptor, regX0 + 0.03, 0.04, regZ);
      const tomaX = cx + ancho / 2 - 0.15;
      const tomaZ = z0 - fondo + 0.1;
      cable([[cx + largoRegleta / 2, 0.018, regZ], [cx + largoRegleta / 2 + 0.12, 0.012, regZ - 0.05], [tomaX, 0.012, tomaZ + 0.12], [tomaX, 0.03, tomaZ]], 0.01);
      tomaPiso(tomaX, tomaZ);
    }
    const pasoEnchufe = (largoRegleta - 0.1) / Math.max(1, host.vms.length);
    host.vms.forEach((vm, i) => {
      const id = String(vm.id);
      const col = i % VM_COLUMNAS;
      const fila = Math.floor(i / VM_COLUMNAS);
      const x = x0 + VM_PASO_X / 2 + col * VM_PASO_X;
      const z = z0 - VM_PASO_Z / 2 - fila * VM_PASO_Z + 0.15;
      const yMesa = 0.465;
      // Monitor (mira hacia los racks), pie y base
      const monitor = caja(0.44, 0.28, 0.03, matMonitor, x, yMesa + 0.3, z);
      const tex = texturaPantalla(vm.nombre || `#${id}`);
      const matPantalla = new THREE.MeshBasicMaterial({ map: tex });
      const geoP = new THREE.PlaneGeometry(0.4, 0.24);
      propios.push(tex, matPantalla, geoP);
      const pantalla = new THREE.Mesh(geoP, matPantalla);
      pantalla.position.set(x, yMesa + 0.3, z + 0.016);
      grupo.add(pantalla);
      caja(0.04, 0.14, 0.03, matMonitor, x, yMesa + 0.08, z - 0.01);
      caja(0.18, 0.012, 0.12, matMonitor, x, yMesa + 0.006, z - 0.01);
      // Cable del monitor: baja por detrás de la mesa hasta su enchufe en la regleta
      const enchX = regX0 + 0.08 + i * pasoEnchufe;
      cable([[x, yMesa + 0.02, z - 0.08], [x, yMesa - 0.05, z - 0.1], [x + (enchX - x) * 0.5, 0.2, (z - 0.1 + regZ) / 2], [enchX, 0.06, regZ], [enchX, 0.04, regZ]], 0.006);
      caja(0.025, 0.025, 0.03, matEnchufe, enchX, 0.045, regZ);
      const led = new THREE.Mesh(geoLed, matLed.ok);
      led.position.set(x + 0.19, yMesa + 0.18, z + 0.017);
      grupo.add(led);
      objetos.set(id, {
        tipo: 'vm', id, cuerpos: [monitor, pantalla], led, pantalla,
        foco: new THREE.Vector3(x, yMesa + 0.3, z),
        etiqueta: etiqueta(vm.nombre || `#${id}`, 'imp3d-etq--servidor'), posEtiqueta: new THREE.Vector3(x + 0.24, yMesa + 0.3, z),
        volumen: volMesa,
        estado: 'ok',
      });
    });
    return { fondo };
  }

  /**
   * Junta en un solo objeto por material todas las piezas que no cambian ni se tocan (marcos, mesas,
   * patas, cables, regletas, tomas): el navegador dibuja decenas de objetos en vez de miles.
   */
  function fusionarFijos() {
    const vivos = new Set();
    for (const o of objetos.values()) {
      for (const m of [...o.cuerpos, ...(o.moviles || []), o.led, o.oreja, o.placa, o.pantalla, o.ledTrasero]) if (m) vivos.add(m);
    }
    const porMaterial = new Map();
    for (const m of grupo.children) {
      if (!m.isMesh || vivos.has(m) || m.material.map || !m.geometry.index) continue;
      if (!porMaterial.has(m.material)) porMaterial.set(m.material, []);
      porMaterial.get(m.material).push(m);
    }
    const p = new THREE.Vector3();
    const nrm = new THREE.Matrix3();
    for (const [mat, mallas] of porMaterial) {
      if (mallas.length < 2) continue;
      let nv = 0; let ni = 0;
      for (const m of mallas) { nv += m.geometry.attributes.position.count; ni += m.geometry.index.count; }
      const pos = new Float32Array(nv * 3); const nor = new Float32Array(nv * 3); const idx = new Uint32Array(ni);
      let ov = 0; let oi = 0;
      for (const m of mallas) {
        m.updateMatrix();
        nrm.getNormalMatrix(m.matrix);
        const g = m.geometry;
        const P = g.attributes.position; const N = g.attributes.normal;
        for (let i = 0; i < P.count; i++) {
          p.fromBufferAttribute(P, i).applyMatrix4(m.matrix);
          pos.set([p.x, p.y, p.z], (ov + i) * 3);
          p.fromBufferAttribute(N, i).applyMatrix3(nrm).normalize();
          nor.set([p.x, p.y, p.z], (ov + i) * 3);
        }
        const I = g.index.array;
        for (let i = 0; i < I.length; i++) idx[oi + i] = I[i] + ov;
        ov += P.count; oi += I.length;
        grupo.remove(m);
        g.dispose();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      propios.push(geo);
      grupo.add(new THREE.Mesh(geo, mat));
    }
  }

  function construir() {
    limpiar();
    const n = datos.racks.length;
    datos.racks.forEach((r, i) => construirRack(r, (i - (n - 1) / 2) * RACK_PASO));
    // Hosts de VMs detrás de la fila, en el orden de los racks de su servidor físico
    const xDe = (h) => objetos.get(String(h.fisicoId))?.foco.x ?? Infinity;
    const hosts = [...datos.hosts].sort((a, b) => xDe(a) - xDe(b) || String(a.name).localeCompare(String(b.name), 'es', { numeric: true }));
    const POR_FILA = Math.max(3, Math.min(6, Math.ceil(Math.sqrt(hosts.length * 1.6))));
    const anchoGrupo = VM_COLUMNAS * VM_PASO_X + 0.7;
    let zFila = -RACK_FONDO / 2 - 2.2;
    for (let i = 0; i < hosts.length; i += POR_FILA) {
      const fila = hosts.slice(i, i + POR_FILA);
      const x0 = -((fila.length * anchoGrupo) - 0.7) / 2;
      let fondoMax = 0;
      fila.forEach((h, k) => {
        fondoMax = Math.max(fondoMax, construirHost(h, x0 + k * anchoGrupo, zFila).fondo);
      });
      zFila -= fondoMax + 1.4;
    }
    fusionarFijos();
    construirSala();
    if (modoMover) pintarMover();
    if (marcaServicio) pintarServicio();
    if (!encuadrado) { encuadrar(false); encuadrado = true; }
  }

  function pintar() {
    let haySimulado = false;
    for (const o of objetos.values()) {
      const estado = datos.estados.get(o.id) || 'ok';
      o.estado = estado;
      o.led.material = matLed[estado] || matLed.ok;
      if (o.tipo === 'fisico') {
        o.oreja.material = matEstado[estado] || matEstado.ok;
        o.ledTrasero.material = matLed[estado] || matLed.ok;
        o.placa.material.color.setHex(estado === 'caido' ? 0xff6b6b : estado === 'simulado' ? 0x8fb0ff : 0xffffff);
        o.cuerpos[0].material = matCuerpo[estado] || matChasis;
        o.salidaObjetivo = estado === 'simulado' ? 0.3 : 0;
      } else {
        o.pantalla.material.color.setHex(estado === 'caido' ? 0xff4d4d : estado === 'simulado' ? 0x7aa2ff : 0xffffff);
        o.cuerpos[0].material = matCuerpo[estado] || matMonitor;
      }
      if (estado === 'simulado') haySimulado = true;
      o.etiqueta.dataset.estado = estado;
      o.etiqueta.classList.toggle('es-visible', etiquetasTodas);
      o.etiqueta.classList.toggle('es-sel', o.id === datos.seleccion);
    }
    const sel = datos.seleccion ? objetos.get(datos.seleccion) : null;
    seleccion.visible = Boolean(sel);
    if (sel) {
      const b = new THREE.Box3().setFromObject(sel.cuerpos[0]);
      const tam = b.getSize(new THREE.Vector3()).addScalar(0.04);
      seleccion.scale.copy(tam);
      b.getCenter(seleccion.position);
    }
    respirar = haySimulado;
    if (!respirar) matEstado.simulado.color.setHex(COLOR.simulado);
    pedirDibujo();
  }

  // ── Etiquetas ──
  const v = new THREE.Vector3();
  const rayoEtq = new THREE.Ray();
  const golpe = new THREE.Vector3();
  /** ¿Hay un rack o una mesa (distinto del propio) entre la cámara y el nombre? */
  function tapada(pos, propio) {
    const dist = camara.position.distanceTo(pos);
    rayoEtq.origin.copy(camara.position);
    rayoEtq.direction.copy(pos).sub(camara.position).normalize();
    for (const caja of volumenes) {
      if (caja === propio || caja.containsPoint(camara.position)) continue;
      if (rayoEtq.intersectBox(caja, golpe) && camara.position.distanceTo(golpe) < dist - 0.05) return true;
    }
    return false;
  }
  /** La cámara está del lado de las computadoras (más cerca de una mesa que de un rack) */
  function miraMesas() {
    if (!volMesas.length) return false;
    const cerca = (cajas) => Math.min(...cajas.map((c) => c.distanceToPoint(camara.position)));
    return !volRacks.length || cerca(volMesas) < cerca(volRacks);
  }
  function moverEtiquetas() {
    const w = contenedor.clientWidth;
    const h = contenedor.clientHeight;
    // Viendo los racks (o la vista general) no se muestran los nombres de las VMs
    const verVirtuales = miraMesas();
    const colocar = (el, pos, ancla, propio, virtual = false) => {
      const oculto = (el.classList.contains('imp3d-etq--servidor') && !el.classList.contains('es-visible') && !el.classList.contains('es-hover'))
        || (virtual && !verVirtuales);
      if (oculto && !el.classList.contains('es-sel')) {
        el.style.display = 'none';
        return;
      }
      v.copy(pos).project(camara);
      const fuera = v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1
        || (!el.classList.contains('es-sel') && tapada(pos, propio));
      el.style.display = fuera ? 'none' : '';
      if (!fuera) el.style.transform = `${ancla} translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
    };
    for (const f of etiquetasFijas) colocar(f.el, f.pos, 'translate(-50%, -100%)', f.volumen);
    for (const o of objetos.values()) colocar(o.etiqueta, o.posEtiqueta, 'translate(0, -50%)', o.volumen, o.tipo === 'vm');
  }

  // ── Clics ──
  const rayo = new THREE.Raycaster();
  const puntero = new THREE.Vector2();
  let abajo = null;
  const porMalla = () => {
    const m = new Map();
    for (const o of objetos.values()) for (const c of o.cuerpos) m.set(c, o);
    return m;
  };
  let indice = null;
  function tocar(ev) {
    const r = renderer.domElement.getBoundingClientRect();
    puntero.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    rayo.setFromCamera(puntero, camara);
    if (!indice) indice = porMalla();
    const [hit] = rayo.intersectObjects([...indice.keys()], false);
    return hit ? indice.get(hit.object) : null;
  }
  function pintarServicio() {
    matsServicio.splice(0).forEach((m) => m.dispose());
    grupoServicio.clear();
    if (!marcaServicio) { pedirDibujo(); return; }
    const color = new THREE.Color(marcaServicio.color);
    const matCableS = new THREE.MeshBasicMaterial({ color });
    const matRelleno = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false });
    const matBorde = new THREE.LineBasicMaterial({ color });
    matsServicio.push(matCableS, matRelleno, matBorde);
    const H = BASE_Y + RACK_ALTO + 0.3; // altura de la bandeja (por encima de los racks)
    const zBandeja = -RACK_FONDO / 2 - 1.1; // sobre el pasillo entre racks y mesas
    const R = 0.016;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const tramo = (a, b) => {
      const largo = a.distanceTo(b);
      if (largo < 0.001) return;
      const m = new THREE.Mesh(geoTramo, matCableS);
      m.scale.set(R, largo, R);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(EJE_Y, b.clone().sub(a).normalize());
      grupoServicio.add(m);
    };
    const union = (p) => {
      const m = new THREE.Mesh(geoUnion, matCableS);
      m.scale.setScalar(R * 1.5);
      m.position.copy(p);
      grupoServicio.add(m);
    };
    const xsBandeja = [];
    for (const id of marcaServicio.ids) {
      const o = objetos.get(String(id));
      if (!o) continue;
      const caja = new THREE.Box3().setFromObject(o.cuerpos[0]);
      const c = caja.getCenter(new THREE.Vector3());
      const tam = caja.getSize(new THREE.Vector3()).addScalar(0.05);
      for (const x of [new THREE.Mesh(geoMarca, matRelleno), new THREE.LineSegments(geoMarcaBorde, matBorde)]) {
        x.scale.copy(tam); x.position.copy(c); grupoServicio.add(x);
      }
      // Recorrido: siempre hacia arriba y en ángulos rectos
      const zf = RACK_FONDO / 2 + 0.05;
      const xLado = o.foco.x + RACK_ANCHO / 2 + 0.06;
      const puntos = o.tipo === 'fisico'
        ? [V(o.foco.x + 0.3, c.y, zf), V(xLado, c.y, zf), V(xLado, H, zf), V(xLado, H, zBandeja)]
        : [V(c.x, caja.max.y + 0.01, c.z - 0.03), V(c.x, H, c.z - 0.03), V(c.x, H, zBandeja)];
      for (let i = 1; i < puntos.length; i++) { tramo(puntos[i - 1], puntos[i]); union(puntos[i]); }
      xsBandeja.push(puntos.at(-1).x);
    }
    if (xsBandeja.length > 1) tramo(V(Math.min(...xsBandeja), H, zBandeja), V(Math.max(...xsBandeja), H, zBandeja));
    pedirDibujo();
  }
  /** Mesas a las que se puede mover (todas menos la de origen y «VMs sin host») */
  const destinos = () => mesas.filter((m) => m.nombre !== modoMover?.origen && m.nombre !== 'VMs sin host');
  /** Mesa de destino bajo el puntero (la más cercana a la cámara) */
  function mesaEn(ev) {
    const r = renderer.domElement.getBoundingClientRect();
    puntero.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    rayo.setFromCamera(puntero, camara);
    let mejor = null;
    let dMejor = Infinity;
    for (const m of destinos()) {
      if (!rayo.ray.intersectBox(m.caja, golpe)) continue;
      const d = golpe.distanceTo(camara.position);
      if (d < dMejor) { dMejor = d; mejor = m; }
    }
    return mejor;
  }
  function pintarMover() {
    grupoMover.clear();
    mesaHover = null;
    if (!modoMover) { pedirDibujo(); return; }
    for (const m of destinos()) {
      const tam = m.caja.getSize(new THREE.Vector3()).addScalar(0.06);
      const centro = m.caja.getCenter(new THREE.Vector3());
      const relleno = new THREE.Mesh(geoResalte, matResalte);
      const borde = new THREE.LineSegments(geoResalteBorde, matResalteBorde);
      for (const x of [relleno, borde]) { x.scale.copy(tam); x.position.copy(centro); grupoMover.add(x); }
      relleno.userData.mesa = m;
    }
    pedirDibujo();
  }
  function marcarHover(m) {
    if (m === mesaHover) return;
    mesaHover = m;
    for (const x of grupoMover.children) if (x.isMesh) x.material = x.userData.mesa === m ? matResalteFuerte : matResalte;
    pedirDibujo();
  }
  renderer.domElement.addEventListener('pointerdown', (ev) => { abajo = { x: ev.clientX, y: ev.clientY }; });
  renderer.domElement.addEventListener('pointerup', (ev) => {
    if (!abajo || Math.hypot(ev.clientX - abajo.x, ev.clientY - abajo.y) > 5) return;
    abajo = null;
    if (modoMover) {
      const m = mesaEn(ev);
      if (m) modoMover.alElegir(m.nombre);
      return;
    }
    const o = tocar(ev);
    if (o) eventos.onServidor?.(o.id); else eventos.onVacio?.();
  });
  let ultimoHover = 0;
  let enHover = null;
  renderer.domElement.addEventListener('pointermove', (ev) => {
    if (ev.buttons || performance.now() - ultimoHover < 60) return;
    ultimoHover = performance.now();
    if (modoMover) {
      const m = mesaEn(ev);
      renderer.domElement.style.cursor = m ? 'pointer' : 'grab';
      marcarHover(m);
      return;
    }
    const o = tocar(ev);
    renderer.domElement.style.cursor = o ? 'pointer' : 'grab';
    if (o === enHover) return;
    enHover?.etiqueta.classList.remove('es-hover');
    o?.etiqueta.classList.add('es-hover');
    enHover = o;
    pedirDibujo();
  });

  // ── Tamaño y visibilidad ──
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
  const alVolver = () => { if (!document.hidden) pedirDibujo(); };
  document.addEventListener('visibilitychange', alVolver);
  ajustar();

  function encuadrar(animar = true) {
    const limites = new THREE.Box3().setFromObject(grupo);
    if (limites.isEmpty()) limites.set(new THREE.Vector3(-4, 0, -4), new THREE.Vector3(4, 3, 2));
    const centro = limites.getCenter(new THREE.Vector3());
    const tam = limites.getSize(new THREE.Vector3());
    const vfov = THREE.MathUtils.degToRad(camara.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camara.aspect);
    // Desde adelante y en alto: se ven la fila de racks y, detrás, las mesas de computadoras
    const d = Math.max((tam.x / 2) / Math.tan(hfov / 2), (tam.z / 2) / Math.tan(vfov / 2)) * 0.9 + 1.5;
    centro.z = Math.min(centro.z + tam.z * 0.3, RACK_FONDO);
    const pos = centro.clone().add(new THREE.Vector3(0.15, 1.15, 1).normalize().multiplyScalar(d));
    if (animar) volarA(pos, centro); else { camara.position.copy(pos); controles.target.copy(centro); controles.update(); pedirDibujo(); }
  }

  return {
    /** { racks, hosts, estados: Map(id→estado), seleccion } */
    actualizar(nuevos) {
      datos = nuevos;
      const f = firma(nuevos);
      if (f !== firmaActual) { firmaActual = f; indice = null; enHover = null; construir(); }
      pintar();
    },
    encuadrar,
    /** Acerca la cámara al servidor o a la computadora */
    enfocar(id) {
      const o = objetos.get(String(id));
      if (!o) return false;
      const f = o.foco;
      const pos = o.tipo === 'fisico' ? new THREE.Vector3(f.x + 0.6, f.y + 0.35, f.z + 1.9) : new THREE.Vector3(f.x + 0.5, f.y + 0.45, f.z + 1.5);
      volarA(pos, f.clone());
      return true;
    },
    /** Acerca la cámara para ver juntos varios servidores (p. ej. los caídos en la simulación) */
    enfocarVarios(ids) {
      const caja = new THREE.Box3();
      for (const id of ids) {
        const o = objetos.get(String(id));
        if (o) caja.expandByObject(o.cuerpos[0]);
      }
      if (caja.isEmpty()) return false;
      const centro = caja.getCenter(new THREE.Vector3());
      const tam = caja.getSize(new THREE.Vector3());
      const vfov = THREE.MathUtils.degToRad(camara.fov);
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camara.aspect);
      const d = Math.max(2.2, (tam.x / 2 + 0.6) / Math.tan(hfov / 2), (Math.max(tam.y, tam.z) / 2 + 0.6) / Math.tan(vfov / 2)) * 1.15;
      volarA(centro.clone().add(new THREE.Vector3(0.2, 0.75, 1).normalize().multiplyScalar(d)), centro);
      return true;
    },
    /**
     * Modo mover: marca las mesas de destino y llama a alElegir(nombreMesa) al hacer clic en una.
     * La cámara se aleja para ver todas las mesas.
     */
    mover(origen, alElegir) {
      modoMover = { origen, alElegir };
      pintarMover();
      const caja = new THREE.Box3();
      for (const m of destinos()) caja.union(m.caja);
      if (!caja.isEmpty()) {
        const centro = caja.getCenter(new THREE.Vector3());
        const tam = caja.getSize(new THREE.Vector3());
        const vfov = THREE.MathUtils.degToRad(camara.fov);
        const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camara.aspect);
        const d = Math.max(4, (tam.x / 2 + 0.8) / Math.tan(hfov / 2), (tam.z / 2 + 0.8) / Math.tan(vfov / 2)) * 1.1;
        volarA(centro.clone().add(new THREE.Vector3(0, 1.1, 0.75).normalize().multiplyScalar(d)), centro);
      }
    },
    /** Marca los servidores de un servicio con su color y un cable aéreo; null quita la marca */
    marcarServicio(ids, color) {
      marcaServicio = ids && ids.length ? { ids: ids.map(String), color } : null;
      pintarServicio();
    },
    /** Resalta una mesa (p. ej. al elegirla en el buscador) */
    resaltarMesa(nombre) { marcarHover(mesas.find((m) => m.nombre === nombre) || null); },
    cancelarMover() {
      modoMover = null;
      renderer.domElement.style.cursor = 'grab';
      pintarMover();
    },
    alternarEtiquetas() {
      etiquetasTodas = !etiquetasTodas;
      pintar();
      return etiquetasTodas;
    },
    destruir() {
      observador.disconnect();
      document.removeEventListener('visibilitychange', alVolver);
      controles.dispose();
      limpiar();
      [geoLed, geoFoco, seleccion.geometry, geoResalte, geoResalteBorde, geoMarca, geoMarcaBorde, geoTramo, geoUnion, ...salaPropios].forEach((g) => g.dispose());
      texBaldosa.dispose();
      [matMarco, matLateral, matChasis, matMesa, matMonitor, matTapa, matSel, matPiso, matPared, matZocalo,
        ...matsServicio, matResalte, matResalteFuerte, matResalteBorde, matCable, matCableAzul, matCableAmarillo, matFocoRed, matFocoActividad, matRegleta, matEnchufe, matInterruptor, matToma,
        ...Object.values(matEstado), ...Object.values(matLed), ...Object.values(matCuerpo)].forEach((m) => m.dispose());
      renderer.dispose();
      renderer.domElement.remove();
      capa.remove();
    },
  };
}
