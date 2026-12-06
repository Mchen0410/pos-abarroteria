/* =============================================================
   POS Abarrotería — lógica de la aplicación
   -------------------------------------------------------------
   App 100 % offline (PWA) para una abarrotería pequeña.
   Guarda todo en IndexedDB dentro del celular.

   Organización del archivo:
     1. Utilidades generales
     2. Base de datos (IndexedDB)
     3. Estado y arranque
     4. Navegación
     5. Pantalla de venta y carrito
     6. Cálculo de totales, descuentos e ITBMS
     7. Cobro y recibo
     8. Ventas en espera
     9. Productos
    10. Categorías
    11. Importar / exportar CSV
    12. Reportes y cierre de caja
    13. Ajustes y respaldo
    14. Eventos
   ============================================================= */

'use strict';

/* =============================================================
   1. UTILIDADES GENERALES
   ============================================================= */

const $ = (selector, raiz = document) => raiz.querySelector(selector);
const $$ = (selector, raiz = document) => Array.from(raiz.querySelectorAll(selector));

/** Redondea a 2 decimales (centavos). */
const redondear = (numero) => Math.round((Number(numero) + Number.EPSILON) * 100) / 100;

/** Formatea un monto en balboas: B/. 1,234.56 */
const dinero = (numero) => {
  const valor = Number.isFinite(Number(numero)) ? Number(numero) : 0;
  return 'B/. ' + valor.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

/** Identificador único corto. */
const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** Escapa texto para insertarlo como HTML. */
const escapar = (texto) => String(texto ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

/** Convierte a número aceptando coma decimal. Devuelve 0 si no es válido. */
const numero = (valor) => {
  const n = parseFloat(String(valor ?? '').replace(',', '.').trim());
  return Number.isFinite(n) ? n : 0;
};

/** Minúsculas y sin acentos, para buscar y comparar nombres. */
const normalizar = (texto) => String(texto ?? '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim();

/** Fecha corta: 05/12/2026 */
const fechaCorta = (fecha) => {
  const d = new Date(fecha);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

/** Hora en formato 24 h: 19:45 */
const horaCorta = (fecha) => new Date(fecha).toLocaleTimeString('es-PA', {
  hour: '2-digit', minute: '2-digit', hour12: false
});

/** Fecha para nombres de archivo: 2026-12-05 */
const fechaArchivo = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Días transcurridos desde una fecha ISO. */
const diasDesde = (iso) => {
  if (!iso) return Infinity;
  const ms = Date.now() - new Date(iso).getTime();
  return Math.floor(ms / 86400000);
};

/** Cantidad sin ceros de más: 1.50 → 1.5, 2.00 → 2 */
const cantidadLimpia = (cantidad) => {
  const texto = redondear(cantidad).toFixed(2);
  return texto.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
};

/** Texto de cantidad con la unidad: "2", "1.5 lb", "0.75 kg" */
const cantidadTexto = (cantidad, unidad) => {
  const base = cantidadLimpia(cantidad);
  if (unidad === 'libra') return `${base} lb`;
  if (unidad === 'kg') return `${base} kg`;
  return base;
};

/** Nombre corto de la unidad. */
const unidadTexto = (unidad) => (unidad === 'libra' ? 'lb' : unidad === 'kg' ? 'kg' : 'unidad');

/** Etiqueta del método de pago. */
const etiquetaMetodo = (metodo) => ({
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  yappy: 'Yappy / transferencia'
}[metodo] || 'Efectivo');

/**
 * Número de recibo visible.
 * Las ventas nuevas guardan un consecutivo; las antiguas usan el código
 * aleatorio del id para no romper los recibos anteriores.
 */
function numeroReciboTexto(venta) {
  const numero = Number(venta?.numero);
  if (Number.isFinite(numero) && numero > 0) {
    return String(Math.trunc(numero)).padStart(6, '0');
  }
  return String(venta?.id || '').slice(-6).toUpperCase();
}

/** Etiqueta completa: "Recibo #000123". */
function etiquetaRecibo(venta) {
  return `Recibo #${numeroReciboTexto(venta)}`;
}

/** Color estable a partir de un texto (para productos sin foto). */
const colorDeTexto = (texto) => {
  const colores = ['#0f766e', '#b45309', '#1d4ed8', '#7c3aed', '#be185d', '#15803d', '#b91c1c', '#0e7490'];
  let hash = 0;
  for (const letra of String(texto)) hash = (hash * 31 + letra.charCodeAt(0)) % 997;
  return colores[hash % colores.length];
};

/** Muestra un aviso flotante durante unos segundos. */
let temporizadorToast = null;
function aviso(mensaje, duracion = 2300) {
  const el = $('#toast');
  el.textContent = mensaje;
  el.classList.add('visible');
  clearTimeout(temporizadorToast);
  temporizadorToast = setTimeout(() => el.classList.remove('visible'), duracion);
}

/** Oculta el aviso flotante de inmediato. */
function ocultarAviso() {
  $('#toast').classList.remove('visible');
  clearTimeout(temporizadorToast);
}

/** Descarga un archivo de texto desde el navegador. */
function descargar(nombre, contenido, tipo) {
  const blob = new Blob([contenido], { type: tipo });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* =============================================================
   2. BASE DE DATOS (IndexedDB)
   ============================================================= */

const DB_NOMBRE = 'pos_abarroteria';
const DB_VERSION = 1;
let db = null;

/** Abre la base de datos y crea los almacenes la primera vez. */
function abrirDB() {
  return new Promise((resolve, reject) => {
    const solicitud = indexedDB.open(DB_NOMBRE, DB_VERSION);

    solicitud.onupgradeneeded = () => {
      const base = solicitud.result;
      if (!base.objectStoreNames.contains('products')) base.createObjectStore('products', { keyPath: 'id' });
      if (!base.objectStoreNames.contains('categories')) base.createObjectStore('categories', { keyPath: 'id' });
      if (!base.objectStoreNames.contains('sales')) base.createObjectStore('sales', { keyPath: 'id' });
      if (!base.objectStoreNames.contains('held')) base.createObjectStore('held', { keyPath: 'id' });
      if (!base.objectStoreNames.contains('settings')) base.createObjectStore('settings', { keyPath: 'key' });
    };

    solicitud.onsuccess = () => resolve(solicitud.result);
    solicitud.onerror = () => reject(solicitud.error || new Error('No se pudo abrir la base de datos'));
  });
}

/** Ejecuta una operación sobre un almacén y devuelve una promesa. */
function operacion(almacen, modo, accion) {
  return new Promise((resolve, reject) => {
    if (!db) { reject(new Error('La base de datos no está lista')); return; }
    const transaccion = db.transaction(almacen, modo);
    const peticion = accion(transaccion.objectStore(almacen));
    peticion.onsuccess = () => resolve(peticion.result);
    peticion.onerror = () => reject(peticion.error);
  });
}

const dbTodos = (almacen) => operacion(almacen, 'readonly', (s) => s.getAll());
const dbObtener = (almacen, clave) => operacion(almacen, 'readonly', (s) => s.get(clave));
const dbGuardar = (almacen, objeto) => operacion(almacen, 'readwrite', (s) => s.put(objeto));
const dbBorrar = (almacen, clave) => operacion(almacen, 'readwrite', (s) => s.delete(clave));
const dbLimpiar = (almacen) => operacion(almacen, 'readwrite', (s) => s.clear());

/* =============================================================
   3. ESTADO Y ARRANQUE
   ============================================================= */

const AJUSTES_POR_DEFECTO = {
  storeName: 'Mi Abarrotería',
  taxEnabled: true,
  lastBackup: null,
  firstUse: null,
  seedDone: false,
  nextReceiptNumber: 1
};

const CLAVE_CARRITO = 'pos_carrito_v1';
const CLAVE_CIERRE = 'pos_cierre_inicial';
const CLAVE_BANNER = 'pos_banner_respaldo';

/** Estado en memoria de toda la aplicación. */
const estado = {
  productos: [],
  categorias: [],
  ajustes: { ...AJUSTES_POR_DEFECTO },
  carrito: carritoVacio(),
  enEspera: [],
  ventas: [],
  vista: 'venta',
  filtroCategoria: 'todas',
  busquedaVenta: '',
  busquedaProductos: '',
  periodo: 'hoy',
  metodoPago: 'efectivo',
  ultimoRecibo: null,
  reciboHistorial: false
};

/** Datos temporales del formulario de producto. */
let productoEditando = null;
let fotoActual = null;
let tasaManual = false;

/** Datos temporales del modal de peso. */
let pesoProducto = null;
let pesoLineaKey = null;

/** Datos temporales del modal de descuento. */
let descuentoTarget = null;
let descuentoBase = 0;

/** Datos temporales de categorías y cierre de caja. */
let categoriaEditando = null;
let efectivoHoyCache = 0;

/** Evento de instalación de Chrome (PWA). */
let eventoInstalacion = null;

/** Carrito vacío. */
function carritoVacio() {
  return { items: [], descuentoGlobal: { tipo: 'monto', valor: 0 } };
}

/** Valida y normaliza un carrito guardado o importado. */
function normalizarCarrito(carrito) {
  const resultado = carritoVacio();
  if (!carrito || !Array.isArray(carrito.items)) return resultado;

  resultado.items = carrito.items
    .filter((item) => item && item.productId && Number(item.cantidad) > 0)
    .map((item) => {
      const unidad = ['unidad', 'libra', 'kg'].includes(item.unidad) ? item.unidad : 'unidad';
      return {
        key: item.key || nuevoId(),
        productId: item.productId,
        nombre: item.nombre || 'Producto',
        unidad,
        precio: Math.max(0, numero(item.precio)),
        costo: Math.max(0, numero(item.costo)),
        tasa: [0, 7, 10, 15].includes(Number(item.tasa)) ? Number(item.tasa) : 0,
        cantidad: ajustarCantidad(numero(item.cantidad) || 1, unidad),
        descuento: item.descuento && ['monto', 'porcentaje'].includes(item.descuento.tipo)
          ? { tipo: item.descuento.tipo, valor: Math.max(0, numero(item.descuento.valor)) }
          : { tipo: 'monto', valor: 0 }
      };
    });

  const global = carrito.descuentoGlobal;
  if (global && ['monto', 'porcentaje'].includes(global.tipo) && numero(global.valor) > 0) {
    resultado.descuentoGlobal = { tipo: global.tipo, valor: numero(global.valor) };
  }
  return resultado;
}

/** Carga el carrito guardado en el navegador (por si cierran la app). */
function cargarCarritoLocal() {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE_CARRITO) || 'null');
    if (guardado) estado.carrito = normalizarCarrito(guardado);
  } catch (error) {
    console.warn('Carrito guardado no válido:', error);
  }
}

/** Guarda el carrito actual en el navegador. */
function guardarCarritoLocal() {
  try {
    localStorage.setItem(CLAVE_CARRITO, JSON.stringify(estado.carrito));
  } catch (error) {
    console.warn('No se pudo guardar el carrito:', error);
  }
}

/** Carga los ajustes desde IndexedDB. */
async function cargarAjustes() {
  const filas = await dbTodos('settings');
  const valores = {};
  filas.forEach((fila) => { valores[fila.key] = fila.value; });
  estado.ajustes = Object.assign({}, AJUSTES_POR_DEFECTO, valores);
}

/** Guarda un ajuste suelto. */
async function guardarAjuste(clave, valor) {
  estado.ajustes[clave] = valor;
  await dbGuardar('settings', { key: clave, value: valor });
}

/** Carga categorías ordenadas por nombre. */
async function cargarCategorias() {
  const categorias = await dbTodos('categories');
  estado.categorias = categorias.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** Carga productos ordenados por nombre. */
async function cargarProductos() {
  const productos = await dbTodos('products');
  estado.productos = productos.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** Carga las ventas en espera. */
async function cargarEnEspera() {
  const registros = await dbTodos('held');
  estado.enEspera = registros.sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
}

/** Nombre de una categoría por id. */
function nombreCategoria(id) {
  const categoria = estado.categorias.find((c) => c.id === id);
  return categoria ? categoria.nombre : 'Sin categoría';
}

/** Aplica el nombre de la tienda al encabezado y al título de la página. */
function aplicarNombreTienda() {
  const nombre = (estado.ajustes.storeName || 'Mi Abarrotería').trim() || 'Mi Abarrotería';
  $('#store-name').textContent = nombre;
  document.title = `${nombre} — Punto de venta`;
  const logo = $('.topbar-logo');
  if (logo) logo.textContent = nombre.charAt(0).toUpperCase();
}

/** Escribe la fecha de hoy en el encabezado. */
function actualizarFecha() {
  const texto = new Date().toLocaleDateString('es-PA', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  });
  $('#fecha-hoy').textContent = texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Carga productos de ejemplo la primera vez que se abre la app. */
async function prepararPrimerUso() {
  if (!estado.ajustes.firstUse) {
    await guardarAjuste('firstUse', new Date().toISOString());
  }
  if (!estado.ajustes.seedDone) {
    if (estado.productos.length === 0 && estado.categorias.length === 0) {
      await sembrarEjemplos();
    }
    await guardarAjuste('seedDone', true);
  }
}

/** Crea las categorías y los 15 productos de ejemplo. */
async function sembrarEjemplos() {
  const categorias = [
    { nombre: 'Alimentos', tasa: 0 },
    { nombre: 'Bebidas no alcohólicas', tasa: 0 },
    { nombre: 'Limpieza e higiene', tasa: 7 },
    { nombre: 'Bebidas alcohólicas', tasa: 10 },
    { nombre: 'Cigarrillos y tabaco', tasa: 15 }
  ];
  const idsCategoria = {};
  for (const categoria of categorias) {
    const registro = { id: nuevoId(), nombre: categoria.nombre, tasa: categoria.tasa };
    await dbGuardar('categories', registro);
    idsCategoria[categoria.nombre] = registro.id;
  }

  // [nombre, categoría, unidad, precio de venta, costo aproximado]
  const productos = [
    ['Arroz Diana 1 lb', 'Alimentos', 'libra', 0.95, 0.75],
    ['Frijoles rojos 1 lb', 'Alimentos', 'libra', 1.60, 1.25],
    ['Azúcar 1 lb', 'Alimentos', 'libra', 0.85, 0.65],
    ['Aceite Mazola 1 L', 'Alimentos', 'unidad', 3.75, 3.10],
    ['Leche Carnation 355 ml', 'Alimentos', 'unidad', 1.35, 1.05],
    ['Huevos (unidad)', 'Alimentos', 'unidad', 0.25, 0.18],
    ['Pan de molde', 'Alimentos', 'unidad', 2.20, 1.70],
    ['Café Águila 1 lb', 'Alimentos', 'unidad', 4.50, 3.80],
    ['Coca-Cola 2 L', 'Bebidas no alcohólicas', 'unidad', 2.10, 1.65],
    ['Agua Brisa 600 ml', 'Bebidas no alcohólicas', 'unidad', 0.60, 0.40],
    ['Jabón Protex', 'Limpieza e higiene', 'unidad', 1.15, 0.85],
    ['Detergente Ariel 1 kg', 'Limpieza e higiene', 'unidad', 5.40, 4.45],
    ['Papel higiénico Scott x4', 'Limpieza e higiene', 'unidad', 3.30, 2.70],
    ['Cerveza Balboa (lata)', 'Bebidas alcohólicas', 'unidad', 1.00, 0.75],
    ['Marlboro (cajetilla)', 'Cigarrillos y tabaco', 'unidad', 7.50, 6.20]
  ];

  for (const [nombre, categoria, unidad, precio, costo] of productos) {
    const tasa = categorias.find((c) => c.nombre === categoria)?.tasa || 0;
    await dbGuardar('products', {
      id: nuevoId(),
      nombre,
      categoriaId: idsCategoria[categoria],
      unidad,
      precio,
      costo,
      tasa,
      foto: null,
      ejemplo: true,
      creado: new Date().toISOString()
    });
  }

  await cargarCategorias();
  await cargarProductos();
}

/** Registra el service worker para que la app funcione sin internet. */
function registrarServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register('sw.js').catch((error) => {
    console.warn('No se pudo registrar el service worker:', error);
  });
}

/** Pinta todo lo que no depende de la pestaña activa. */
function renderTodo() {
  renderVenta();
  renderProductos();
  renderAjustes();
  actualizarCarritoUI();
  actualizarBotonEjemplos();
  actualizarBannerRespaldo();
}

/* =============================================================
   4. NAVEGACIÓN
   ============================================================= */

function cambiarVista(vista) {
  estado.vista = vista;
  $$('.view').forEach((seccion) => seccion.classList.toggle('activa', seccion.id === `view-${vista}`));
  $$('.nav button').forEach((boton) => boton.classList.toggle('activo', boton.dataset.vista === vista));

  if (vista === 'reportes') renderReportes();
  if (vista === 'productos') renderProductos();
  if (vista === 'ajustes') renderAjustes();
  if (vista === 'venta') renderVenta();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* =============================================================
   5. PANTALLA DE VENTA Y CARRITO
   ============================================================= */

/** Productos visibles según búsqueda y categoría. */
function productosParaVenta() {
  const busqueda = normalizar(estado.busquedaVenta);
  let productos = estado.productos.slice();

  if (estado.filtroCategoria !== 'todas' && !estado.categorias.some((c) => c.id === estado.filtroCategoria)) {
    estado.filtroCategoria = 'todas';
  }
  if (estado.filtroCategoria !== 'todas') {
    productos = productos.filter((p) => p.categoriaId === estado.filtroCategoria);
  }
  if (busqueda) {
    productos = productos.filter((p) =>
      normalizar(p.nombre).includes(busqueda) || normalizar(nombreCategoria(p.categoriaId)).includes(busqueda)
    );
  }
  return productos;
}

/** Dibuja los filtros de categoría y la cuadrícula de productos. */
function renderVenta() {
  const chips = [{ id: 'todas', nombre: 'Todas' }, ...estado.categorias];
  $('#chips-categorias').innerHTML = chips.map((categoria) => `
    <button type="button" class="chip ${estado.filtroCategoria === categoria.id ? 'activo' : ''}"
            data-categoria="${categoria.id}" role="tab" aria-selected="${estado.filtroCategoria === categoria.id}">
      ${escapar(categoria.nombre)}
    </button>
  `).join('');

  const productos = productosParaVenta();
  const cuadricula = $('#grid-productos');
  cuadricula.innerHTML = productos.map((producto) => tarjetaProducto(producto)).join('');

  const vacio = $('#venta-vacio');
  if (!estado.productos.length) {
    vacio.hidden = false;
    vacio.textContent = 'Aún no hay productos. Agrega el primero en la pestaña Productos.';
  } else if (!productos.length) {
    vacio.hidden = false;
    vacio.textContent = 'No se encontraron productos con ese filtro.';
  } else {
    vacio.hidden = true;
  }
}

/** HTML de la foto (o inicial) de un producto. */
function fotoProducto(producto, clase = '') {
  if (producto.foto) {
    return `<img src="${producto.foto}" alt="${escapar(producto.nombre)}" loading="lazy" class="${clase}">`;
  }
  const inicial = (producto.nombre || '?').trim().charAt(0).toUpperCase() || '?';
  return `<span class="inicial ${clase}" style="--color:${colorDeTexto(producto.nombre)}">${escapar(inicial)}</span>`;
}

/** HTML de una tarjeta de producto para la venta. */
function tarjetaProducto(producto) {
  const impuesto = producto.tasa > 0 && estado.ajustes.taxEnabled
    ? `<span class="tarjeta-impuesto">${producto.tasa}%</span>` : '';
  return `
    <button type="button" class="tarjeta-producto" data-producto="${producto.id}">
      <div class="tarjeta-foto">
        ${fotoProducto(producto)}
        ${impuesto}
      </div>
      <div class="tarjeta-datos">
        <span class="tarjeta-nombre">${escapar(producto.nombre)}</span>
        <span class="tarjeta-precio">${dinero(producto.precio)}</span>
        <span class="tarjeta-unidad">por ${unidadTexto(producto.unidad)}</span>
      </div>
    </button>`;
}

/** Agrega un producto al carrito (los de peso piden la cantidad). */
function agregarProducto(id) {
  const producto = estado.productos.find((p) => p.id === id);
  if (!producto) return;

  if (producto.unidad !== 'unidad') {
    abrirModalPeso(producto);
    return;
  }
  agregarAlCarrito(producto, 1);
  if (navigator.vibrate) navigator.vibrate(8);
}

/** Inserta o suma cantidad de un producto en el carrito. */
function agregarAlCarrito(producto, cantidad) {
  const existente = estado.carrito.items.find((item) =>
    item.productId === producto.id &&
    item.unidad === producto.unidad &&
    !(item.descuento && item.descuento.valor > 0)
  );

  if (existente) {
    existente.cantidad = ajustarCantidad(existente.cantidad + cantidad, existente.unidad);
  } else {
    estado.carrito.items.push({
      key: nuevoId(),
      productId: producto.id,
      nombre: producto.nombre,
      unidad: producto.unidad,
      precio: producto.precio,
      costo: Number(producto.costo) || 0,
      tasa: Number(producto.tasa) || 0,
      cantidad: ajustarCantidad(cantidad, producto.unidad),
      descuento: { tipo: 'monto', valor: 0 }
    });
  }
  refrescarCarrito();
}

/** Ajusta la cantidad al mínimo y precisión según la unidad. */
function ajustarCantidad(cantidad, unidad) {
  if (unidad === 'unidad') return Math.max(1, Math.round(cantidad));
  return Math.max(0.25, redondear(cantidad));
}

/**
 * Actualiza las líneas del carrito con el precio, ITBMS y costo actuales
 * del catálogo. Si el producto ya no existe, conserva lo guardado.
 * Devuelve los nombres de los productos que cambiaron.
 */
function sincronizarCarritoConCatalogo(carrito = estado.carrito) {
  const cambiados = [];

  for (const item of carrito.items) {
    const producto = estado.productos.find((p) => p.id === item.productId);
    if (!producto) continue;

    const precio = redondear(numero(producto.precio));
    const tasa = [0, 7, 10, 15].includes(Number(producto.tasa)) ? Number(producto.tasa) : 0;
    const costo = redondear(Math.max(0, numero(producto.costo)));

    if (redondear(item.precio) !== precio || Number(item.tasa) !== tasa || redondear(item.costo) !== costo) {
      item.precio = precio;
      item.tasa = tasa;
      item.costo = costo;
      if (!cambiados.includes(item.nombre)) cambiados.push(item.nombre);
    }
  }

  if (carrito === estado.carrito) {
    guardarCarritoLocal();
    actualizarCarritoUI();
  }
  return cambiados;
}

/** Resume una lista de nombres para mostrarla en un aviso. */
function resumenNombres(nombres) {
  if (nombres.length <= 3) return nombres.join(', ');
  return `${nombres.slice(0, 3).join(', ')} y ${nombres.length - 3} más`;
}

/** Abre el modal del carrito. */
function abrirCarrito() {
  renderCarrito();
  abrirModal('modal-carrito');
}

/** Guarda y repinta el carrito. */
function refrescarCarrito() {
  guardarCarritoLocal();
  actualizarCarritoUI();
}

/** Actualiza la barra flotante y, si está abierto, el modal del carrito. */
function actualizarCarritoUI() {
  const calculo = calcularCarrito();
  const lineas = estado.carrito.items.length;

  $('#cart-bar').hidden = lineas === 0;
  $('#cart-count').textContent = lineas;
  $('#cart-total').textContent = dinero(calculo.total);
  $('#espera-count').textContent = estado.enEspera.length;

  if ($('#modal-carrito').classList.contains('abierto')) renderCarrito(calculo);
}

/** Dibuja el contenido del modal del carrito. */
function renderCarrito(calculo = calcularCarrito()) {
  const contenedor = $('#carrito-lineas');
  const vacio = estado.carrito.items.length === 0;

  contenedor.innerHTML = vacio
    ? '<p class="vacio">Todavía no has agregado productos.<br>Toca un producto para empezar.</p>'
    : calculo.lineas.map(plantillaLineaCarrito).join('');

  $('#carrito-subtotal').textContent = dinero(calculo.subtotal);
  $('#fila-descuento').hidden = calculo.descuentoTotal <= 0;
  $('#carrito-descuento').textContent = '-' + dinero(calculo.descuentoTotal);

  const tasas = Object.keys(calculo.impuestos)
    .map(Number)
    .filter((tasa) => calculo.impuestos[tasa] > 0)
    .sort((a, b) => a - b);

  $('#fila-itbms').hidden = !estado.ajustes.taxEnabled || tasas.length === 0;
  $('#carrito-itbms').innerHTML = tasas.map((tasa) => `
    <div><span>ITBMS ${tasa}%</span><span>${dinero(calculo.impuestos[tasa])}</span></div>
  `).join('');

  $('#carrito-total').textContent = dinero(calculo.total);
  $('#btn-cobrar').textContent = `Cobrar ${dinero(calculo.total)}`;
  $('#btn-cobrar').disabled = vacio;
  $('#btn-poner-espera').disabled = vacio;
  $('#btn-vaciar-carrito').disabled = vacio;
  $('#btn-descuento-global').disabled = vacio;
}

/** HTML de una línea del carrito. */
function plantillaLineaCarrito(linea) {
  const item = linea.item;
  const esPeso = item.unidad !== 'unidad';
  const descuento = redondear(linea.descuento + linea.parteGlobal);
  const detalleTasa = linea.tasa > 0 ? ` · ITBMS ${linea.tasa}%` : '';

  return `
    <div class="linea-carrito" data-key="${item.key}">
      <div class="linea-carrito-top">
        <div class="datos">
          <strong>${escapar(item.nombre)}</strong>
          <span class="detalle">${dinero(item.precio)} / ${unidadTexto(item.unidad)}${detalleTasa}</span>
        </div>
        <div class="linea-carrito-precio">${dinero(linea.base2)}</div>
      </div>
      <div class="linea-carrito-bottom">
        <div class="cant-control">
          <button type="button" data-accion="restar" aria-label="Quitar cantidad">−</button>
          ${esPeso
            ? `<button type="button" class="cant" data-accion="peso" aria-label="Cambiar peso">${cantidadTexto(item.cantidad, item.unidad)}</button>`
            : `<span class="cant">${cantidadTexto(item.cantidad, item.unidad)}</span>`}
          <button type="button" data-accion="sumar" aria-label="Agregar cantidad">+</button>
        </div>
        <button type="button" class="btn-desc ${descuento > 0 ? 'con-descuento' : ''}" data-accion="descuento">
          ${descuento > 0 ? 'Dto. ' + dinero(descuento) : 'Descuento'}
        </button>
        <button type="button" class="icono-btn" data-accion="quitar" aria-label="Quitar producto">
          <svg aria-hidden="true"><use href="#i-basura"/></svg>
        </button>
      </div>
    </div>`;
}

/** Acciones sobre las líneas del carrito. */
function manejarAccionCarrito(evento) {
  const boton = evento.target.closest('button[data-accion]');
  if (!boton) return;
  const fila = boton.closest('[data-key]');
  if (!fila) return;

  const item = estado.carrito.items.find((i) => i.key === fila.dataset.key);
  if (!item) return;

  switch (boton.dataset.accion) {
    case 'sumar':
    case 'restar': {
      const paso = item.unidad === 'unidad' ? 1 : 0.25;
      const delta = boton.dataset.accion === 'sumar' ? paso : -paso;
      item.cantidad = ajustarCantidad(item.cantidad + delta, item.unidad);
      refrescarCarrito();
      break;
    }
    case 'quitar':
      estado.carrito.items = estado.carrito.items.filter((i) => i.key !== item.key);
      refrescarCarrito();
      break;
    case 'peso':
      abrirModalPeso(null, item);
      break;
    case 'descuento':
      abrirDescuento('linea', item.key);
      break;
  }
}

/** Vacía el carrito completo (con confirmación). */
function vaciarCarrito() {
  if (!estado.carrito.items.length) return;
  if (!confirm('¿Quitar todos los productos de la venta actual?')) return;
  estado.carrito = carritoVacio();
  refrescarCarrito();
  cerrarModal($('#modal-carrito'));
  aviso('Venta vaciada');
}

/** Abre el modal para capturar el peso de un producto. */
function abrirModalPeso(producto, linea = null) {
  pesoProducto = producto;
  pesoLineaKey = linea ? linea.key : null;

  if (linea) {
    $('#peso-titulo').textContent = 'Cambiar peso';
    $('#peso-detalle').textContent = `${linea.nombre} · ${dinero(linea.precio)} por ${unidadTexto(linea.unidad)}`;
    $('#peso-input').value = cantidadLimpia(linea.cantidad);
    $('#btn-peso-agregar').textContent = 'Actualizar';
  } else {
    $('#peso-titulo').textContent = '¿Cuánto pesa?';
    $('#peso-detalle').textContent = `${producto.nombre} · ${dinero(producto.precio)} por ${unidadTexto(producto.unidad)}`;
    $('#peso-input').value = '';
    $('#btn-peso-agregar').textContent = 'Agregar';
  }

  $('#peso-etiqueta').textContent = producto
    ? `Peso en ${unidadTexto(producto.unidad)}`
    : `Peso en ${unidadTexto(linea.unidad)}`;

  actualizarSubtotalPeso();
  abrirModal('modal-peso');
  setTimeout(() => $('#peso-input').focus(), 150);
}

/** Subtotal en vivo dentro del modal de peso. */
function actualizarSubtotalPeso() {
  const precio = pesoProducto
    ? pesoProducto.precio
    : (estado.carrito.items.find((i) => i.key === pesoLineaKey)?.precio || 0);
  const cantidad = numero($('#peso-input').value);
  $('#peso-subtotal').textContent = dinero(precio * cantidad);
}

/** Confirma el peso capturado. */
function aplicarPeso(evento) {
  evento.preventDefault();
  const cantidad = redondear(numero($('#peso-input').value));
  if (!(cantidad > 0)) {
    alert('Escribe un peso mayor que cero.');
    return;
  }

  if (pesoLineaKey) {
    const item = estado.carrito.items.find((i) => i.key === pesoLineaKey);
    if (item) item.cantidad = ajustarCantidad(cantidad, item.unidad);
    refrescarCarrito();
  } else if (pesoProducto) {
    agregarAlCarrito(pesoProducto, cantidad);
    if (navigator.vibrate) navigator.vibrate(8);
  }

  pesoProducto = null;
  pesoLineaKey = null;
  cerrarModal($('#modal-peso'));
}

/* =============================================================
   6. CÁLCULO DE TOTALES, DESCUENTOS E ITBMS
   ============================================================= */

/** Calcula un descuento (monto o porcentaje) sin pasarse de la base. */
function calcularDescuento(base, descuento) {
  if (!descuento || !numero(descuento.valor)) return 0;
  const valor = Math.max(0, numero(descuento.valor));
  if (descuento.tipo === 'porcentaje') {
    return redondear(base * Math.min(valor, 100) / 100);
  }
  return redondear(Math.min(valor, base));
}

/**
 * Calcula el carrito completo.
 * Regla: el descuento reduce la base antes de calcular el ITBMS.
 * El descuento al total se reparte entre las líneas de forma proporcional
 * (en centavos) para que el total sea exacto.
 */
function calcularCarrito(carrito = estado.carrito) {
  const conImpuesto = !!estado.ajustes.taxEnabled;
  const lineas = [];
  let subtotal = 0;
  let descuentoLineas = 0;
  let baseConDescuento = 0;

  for (const item of carrito.items) {
    const bruto = redondear(item.precio * item.cantidad);
    const descuento = calcularDescuento(bruto, item.descuento);
    const base1 = redondear(Math.max(0, bruto - descuento));

    lineas.push({
      item,
      bruto,
      descuento,
      base1,
      parteGlobal: 0,
      base2: base1,
      tasa: 0,
      impuesto: 0,
      total: base1
    });

    subtotal = redondear(subtotal + bruto);
    descuentoLineas = redondear(descuentoLineas + descuento);
    baseConDescuento = redondear(baseConDescuento + base1);
  }

  // Descuento al total: se reparte proporcionalmente entre las líneas.
  const descuentoGlobal = calcularDescuento(baseConDescuento, carrito.descuentoGlobal);
  const centavosGlobal = Math.round(descuentoGlobal * 100);
  let centavosUsados = 0;

  lineas.forEach((linea, indice) => {
    let centavos;
    if (indice === lineas.length - 1) {
      centavos = centavosGlobal - centavosUsados;
    } else {
      centavos = baseConDescuento > 0
        ? Math.round(centavosGlobal * (linea.base1 / baseConDescuento))
        : 0;
    }
    if (centavos < 0) centavos = 0;
    centavosUsados += centavos;

    linea.parteGlobal = centavos / 100;
    linea.base2 = redondear(Math.max(0, linea.base1 - linea.parteGlobal));
    linea.tasa = conImpuesto ? (Number(linea.item.tasa) || 0) : 0;
    linea.impuesto = redondear(linea.base2 * linea.tasa / 100);
    linea.total = redondear(linea.base2 + linea.impuesto);
  });

  const impuestos = {};
  let totalImpuesto = 0;
  let ganancia = 0;
  let tieneCosto = false;

  lineas.forEach((linea) => {
    if (linea.tasa > 0 && linea.impuesto > 0) {
      const clave = String(linea.tasa);
      impuestos[clave] = redondear((impuestos[clave] || 0) + linea.impuesto);
      totalImpuesto = redondear(totalImpuesto + linea.impuesto);
    }
    if (Number(linea.item.costo) > 0) {
      tieneCosto = true;
      ganancia = redondear(ganancia + linea.base2 - Number(linea.item.costo) * linea.item.cantidad);
    }
  });

  const descuentoGlobalAplicado = redondear(lineas.reduce((suma, l) => suma + l.parteGlobal, 0));
  const total = redondear(lineas.reduce((suma, l) => suma + l.total, 0));

  return {
    lineas,
    subtotal,
    descuentoLineas,
    descuentoGlobal: descuentoGlobalAplicado,
    descuentoTotal: redondear(descuentoLineas + descuentoGlobalAplicado),
    baseConDescuento,
    impuestos,
    totalImpuesto,
    total,
    ganancia,
    tieneCosto
  };
}

/* =============================================================
   7. COBRO Y RECIBO
   ============================================================= */

/** Abre el modal de descuento para una línea o para el total. */
function abrirDescuento(tipo, key = null) {
  const calculo = calcularCarrito();
  if (!calculo.lineas.length) return;

  if (tipo === 'linea') {
    const linea = calculo.lineas.find((l) => l.item.key === key);
    if (!linea) return;
    descuentoTarget = { tipo: 'linea', key };
    descuentoBase = linea.bruto;
    $('#desc-titulo').textContent = 'Descuento en el producto';
    $('#desc-detalle').textContent = `${linea.item.nombre} · precio de la línea ${dinero(linea.bruto)}. Se aplica antes del ITBMS.`;
    $('#desc-tipo').value = linea.item.descuento?.tipo || 'monto';
    $('#desc-valor').value = linea.item.descuento?.valor || '';
  } else {
    descuentoTarget = { tipo: 'global' };
    descuentoBase = calculo.baseConDescuento;
    $('#desc-titulo').textContent = 'Descuento al total';
    $('#desc-detalle').textContent = `Se reparte entre todos los productos antes del ITBMS. Base: ${dinero(calculo.baseConDescuento)}.`;
    $('#desc-tipo').value = estado.carrito.descuentoGlobal?.tipo || 'monto';
    $('#desc-valor').value = estado.carrito.descuentoGlobal?.valor || '';
  }

  $('#btn-desc-quitar').hidden = !numero($('#desc-valor').value);
  actualizarPreviewDescuento();
  abrirModal('modal-descuento');
}

/** Vista previa del descuento que se va a aplicar. */
function actualizarPreviewDescuento() {
  const tipo = $('#desc-tipo').value;
  const valor = Math.max(0, numero($('#desc-valor').value));
  const monto = tipo === 'porcentaje'
    ? redondear(descuentoBase * Math.min(valor, 100) / 100)
    : redondear(Math.min(valor, descuentoBase));

  $('#desc-preview').textContent = dinero(monto);
  $('#btn-desc-quitar').hidden = monto <= 0;
}

/** Aplica el descuento capturado. */
function aplicarDescuento(evento) {
  evento.preventDefault();
  if (!descuentoTarget) return;

  const tipo = $('#desc-tipo').value;
  let valor = Math.max(0, numero($('#desc-valor').value));
  if (tipo === 'porcentaje') valor = Math.min(valor, 100);
  valor = redondear(valor);

  if (descuentoTarget.tipo === 'linea') {
    const item = estado.carrito.items.find((i) => i.key === descuentoTarget.key);
    if (item) item.descuento = { tipo, valor };
  } else {
    estado.carrito.descuentoGlobal = { tipo, valor };
  }

  descuentoTarget = null;
  refrescarCarrito();
  cerrarModal($('#modal-descuento'));
  aviso(valor > 0 ? 'Descuento aplicado' : 'Descuento quitado');
}

/** Quita el descuento actual. */
function quitarDescuento() {
  if (!descuentoTarget) return;

  if (descuentoTarget.tipo === 'linea') {
    const item = estado.carrito.items.find((i) => i.key === descuentoTarget.key);
    if (item) item.descuento = { tipo: 'monto', valor: 0 };
  } else {
    estado.carrito.descuentoGlobal = { tipo: 'monto', valor: 0 };
  }

  descuentoTarget = null;
  refrescarCarrito();
  cerrarModal($('#modal-descuento'));
  aviso('Descuento quitado');
}

/** Abre el modal de cobro. */
function abrirPago() {
  const calculo = calcularCarrito();
  if (!calculo.lineas.length) return;

  estado.metodoPago = 'efectivo';
  $('#pago-total').textContent = dinero(calculo.total);
  $('#pago-recibido').value = '';
  $('#error-pago').hidden = true;
  $('#error-pago').textContent = '';
  cerrarModal($('#modal-carrito'));
  actualizarMetodoPagoUI();
  abrirModal('modal-pago');
  setTimeout(() => $('#pago-recibido').focus(), 200);
}

/** Cambia entre efectivo, tarjeta y Yappy. */
function actualizarMetodoPagoUI() {
  $$('#metodos-pago .metodo').forEach((boton) => {
    boton.classList.toggle('activo', boton.dataset.metodo === estado.metodoPago);
  });

  const esEfectivo = estado.metodoPago === 'efectivo';
  $('#pago-campos-efectivo').hidden = !esEfectivo;
  $('#pago-nota').hidden = esEfectivo;
  $('#pago-nota').textContent = esEfectivo
    ? ''
    : `Se registrará como ${etiquetaMetodo(estado.metodoPago)}. El dinero se recibe en tu máquina o cuenta; la app solo lo anota.`;

  if (esEfectivo) {
    actualizarCambio();
  } else {
    $('#pago-cambio').textContent = dinero(0);
    $('#pago-cambio-caja').classList.remove('falta');
  }
}

/** Calcula el cambio en vivo. */
function actualizarCambio() {
  const total = calcularCarrito().total;
  const texto = $('#pago-recibido').value.trim();
  const caja = $('#pago-cambio-caja');
  const etiqueta = $('#pago-cambio');

  if (!texto) {
    etiqueta.textContent = '—';
    caja.classList.remove('falta');
    return;
  }

  const recibido = numero(texto);
  const diferencia = redondear(recibido - total);
  if (diferencia >= 0) {
    etiqueta.textContent = dinero(diferencia);
    caja.classList.remove('falta');
  } else {
    etiqueta.textContent = 'Falta ' + dinero(Math.abs(diferencia));
    caja.classList.add('falta');
  }
}

/** Guarda la venta y muestra el recibo. */
async function confirmarCobro() {
  const calculo = calcularCarrito();
  if (!calculo.lineas.length) return;

  const boton = $('#btn-confirmar-pago');
  if (boton.disabled) return;

  let recibido = calculo.total;
  let cambio = 0;

  if (estado.metodoPago === 'efectivo') {
    recibido = redondear(numero($('#pago-recibido').value));
    if (recibido < calculo.total) {
      $('#error-pago').textContent = 'El efectivo recibido es menor al total a cobrar.';
      $('#error-pago').hidden = false;
      return;
    }
    cambio = redondear(recibido - calculo.total);
  }

  const numeroRecibo = Math.max(1, Math.floor(numero(estado.ajustes.nextReceiptNumber) || 1));
  const venta = {
    id: nuevoId(),
    numero: numeroRecibo,
    fecha: new Date().toISOString(),
    tienda: estado.ajustes.storeName,
    items: calculo.lineas.map((linea) => ({
      productId: linea.item.productId,
      nombre: linea.item.nombre,
      unidad: linea.item.unidad,
      precio: linea.item.precio,
      cantidad: linea.item.cantidad,
      tasa: linea.tasa,
      costo: Number(linea.item.costo) || 0,
      base: linea.base2,
      descuento: redondear(linea.descuento + linea.parteGlobal),
      impuesto: linea.impuesto,
      total: linea.total
    })),
    subtotal: calculo.subtotal,
    descuento: calculo.descuentoTotal,
    impuestos: calculo.impuestos,
    totalImpuesto: calculo.totalImpuesto,
    total: calculo.total,
    metodo: estado.metodoPago,
    recibido,
    cambio,
    ganancia: calculo.ganancia,
    tieneCosto: calculo.tieneCosto
  };

  boton.disabled = true;
  try {
    await dbGuardar('sales', venta);
  } catch (error) {
    alert('No se pudo guardar la venta:\n' + (error.message || error));
    boton.disabled = false;
    return;
  }
  boton.disabled = false;

  try {
    await guardarAjuste('nextReceiptNumber', numeroRecibo + 1);
  } catch (error) {
    console.warn('No se pudo avanzar el consecutivo de recibos:', error);
  }

  estado.carrito = carritoVacio();
  guardarCarritoLocal();
  cerrarModal($('#modal-pago'));
  renderTodo();
  mostrarRecibo(venta);
  if (navigator.vibrate) navigator.vibrate([12, 40, 12]);
}

/** Pinta el recibo en el modal y en la zona de impresión. */
function mostrarRecibo(venta, historial = false) {
  estado.ultimoRecibo = venta;
  estado.reciboHistorial = historial;
  ocultarAviso();
  const html = htmlRecibo(venta);
  $('#recibo-contenido').innerHTML = html;
  $('#print-area').innerHTML = html;
  $('#titulo-recibo').textContent = etiquetaRecibo(venta);
  $('#btn-imprimir').textContent = historial ? 'Reimprimir' : 'Imprimir';
  $('#btn-anular-venta').hidden = !historial || !!venta.anulada;
  $('#btn-cerrar-recibo').textContent = historial ? 'Cerrar' : 'Nueva venta';
  abrirModal('modal-recibo');
}

/** HTML del recibo. */
function htmlRecibo(venta) {
  const tasas = Object.keys(venta.impuestos || {})
    .map(Number)
    .filter((tasa) => venta.impuestos[tasa] > 0)
    .sort((a, b) => a - b);

  const filas = venta.items.map((item) => `
    <div class="recibo-linea">
      <div class="desc">
        ${escapar(item.nombre)}
        <small>${cantidadTexto(item.cantidad, item.unidad)} × ${dinero(item.precio)}${item.descuento > 0 ? ` · Dto. ${dinero(item.descuento)}` : ''}</small>
      </div>
      <div class="monto">${dinero(item.base)}</div>
    </div>`).join('');

  const filasTasas = tasas.map((tasa) => `
    <div class="kv"><span>ITBMS ${tasa}%</span><span>${dinero(venta.impuestos[tasa])}</span></div>
  `).join('');

  const filasEfectivo = venta.metodo === 'efectivo' ? `
    <div class="kv"><span>Efectivo recibido</span><span>${dinero(venta.recibido)}</span></div>
    <div class="kv"><span>Cambio</span><span>${dinero(venta.cambio)}</span></div>
  ` : '';

  const marcaAnulada = venta.anulada ? `
    <div class="recibo-anulada">
      <strong>VENTA ANULADA</strong>
      <span>${fechaCorta(venta.anuladaFecha || venta.fecha)} · ${escapar(venta.motivoAnulacion || 'Sin motivo')}</span>
    </div>
  ` : '';

  return `
    <div class="recibo">
      <div class="recibo-encabezado">
        <h3>${escapar(venta.tienda || estado.ajustes.storeName)}</h3>
        <p>${fechaCorta(venta.fecha)} · ${horaCorta(venta.fecha)}</p>
        <p>${etiquetaRecibo(venta)}</p>
      </div>
      ${marcaAnulada}
      ${filas}
      <div class="recibo-totales">
        <div class="kv"><span>Subtotal</span><span>${dinero(venta.subtotal)}</span></div>
        ${venta.descuento > 0 ? `<div class="kv"><span>Descuentos</span><span>-${dinero(venta.descuento)}</span></div>` : ''}
        ${filasTasas}
        <div class="kv total"><span>Total</span><span>${dinero(venta.total)}</span></div>
        <div class="kv"><span>Pago</span><span>${etiquetaMetodo(venta.metodo)}</span></div>
        ${filasEfectivo}
      </div>
      <p class="recibo-pie">${venta.anulada ? 'Recibo anulado' : '¡Gracias por su compra!'}</p>
    </div>`;
}

/** Recibo en texto plano para compartir por WhatsApp u otra app. */
function textoRecibo(venta) {
  const lineas = [
    venta.tienda || estado.ajustes.storeName,
    `${fechaCorta(venta.fecha)} ${horaCorta(venta.fecha)}`,
    etiquetaRecibo(venta),
    ''
  ];

  if (venta.anulada) {
    lineas.push(`*** VENTA ANULADA: ${venta.motivoAnulacion || 'Sin motivo'} ***`);
    lineas.push('');
  }

  venta.items.forEach((item) => {
    const descuento = item.descuento > 0 ? ` (dto. ${dinero(item.descuento)})` : '';
    lineas.push(`${cantidadTexto(item.cantidad, item.unidad)} × ${item.nombre} — ${dinero(item.base)}${descuento}`);
  });

  lineas.push('');
  lineas.push(`Subtotal: ${dinero(venta.subtotal)}`);
  if (venta.descuento > 0) lineas.push(`Descuento: -${dinero(venta.descuento)}`);
  Object.keys(venta.impuestos || {}).map(Number).filter((t) => venta.impuestos[t] > 0).sort((a, b) => a - b)
    .forEach((tasa) => lineas.push(`ITBMS ${tasa}%: ${dinero(venta.impuestos[tasa])}`));
  lineas.push(`TOTAL: ${dinero(venta.total)}`);
  lineas.push(`Pago: ${etiquetaMetodo(venta.metodo)}`);
  if (venta.metodo === 'efectivo') {
    lineas.push(`Recibido: ${dinero(venta.recibido)}`);
    lineas.push(`Cambio: ${dinero(venta.cambio)}`);
  }
  lineas.push('');
  lineas.push(venta.anulada ? 'Recibo anulado.' : '¡Gracias por su compra!');

  return lineas.join('\n');
}

/** Imprime el último recibo. */
function imprimirRecibo() {
  if (!estado.ultimoRecibo) return;
  $('#print-area').innerHTML = htmlRecibo(estado.ultimoRecibo);
  window.print();
}

/** Comparte el recibo (o lo copia si no hay menú de compartir). */
async function compartirRecibo() {
  if (!estado.ultimoRecibo) return;
  const texto = textoRecibo(estado.ultimoRecibo);

  if (navigator.share) {
    try {
      await navigator.share({ title: 'Recibo de compra', text: texto });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }

  try {
    await navigator.clipboard.writeText(texto);
    aviso('Recibo copiado. Puedes pegarlo en WhatsApp.');
  } catch (error) {
    alert(texto);
  }
}

/* =============================================================
   8. VENTAS EN ESPERA
   ============================================================= */

/** Guarda la venta actual como pausada. */
async function ponerEnEspera() {
  if (!estado.carrito.items.length) {
    aviso('No hay productos en la venta');
    return;
  }

  const registro = {
    id: nuevoId(),
    fecha: new Date().toISOString(),
    carrito: JSON.parse(JSON.stringify(estado.carrito))
  };

  try {
    await dbGuardar('held', registro);
  } catch (error) {
    alert('No se pudo guardar la venta en espera:\n' + (error.message || error));
    return;
  }

  estado.carrito = carritoVacio();
  guardarCarritoLocal();
  await cargarEnEspera();
  cerrarModal($('#modal-carrito'));
  renderTodo();
  aviso('Venta puesta en espera');
}

/** Abre la lista de ventas pausadas. */
function abrirEspera() {
  renderEspera();
  abrirModal('modal-espera');
}

/** Dibuja la lista de ventas en espera. */
function renderEspera() {
  const contenedor = $('#lista-espera');
  if (!estado.enEspera.length) {
    contenedor.innerHTML = '<p class="vacio">No hay ventas en espera.<br>Cuando estés atendiendo a alguien y necesites pausar, usa “Poner en espera”.</p>';
    return;
  }

  contenedor.innerHTML = estado.enEspera.map((registro) => {
    const calculo = calcularCarrito(registro.carrito);
    const cantidad = registro.carrito.items.length;
    return `
      <div class="espera-item" data-id="${registro.id}">
        <div class="datos">
          <strong>${cantidad} producto${cantidad === 1 ? '' : 's'} · ${dinero(calculo.total)}</strong>
          <span>${fechaCorta(registro.fecha)} · ${horaCorta(registro.fecha)}</span>
        </div>
        <button type="button" class="btn btn-primario btn-sm" data-accion="recuperar">Recuperar</button>
        <button type="button" class="icono-btn peligro" data-accion="eliminar" aria-label="Eliminar venta en espera">
          <svg aria-hidden="true"><use href="#i-basura"/></svg>
        </button>
      </div>`;
  }).join('');
}

/** Acciones de la lista de ventas en espera. */
async function manejarAccionEspera(evento) {
  const boton = evento.target.closest('button[data-accion]');
  if (!boton) return;
  const fila = boton.closest('[data-id]');
  const id = fila.dataset.id;

  if (boton.dataset.accion === 'recuperar') {
    await recuperarEspera(id);
  } else if (boton.dataset.accion === 'eliminar') {
    const registro = estado.enEspera.find((r) => r.id === id);
    if (!registro) return;
    if (!confirm('¿Eliminar esta venta en espera? No se guardará como venta.')) return;
    await dbBorrar('held', id);
    await cargarEnEspera();
    renderEspera();
    actualizarCarritoUI();
    aviso('Venta en espera eliminada');
  }
}

/** Recupera una venta pausada al carrito actual. */
async function recuperarEspera(id) {
  const registro = estado.enEspera.find((r) => r.id === id);
  if (!registro) return;

  if (estado.carrito.items.length && !confirm('La venta actual se reemplazará por la venta en espera. ¿Continuar?')) {
    return;
  }

  estado.carrito = normalizarCarrito(registro.carrito);
  const cambios = sincronizarCarritoConCatalogo();
  guardarCarritoLocal();
  await dbBorrar('held', id);
  await cargarEnEspera();
  cerrarModal($('#modal-espera'));
  renderTodo();
  abrirCarrito();
  if (cambios.length) {
    aviso(`Precios actualizados: ${resumenNombres(cambios)}`, 4500);
  } else {
    aviso('Venta recuperada');
  }
}

/* =============================================================
   9. PRODUCTOS
   ============================================================= */

/** Dibuja la lista de productos de gestión. */
function renderProductos() {
  const busqueda = normalizar(estado.busquedaProductos);
  let productos = estado.productos;
  if (busqueda) {
    productos = productos.filter((p) =>
      normalizar(p.nombre).includes(busqueda) || normalizar(nombreCategoria(p.categoriaId)).includes(busqueda)
    );
  }

  $('#lista-productos').innerHTML = productos.map((producto) => `
    <div class="fila-producto" data-id="${producto.id}">
      <div class="miniatura">${fotoProducto(producto)}</div>
      <div class="fila-info">
        <strong>${escapar(producto.nombre)}</strong>
        <span>${dinero(producto.precio)} · ${escapar(nombreCategoria(producto.categoriaId))} · ${producto.tasa}% ITBMS</span>
      </div>
      <div class="fila-acciones">
        <button type="button" class="icono-btn" data-accion="editar" aria-label="Editar ${escapar(producto.nombre)}">
          <svg aria-hidden="true"><use href="#i-lapiz"/></svg>
        </button>
        <button type="button" class="icono-btn peligro" data-accion="eliminar" aria-label="Eliminar ${escapar(producto.nombre)}">
          <svg aria-hidden="true"><use href="#i-basura"/></svg>
        </button>
      </div>
    </div>
  `).join('');

  const vacio = $('#productos-vacio');
  if (!estado.productos.length) {
    vacio.hidden = false;
    vacio.textContent = 'No hay productos todavía. Toca “+ Nuevo” para crear el primero.';
  } else if (!productos.length) {
    vacio.hidden = false;
    vacio.textContent = 'No se encontraron productos con esa búsqueda.';
  } else {
    vacio.hidden = true;
  }
}

/** Muestra u oculta el botón para borrar productos de ejemplo. */
function actualizarBotonEjemplos() {
  $('#btn-borrar-ejemplos').hidden = !estado.productos.some((p) => p.ejemplo);
}

/** Abre el formulario para un producto nuevo. */
function abrirProductoNuevo() {
  if (!estado.categorias.length) {
    alert('Primero crea al menos una categoría.');
    abrirCategorias();
    return;
  }

  productoEditando = null;
  fotoActual = null;
  tasaManual = false;
  $('#prod-titulo').textContent = 'Nuevo producto';
  $('#form-producto').reset();
  llenarSelectCategorias();
  $('#prod-categoria').value = estado.categorias[0].id;
  $('#prod-tasa').value = String(estado.categorias[0].tasa);
  actualizarFotoPreview();
  actualizarEtiquetaPrecio();
  abrirModal('modal-producto');
}

/** Abre el formulario para editar un producto existente. */
function abrirProductoEditar(id) {
  const producto = estado.productos.find((p) => p.id === id);
  if (!producto) return;

  productoEditando = producto;
  fotoActual = producto.foto || null;
  tasaManual = true;
  $('#prod-titulo').textContent = 'Editar producto';
  $('#form-producto').reset();
  llenarSelectCategorias();
  $('#prod-nombre').value = producto.nombre;
  $('#prod-categoria').value = producto.categoriaId;
  $('#prod-unidad').value = producto.unidad;
  $('#prod-precio').value = producto.precio;
  $('#prod-costo').value = producto.costo || '';
  $('#prod-tasa').value = String(producto.tasa);
  actualizarFotoPreview();
  actualizarEtiquetaPrecio();
  abrirModal('modal-producto');
}

/** Llena el select de categorías conservando la selección actual. */
function llenarSelectCategorias() {
  const select = $('#prod-categoria');
  const actual = select.value;
  select.innerHTML = estado.categorias
    .map((c) => `<option value="${c.id}">${escapar(c.nombre)} (${c.tasa}%)</option>`)
    .join('');
  if (actual && estado.categorias.some((c) => c.id === actual)) select.value = actual;
}

/** Repinta la vista previa de la foto del producto. */
function actualizarFotoPreview() {
  const contenedor = $('#prod-foto-preview');
  contenedor.innerHTML = fotoActual
    ? `<img src="${fotoActual}" alt="Foto del producto">`
    : '<span>Sin foto</span>';
  $('#btn-quitar-foto').hidden = !fotoActual;
}

/** Convierte la foto elegida a una imagen pequeña (~300 px). */
function reducirImagen(archivo) {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();

    lector.onload = () => {
      const imagen = new Image();
      imagen.onload = () => {
        const maximo = 300;
        const escala = Math.min(1, maximo / Math.max(imagen.width, imagen.height));
        const ancho = Math.max(1, Math.round(imagen.width * escala));
        const alto = Math.max(1, Math.round(imagen.height * escala));

        const lienzo = document.createElement('canvas');
        lienzo.width = ancho;
        lienzo.height = alto;
        const contexto = lienzo.getContext('2d');
        contexto.fillStyle = '#ffffff';
        contexto.fillRect(0, 0, ancho, alto);
        contexto.drawImage(imagen, 0, 0, ancho, alto);

        resolve(lienzo.toDataURL('image/jpeg', 0.72));
      };
      imagen.onerror = () => reject(new Error('La imagen no se pudo abrir'));
      imagen.src = lector.result;
    };

    lector.onerror = () => reject(new Error('No se pudo leer el archivo'));
    lector.readAsDataURL(archivo);
  });
}

/** Procesa el archivo de foto elegido o tomado con la cámara. */
async function manejarArchivoFoto(input) {
  const archivo = input.files && input.files[0];
  input.value = '';
  if (!archivo) return;

  try {
    fotoActual = await reducirImagen(archivo);
    actualizarFotoPreview();
  } catch (error) {
    alert('No se pudo usar la foto:\n' + (error.message || error));
  }
}

/** Guarda (crea o actualiza) el producto del formulario. */
async function guardarProducto(evento) {
  evento.preventDefault();

  const nombre = $('#prod-nombre').value.trim();
  const categoriaId = $('#prod-categoria').value;
  const unidad = $('#prod-unidad').value;
  const precioTexto = $('#prod-precio').value.trim();
  const costoTexto = $('#prod-costo').value.trim();
  const tasa = Number($('#prod-tasa').value);
  const precio = numero(precioTexto);
  const costo = numero(costoTexto);

  if (!nombre) { alert('Escribe el nombre del producto.'); return; }
  if (!estado.categorias.some((c) => c.id === categoriaId)) { alert('Selecciona una categoría válida.'); return; }
  if (precioTexto === '' || precio < 0) { alert('Escribe un precio de venta válido (no negativo).'); return; }
  if (costoTexto !== '' && costo < 0) { alert('El costo no puede ser negativo.'); return; }
  if (![0, 7, 10, 15].includes(tasa)) { alert('Selecciona una tasa de ITBMS válida.'); return; }

  const duplicado = estado.productos.find((p) =>
    p.id !== productoEditando?.id && normalizar(p.nombre) === normalizar(nombre)
  );
  if (duplicado) {
    alert(`Ya existe un producto llamado “${duplicado.nombre}”.`);
    return;
  }

  const producto = {
    id: productoEditando?.id || nuevoId(),
    nombre,
    categoriaId,
    unidad,
    precio: redondear(precio),
    costo: costoTexto === '' ? 0 : redondear(costo),
    tasa,
    foto: fotoActual,
    ejemplo: false,
    creado: productoEditando?.creado || new Date().toISOString()
  };

  try {
    await dbGuardar('products', producto);
  } catch (error) {
    alert('No se pudo guardar el producto:\n' + (error.message || error));
    return;
  }

  await cargarProductos();
  const cambiosEnCarrito = sincronizarCarritoConCatalogo();
  productoEditando = null;
  cerrarModal($('#modal-producto'));
  renderVenta();
  renderProductos();
  actualizarBotonEjemplos();
  aviso(cambiosEnCarrito.length ? 'Producto guardado; carrito actualizado' : 'Producto guardado');
}

/** Elimina un producto con confirmación. */
async function eliminarProducto(id) {
  const producto = estado.productos.find((p) => p.id === id);
  if (!producto) return;
  if (!confirm(`¿Eliminar “${producto.nombre}”?\nEsta acción no se puede deshacer.`)) return;

  try {
    await dbBorrar('products', id);
  } catch (error) {
    alert('No se pudo eliminar el producto:\n' + (error.message || error));
    return;
  }
  await cargarProductos();
  renderVenta();
  renderProductos();
  actualizarBotonEjemplos();
  aviso('Producto eliminado');
}

/** Borra los productos de ejemplo (no toca los propios). */
async function borrarEjemplos() {
  const ejemplos = estado.productos.filter((p) => p.ejemplo);
  if (!ejemplos.length) return;
  if (!confirm(`Se quitarán ${ejemplos.length} productos de ejemplo.\nTus productos propios no se tocan. ¿Continuar?`)) return;

  try {
    for (const producto of ejemplos) await dbBorrar('products', producto.id);
  } catch (error) {
    alert('No se pudieron borrar los ejemplos:\n' + (error.message || error));
    return;
  }

  await cargarProductos();
  renderVenta();
  renderProductos();
  actualizarBotonEjemplos();
  aviso('Productos de ejemplo eliminados');
}

/** Actualiza la etiqueta del precio según la unidad. */
function actualizarEtiquetaPrecio() {
  const unidad = $('#prod-unidad').value;
  $('#prod-precio-label').textContent = unidad === 'unidad'
    ? 'Precio de venta'
    : `Precio por ${unidad === 'libra' ? 'libra' : 'kg'}`;
}

/** Hereda la tasa de ITBMS de la categoría (solo en productos nuevos). */
function heredarTasaCategoria() {
  if (productoEditando || tasaManual) return;
  const categoria = estado.categorias.find((c) => c.id === $('#prod-categoria').value);
  if (categoria) $('#prod-tasa').value = String(categoria.tasa);
}

/* =============================================================
   10. CATEGORÍAS
   ============================================================= */

/** Abre el modal de categorías. */
function abrirCategorias() {
  resetFormCategoria();
  renderCategorias();
  abrirModal('modal-categorias');
}

/** Dibuja la lista de categorías. */
function renderCategorias() {
  const contenedor = $('#lista-categorias');
  if (!estado.categorias.length) {
    contenedor.innerHTML = '<p class="vacio">No hay categorías.</p>';
    return;
  }

  contenedor.innerHTML = estado.categorias.map((categoria) => {
    const cantidad = estado.productos.filter((p) => p.categoriaId === categoria.id).length;
    return `
      <div class="fila-producto" data-id="${categoria.id}">
        <div class="fila-info">
          <strong>${escapar(categoria.nombre)}</strong>
          <span>ITBMS ${categoria.tasa}% · ${cantidad} producto${cantidad === 1 ? '' : 's'}</span>
        </div>
        <div class="fila-acciones">
          <button type="button" class="icono-btn" data-accion="editar" aria-label="Editar categoría">
            <svg aria-hidden="true"><use href="#i-lapiz"/></svg>
          </button>
          <button type="button" class="icono-btn peligro" data-accion="eliminar" aria-label="Eliminar categoría">
            <svg aria-hidden="true"><use href="#i-basura"/></svg>
          </button>
        </div>
      </div>`;
  }).join('');
}

/** Limpia el formulario de categorías. */
function resetFormCategoria() {
  categoriaEditando = null;
  $('#form-categoria').reset();
  $('#cat-tasa').value = '0';
  $('#btn-cat-guardar').textContent = 'Agregar categoría';
  $('#btn-cat-cancelar').hidden = true;
}

/** Crea o actualiza una categoría. */
async function guardarCategoria(evento) {
  evento.preventDefault();

  const nombre = $('#cat-nombre').value.trim();
  const tasa = Number($('#cat-tasa').value);
  if (!nombre) { alert('Escribe el nombre de la categoría.'); return; }
  if (![0, 7, 10, 15].includes(tasa)) { alert('Selecciona una tasa válida.'); return; }

  const duplicada = estado.categorias.find((c) =>
    c.id !== categoriaEditando && normalizar(c.nombre) === normalizar(nombre)
  );
  if (duplicada) {
    alert(`Ya existe una categoría llamada “${duplicada.nombre}”.`);
    return;
  }

  const categoria = {
    id: categoriaEditando || nuevoId(),
    nombre,
    tasa
  };

  try {
    await dbGuardar('categories', categoria);
  } catch (error) {
    alert('No se pudo guardar la categoría:\n' + (error.message || error));
    return;
  }

  await cargarCategorias();
  resetFormCategoria();
  renderCategorias();
  renderVenta();
  renderProductos();
  aviso('Categoría guardada');
}

/** Prepara el formulario para editar una categoría. */
function editarCategoria(id) {
  const categoria = estado.categorias.find((c) => c.id === id);
  if (!categoria) return;

  categoriaEditando = id;
  $('#cat-nombre').value = categoria.nombre;
  $('#cat-tasa').value = String(categoria.tasa);
  $('#btn-cat-guardar').textContent = 'Guardar cambios';
  $('#btn-cat-cancelar').hidden = false;
  $('#modal-categorias .hoja-cuerpo').scrollTop = 0;
}

/** Elimina una categoría sin productos. */
async function eliminarCategoria(id) {
  const categoria = estado.categorias.find((c) => c.id === id);
  if (!categoria) return;

  const usados = estado.productos.filter((p) => p.categoriaId === id).length;
  if (usados > 0) {
    alert(`No puedes eliminar “${categoria.nombre}” porque tiene ${usados} producto${usados === 1 ? '' : 's'}.\nCambia esos productos a otra categoría primero.`);
    return;
  }
  if (!confirm(`¿Eliminar la categoría “${categoria.nombre}”?`)) return;

  try {
    await dbBorrar('categories', id);
  } catch (error) {
    alert('No se pudo eliminar la categoría:\n' + (error.message || error));
    return;
  }

  if (estado.filtroCategoria === id) estado.filtroCategoria = 'todas';
  if (categoriaEditando === id) resetFormCategoria();
  await cargarCategorias();
  renderCategorias();
  renderVenta();
  renderProductos();
  aviso('Categoría eliminada');
}

/** Acciones de la lista de categorías. */
function manejarAccionCategoria(evento) {
  const boton = evento.target.closest('button[data-accion]');
  if (!boton) return;
  const fila = boton.closest('[data-id]');
  if (boton.dataset.accion === 'editar') editarCategoria(fila.dataset.id);
  if (boton.dataset.accion === 'eliminar') eliminarCategoria(fila.dataset.id);
}

/* =============================================================
   11. IMPORTAR / EXPORTAR CSV
   ============================================================= */

/** Escapa un campo para CSV. */
function campoCSV(valor) {
  const texto = String(valor ?? '');
  return /[",\r\n]/.test(texto) ? '"' + texto.replace(/"/g, '""') + '"' : texto;
}

/** Exporta todos los productos a CSV (abre en Excel o Sheets). */
function exportarCSV() {
  if (!estado.productos.length) {
    aviso('No hay productos para exportar');
    return;
  }

  const filas = [['nombre', 'categoria', 'unidad', 'precio', 'itbms', 'costo']];
  estado.productos.forEach((producto) => {
    filas.push([
      producto.nombre,
      nombreCategoria(producto.categoriaId),
      producto.unidad,
      Number(producto.precio).toFixed(2),
      producto.tasa,
      Number(producto.costo || 0).toFixed(2)
    ]);
  });

  const contenido = '\uFEFF' + filas.map((fila) => fila.map(campoCSV).join(',')).join('\r\n');
  descargar(`productos-${fechaArchivo()}.csv`, contenido, 'text/csv;charset=utf-8');
  aviso('CSV exportado');
}

/**
 * Parser CSV sencillo: soporta comas o punto y coma como separador,
 * campos entre comillas y saltos de línea dentro de comillas.
 */
function parsearCSV(texto) {
  const primeraLinea = texto.split(/\r?\n/)[0] || '';
  const comas = (primeraLinea.match(/,/g) || []).length;
  const puntoYComas = (primeraLinea.match(/;/g) || []).length;
  const separador = puntoYComas > comas ? ';' : ',';

  const filas = [];
  let fila = [];
  let campo = '';
  let entreComillas = false;

  for (let i = 0; i < texto.length; i += 1) {
    const caracter = texto[i];

    if (entreComillas) {
      if (caracter === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i += 1;
        } else {
          entreComillas = false;
        }
      } else {
        campo += caracter;
      }
      continue;
    }

    if (caracter === '"') {
      entreComillas = true;
    } else if (caracter === separador) {
      fila.push(campo);
      campo = '';
    } else if (caracter === '\n') {
      fila.push(campo);
      filas.push(fila);
      fila = [];
      campo = '';
    } else if (caracter !== '\r') {
      campo += caracter;
    }
  }

  if (campo !== '' || fila.length) {
    fila.push(campo);
    filas.push(fila);
  }

  return filas.filter((f) => f.some((valor) => String(valor).trim() !== ''));
}

/** Normaliza el texto de una unidad a unidad / libra / kg. */
function normalizarUnidad(valor) {
  const texto = normalizar(valor);
  if (['libra', 'libras', 'lb', 'lbs'].includes(texto)) return 'libra';
  if (['kg', 'kilo', 'kilos', 'kilogramo', 'kilogramos'].includes(texto)) return 'kg';
  return 'unidad';
}

/** Devuelve el id de una categoría por nombre, creándola si no existe. */
async function obtenerCategoriaId(nombre, tasa) {
  const existente = estado.categorias.find((c) => normalizar(c.nombre) === normalizar(nombre));
  if (existente) return existente.id;

  const categoria = { id: nuevoId(), nombre, tasa };
  await dbGuardar('categories', categoria);
  estado.categorias.push(categoria);
  return categoria.id;
}

/**
 * Importa productos desde un CSV.
 * - Siempre crea los productos nuevos.
 * - Si actualizarExistentes es true, actualiza precio, ITBMS y costo
 *   de los productos que ya existen (buscados por nombre normalizado).
 * Devuelve el resumen de la operación.
 */
async function importarProductosCSV(texto, actualizarExistentes = false) {
  const filas = parsearCSV(texto.replace(/^\uFEFF/, ''));
  if (!filas.length) throw new Error('El archivo está vacío.');

  const encabezado = filas[0].map((valor) => normalizar(valor));
  let indices = { nombre: 0, categoria: 1, unidad: 2, precio: 3, itbms: 4, costo: 5 };
  let datos = filas;

  if (encabezado[0] === 'nombre') {
    indices = {
      nombre: encabezado.indexOf('nombre'),
      categoria: encabezado.indexOf('categoria'),
      unidad: encabezado.indexOf('unidad'),
      precio: encabezado.indexOf('precio'),
      itbms: encabezado.indexOf('itbms'),
      costo: encabezado.indexOf('costo')
    };
    datos = filas.slice(1);
  }

  if (indices.nombre < 0 || indices.precio < 0) {
    throw new Error('El CSV debe tener las columnas "nombre" y "precio".');
  }

  const tasasValidas = [0, 7, 10, 15];
  let creados = 0;
  let actualizados = 0;
  let omitidos = 0;
  let validas = 0;

  for (const fila of datos) {
    const nombre = String(fila[indices.nombre] ?? '').trim();
    const precioTexto = indices.precio >= 0 ? String(fila[indices.precio] ?? '').trim() : '';
    const precioNumero = parseFloat(precioTexto.replace(',', '.'));

    if (!nombre || precioTexto === '' || !Number.isFinite(precioNumero) || precioNumero < 0) {
      omitidos += 1;
      continue;
    }
    validas += 1;

    const tasaTexto = indices.itbms >= 0 ? String(fila[indices.itbms] ?? '').replace('%', '').trim() : '';
    const tasaValida = tasaTexto !== '' && tasasValidas.includes(Number(tasaTexto));
    const costoTexto = indices.costo >= 0 ? String(fila[indices.costo] ?? '').trim() : '';
    const existente = estado.productos.find((p) => normalizar(p.nombre) === normalizar(nombre));

    // Producto existente: solo se actualiza si el usuario lo confirmó.
    if (existente) {
      if (!actualizarExistentes) {
        omitidos += 1;
        continue;
      }

      const actualizado = {
        ...existente,
        precio: redondear(precioNumero),
        tasa: tasaValida ? Number(tasaTexto) : (Number(existente.tasa) || 0),
        costo: costoTexto === ''
          ? (Number(existente.costo) || 0)
          : redondear(Math.max(0, numero(costoTexto))),
        ejemplo: false
      };

      await dbGuardar('products', actualizado);
      const posicion = estado.productos.findIndex((p) => p.id === existente.id);
      if (posicion >= 0) estado.productos[posicion] = actualizado;
      actualizados += 1;
      continue;
    }

    // Producto nuevo.
    const nombreCategoriaTexto = String(fila[indices.categoria] ?? '').trim() || 'General';
    const categoriaExistente = estado.categorias.find(
      (c) => normalizar(c.nombre) === normalizar(nombreCategoriaTexto)
    );
    const tasa = tasaValida
      ? Number(tasaTexto)
      : (categoriaExistente ? categoriaExistente.tasa : 0);
    const categoriaId = await obtenerCategoriaId(nombreCategoriaTexto, tasa);

    const producto = {
      id: nuevoId(),
      nombre,
      categoriaId,
      unidad: normalizarUnidad(fila[indices.unidad] ?? ''),
      precio: redondear(precioNumero),
      costo: costoTexto === '' ? 0 : redondear(Math.max(0, numero(costoTexto))),
      tasa,
      foto: null,
      ejemplo: false,
      creado: new Date().toISOString()
    };

    await dbGuardar('products', producto);
    estado.productos.push(producto);
    creados += 1;
  }

  if (!validas) {
    throw new Error('No se encontraron filas válidas para importar. Revisa el archivo.');
  }

  await cargarCategorias();
  await cargarProductos();
  const cambiados = sincronizarCarritoConCatalogo();
  renderVenta();
  renderProductos();
  actualizarBotonEjemplos();

  return { creados, actualizados, omitidos, cambiados };
}

/** Procesa el archivo CSV elegido. */
async function importarCSVDesdeArchivo(evento) {
  const archivo = evento.target.files && evento.target.files[0];
  evento.target.value = '';
  if (!archivo) return;

  try {
    const texto = await archivo.text();
    const actualizarExistentes = confirm(
      '¿Actualizar precio, ITBMS y costo de los productos que ya existen?\n\n' +
      'Aceptar = actualizar · Cancelar = omitir los existentes.'
    );
    const resultado = await importarProductosCSV(texto, actualizarExistentes);

    const resumen = [
      'Importación terminada:',
      `• Creados: ${resultado.creados}`,
      `• Actualizados: ${resultado.actualizados}`,
      `• Omitidos: ${resultado.omitidos}`
    ];
    if (resultado.cambiados.length) {
      resumen.push(`• Carrito actualizado: ${resumenNombres(resultado.cambiados)}`);
    }
    alert(resumen.join('\n'));
    aviso('CSV importado');
  } catch (error) {
    alert('No se pudo importar el CSV:\n' + (error.message || error));
  }
}

/* =============================================================
   12. REPORTES Y CIERRE DE CAJA
   ============================================================= */

/** Inicio del período elegido (hoy, semana desde el lunes, mes). */
function inicioPeriodo(periodo) {
  const ahora = new Date();
  if (periodo === 'semana') {
    const diaSemana = (ahora.getDay() + 6) % 7; // lunes = 0
    return new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - diaSemana);
  }
  if (periodo === 'mes') {
    return new Date(ahora.getFullYear(), ahora.getMonth(), 1);
  }
  return new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
}

/** ¿La fecha cae en el mismo día que la referencia? */
function mismoDia(fecha, referencia) {
  const a = new Date(fecha);
  const b = new Date(referencia);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Carga todas las ventas (incluye las anuladas) desde IndexedDB. */
async function cargarVentas() {
  try {
    estado.ventas = await dbTodos('sales');
  } catch (error) {
    console.error('No se pudieron cargar las ventas:', error);
    estado.ventas = [];
  }
}

/** Ventas de hoy, de la más reciente a la más antigua. */
function ventasDeHoy() {
  return estado.ventas
    .filter((venta) => mismoDia(venta.fecha, new Date()))
    .sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
}

/** Abre la lista de ventas del día (incluye anuladas). */
async function abrirHistorialVentas() {
  await cargarVentas();
  renderListaVentasDia();
  abrirModal('modal-historial');
}

/** Dibuja la lista de ventas del día. */
function renderListaVentasDia() {
  const contenedor = $('#lista-ventas-dia');
  const ventas = ventasDeHoy();

  if (!ventas.length) {
    contenedor.innerHTML = '<p class="vacio">Todavía no hay ventas hoy.</p>';
    return;
  }

  contenedor.innerHTML = ventas.map((venta) => `
    <button type="button" class="venta-item ${venta.anulada ? 'anulada' : ''}" data-id="${venta.id}">
      <div class="datos">
        <strong>${etiquetaRecibo(venta)}</strong>
        <span>${horaCorta(venta.fecha)} · ${etiquetaMetodo(venta.metodo)}</span>
      </div>
      <div class="total">
        <span class="monto">${dinero(venta.total)}</span>
        ${venta.anulada ? '<small>Anulada</small>' : ''}
      </div>
    </button>
  `).join('');
}

/** Abre el recibo de una venta del historial. */
function manejarAccionHistorial(evento) {
  const boton = evento.target.closest('[data-id]');
  if (!boton) return;
  const venta = estado.ventas.find((v) => v.id === boton.dataset.id);
  if (venta) mostrarRecibo(venta, true);
}

/** Anula una venta conservando su registro y su motivo. */
async function anularVenta(id) {
  const venta = estado.ventas.find((v) => v.id === id) || await dbObtener('sales', id);
  if (!venta || venta.anulada) return;

  const motivo = prompt(`Motivo para anular el ${etiquetaRecibo(venta)} (texto corto):`);
  if (motivo === null) return;

  const motivoLimpio = motivo.trim().slice(0, 120);
  if (!motivoLimpio) {
    alert('Escribe un motivo para anular la venta.');
    return;
  }
  if (!confirm(`¿Anular ${etiquetaRecibo(venta)} por ${dinero(venta.total)}?\nDejará de contar en reportes, ITBMS y cierre de caja.`)) {
    return;
  }

  const ventaAnulada = {
    ...venta,
    anulada: true,
    anuladaFecha: new Date().toISOString(),
    motivoAnulacion: motivoLimpio
  };

  try {
    await dbGuardar('sales', ventaAnulada);
  } catch (error) {
    alert('No se pudo anular la venta:\n' + (error.message || error));
    return;
  }

  await renderReportes();
  renderListaVentasDia();
  mostrarRecibo(ventaAnulada, true);
  aviso('Venta anulada');
}

/** Dibuja la pantalla de reportes. */
async function renderReportes() {
  await cargarVentas();

  const inicio = inicioPeriodo(estado.periodo);
  const ventas = estado.ventas.filter((v) => !v.anulada && new Date(v.fecha) >= inicio);
  const totalVendido = redondear(ventas.reduce((suma, v) => suma + numero(v.total), 0));
  const cantidadVentas = ventas.length;
  const promedio = cantidadVentas ? redondear(totalVendido / cantidadVentas) : 0;

  $('#rep-total').textContent = dinero(totalVendido);
  $('#rep-ventas').textContent = cantidadVentas;
  $('#rep-ticket').textContent = dinero(promedio);

  const conCosto = ventas.filter((v) => v.tieneCosto);
  const ganancia = redondear(conCosto.reduce((suma, v) => suma + numero(v.ganancia), 0));
  const etiquetaGanancia = $('#rep-ganancia');
  etiquetaGanancia.textContent = conCosto.length ? dinero(ganancia) : '—';
  etiquetaGanancia.title = conCosto.length
    ? 'Solo incluye productos con costo registrado'
    : 'Registra el costo de tus productos para calcular la ganancia';

  // Aviso visible de productos vendidos sin costo: la ganancia es parcial.
  const sinCosto = new Set();
  ventas.forEach((venta) => {
    (venta.items || []).forEach((item) => {
      if (!(Number(item.costo) > 0)) sinCosto.add(item.productId || normalizar(item.nombre));
    });
  });
  const notaGanancia = $('#rep-ganancia-nota');
  notaGanancia.classList.toggle('aviso-ganancia', sinCosto.size > 0);
  if (sinCosto.size > 0) {
    notaGanancia.textContent = `Estimada: faltan costos en ${sinCosto.size} producto${sinCosto.size === 1 ? '' : 's'}.`;
  } else if (ventas.length) {
    notaGanancia.textContent = 'Ganancia calculada con todos los costos registrados.';
  } else {
    notaGanancia.textContent = 'Solo se suman los productos que tienen costo registrado.';
  }

  renderProductosMasVendidos(ventas);
  renderImpuestos(ventas);

  // El cierre de caja siempre es del día de hoy y excluye ventas anuladas.
  const ventasHoy = estado.ventas.filter((v) => !v.anulada && mismoDia(v.fecha, new Date()));
  efectivoHoyCache = redondear(ventasHoy
    .filter((v) => v.metodo === 'efectivo')
    .reduce((suma, v) => suma + numero(v.total), 0));
  $('#cierre-efectivo').textContent = dinero(efectivoHoyCache);
  actualizarCierre();
}

/** Tabla de productos más vendidos del período. */
function renderProductosMasVendidos(ventas) {
  const acumulado = new Map();

  ventas.forEach((venta) => {
    (venta.items || []).forEach((item) => {
      const clave = `${item.productId || item.nombre}|${item.unidad}`;
      const previo = acumulado.get(clave) || {
        nombre: item.nombre,
        unidad: item.unidad,
        cantidad: 0,
        total: 0
      };
      previo.cantidad += numero(item.cantidad);
      previo.total += numero(item.base) || (numero(item.total) - numero(item.impuesto));
      acumulado.set(clave, previo);
    });
  });

  const top = Array.from(acumulado.values())
    .sort((a, b) => b.cantidad - a.cantidad)
    .slice(0, 10);

  $('#rep-top').innerHTML = top.map((item, indice) => `
    <div class="linea-reporte">
      <span class="pos">${indice + 1}</span>
      <span class="nombre">${escapar(item.nombre)}</span>
      <span class="valor">${cantidadTexto(item.cantidad, item.unidad)}<small>${dinero(item.total)}</small></span>
    </div>
  `).join('');
  $('#rep-top-vacio').hidden = top.length > 0;
}

/** Desglose de ITBMS cobrado por tasa. */
function renderImpuestos(ventas) {
  const tasas = {};
  ventas.forEach((venta) => {
    Object.entries(venta.impuestos || {}).forEach(([tasa, monto]) => {
      tasas[tasa] = redondear((tasas[tasa] || 0) + numero(monto));
    });
  });

  const filas = Object.keys(tasas)
    .map(Number)
    .filter((tasa) => tasas[tasa] > 0)
    .sort((a, b) => a - b);

  $('#rep-itbms').innerHTML = filas.map((tasa) => `
    <div class="linea-reporte">
      <span class="nombre">ITBMS ${tasa}%</span>
      <span class="valor">${dinero(tasas[tasa])}</span>
    </div>
  `).join('');
  $('#rep-itbms-vacio').hidden = filas.length > 0;
  $('#rep-itbms-nota').hidden = estado.ajustes.taxEnabled || filas.length > 0;
}

/** Recalcula el cierre de caja con el efectivo inicial y el contado. */
function actualizarCierre() {
  const inicial = Math.max(0, numero($('#cierre-inicial').value));
  const esperado = redondear(inicial + efectivoHoyCache);
  const contadoTexto = $('#cierre-contado').value.trim();
  const diferencia = $('#cierre-diferencia');

  $('#cierre-esperado').textContent = dinero(esperado);

  diferencia.classList.remove('positivo', 'negativo');
  if (!contadoTexto) {
    diferencia.textContent = '—';
    return;
  }

  const valor = redondear(numero(contadoTexto) - esperado);
  if (valor > 0) {
    diferencia.textContent = '+' + dinero(valor);
    diferencia.classList.add('positivo');
  } else if (valor < 0) {
    diferencia.textContent = '−' + dinero(Math.abs(valor));
    diferencia.classList.add('negativo');
  } else {
    diferencia.textContent = dinero(0);
  }
}

/* =============================================================
   13. AJUSTES Y RESPALDO
   ============================================================= */

/** Dibuja la pantalla de ajustes. */
function renderAjustes() {
  if (document.activeElement !== $('#ajuste-nombre')) {
    $('#ajuste-nombre').value = estado.ajustes.storeName || '';
  }
  $('#ajuste-itbms').checked = !!estado.ajustes.taxEnabled;
  $('#respaldo-info').textContent = textoUltimoRespaldo();
}

/** Texto que resume cuándo fue el último respaldo. */
function textoUltimoRespaldo() {
  if (!estado.ajustes.lastBackup) {
    return 'Aún no has hecho ningún respaldo.';
  }
  const dias = diasDesde(estado.ajustes.lastBackup);
  if (dias <= 0) return `Último respaldo: hoy a las ${horaCorta(estado.ajustes.lastBackup)}.`;
  return `Último respaldo: hace ${dias} día${dias === 1 ? '' : 's'} (${fechaCorta(estado.ajustes.lastBackup)}).`;
}

/** Guarda el nombre de la tienda. */
async function guardarNombreTienda() {
  const nombre = $('#ajuste-nombre').value.trim();
  if (!nombre) {
    alert('El nombre de la tienda no puede quedar vacío.');
    return;
  }
  await guardarAjuste('storeName', nombre);
  aplicarNombreTienda();
  renderAjustes();
  aviso('Nombre guardado');
}

/** Activa o desactiva el cobro de ITBMS. */
async function cambiarImpuesto(evento) {
  await guardarAjuste('taxEnabled', evento.target.checked);
  refrescarCarrito();
  renderVenta();
  if (estado.vista === 'reportes') renderReportes();
  aviso(evento.target.checked ? 'ITBMS activado' : 'ITBMS desactivado');
}

/** Muestra el recordatorio semanal de respaldo. */
function actualizarBannerRespaldo() {
  let oculto = false;
  try {
    oculto = sessionStorage.getItem(CLAVE_BANNER) === '1';
  } catch (error) {
    // sessionStorage puede fallar en modo privado; se ignora.
  }

  const referencia = estado.ajustes.lastBackup || estado.ajustes.firstUse;
  const necesita = diasDesde(referencia) >= 7;
  const tieneDatos = estado.productos.length > 0;
  $('#backup-banner').hidden = !(necesita && tieneDatos && !oculto);
}

/** Construye el contenido completo del respaldo. */
async function construirRespaldo() {
  const ventas = await dbTodos('sales');
  const datos = {
    app: 'abarroteria-pos',
    version: 1,
    exportado: new Date().toISOString(),
    ajustes: estado.ajustes,
    categorias: estado.categorias,
    productos: estado.productos,
    ventas,
    enEspera: estado.enEspera
  };

  return {
    datos,
    texto: JSON.stringify(datos, null, 2),
    nombre: `respaldo-abarroteria-${fechaArchivo()}.json`
  };
}

/** Marca el respaldo como hecho y reinicia el recordatorio semanal. */
async function marcarRespaldoHecho() {
  await guardarAjuste('lastBackup', new Date().toISOString());
  renderAjustes();
  actualizarBannerRespaldo();
}

/** Exporta todos los datos a un JSON (incluye fotos). */
async function exportarRespaldo() {
  try {
    const { texto, nombre } = await construirRespaldo();
    descargar(nombre, texto, 'application/json');
    await marcarRespaldoHecho();
    aviso('Respaldo exportado');
  } catch (error) {
    alert('No se pudo crear el respaldo:\n' + (error.message || error));
  }
}

/** Comparte el respaldo como archivo; si no se puede, lo descarga. */
async function compartirRespaldo() {
  try {
    const { texto, nombre } = await construirRespaldo();

    let archivo = null;
    try {
      archivo = new File([texto], nombre, { type: 'application/json' });
    } catch (error) {
      archivo = null;
    }

    let puedeCompartir = !!archivo && !!navigator.share;
    if (puedeCompartir && navigator.canShare) {
      try {
        puedeCompartir = navigator.canShare({ files: [archivo] });
      } catch (error) {
        puedeCompartir = false;
      }
    }

    if (puedeCompartir) {
      try {
        await navigator.share({
          files: [archivo],
          title: 'Respaldo de Abarrotería',
          text: 'Respaldo de datos del punto de venta'
        });
        await marcarRespaldoHecho();
        aviso('Respaldo compartido');
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
        // Si el menú de compartir falla, se descarga el archivo.
      }
    }

    descargar(nombre, texto, 'application/json');
    await marcarRespaldoHecho();
    aviso('Respaldo descargado');
  } catch (error) {
    alert('No se pudo compartir el respaldo:\n' + (error.message || error));
  }
}

/** Reemplaza todos los datos con un respaldo. */
async function restaurarRespaldo(datos) {
  await dbLimpiar('products');
  await dbLimpiar('categories');
  await dbLimpiar('sales');
  await dbLimpiar('held');
  await dbLimpiar('settings');

  for (const categoria of datos.categorias) {
    if (categoria && categoria.id) await dbGuardar('categories', categoria);
  }
  for (const producto of datos.productos) {
    if (producto && producto.id) await dbGuardar('products', producto);
  }
  for (const venta of datos.ventas || []) {
    if (venta && venta.id) await dbGuardar('sales', venta);
  }
  for (const registro of datos.enEspera || []) {
    if (registro && registro.id) await dbGuardar('held', registro);
  }

  const ajustes = Object.assign({}, AJUSTES_POR_DEFECTO, datos.ajustes || {});
  ajustes.lastBackup = new Date().toISOString();
  ajustes.seedDone = true;
  if (!ajustes.firstUse) ajustes.firstUse = new Date().toISOString();

  // El contador debe superar cualquier número de recibo ya existente.
  const ventasRespaldo = Array.isArray(datos.ventas) ? datos.ventas : [];
  const maxNumeroRecibo = ventasRespaldo.reduce(
    (maximo, venta) => Math.max(maximo, Number(venta?.numero) || 0),
    0
  );
  ajustes.nextReceiptNumber = Math.max(
    Math.floor(numero(ajustes.nextReceiptNumber) || 1),
    maxNumeroRecibo + 1
  );

  for (const [clave, valor] of Object.entries(ajustes)) {
    await dbGuardar('settings', { key: clave, value: valor });
  }

  estado.carrito = carritoVacio();
  estado.ultimoRecibo = null;
  estado.reciboHistorial = false;
  guardarCarritoLocal();

  await cargarAjustes();
  await cargarCategorias();
  await cargarProductos();
  await cargarEnEspera();

  aplicarNombreTienda();
  renderTodo();
  $$('.modal.abierto').forEach((modal) => cerrarModal(modal));
  if (estado.vista === 'reportes') renderReportes();
}

/** Procesa el archivo JSON de respaldo. */
async function importarRespaldoDesdeArchivo(evento) {
  const archivo = evento.target.files && evento.target.files[0];
  evento.target.value = '';
  if (!archivo) return;

  try {
    const datos = JSON.parse(await archivo.text());
    if (!datos || !Array.isArray(datos.categorias) || !Array.isArray(datos.productos)) {
      throw new Error('El archivo no parece un respaldo de Abarrotería.');
    }

    const totalVentas = Array.isArray(datos.ventas) ? datos.ventas.length : 0;
    const confirmado = confirm(
      `Este respaldo tiene ${datos.productos.length} productos y ${totalVentas} ventas.\n\n` +
      'Se reemplazarán TODOS los datos actuales. ¿Continuar?'
    );
    if (!confirmado) return;

    await restaurarRespaldo(datos);
    aviso('Respaldo restaurado');
  } catch (error) {
    alert('No se pudo importar el respaldo:\n' + (error.message || error));
  }
}

/** Abre el menú de instalación de Chrome. */
async function instalarApp() {
  if (!eventoInstalacion) {
    aviso('Usa el menú de Chrome → “Agregar a pantalla de inicio”.');
    return;
  }
  eventoInstalacion.prompt();
  try {
    await eventoInstalacion.userChoice;
  } catch (error) {
    // El usuario puede cerrar el diálogo; no pasa nada.
  }
  eventoInstalacion = null;
  $('#btn-instalar').hidden = true;
}

/* =============================================================
   14. MODALES Y EVENTOS
   ============================================================= */

/** Abre un modal por id. */
function abrirModal(id) {
  const modal = typeof id === 'string' ? document.getElementById(id) : id;
  if (!modal) return;
  modal.classList.add('abierto');
  modal.setAttribute('aria-hidden', 'false');
  const cuerpo = modal.querySelector('.hoja-cuerpo');
  if (cuerpo) cuerpo.scrollTop = 0;
  document.body.style.overflow = 'hidden';
}

/** Cierra un modal. */
function cerrarModal(modal) {
  if (!modal) return;
  if (modal.id === 'modal-recibo') estado.reciboHistorial = false;
  modal.classList.remove('abierto');
  modal.setAttribute('aria-hidden', 'true');
  if (!document.querySelector('.modal.abierto')) {
    document.body.style.overflow = '';
  }
}

/** Conecta todos los eventos de la interfaz. */
function conectarEventos() {
  // Navegación inferior
  $$('.nav button').forEach((boton) => {
    boton.addEventListener('click', () => cambiarVista(boton.dataset.vista));
  });

  // Pantalla de venta
  $('#buscar-venta').addEventListener('input', (evento) => {
    estado.busquedaVenta = evento.target.value;
    renderVenta();
  });
  $('#chips-categorias').addEventListener('click', (evento) => {
    const chip = evento.target.closest('[data-categoria]');
    if (!chip) return;
    estado.filtroCategoria = chip.dataset.categoria;
    renderVenta();
  });
  $('#grid-productos').addEventListener('click', (evento) => {
    const tarjeta = evento.target.closest('[data-producto]');
    if (tarjeta) agregarProducto(tarjeta.dataset.producto);
  });
  $('#btn-espera').addEventListener('click', abrirEspera);
  $('#btn-abrir-carrito').addEventListener('click', abrirCarrito);

  // Carrito
  $('#carrito-lineas').addEventListener('click', manejarAccionCarrito);
  $('#btn-descuento-global').addEventListener('click', () => abrirDescuento('global'));
  $('#btn-vaciar-carrito').addEventListener('click', vaciarCarrito);
  $('#btn-cobrar').addEventListener('click', abrirPago);
  $('#btn-poner-espera').addEventListener('click', ponerEnEspera);

  // Peso
  $('#form-peso').addEventListener('submit', aplicarPeso);
  $('#peso-input').addEventListener('input', actualizarSubtotalPeso);
  $$('[data-peso]').forEach((boton) => {
    boton.addEventListener('click', () => {
      $('#peso-input').value = boton.dataset.peso;
      actualizarSubtotalPeso();
    });
  });

  // Descuento
  $('#form-descuento').addEventListener('submit', aplicarDescuento);
  $('#desc-tipo').addEventListener('change', actualizarPreviewDescuento);
  $('#desc-valor').addEventListener('input', actualizarPreviewDescuento);
  $('#btn-desc-quitar').addEventListener('click', quitarDescuento);

  // Pago
  $('#metodos-pago').addEventListener('click', (evento) => {
    const boton = evento.target.closest('[data-metodo]');
    if (!boton) return;
    estado.metodoPago = boton.dataset.metodo;
    actualizarMetodoPagoUI();
  });
  $('#pago-recibido').addEventListener('input', () => {
    $('#error-pago').hidden = true;
    actualizarCambio();
  });
  $('#btn-pago-exacto').addEventListener('click', () => {
    $('#pago-recibido').value = calcularCarrito().total.toFixed(2);
    $('#error-pago').hidden = true;
    actualizarCambio();
  });
  $('#btn-confirmar-pago').addEventListener('click', confirmarCobro);

  // Recibo
  $('#btn-imprimir').addEventListener('click', imprimirRecibo);
  $('#btn-compartir').addEventListener('click', compartirRecibo);
  $('#btn-anular-venta').addEventListener('click', () => {
    if (estado.ultimoRecibo) anularVenta(estado.ultimoRecibo.id);
  });
  $('#btn-cerrar-recibo').addEventListener('click', () => {
    const eraHistorial = estado.reciboHistorial;
    cerrarModal($('#modal-recibo'));
    if (!eraHistorial) cambiarVista('venta');
  });

  // Productos
  $('#buscar-productos').addEventListener('input', (evento) => {
    estado.busquedaProductos = evento.target.value;
    renderProductos();
  });
  $('#btn-nuevo-producto').addEventListener('click', abrirProductoNuevo);
  $('#btn-categorias').addEventListener('click', abrirCategorias);
  $('#lista-productos').addEventListener('click', (evento) => {
    const boton = evento.target.closest('button[data-accion]');
    if (!boton) return;
    const fila = boton.closest('[data-id]');
    if (!fila) return;
    if (boton.dataset.accion === 'editar') abrirProductoEditar(fila.dataset.id);
    if (boton.dataset.accion === 'eliminar') eliminarProducto(fila.dataset.id);
  });
  $('#btn-borrar-ejemplos').addEventListener('click', borrarEjemplos);
  $('#btn-exportar-csv').addEventListener('click', exportarCSV);
  $('#btn-importar-csv').addEventListener('click', () => $('#file-csv').click());
  $('#file-csv').addEventListener('change', importarCSVDesdeArchivo);

  // Formulario de producto
  $('#btn-foto-camara').addEventListener('click', () => $('#file-foto-camara').click());
  $('#btn-foto-galeria').addEventListener('click', () => $('#file-foto-galeria').click());
  $('#file-foto-camara').addEventListener('change', (evento) => manejarArchivoFoto(evento.target));
  $('#file-foto-galeria').addEventListener('change', (evento) => manejarArchivoFoto(evento.target));
  $('#btn-quitar-foto').addEventListener('click', () => {
    fotoActual = null;
    actualizarFotoPreview();
  });
  $('#form-producto').addEventListener('submit', guardarProducto);
  $('#btn-cancelar-producto').addEventListener('click', () => cerrarModal($('#modal-producto')));
  $('#prod-unidad').addEventListener('change', actualizarEtiquetaPrecio);
  $('#prod-categoria').addEventListener('change', heredarTasaCategoria);
  $('#prod-tasa').addEventListener('change', () => { tasaManual = true; });

  // Categorías
  $('#form-categoria').addEventListener('submit', guardarCategoria);
  $('#lista-categorias').addEventListener('click', manejarAccionCategoria);
  $('#btn-cat-cancelar').addEventListener('click', resetFormCategoria);

  // Ventas en espera
  $('#lista-espera').addEventListener('click', manejarAccionEspera);

  // Reportes
  $('#btn-ventas-dia').addEventListener('click', abrirHistorialVentas);
  $('#lista-ventas-dia').addEventListener('click', manejarAccionHistorial);
  $('#periodo').addEventListener('click', (evento) => {
    const boton = evento.target.closest('[data-periodo]');
    if (!boton) return;
    estado.periodo = boton.dataset.periodo;
    $$('#periodo button').forEach((b) => b.classList.toggle('activo', b === boton));
    renderReportes();
  });
  $('#cierre-inicial').addEventListener('input', (evento) => {
    try {
      localStorage.setItem(CLAVE_CIERRE, evento.target.value);
    } catch (error) {
      // Si no se puede guardar, el cierre igual funciona.
    }
    actualizarCierre();
  });
  $('#cierre-contado').addEventListener('input', actualizarCierre);

  // Ajustes
  $('#btn-guardar-nombre').addEventListener('click', guardarNombreTienda);
  $('#ajuste-itbms').addEventListener('change', cambiarImpuesto);
  $('#btn-exportar-respaldo').addEventListener('click', exportarRespaldo);
  $('#btn-compartir-respaldo').addEventListener('click', compartirRespaldo);
  $('#btn-importar-respaldo').addEventListener('click', () => $('#file-respaldo').click());
  $('#file-respaldo').addEventListener('change', importarRespaldoDesdeArchivo);
  $('#btn-banner-respaldo').addEventListener('click', exportarRespaldo);
  $('#btn-banner-cerrar').addEventListener('click', () => {
    try {
      sessionStorage.setItem(CLAVE_BANNER, '1');
    } catch (error) {
      // Se ignora.
    }
    $('#backup-banner').hidden = true;
  });
  $('#btn-instalar').addEventListener('click', instalarApp);

  // Cierre genérico de modales (fondo, botones ✕ y Escape)
  document.addEventListener('click', (evento) => {
    const cerrar = evento.target.closest('[data-close]');
    if (!cerrar) return;
    const modal = cerrar.closest('.modal');
    if (modal) cerrarModal(modal);
  });
  document.addEventListener('keydown', (evento) => {
    if (evento.key !== 'Escape') return;
    const abiertos = $$('.modal.abierto');
    if (abiertos.length) cerrarModal(abiertos[abiertos.length - 1]);
  });
}

/** Carga el efectivo inicial guardado y lo pinta en el cierre. */
function cargarCierreLocal() {
  try {
    $('#cierre-inicial').value = localStorage.getItem(CLAVE_CIERRE) || '';
  } catch (error) {
    $('#cierre-inicial').value = '';
  }
}

/* =============================================================
   ARRANQUE
   ============================================================= */

async function iniciar() {
  try {
    db = await abrirDB();
    // Pide al navegador que no borre los datos por falta de espacio.
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(() => {});
    }
    await cargarAjustes();
    await cargarCategorias();
    await cargarProductos();
    await cargarEnEspera();
    cargarCarritoLocal();
    await prepararPrimerUso();
    // Por si el carrito se guardó antes de editar precios del catálogo.
    sincronizarCarritoConCatalogo();
  } catch (error) {
    console.error(error);
    alert('No se pudo iniciar la aplicación.\n\n' + (error.message || error));
    return;
  }

  conectarEventos();
  aplicarNombreTienda();
  actualizarFecha();
  cargarCierreLocal();
  renderTodo();
  registrarServiceWorker();

  // Si la app vuelve del segundo plano, refresca la fecha.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) actualizarFecha();
  });
}

document.addEventListener('DOMContentLoaded', iniciar);

// Chrome avisa cuando la app se puede instalar.
window.addEventListener('beforeinstallprompt', (evento) => {
  evento.preventDefault();
  eventoInstalacion = evento;
  const boton = document.getElementById('btn-instalar');
  if (boton) boton.hidden = false;
});
window.addEventListener('appinstalled', () => {
  eventoInstalacion = null;
  const boton = document.getElementById('btn-instalar');
  if (boton) boton.hidden = true;
});
