# Abarrotería — Punto de venta (PWA)

Aplicación de punto de venta sencilla para una abarrotería o minisúper.
Funciona **sin internet**, se instala en el celular Android y guarda todo
en el propio teléfono. Hecha con HTML, CSS y JavaScript puro (sin backend).

## Lo que incluye

- **Venta**: cuadrícula de productos con foto, búsqueda y filtros por categoría.
- Productos por unidad, libra o kilogramo.
- Descuentos por producto o al total (monto o porcentaje).
- Cobro en efectivo (con cambio), tarjeta o Yappy (solo etiqueta).
- Ventas en espera para atender a otra persona sin perder la venta.
- Recibo en pantalla, para imprimir o compartir por WhatsApp.
- **Historial del día** con número de recibo consecutivo (`#000123`),
  reimpresión, uso compartido y anulación con motivo.
- Las ventas anuladas se conservan tachadas en el historial, pero no
  cuentan en reportes, ITBMS ni cierre de caja.
- **Productos**: crear, editar y eliminar con foto tomada con la cámara o
  elegida de la galería. La foto se reduce automáticamente a ~300 px.
- Categorías con tasa de ITBMS por defecto.
- Importar y exportar productos en CSV, con opción de actualizar precios.
- **Reportes**: ventas de hoy, semana y mes; productos más vendidos;
  ITBMS por tasa; cierre de caja.
- **Ajustes**: nombre de la tienda, activar/desactivar ITBMS,
  respaldo completo en JSON (incluye fotos), opción de compartir el
  respaldo y recordatorio semanal.
- 15 productos de ejemplo la primera vez, con botón para borrarlos.

## Archivos

```
index.html      Pantallas de la app
style.css       Estilos (diseño móvil)
app.js          Toda la lógica, comentada en español
manifest.json   Datos para instalar la app en Android
sw.js           Service worker: permite funcionar sin internet
icons/          Iconos de la app
README.md       Este archivo
```

---

## 1. Probar en la PC

La app necesita abrirse desde un servidor local (no haciendo doble clic en
`index.html`), porque los service workers y la instalación PWA no funcionan
con `file://`.

### Opción A: Python (ya lo tienes instalado)

1. Abre una terminal en la carpeta del proyecto.
2. Ejecuta:

   ```bat
   python -m http.server 8080
   ```

3. Abre Chrome y entra a: <http://localhost:8080>

Para detener el servidor, presiona `Ctrl + C` en la terminal.

### Opción B: VS Code

Instala la extensión **Live Server**, haz clic derecho sobre `index.html`
y elige **Open with Live Server**.

### Qué probar en la PC

1. La primera vez deben aparecer **15 productos de ejemplo**.
2. Toca un producto normal (por ejemplo Coca-Cola) y luego otro por libra
   (por ejemplo Arroz): debe pedir el peso.
3. Abre la venta, aplica un descuento y cobra en efectivo.
4. Verifica que el recibo muestre subtotal, descuentos, ITBMS por tasa,
   total y cambio.
5. Entra a **Reportes** y comprueba que la venta aparece en “Hoy”.
6. Toca **Ventas del día**, abre un recibo y prueba **Anular venta**.
   Verifica que el total del día y el efectivo esperado bajen.
7. Recarga la página (F5): los datos deben seguir ahí.
8. Para probar sin internet: abre las herramientas de Chrome (F12),
   pestaña **Network**, marca **Offline** y recarga.

> En la PC los datos quedan en el navegador que uses. No se sincronizan
> con el celular. Para pasarlos, usa un respaldo JSON (Ajustes → Exportar
> o Compartir respaldo).

---

## 2. Instalar en el Android

### Publicar en GitHub Pages (recomendado)

GitHub Pages da una dirección **HTTPS**, necesaria para la cámara y para
instalar la app. En una cuenta gratuita el repositorio debe ser **público**
(no pongas contraseñas ni datos privados en el código).

1. Crea una cuenta en <https://github.com> si no tienes.
2. Crea un repositorio nuevo, por ejemplo `pos-abarroteria`, **público**.
3. Sube **el contenido** de esta carpeta a la raíz del repositorio:
   - `index.html`, `style.css`, `app.js`, `manifest.json`, `sw.js`
   - la carpeta `icons/` completa
   - **No** subas una carpeta extra encima: `index.html` debe quedar en la raíz.
4. En el repositorio entra a **Settings → Pages**.
5. En **Build and deployment** elige:
   - Source: **Deploy from a branch**
   - Branch: **main**
   - Folder: **/ (root)**
   - Guarda.
6. Espera 1 o 2 minutos. La dirección será:

   ```
   https://TU-USUARIO.github.io/pos-abarroteria/
   ```

7. Abre esa dirección en **Chrome para Android**.
8. Menú de Chrome (⋮) → **Instalar aplicación** (o **Agregar a pantalla
   de inicio**).
9. Abre la app desde el icono nuevo. Debe funcionar sin internet después
   de la primera carga.

### Alternativa más rápida: Netlify Drop

1. Entra a <https://app.netlify.com/drop>.
2. Arrastra la carpeta completa del proyecto.
3. Te dará una dirección HTTPS parecida a `https://algo.netlify.app`.
4. Ábrela en Chrome del Android e instálala igual que en GitHub Pages.

Esta opción es más rápida para probar, pero GitHub Pages es más fácil de
actualizar si luego quieres mantener el proyecto.

### Pasar los datos de la PC al celular

1. En la PC: **Ajustes → Exportar respaldo (JSON)** o **Compartir respaldo**.
2. Envía el archivo al celular (WhatsApp, correo, Google Drive…).
3. En el celular: **Ajustes → Importar respaldo** y elige el archivo.
4. Confirma que se reemplazarán los datos.

Las fotos viajan dentro del JSON. El CSV **no** incluye fotos.
El respaldo también guarda las ventas anuladas y el consecutivo de recibos.

---

## 3. Uso diario

### Vender

1. Toca los productos. Los que se venden por libra o kilo piden el peso.
2. Abre **Ver venta** para ajustar cantidades, aplicar descuentos o quitar algo.
3. **Cobrar** → elige efectivo, tarjeta o Yappy.
   - En efectivo escribe lo que recibiste; la app calcula el cambio.
4. Al confirmar se guarda la venta y aparece el recibo.
   - **Imprimir**: usa la impresión de Android (o Guardar como PDF).
   - **Compartir**: envía el recibo por WhatsApp u otra app.
5. Si necesitas atender a otra persona, usa **Poner en espera**.
   Recupérala con el botón **En espera (n)**. Si el precio, ITBMS o costo
   del producto cambió, la app lo actualiza y avisa con el nombre.

### Ventas del día y anulaciones

- En **Reportes → Ventas del día** aparece cada recibo con hora, total y
  método de pago.
- Toca una venta para ver el recibo. Desde ahí puedes **Reimprimir**,
  **Compartir** o **Anular venta**.
- Para anular se pide un motivo corto y una confirmación.
- La venta queda guardada con fecha y motivo, se ve tachada en el
  historial y deja de contar en reportes, ITBMS y cierre de caja.
- El número de recibo es consecutivo: `Recibo #000001`, `#000002`, etc.
  Los recibos antiguos conservan su código anterior.

### Productos

- **+ Nuevo**: nombre, foto, categoría, unidad, precio, costo e ITBMS.
- La foto se puede tomar en el momento o elegir de la galería.
- El **costo es opcional**: sirve para calcular la ganancia estimada.
- **Categorías**: crea categorías con su tasa de ITBMS por defecto.
  La tasa solo se hereda al crear un producto; después cada producto
  guarda la suya.
- **Borrar ejemplos**: elimina únicamente los 15 productos de ejemplo.
  No borra tus productos ni tus ventas.

### Cierre de caja

En **Reportes → Cierre de caja (hoy)**:

- Escribe el efectivo con el que abriste la caja.
- La app suma solo las ventas en efectivo **no anuladas** del día.
- Escribe el efectivo que contaste; muestra la diferencia (sobrante o
  faltante).

Es un cálculo informativo: no modifica ni borra ventas.

---

## 4. Datos importantes

- Todo se guarda en **IndexedDB**, dentro del navegador del teléfono.
- **No hay cuentas ni nube**: si se borran los datos de Chrome, se borra la
  app y su información. Por eso el respaldo semanal es importante.
- No uses el modo incógnito: al cerrarlo se borran los datos.
- El recordatorio de respaldo aparece cuando pasan 7 días desde el último
  respaldo (o desde el primer uso).
- Guarda el JSON en Google Drive, WhatsApp o en la computadora.
- Para cambiar de teléfono: exporta el respaldo e impórtalo en el nuevo.
- Las ventas anuladas no se borran: quedan en el historial con su motivo
  y no se cuentan en los reportes.
- No hay control de inventario ni códigos de barras: es a propósito para
  mantener la app simple.

---

## 5. ITBMS y ganancia

- Los precios se guardan **sin ITBMS**.
- Tasas disponibles: **0 %, 7 %, 10 % y 15 %**.
- Al crear un producto, la tasa se hereda de la categoría:
  - Alimentos y bebidas no alcohólicas: 0 %
  - Limpieza, higiene y otros no comestibles: 7 %
  - Bebidas alcohólicas: 10 %
  - Cigarrillos y tabaco: 15 %
- El descuento reduce la base antes de calcular el ITBMS de esa línea.
- El descuento al total se reparte proporcionalmente entre los productos.
- En el carrito y el recibo se muestra: subtotal, descuentos,
  ITBMS desglosado por tasa y total.
- **Ganancia estimada**: solo suma los productos que tienen costo
  registrado. Si un producto no tiene costo, no entra en ese cálculo.
  La ganancia es la venta sin ITBMS menos el costo.
- Si hay ventas con productos sin costo, debajo de la ganancia se muestra
  **“Estimada: faltan costos en X productos”**. La ganancia histórica usa
  el costo que tenía el producto al momento de la venta; registra el costo
  en Productos para que las próximas ventas ya salgan completas.

---

## 6. CSV de productos

Formato exportado (también se puede importar):

```csv
nombre,categoria,unidad,precio,itbms,costo
Arroz Diana 1 lb,Alimentos,libra,0.95,0,0.75
Jabón Protex,Limpieza e higiene,unidad,1.15,7,0.85
```

- `unidad`: `unidad`, `libra` o `kg`.
- `itbms`: `0`, `7`, `10` o `15`.
- `costo`: opcional.
- Se aceptan separadores `,` o `;` y decimales con punto o coma.
- Al importar, la app pregunta si debe **actualizar precio, ITBMS y costo**
  de los productos que ya existen (por nombre, sin importar mayúsculas ni
  tildes). Si dices que no, los existentes se omiten.
- Al final muestra cuántos se crearon, actualizaron y omitieron.
- Si la categoría no existe, se crea automáticamente.
- El CSV **no incluye fotos**; para eso usa el respaldo JSON.

Para editar el CSV en Excel: expórtalo desde la app, edítalo y guárdalo
como CSV. Evita cambiar los nombres de las columnas.

---

## 7. Actualizar la app publicada

1. Sube los archivos nuevos a GitHub (o arrastra la carpeta a Netlify).
2. Abre la app con internet y recárgala. Los archivos nuevos se descargan
   automáticamente.
3. Si no ves el cambio, cierra y abre la app, o espera unos minutos
   (GitHub Pages guarda archivos en caché).
4. Si hiciste cambios grandes, cambia el número de versión en `sw.js`:

   ```js
   const CACHE = 'abarroteria-v1.1.1';
   ```

   Eso obliga a renovar la copia guardada.

Los datos de los usuarios **no se pierden** al actualizar los archivos.

---

## 8. Problemas comunes

| Problema | Solución |
|---|---|
| Al abrir `index.html` con doble clic no funciona | Usa un servidor local (sección 1) o la URL publicada. |
| Chrome no muestra “Instalar aplicación” | Entra por HTTPS, espera a que cargue una vez y usa el menú ⋮. |
| La cámara no abre | Revisa que la URL sea HTTPS; también puedes usar “Elegir foto”. |
| No aparece un cambio que subí | Recarga con internet, revisa la versión de `sw.js` o borra los datos del sitio y vuelve a abrir. |
| Se borraron los datos | Restaura el último respaldo JSON desde Ajustes. |
| GitHub Pages da error 404 | Espera 2 minutos y confirma que `index.html` está en la raíz del repositorio y que el repo es público. |
| La app no funciona sin internet | Ábrela una vez con internet después de instalarla, para que guarde los archivos. |

---

## Notas técnicas

- Sin frameworks ni dependencias: solo abre `index.html` desde un servidor.
- Datos en IndexedDB (`pos_abarroteria`), preferencias en `localStorage`.
- Fotos reducidas con `<canvas>` a 300 px y JPEG calidad 0.72.
- El recibo se imprime con `window.print()` y estilos `@media print`.
- El service worker cachea la app para uso offline; la página, los scripts
  y los estilos se piden primero a la red y, si no hay internet, se usa la
  copia guardada.
- Probado en Chrome de escritorio y con tamaño de pantalla de Android
  (390 × 844).
