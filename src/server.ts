import express from "express";
import payload from "payload";
import nodemailer from "nodemailer";
import mailjetTransport from "nodemailer-mailjet-transport";
import path from "path";
import importProductsRouter from "./routes/import-products";
import importSuppliersRouter from "./routes/import-suppliers";
import associateSuppliersRouter from "./routes/associate-suppliers";
import chatRouter from "./routes/chat";
import associateImagesRouter from "./routes/associate-images";
import cleanupNullMediaRouter from "./routes/cleanup-null-media";
import bulkUploadMediaRouter from "./routes/bulk-upload-media";
import cleanupOrphanedMediaRouter from "./routes/cleanup-orphaned-media";
import syncA2ProductsRouter, { startAutoSync } from "./routes/sync-a2-products";
import { startReconciliationJob } from "./services/inventory-reconciliation";
import { seedSequence } from "./services/sequence";
import a2PushProductsRouter from "./routes/a2-push-products";
import couponsRouter from "./routes/coupons";
import reportsRouter from "./routes/reports";
import inventoryFixRouter from "./routes/inventory-fix";
import inventoryTransformationRouter from "./routes/inventory-transformation";
import cxpReportsRouter from "./routes/cxp-reports";
import printEngineRouter from "./routes/print-engine";
import purchaseSuggestionRouter from "./routes/purchase-suggestion";
import pickingRouter from "./routes/picking";
import lotManagementRouter from "./routes/lot-management";
import reportEngineV2Router from "./routes/report-engine-v2";
import { seedRoles } from "./access/seedRoles";
import { requireUser, requirePermission } from "./access/middleware";
import { requestLogger, startRequestLogFlush } from "./middleware/requestLogger";

require("dotenv").config();
const app = express();

// Límite grande SOLO en rutas de importación / sincronización / subida masiva.
// El resto de la app queda con un límite conservador (evita superficie de DoS por memoria
// en toda ruta). multipart/form-data lo procesa multer, no estos parsers.
const bigJson = express.json({ limit: '500mb' });
const bigUrlEncoded = express.urlencoded({ extended: true, limit: '500mb' });
app.use(['/api/import', '/api/sync', '/api/a2', '/api/media'], bigJson, bigUrlEncoded);

// Límite global conservador para todo lo demás
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// Middleware para logging de requests grandes (para debugging)
app.use((req, res, next) => {
  const contentLength = req.headers['content-length'];
  const contentType = req.headers['content-type'];
  
  // Solo loggear requests grandes o multipart
  if (contentLength && parseInt(contentLength) > 10 * 1024 * 1024) { // > 10MB
    console.log(`[Server] Request grande detectado: ${req.method} ${req.path}`);
    console.log(`[Server] Content-Type: ${contentType}`);
    console.log(`[Server] Content-Length: ${(parseInt(contentLength) / 1024 / 1024).toFixed(2)} MB`);
  }
  
  if (contentType && contentType.includes('multipart/form-data')) {
    console.log(`[Server] Request multipart detectado: ${req.method} ${req.path}`);
    console.log(`[Server] Content-Length: ${contentLength ? (parseInt(contentLength) / 1024 / 1024).toFixed(2) + ' MB' : 'desconocido'}`);
  }

  next();
});

// Auditoría de peticiones HTTP (escribe en res.on('finish'), no toca el stream)
app.use(requestLogger);

app.use("/assets", express.static(path.resolve(__dirname, "./assets")));
app.use("/media/financial", express.static(path.resolve(__dirname, "../media/financial")));

// IMPORTANTE: Registrar rutas de upload ANTES de Payload.init
// Esto evita que los middlewares de Payload consuman el stream antes de que multer lo procese
app.use("/api/media", bulkUploadMediaRouter);
// app.use("/api/reports", reportsRouter); -> Movido a después de Payload.init para asegurar autenticación req.user
// app.use("/api/cxp/reports", cxpReportsRouter); // Movido a onInit para asegurar req.user
app.use("/api/print", printEngineRouter);
app.use("/api/report-v2", reportEngineV2Router);
// NOTA: inventory-fix y purchase-suggestion se montan en onInit (necesitan req.user).
// Antes estaban aquí (pre-init) y corrían sin autenticación.

// Redirect root to Admin panel
app.get("/", (_, res) => {
  res.redirect("/admin");
});

// Standalone POS
const posPath = path.resolve(__dirname, "./pos-standalone/index.html");
app.get("/pos", (req, res) => {
  res.sendFile(posPath);
});

// Si necesitas servir el bundle si lo hiciéramos por archivo separado
app.use("/pos-assets", express.static(path.resolve(__dirname, "./pos-standalone")));

// Ruta para la página de importación (antes de inicializar Payload para evitar conflictos)
app.get("/import-products", (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Importación Masiva de Productos - A2 Softway</title>
      <style>
        body { font-family: Arial, sans-serif; max-width: 1200px; margin: 0 auto; padding: 2rem; }
        h1 { color: #333; }
        .info { background: #e7f3ff; padding: 1rem; border-radius: 4px; margin: 1rem 0; }
        textarea { width: 100%; min-height: 400px; padding: 1rem; font-family: monospace; }
        button { padding: 0.75rem 2rem; background: #007bff; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 16px; margin: 0.5rem; }
        button:disabled { background: #ccc; cursor: not-allowed; }
        .error { background: #fee; border: 1px solid #fcc; padding: 1rem; border-radius: 4px; color: #c00; margin: 1rem 0; }
        .success { background: #efe; border: 1px solid #cfc; padding: 1rem; border-radius: 4px; color: #0c0; margin: 1rem 0; }
        table { width: 100%; border-collapse: collapse; margin-top: 1rem; }
        th, td { padding: 0.5rem; border: 1px solid #ddd; text-align: left; }
        th { background: #f5f5f5; }
        label { display: block; margin: 1rem 0; }
        input[type="checkbox"] { margin-right: 0.5rem; }
      </style>
    </head>
    <body>
      <h1>Importación Masiva de Productos desde A2 Softway</h1>
      <div class="info">
        <p><strong>Instrucciones:</strong></p>
        <ol>
          <li>Exporta los productos desde A2 Softway en formato JSON</li>
          <li>Pega el JSON en el campo de abajo</li>
          <li>Selecciona si deseas actualizar productos existentes</li>
          <li>Haz clic en "Importar Productos"</li>
        </ol>
      </div>
      
      <div>
        <label>
          <input type="checkbox" id="updateExisting" />
          Actualizar productos existentes (por código interno)
        </label>
      </div>
      
      <div style="margin: 1rem 0;">
        <button onclick="loadExample()">Cargar Ejemplo</button>
        <button onclick="importProducts()" id="importBtn">Importar Productos</button>
      </div>
      
      <textarea id="productsData" placeholder='Pega aquí el JSON con los productos'></textarea>
      
      <div id="result"></div>
      
      <div class="info" style="margin-top: 2rem;">
        <h3>Formato de Datos Requerido:</h3>
        <pre>{
  "products": [
    {
      "codigo": "PROD001",
      "nombre": "Producto 1",
      "descripcion": "Descripción opcional",
      "precio": 10.50,
      "precio_oferta": 9.99,
      "existencia": 100,
      "categoria": "Categoría 1",
      "impuesto": 16,
      "sku": "SKU-001",
      "unidad_venta": 1
    }
  ]
}</pre>
      </div>
      
      <div style="margin: 1rem 0; padding: 1rem; background: #fff3cd; border: 1px solid #ffc107; border-radius: 4px;">
        <h3 style="margin-top: 0;">🔑 Configuración de API Key</h3>
        <label>
          <strong>API Key:</strong>
          <input type="text" id="apiKey" placeholder="Pega tu API Key aquí" style="width: 100%; padding: 0.5rem; margin-top: 0.5rem; font-family: monospace;" />
        </label>
        <div style="margin-top: 0.5rem;">
          <button onclick="verifyApiKey()" style="padding: 0.5rem 1rem; background: #28a745; color: white; border: none; border-radius: 4px; cursor: pointer;">
            Verificar API Key
          </button>
          <span id="apiKeyStatus" style="margin-left: 1rem;"></span>
        </div>
        <p style="font-size: 0.9rem; color: #666; margin-top: 0.5rem;">
          <strong>¿Cómo obtener tu API Key?</strong><br>
          1. Ve al panel de administración: <a href="/admin" target="_blank">/admin</a><br>
          2. Ve a "Admins" → Selecciona tu usuario<br>
          3. Activa "Enable API Key" y guarda<br>
          4. Copia el API Key generado y pégalo arriba<br>
          5. Haz clic en "Verificar API Key" para confirmar que funciona
        </p>
      </div>
      
      <script>
        console.log('[Bulk Upload] Versión anti-cache 2025-12-11');
        async function verifyApiKey() {
          const apiKey = document.getElementById('apiKey').value.trim();
          const statusDiv = document.getElementById('apiKeyStatus');
          
          if (!apiKey) {
            statusDiv.innerHTML = '<span style="color: red;">Por favor ingresa un API Key</span>';
            return;
          }
          
          statusDiv.innerHTML = '<span style="color: #666;">Verificando...</span>';
          
          try {
            const response = await fetch('/api/import/products/verify-key?apiKey=' + encodeURIComponent(apiKey));
            const data = await response.json();
            
            if (data.valid) {
              if (data.user.hasProductCreatePermission) {
                statusDiv.innerHTML = '<span style="color: green;">✓ API Key válido - Tiene permisos de creación</span>';
              } else {
                statusDiv.innerHTML = '<span style="color: orange;">⚠ API Key válido pero sin permisos de creación de productos</span>';
              }
            } else {
              statusDiv.innerHTML = '<span style="color: red;">✗ ' + (data.message || 'API Key inválido') + '</span>';
            }
          } catch (error) {
            statusDiv.innerHTML = '<span style="color: red;">✗ Error al verificar: ' + error.message + '</span>';
          }
        }
        
        async function loadExample() {
          try {
            const apiKey = document.getElementById('apiKey').value;
            const headers = {
              'Content-Type': 'application/json',
            };
            if (apiKey) {
              headers['Authorization'] = 'users API-Key ' + apiKey;
            }
            
            const response = await fetch('/api/import/products/example', {
              headers: headers
            });
            const data = await response.json();
            document.getElementById('productsData').value = JSON.stringify(data, null, 2);
          } catch (error) {
            alert('Error al cargar ejemplo: ' + error.message);
          }
        }
        
        async function importProducts() {
          const btn = document.getElementById('importBtn');
          const resultDiv = document.getElementById('result');
          const productsData = document.getElementById('productsData').value;
          const updateExisting = document.getElementById('updateExisting').checked;
          const apiKey = document.getElementById('apiKey').value;
          
          if (!productsData.trim()) {
            resultDiv.innerHTML = '<div class="error">Por favor ingresa datos de productos</div>';
            return;
          }
          
          if (!apiKey.trim()) {
            resultDiv.innerHTML = '<div class="error">Por favor ingresa tu API Key</div>';
            return;
          }
          
          btn.disabled = true;
          btn.textContent = 'Importando...';
          resultDiv.innerHTML = '';
          
          try {
            let products;
            try {
              products = JSON.parse(productsData);
            } catch (e) {
              throw new Error('JSON inválido. Por favor verifica el formato.');
            }
            
            const apiKeyValue = apiKey.trim();
            const authHeader = 'users API-Key ' + apiKeyValue;
            
            console.log('Enviando petición con API Key (primeros 20 caracteres):', authHeader.substring(0, 20) + '...');
            
            const headers = {
              'Content-Type': 'application/json',
              'Authorization': authHeader
            };
            
            const response = await fetch('/api/import/products', {
              method: 'POST',
              headers: headers,
              body: JSON.stringify({
                products: products.products || products,
                updateExisting: updateExisting
              })
            });
            
            console.log('Respuesta recibida, status:', response.status);
            
            const data = await response.json();
            
            if (!response.ok) {
              let errorMsg = data.error || data.message || 'Error en la importación';
              if (data.debug) {
                errorMsg += '\\n\\nDebug: ' + JSON.stringify(data.debug, null, 2);
              }
              throw new Error(errorMsg);
            }
            
            const result = data.result;
            let html = '<div class="success"><h2>Importación Completada</h2>';
            html += '<p><strong>Total:</strong> ' + (result.success + result.errors) + ' | ';
            html += '<strong style="color: green">Exitosos:</strong> ' + result.success + ' | ';
            html += '<strong style="color: blue">Creados:</strong> ' + result.created + ' | ';
            html += '<strong style="color: orange">Actualizados:</strong> ' + result.updated + ' | ';
            html += '<strong style="color: red">Errores:</strong> ' + result.errors + '</p>';
            
            if (result.details.length > 0) {
              html += '<table><thead><tr><th>Código</th><th>Nombre</th><th>Estado</th><th>Mensaje</th></tr></thead><tbody>';
              result.details.forEach(detail => {
                const statusColor = detail.status === 'created' ? 'green' : detail.status === 'updated' ? 'blue' : 'red';
                html += '<tr><td>' + detail.codigo + '</td><td>' + detail.nombre + '</td>';
                html += '<td style="color: ' + statusColor + '">' + detail.status + '</td>';
                html += '<td>' + (detail.message || '-') + '</td></tr>';
              });
              html += '</tbody></table>';
            }
            html += '</div>';
            
            resultDiv.innerHTML = html;
          } catch (error) {
            resultDiv.innerHTML = '<div class="error"><strong>Error:</strong> ' + error.message + '</div>';
          } finally {
            btn.disabled = false;
            btn.textContent = 'Importar Productos';
          }
        }
      </script>
    </body>
    </html>
  `);
});

// Ruta para la página de importación de proveedores
app.get("/import-suppliers", (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Importación Masiva de Proveedores</title>
      <style>
        body { font-family: Arial, sans-serif; max-width: 1200px; margin: 0 auto; padding: 2rem; }
        h1 { color: #333; }
        .info { background: #e7f3ff; padding: 1rem; border-radius: 4px; margin: 1rem 0; }
        textarea { width: 100%; min-height: 400px; padding: 1rem; font-family: monospace; }
        button { padding: 0.75rem 2rem; background: #28a745; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 16px; margin: 0.5rem; }
        button:disabled { background: #ccc; cursor: not-allowed; }
        .error { background: #fee; border: 1px solid #fcc; padding: 1rem; border-radius: 4px; color: #c00; margin: 1rem 0; }
        .success { background: #efe; border: 1px solid #cfc; padding: 1rem; border-radius: 4px; color: #0c0; margin: 1rem 0; }
        table { width: 100%; border-collapse: collapse; margin-top: 1rem; }
        th, td { padding: 0.5rem; border: 1px solid #ddd; text-align: left; }
        th { background: #f5f5f5; }
        label { display: block; margin: 1rem 0; }
      </style>
    </head>
    <body>
      <h1>Importación Masiva de Proveedores</h1>
      <div class="info">
        <p><strong>Instrucciones:</strong></p>
        <ol>
          <li>Prepara tu lista de proveedores en formato JSON (un array de objetos)</li>
          <li>Pega el JSON en el campo de abajo</li>
          <li>Haz clic en "Importar Proveedores"</li>
        </ol>
      </div>
      
      <div style="margin: 1rem 0; padding: 1rem; background: #fff3cd; border: 1px solid #ffc107; border-radius: 4px;">
        <h3 style="margin-top: 0;">🔑 Credenciales</h3>
        <label>
          <strong>API Key (opcional si ya estás logueado):</strong>
          <input type="text" id="apiKey" placeholder="Pega tu API Key aquí" style="width: 100%; padding: 0.5rem; margin-top: 0.5rem; font-family: monospace;" />
        </label>
      </div>

      <div>
        <label>
          <input type="checkbox" id="updateExisting" checked />
          Actualizar proveedores existentes (por RIF)
        </label>
      </div>
      
      <div style="margin: 1rem 0;">
        <button onclick="loadExample()">Cargar Ejemplo</button>
        <button onclick="importSuppliers()" id="importBtn">Importar Proveedores</button>
      </div>
      
      <textarea id="suppliersData" placeholder='Pega aquí el JSON [ { "nombre": "...", "rif": "..." }, ... ]'></textarea>
      
      <div id="result"></div>
      
      <script>
        function loadExample() {
          const example = [
            {
              "nombre": "EMPRESAS POLAR C.A.",
              "rif": "J-00000000-1",
              "email": "contacto@polar.com",
              "phone": "0212-0000000",
              "address": "Caracas, Venezuela"
            },
            {
              "nombre": "NESTLE VENEZUELA",
              "rif": "J-30000000-2"
            }
          ];
          document.getElementById('suppliersData').value = JSON.stringify(example, null, 2);
        }

        async function importSuppliers() {
          const btn = document.getElementById('importBtn');
          const resultDiv = document.getElementById('result');
          const suppliersData = document.getElementById('suppliersData').value;
          const updateExisting = document.getElementById('updateExisting').checked;
          const apiKey = document.getElementById('apiKey').value;
          
          if (!suppliersData.trim()) {
            alert('Ingresa los datos');
            return;
          }
          
          btn.disabled = true;
          btn.textContent = 'Importando...';
          resultDiv.innerHTML = '';
          
          try {
            const suppliers = JSON.parse(suppliersData);
            const headers = { 'Content-Type': 'application/json' };
            if (apiKey) headers['Authorization'] = 'users API-Key ' + apiKey;
            
            const response = await fetch('/api/import/suppliers', {
              method: 'POST',
              headers: headers,
              body: JSON.stringify({ suppliers, updateExisting })
            });
            
            const data = await response.json();
            
            if (!response.ok) throw new Error(data.error || 'Error en la importación');
            
            let html = '<div class="success"><h2>Importación Completada</h2>';
            html += '<p><strong>Exitosos:</strong> ' + data.success + ' | ';
            html += '<strong style="color: blue">Creados:</strong> ' + data.created + ' | ';
            html += '<strong style="color: orange">Actualizados:</strong> ' + data.updated + ' | ';
            html += '<strong style="color: red">Errores:</strong> ' + data.errors + '</p>';
            
            if (data.details.length > 0) {
              html += '<table><thead><tr><th>RIF</th><th>Nombre</th><th>Estado</th><th>Mensaje</th></tr></thead><tbody>';
              data.details.forEach(detail => {
                const color = detail.status === 'created' ? 'green' : detail.status === 'updated' ? 'blue' : 'red';
                html += '<tr><td>' + detail.rif + '</td><td>' + detail.nombre + '</td>';
                html += '<td style="color: ' + color + '">' + detail.status + '</td>';
                html += '<td>' + (detail.message || '-') + '</td></tr>';
              });
              html += '</tbody></table>';
            }
            html += '</div>';
            resultDiv.innerHTML = html;
          } catch (error) {
            resultDiv.innerHTML = '<div class="error"><strong>Error:</strong> ' + error.message + '</div>';
          } finally {
            btn.disabled = false;
            btn.textContent = 'Importar Proveedores';
          }
        }
      </script>
    </body>
    </html>
  `);
});

// Ruta para asociación masiva de proveedores a productos
app.get("/associate-suppliers", (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Asociación de Proveedores a Productos</title>
      <style>
        body { font-family: Arial, sans-serif; max-width: 1200px; margin: 0 auto; padding: 2rem; }
        .info { background: #e7f3ff; padding: 1rem; border-radius: 4px; margin: 1rem 0; }
        textarea { width: 100%; min-height: 400px; padding: 1rem; font-family: monospace; }
        button { padding: 0.75rem 2rem; background: #007bff; color: white; border: none; border-radius: 4px; cursor: pointer; }
        .error { color: #c00; margin: 1rem 0; }
        .success { color: #0c0; margin: 1rem 0; }
        table { width: 100%; border-collapse: collapse; margin-top: 1rem; }
        th, td { padding: 0.5rem; border: 1px solid #ddd; text-align: left; }
      </style>
    </head>
    <body>
      <h1>🔗 Vincular Proveedores a Productos</h1>
      <div class="info">
        <p><strong>Instrucciones:</strong></p>
        <ol>
          <li>Pega el JSON con las asociaciones (Código de Producto y RIF del Proveedor).</li>
          <li>El sistema buscará el producto por su código interno o SKU y el proveedor por su RIF.</li>
        </ol>
      </div>

      <div style="margin: 1rem 0;">
        <button onclick="loadExample()">Cargar Ejemplo</button>
        <button onclick="processAssociations()" id="runBtn">Vincular Ahora</button>
      </div>
      
      <textarea id="data" placeholder='[ { "codigo_producto": "...", "rif_proveedor": "..." }, ... ]'></textarea>
      
      <div id="result"></div>
      
      <script>
        function loadExample() {
          const example = [
            { "codigo_producto": "PROD001", "rif_proveedor": "J-12345678-9" },
            { "codigo_producto": "PROD002", "rif_proveedor": "J-98765432-1" }
          ];
          document.getElementById('data').value = JSON.stringify(example, null, 2);
        }

        async function processAssociations() {
          const btn = document.getElementById('runBtn');
          const resultDiv = document.getElementById('result');
          const jsonText = document.getElementById('data').value;
          
          if (!jsonText.trim()) return alert('Pega los datos');
          
          btn.disabled = true;
          btn.textContent = 'Vinculando...';
          
          try {
            const associations = JSON.parse(jsonText);
            const response = await fetch('/api/import/associate-suppliers', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ associations })
            });
            const data = await response.json();
            
            let html = '<div class="success"><h2>Proceso Completado</h2>';
            html += '<p><strong>Exitosos:</strong> ' + data.success + ' | <strong>Errores:</strong> ' + data.errors + '</p>';
            html += '<table><thead><tr><th>Código</th><th>RIF</th><th>Resultado</th></tr></thead><tbody>';
            data.details.slice(0, 100).forEach(d => {
              html += '<tr><td>' + d.codigo + '</td><td>' + d.rif + '</td>';
              html += '<td style="color: ' + (d.status === 'ok' ? 'green' : 'red') + '">' + (d.message || d.status) + '</td></tr>';
            });
            html += '</tbody></table>' + (data.details.length > 100 ? '<p>...mostrando solo los primeros 100 resultados.</p>' : '') + '</div>';
            resultDiv.innerHTML = html;
          } catch (e) {
            resultDiv.innerHTML = '<div class="error">Error: ' + e.message + '</div>';
          } finally {
            btn.disabled = false;
            btn.textContent = 'Vincular Ahora';
          }
        }
      </script>
    </body>
    </html>
  `);
});

// Página para asociación masiva de imágenes
app.get('/associate-images', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Asociar Imágenes a Productos</title>
      <style>
        body {
          font-family: Arial, sans-serif;
          max-width: 1200px;
          margin: 50px auto;
          padding: 20px;
          background: #f5f5f5;
        }
        .container {
          background: white;
          padding: 30px;
          border-radius: 8px;
          box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        }
        h1 {
          color: #333;
          border-bottom: 3px solid #007bff;
          padding-bottom: 10px;
        }
        .info {
          background: #e7f3ff;
          border-left: 4px solid #2196F3;
          padding: 15px;
          margin: 20px 0;
          border-radius: 4px;
        }
        .info h3 {
          margin-top: 0;
          color: #1976D2;
        }
        .info ul {
          margin: 10px 0;
          padding-left: 20px;
        }
        .info li {
          margin: 5px 0;
        }
        button {
          background: #007bff;
          color: white;
          border: none;
          padding: 12px 24px;
          font-size: 16px;
          border-radius: 4px;
          cursor: pointer;
          margin: 10px 5px;
        }
        button:hover {
          background: #0056b3;
        }
        button:disabled {
          background: #ccc;
          cursor: not-allowed;
        }
        .btn-stats {
          background: #28a745;
        }
        .btn-stats:hover {
          background: #218838;
        }
        #result {
          margin-top: 30px;
          padding: 20px;
          border-radius: 4px;
          display: none;
        }
        .success {
          background: #d4edda;
          border: 1px solid #c3e6cb;
          color: #155724;
        }
        .error {
          background: #f8d7da;
          border: 1px solid #f5c6cb;
          color: #721c24;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 15px;
        }
        th, td {
          padding: 10px;
          text-align: left;
          border-bottom: 1px solid #ddd;
        }
        th {
          background: #f8f9fa;
          font-weight: bold;
        }
        .status-created { color: green; }
        .status-updated { color: blue; }
        .status-skipped { color: orange; }
        .status-already_associated { color: #6c757d; }
        .status-associated { color: green; font-weight: bold; }
        .stats-container {
          background: #f8f9fa;
          padding: 15px;
          border-radius: 4px;
          margin: 20px 0;
        }
        .stats-container h3 {
          margin-top: 0;
        }
        .stats-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 15px;
          margin-top: 15px;
        }
        .stat-box {
          background: white;
          padding: 15px;
          border-radius: 4px;
          border-left: 4px solid #007bff;
        }
        .stat-box h4 {
          margin: 0 0 5px 0;
          color: #666;
          font-size: 14px;
        }
        .stat-box .value {
          font-size: 24px;
          font-weight: bold;
          color: #333;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <h1>🔗 Asociar Imágenes a Productos Masivamente</h1>
        
        <div class="info">
          <h3>📋 Instrucciones</h3>
          <ul>
            <li><strong>Formato de nombres:</strong> Las imágenes deben tener el mismo nombre que el código interno del producto</li>
            <li><strong>Ejemplo:</strong> Si un producto tiene código interno "SALSA87", la imagen debe llamarse "SALSA87.jpg" (o .png, .webp, .jpeg)</li>
            <li><strong>Formatos soportados:</strong> JPG, JPEG, PNG, WEBP</li>
            <li><strong>Proceso:</strong> El sistema buscará todas las imágenes en Media y las asociará automáticamente a productos que coincidan</li>
            <li><strong>Seguridad:</strong> Si una imagen ya está asociada a un producto, se omitirá (no se duplicará)</li>
          </ul>
        </div>

        <div class="stats-container" id="statsContainer" style="display: none;">
          <h3>📊 Estadísticas</h3>
          <div class="stats-grid" id="statsGrid"></div>
        </div>

        <div>
          <button class="btn-stats" onclick="getStats()">📊 Ver Estadísticas</button>
          <button onclick="associateImages()">🚀 Asociar Imágenes</button>
        </div>

        <div id="result"></div>
      </div>

      <script>
        async function getStats() {
          const resultDiv = document.getElementById('result');
          const statsContainer = document.getElementById('statsContainer');
          const statsGrid = document.getElementById('statsGrid');
          
          resultDiv.style.display = 'none';
          statsContainer.style.display = 'block';
          statsGrid.innerHTML = '<p>Cargando...</p>';

          try {
            const response = await fetch('/api/images/images-stats', {
              method: 'GET',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
              },
            });

            if (!response.ok) {
              throw new Error('Error al obtener estadísticas');
            }

            const data = await response.json();
            
            if (!data.success) {
              throw new Error(data.message || 'Error desconocido');
            }

            const stats = data.stats;
            statsGrid.innerHTML = \`
              <div class="stat-box">
                <h4>Total de Imágenes</h4>
                <div class="value">\${stats.totalImages}</div>
              </div>
              <div class="stat-box">
                <h4>Total de Productos</h4>
                <div class="value">\${stats.totalProducts}</div>
              </div>
              <div class="stat-box">
                <h4>Imágenes sin Asociar</h4>
                <div class="value">\${stats.unassociatedImages}</div>
              </div>
            \`;

            if (stats.unassociatedList && stats.unassociatedList.length > 0) {
              let listHtml = '<h4 style="margin-top: 20px;">Ejemplos de imágenes sin asociar (primeras 100):</h4><ul>';
              stats.unassociatedList.forEach(item => {
                listHtml += \`<li><strong>\${item.filename}</strong> (código: \${item.code})</li>\`;
              });
              listHtml += '</ul>';
              statsGrid.innerHTML += listHtml;
            }
          } catch (error) {
            statsGrid.innerHTML = \`<div class="error"><strong>Error:</strong> \${error.message}</div>\`;
          }
        }

        async function associateImages() {
          const btn = event.target;
          const resultDiv = document.getElementById('result');
          
          btn.disabled = true;
          btn.textContent = 'Procesando...';
          resultDiv.style.display = 'none';

          try {
            const response = await fetch('/api/images/associate-images', {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
              },
            });

            if (!response.ok) {
              const errorData = await response.json();
              throw new Error(errorData.message || 'Error en la solicitud');
            }

            const data = await response.json();
            
            if (!data.success) {
              throw new Error(data.message || 'Error desconocido');
            }
            
            const result = data.result;
            let html = '<div class="success"><h2>✅ Asociación Completada</h2>';
            html += '<div class="stats-grid">';
            html += \`<div class="stat-box"><h4>Procesadas</h4><div class="value">\${result.processed}</div></div>\`;
            html += \`<div class="stat-box"><h4>Asociadas</h4><div class="value" style="color: green;">\${result.associated}</div></div>\`;
            html += \`<div class="stat-box"><h4>Omitidas</h4><div class="value" style="color: orange;">\${result.skipped}</div></div>\`;
            html += \`<div class="stat-box"><h4>Errores</h4><div class="value" style="color: red;">\${result.errors.length}</div></div>\`;
            html += '</div>';
            
            if (result.details.length > 0) {
              html += '<h3 style="margin-top: 20px;">Detalles:</h3>';
              html += '<table><thead><tr><th>Archivo</th><th>Código</th><th>Producto</th><th>Estado</th></tr></thead><tbody>';
              result.details.forEach(detail => {
                const statusClass = 'status-' + detail.status;
                html += \`<tr>
                  <td>\${detail.filename}</td>
                  <td>\${detail.productCode}</td>
                  <td>\${detail.productTitle}</td>
                  <td class="\${statusClass}">\${detail.status}</td>
                </tr>\`;
              });
              html += '</tbody></table>';
            }

            if (result.errors.length > 0) {
              html += '<h3 style="margin-top: 20px; color: red;">Errores:</h3><ul>';
              result.errors.forEach(err => {
                html += \`<li><strong>\${err.filename}:</strong> \${err.error}</li>\`;
              });
              html += '</ul>';
            }
            
            html += '</div>';
            resultDiv.innerHTML = html;
            resultDiv.className = 'success';
            resultDiv.style.display = 'block';
          } catch (error) {
            resultDiv.innerHTML = \`<div class="error"><strong>Error:</strong> \${error.message}</div>\`;
            resultDiv.className = 'error';
            resultDiv.style.display = 'block';
          } finally {
            btn.disabled = false;
            btn.textContent = '🚀 Asociar Imágenes';
          }
        }
      </script>
    </body>
    </html>
  `);
});

// Página para limpieza de referencias null
app.get('/cleanup-null-media', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Limpiar Referencias Null de Media</title>
      <style>
        body {
          font-family: Arial, sans-serif;
          max-width: 1000px;
          margin: 50px auto;
          padding: 20px;
          background: #f5f5f5;
        }
        .container {
          background: white;
          padding: 30px;
          border-radius: 8px;
          box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        }
        h1 {
          color: #333;
          border-bottom: 3px solid #dc3545;
          padding-bottom: 10px;
        }
        .info {
          background: #fff3cd;
          border-left: 4px solid #ffc107;
          padding: 15px;
          margin: 20px 0;
          border-radius: 4px;
        }
        button {
          background: #dc3545;
          color: white;
          border: none;
          padding: 12px 24px;
          font-size: 16px;
          border-radius: 4px;
          cursor: pointer;
          margin: 10px 5px;
        }
        button:hover {
          background: #c82333;
        }
        button:disabled {
          background: #ccc;
          cursor: not-allowed;
        }
        #result {
          margin-top: 30px;
          padding: 20px;
          border-radius: 4px;
          display: none;
        }
        .success {
          background: #d4edda;
          border: 1px solid #c3e6cb;
          color: #155724;
        }
        .error {
          background: #f8d7da;
          border: 1px solid #f5c6cb;
          color: #721c24;
        }
        .stats-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 15px;
          margin-top: 15px;
        }
        .stat-box {
          background: #f8f9fa;
          padding: 15px;
          border-radius: 4px;
          border-left: 4px solid #dc3545;
        }
        .stat-box h4 {
          margin: 0 0 5px 0;
          color: #666;
          font-size: 14px;
        }
        .stat-box .value {
          font-size: 24px;
          font-weight: bold;
          color: #333;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <h1>🧹 Limpiar Referencias Null de Media</h1>
        
        <div class="info">
          <h3>⚠️ Advertencia</h3>
          <p>Este proceso limpiará todas las referencias a archivos de media que sean null o que ya no existan en los productos.</p>
          <p><strong>Los productos sin imágenes válidas recibirán la imagen por defecto.</strong></p>
        </div>

        <div>
          <button onclick="cleanupNullMedia()">🧹 Limpiar Referencias Null</button>
        </div>

        <div id="result"></div>
      </div>

      <script>
        async function cleanupNullMedia() {
          const btn = event.target;
          const resultDiv = document.getElementById('result');
          
          if (!confirm('¿Estás seguro de que deseas limpiar todas las referencias null? Esto actualizará los productos.')) {
            return;
          }
          
          btn.disabled = true;
          btn.textContent = 'Procesando...';
          resultDiv.style.display = 'none';

          try {
            const response = await fetch('/api/cleanup/cleanup-null-media', {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
              },
            });

            if (!response.ok) {
              const errorData = await response.json();
              throw new Error(errorData.message || 'Error en la solicitud');
            }

            const data = await response.json();
            
            if (!data.success) {
              throw new Error(data.message || 'Error desconocido');
            }
            
            const result = data.result;
            let html = '<div class="success"><h2>✅ Limpieza Completada</h2>';
            html += '<div class="stats-grid">';
            html += \`<div class="stat-box"><h4>Procesados</h4><div class="value">\${result.processed}</div></div>\`;
            html += \`<div class="stat-box"><h4>Limpiados</h4><div class="value" style="color: green;">\${result.cleaned}</div></div>\`;
            html += \`<div class="stat-box"><h4>Errores</h4><div class="value" style="color: red;">\${result.errors.length}</div></div>\`;
            html += '</div>';

            if (result.errors.length > 0) {
              html += '<h3 style="margin-top: 20px; color: red;">Errores:</h3><ul>';
              result.errors.forEach(err => {
                html += \`<li><strong>Producto \${err.productId}:</strong> \${err.error}</li>\`;
              });
              html += '</ul>';
            }
            
            html += '</div>';
            resultDiv.innerHTML = html;
            resultDiv.className = 'success';
            resultDiv.style.display = 'block';
          } catch (error) {
            resultDiv.innerHTML = \`<div class="error"><strong>Error:</strong> \${error.message}</div>\`;
            resultDiv.className = 'error';
            resultDiv.style.display = 'block';
          } finally {
            btn.disabled = false;
            btn.textContent = '🧹 Limpiar Referencias Null';
          }
        }
      </script>
    </body>
    </html>
  `);
});

// Página para subida masiva de archivos
app.get('/bulk-upload-media', (req, res) => {
  // Forzar no caché para evitar versiones viejas en el navegador o SW
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Subida Masiva de Archivos</title>
      <style>
        body {
          font-family: Arial, sans-serif;
          max-width: 1200px;
          margin: 50px auto;
          padding: 20px;
          background: #f5f5f5;
        }
        .container {
          background: white;
          padding: 30px;
          border-radius: 8px;
          box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        }
        h1 {
          color: #333;
          border-bottom: 3px solid #007bff;
          padding-bottom: 10px;
        }
        .info {
          background: #e7f3ff;
          border-left: 4px solid #007bff;
          padding: 15px;
          margin: 20px 0;
          border-radius: 4px;
        }
        .warning {
          background: #fff3cd;
          border-left: 4px solid #ffc107;
          padding: 15px;
          margin: 20px 0;
          border-radius: 4px;
        }
        .upload-area {
          border: 2px dashed #007bff;
          border-radius: 8px;
          padding: 40px;
          text-align: center;
          margin: 20px 0;
          background: #f8f9fa;
          cursor: pointer;
          transition: all 0.3s;
        }
        .upload-area:hover {
          background: #e9ecef;
          border-color: #0056b3;
        }
        .upload-area.dragover {
          background: #d0e7ff;
          border-color: #0056b3;
        }
        input[type="file"] {
          display: none;
        }
        button {
          background: #007bff;
          color: white;
          border: none;
          padding: 12px 24px;
          font-size: 16px;
          border-radius: 4px;
          cursor: pointer;
          margin: 10px 5px;
        }
        button:hover {
          background: #0056b3;
        }
        button:disabled {
          background: #ccc;
          cursor: not-allowed;
        }
        #fileList {
          margin: 20px 0;
        }
        .file-item {
          padding: 10px;
          margin: 5px 0;
          background: #f8f9fa;
          border-radius: 4px;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .file-item .remove {
          background: #dc3545;
          color: white;
          border: none;
          padding: 5px 10px;
          border-radius: 4px;
          cursor: pointer;
        }
        #result {
          margin-top: 30px;
          padding: 20px;
          border-radius: 4px;
          display: none;
        }
        .success {
          background: #d4edda;
          border: 1px solid #c3e6cb;
          color: #155724;
        }
        .error {
          background: #f8d7da;
          border: 1px solid #f5c6cb;
          color: #721c24;
        }
        .stats-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 15px;
          margin-top: 15px;
        }
        .stat-box {
          background: #f8f9fa;
          padding: 15px;
          border-radius: 4px;
          border-left: 4px solid #007bff;
        }
        .stat-box h4 {
          margin: 0 0 5px 0;
          color: #666;
          font-size: 14px;
        }
        .stat-box .value {
          font-size: 24px;
          font-weight: bold;
          color: #333;
        }
        .progress {
          width: 100%;
          height: 20px;
          background: #e9ecef;
          border-radius: 10px;
          overflow: hidden;
          margin: 10px 0;
        }
        .progress-bar {
          height: 100%;
          background: #007bff;
          transition: width 0.3s;
          text-align: center;
          line-height: 20px;
          color: white;
          font-size: 12px;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <h1>📤 Subida Masiva de Archivos a Media</h1>
        
        <div class="info">
          <h3>📋 Instrucciones</h3>
          <ol>
            <li>Selecciona múltiples archivos de imagen (JPG, PNG, WEBP, GIF, SVG)</li>
            <li>Los archivos se subirán y registrarán automáticamente en la colección Media</li>
            <li>Si un archivo ya existe (mismo nombre), se omitirá</li>
            <li>Después de subir, puedes usar la herramienta de asociación masiva para vincularlos con productos</li>
          </ol>
        </div>

        <div class="warning">
          <strong>⚠️ Nota:</strong> El tamaño máximo por archivo es 500MB. Puedes subir hasta 100 archivos a la vez. Para archivos muy grandes o muchos archivos, considera usar SCP directamente al servidor.
        </div>

        <div style="margin: 1rem 0; padding: 1rem; background: #fff3cd; border: 1px solid #ffc107; border-radius: 4px;">
          <h3 style="margin-top: 0;">🔑 Configuración de API Key</h3>
          <label>
            <strong>API Key:</strong>
            <input type="text" id="apiKey" placeholder="Pega tu API Key aquí" style="width: 100%; padding: 0.5rem; margin-top: 0.5rem; font-family: monospace;" />
          </label>
          <div style="margin-top: 0.5rem;">
            <button onclick="window.verifyApiKey()" style="padding: 0.5rem 1rem; background: #28a745; color: white; border: none; border-radius: 4px; cursor: pointer;">
              Verificar API Key
            </button>
            <span id="apiKeyStatus" style="margin-left: 1rem;"></span>
          </div>
          <p style="font-size: 0.9rem; color: #666; margin-top: 0.5rem;">
            <strong>¿Cómo obtener tu API Key?</strong><br>
            1. Ve al panel de administración: <a href="/admin" target="_blank">/admin</a><br>
            2. Ve a "Admins" → Selecciona tu usuario<br>
            3. Activa "Enable API Key" y guarda<br>
            4. Copia el API Key generado y pégalo arriba<br>
            5. Haz clic en "Verificar API Key" para confirmar que funciona
          </p>
        </div>

        <div class="upload-area" id="uploadArea" onclick="document.getElementById('fileInput').click()">
          <p style="font-size: 18px; margin: 0;">📁 Haz clic aquí o arrastra archivos para subir</p>
          <p style="color: #666; margin: 10px 0 0 0;">Formatos soportados: JPG, PNG, WEBP, GIF, SVG</p>
        </div>

        <input type="file" id="fileInput" multiple accept="image/*" />

        <div id="fileList"></div>

        <div>
          <button onclick="window.uploadFiles()" id="uploadBtn" disabled>📤 Subir Archivos</button>
          <button onclick="window.clearFiles()">🗑️ Limpiar Lista</button>
          <button onclick="window.registerExistingFiles()" id="registerBtn">📋 Registrar Archivos Existentes</button>
        </div>

        <div id="progressContainer" style="display: none;">
          <div class="progress">
            <div class="progress-bar" id="progressBar" style="width: 0%;">0%</div>
          </div>
        </div>

        <div id="result"></div>
      </div>

      <script>
        // Variables globales
        let selectedFiles = [];

        // Definir funciones globales INMEDIATAMENTE (sin depender de inicialización)
        window.verifyApiKey = async function() {
          console.log('[Bulk Upload] verifyApiKey llamada');
          try {
            const apiKeyInput = document.getElementById('apiKey');
            if (!apiKeyInput) {
              console.error('[Bulk Upload] No se encontró el elemento apiKey');
              alert('Error: No se encontró el campo de API Key');
              return;
            }
            
            const apiKey = apiKeyInput.value.trim();
            const statusDiv = document.getElementById('apiKeyStatus');
            
            if (!statusDiv) {
              console.error('[Bulk Upload] No se encontró el elemento apiKeyStatus');
              alert('Error: No se encontró el elemento de estado');
              return;
            }
            
            if (!apiKey) {
              statusDiv.innerHTML = '<span style="color: red;">Por favor ingresa un API Key</span>';
              return;
            }
            
            statusDiv.innerHTML = '<span style="color: #666;">Verificando...</span>';
            console.log('[Bulk Upload] Verificando API Key...');
            
            const response = await fetch('/api/import/products/verify-key?apiKey=' + encodeURIComponent(apiKey));
            const data = await response.json();
            console.log('[Bulk Upload] Respuesta de verificación:', data);
            
            if (data.valid) {
              statusDiv.innerHTML = '<span style="color: green;">✓ API Key válido</span>';
            } else {
              statusDiv.innerHTML = '<span style="color: red;">✗ ' + (data.message || 'API Key inválido') + '</span>';
            }
          } catch (error) {
            console.error('[Bulk Upload] Error en verifyApiKey:', error);
            const statusDiv = document.getElementById('apiKeyStatus');
            if (statusDiv) {
              statusDiv.innerHTML = '<span style="color: red;">✗ Error al verificar: ' + error.message + '</span>';
            } else {
              alert('Error al verificar API Key: ' + error.message);
            }
          }
        };

        // Configurar listeners cuando el DOM esté listo
        document.addEventListener('DOMContentLoaded', () => {
          const uploadArea = document.getElementById('uploadArea');
          const fileInput = document.getElementById('fileInput');

          if (uploadArea) {
            uploadArea.addEventListener('dragover', (e) => {
              e.preventDefault();
              uploadArea.classList.add('dragover');
            });

            uploadArea.addEventListener('dragleave', () => {
              uploadArea.classList.remove('dragover');
            });

            uploadArea.addEventListener('drop', (e) => {
              e.preventDefault();
              uploadArea.classList.remove('dragover');
              handleFiles(e.dataTransfer.files);
            });
          }

          if (fileInput) {
            fileInput.addEventListener('change', (e) => {
              handleFiles(e.target.files);
            });
          }
        });

        function handleFiles(files) {
          const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg'];
          
          for (const file of files) {
            const ext = '.' + file.name.split('.').pop().toLowerCase();
            if (imageExtensions.includes(ext)) {
              if (!selectedFiles.find(f => f.name === file.name)) {
                selectedFiles.push(file);
              }
            }
          }
          
          updateFileList();
        }

        function updateFileList() {
          const fileList = document.getElementById('fileList');
          const uploadBtn = document.getElementById('uploadBtn');
          if (!fileList || !uploadBtn) return;

          fileList.innerHTML = '';
          
          if (selectedFiles.length === 0) {
            uploadBtn.disabled = true;
            return;
          }
          
          uploadBtn.disabled = false;
          
          selectedFiles.forEach((file, index) => {
            const fileItem = document.createElement('div');
            fileItem.className = 'file-item';
            fileItem.innerHTML = '<span>' + file.name + ' (' + (file.size / 1024 / 1024).toFixed(2) + ' MB)</span><button class="remove" onclick="window.removeFile(' + index + ')">Eliminar</button>';
            fileList.appendChild(fileItem);
          });
        }

        window.removeFile = function(index) {
          selectedFiles.splice(index, 1);
          updateFileList();
        };

        window.clearFiles = function() {
          selectedFiles = [];
          const fileInput = document.getElementById('fileInput');
          if (fileInput) fileInput.value = '';
          updateFileList();
        };

        window.uploadFiles = async function() {
          console.log('[Bulk Upload] uploadFiles llamada, archivos seleccionados:', selectedFiles.length);
          
          if (selectedFiles.length === 0) {
            alert('No hay archivos para subir');
            return;
          }

          const apiKeyInput = document.getElementById('apiKey');
          if (!apiKeyInput) {
            alert('Error: No se encontró el campo de API Key');
            return;
          }
          
          const apiKey = apiKeyInput.value.trim();
          if (!apiKey) {
            alert('Por favor ingresa tu API Key antes de subir archivos');
            return;
          }
          
          console.log('[Bulk Upload] API Key encontrado, iniciando subida...');

          const formData = new FormData();
          selectedFiles.forEach(file => {
            formData.append('files', file);
          });

          const uploadBtn = document.getElementById('uploadBtn');
          const progressContainer = document.getElementById('progressContainer');
          const progressBar = document.getElementById('progressBar');
          const resultDiv = document.getElementById('result');
          
          if (!uploadBtn || !progressContainer || !progressBar || !resultDiv) {
            alert('Error: No se encontraron elementos necesarios del DOM');
            return;
          }

          uploadBtn.disabled = true;
          uploadBtn.textContent = 'Subiendo...';
          
          progressContainer.style.display = 'block';
          progressBar.style.width = '0%';
          progressBar.textContent = '0%';
          resultDiv.style.display = 'none';

          try {
            const xhr = new XMLHttpRequest();

            xhr.upload.addEventListener('progress', (e) => {
              if (e.lengthComputable) {
                const percentComplete = (e.loaded / e.total) * 100;
                progressBar.style.width = percentComplete + '%';
                progressBar.textContent = Math.round(percentComplete) + '%';
              }
            });

            xhr.addEventListener('load', () => {
              try {
                if (xhr.status === 200) {
                  const data = JSON.parse(xhr.responseText);
                  displayResult(data, true);
                } else if (xhr.status === 413) {
                  // Error 413: Request Entity Too Large
                  // Calcular el tamaño total de los archivos seleccionados
                  let totalSize = 0;
                  let fileCount = 0;
                  if (selectedFiles && selectedFiles.length > 0) {
                    selectedFiles.forEach((file) => {
                      totalSize += file.size;
                      fileCount++;
                    });
                  }
                  
                  const totalSizeMB = (totalSize / 1024 / 1024).toFixed(2);
                  
                  let errorMessage = 'Error 413: Request Entity Too Large';
                  let errorDetails = '';
                  
                  try {
                    const error = JSON.parse(xhr.responseText);
                    errorMessage = error.message || error.error || errorMessage;
                    if (error.hint) {
                      errorDetails = ' ' + error.hint;
                    }
                  } catch (parseError) {
                    // Si no se puede parsear, el error probablemente viene de Nginx/proxy
                    errorMessage = 'Error 413: La solicitud fue rechazada antes de llegar al servidor.';
                    errorDetails = '\\n\\n📊 Información de tus archivos:\\n- Total de archivos: ' + fileCount + '\\n- Tamaño total: ' + totalSizeMB + ' MB\\n\\n⚠️ Este error generalmente es causado por Nginx o un proxy reverso con un límite bajo (típicamente 1MB por defecto).\\n\\n🔧 Solución: Contacta al administrador del servidor para aumentar el límite de client_max_body_size en Nginx a al menos 500MB.\\n\\nAlternativamente, intenta subir los archivos en lotes más pequeños (5-10 archivos a la vez).';
                  }
                  
                  console.error('[Bulk Upload Frontend] Error 413:', errorMessage);
                  console.error('[Bulk Upload Frontend] Archivos seleccionados:', fileCount, 'Total:', totalSizeMB, 'MB');
                  console.error('[Bulk Upload Frontend] Detalles:', errorDetails);
                  
                  // Formatear el mensaje para HTML
                  let formattedMessage = errorMessage;
                  if (errorDetails) {
                    // Reemplazar saltos de línea con <br> y formatear mejor
                    formattedMessage += '<br><br>' + errorDetails.replace(/\\n/g, '<br>').replace(/📊/g, '📊').replace(/⚠️/g, '⚠️').replace(/🔧/g, '🔧');
                  }
                  
                  // Si no hay detalles del servidor, agregar información de los archivos
                  if (!errorDetails || errorDetails.trim() === '') {
                    formattedMessage += '<br><br><strong>📊 Información de tus archivos:</strong><br>';
                    formattedMessage += '- Total de archivos: ' + fileCount + '<br>';
                    formattedMessage += '- Tamaño total: ' + totalSizeMB + ' MB<br><br>';
                    formattedMessage += '<strong>⚠️ Diagnóstico:</strong><br>';
                    formattedMessage += 'El error 413 indica que la solicitud fue rechazada antes de llegar al backend.<br>';
                    formattedMessage += 'Esto generalmente es causado por Nginx o un proxy reverso con un límite bajo (típicamente 1MB por defecto).<br><br>';
                    formattedMessage += '<strong>🔧 Solución:</strong><br>';
                    formattedMessage += '1. Contacta al administrador del servidor para aumentar el límite de <code>client_max_body_size</code> en Nginx a al menos 500MB.<br>';
                    formattedMessage += '2. Alternativamente, intenta subir los archivos en lotes más pequeños (5-10 archivos a la vez).';
                  }
                  
                  displayResult({ 
                    success: false, 
                    message: formattedMessage
                  }, false);
                } else {
                  let errorMessage = 'Error en la subida';
                  try {
                    const error = JSON.parse(xhr.responseText);
                    errorMessage = error.message || error.error || errorMessage;
                  } catch (parseError) {
                    errorMessage = 'Error ' + xhr.status + ': ' + xhr.statusText;
                  }
                  displayResult({ success: false, message: errorMessage }, false);
                }
              } catch (parseError) {
                displayResult({ success: false, message: 'Error al procesar la respuesta: ' + parseError.message }, false);
              }
            });

            xhr.addEventListener('error', () => {
              displayResult({ success: false, message: 'Error de red al subir archivos. Verifica tu conexión.' }, false);
            });

            xhr.addEventListener('abort', () => {
              displayResult({ success: false, message: 'Subida cancelada' }, false);
            });
            
            // Abrir la conexión
            xhr.open('POST', '/api/media/upload-files');
            
            // Establecer header de Authorization después de open() pero antes de send()
            // Usar la variable apiKey ya declarada al inicio de la función
            if (apiKey) {
              xhr.setRequestHeader('Authorization', 'users API-Key ' + apiKey);
            }
            
            xhr.send(formData);
          } catch (error) {
            console.error('[Bulk Upload] Error en uploadFiles:', error);
            displayResult({ success: false, message: error.message }, false);
          } finally {
            const uploadBtn = document.getElementById('uploadBtn');
            const progressContainer = document.getElementById('progressContainer');
            if (uploadBtn) {
              uploadBtn.disabled = false;
              uploadBtn.textContent = '📤 Subir Archivos';
            }
            if (progressContainer) {
              progressContainer.style.display = 'none';
            }
          }
        };

        function displayResult(data, isSuccess) {
          const resultDiv = document.getElementById('result');
          
          if (data.success && data.result) {
            const result = data.result;
            let html = '<div class="success"><h2>✅ Subida Completada</h2>';
            html += '<div class="stats-grid">';
            html += '<div class="stat-box"><h4>Subidos</h4><div class="value" style="color: green;">' + result.uploaded + '</div></div>';
            html += '<div class="stat-box"><h4>Registrados</h4><div class="value" style="color: blue;">' + result.registered + '</div></div>';
            html += '<div class="stat-box"><h4>Omitidos</h4><div class="value" style="color: orange;">' + result.skipped + '</div></div>';
            html += '<div class="stat-box"><h4>Errores</h4><div class="value" style="color: red;">' + result.errors.length + '</div></div>';
            html += '</div>';

            if (result.errors.length > 0) {
              html += '<h3 style="margin-top: 20px; color: red;">Errores:</h3><ul>';
              result.errors.forEach(err => {
                html += '<li><strong>' + (err.filename || 'N/A') + ':</strong> ' + (err.error || 'Error desconocido') + '</li>';
              });
              html += '</ul>';
            }
            
            html += '</div>';
            resultDiv.innerHTML = html;
            resultDiv.className = 'success';
          } else {
            resultDiv.innerHTML = '<div class="error"><strong>Error:</strong> ' + (data.message || 'Error desconocido') + '</div>';
            resultDiv.className = 'error';
          }
          
          resultDiv.style.display = 'block';
          
          // Limpiar lista si fue exitoso
          if (data.success) {
            setTimeout(() => {
              window.clearFiles();
            }, 3000);
          }
        }

        window.registerExistingFiles = async function() {
          console.log('[Bulk Upload] registerExistingFiles llamada');
          
          const btn = document.getElementById('registerBtn');
          const resultDiv = document.getElementById('result');
          
          if (!confirm('¿Deseas registrar todos los archivos de imagen que ya están en el servidor en la colección Media?')) {
            return;
          }
          
          btn.disabled = true;
          btn.textContent = 'Registrando...';
          resultDiv.style.display = 'none';

          const apiKeyInput = document.getElementById('apiKey');
          if (!apiKeyInput) {
            alert('Error: No se encontró el campo de API Key');
            btn.disabled = false;
            btn.textContent = '📋 Registrar Archivos Existentes';
            return;
          }
          
          const apiKey = apiKeyInput.value.trim();
          if (!apiKey) {
            alert('Por favor ingresa tu API Key antes de registrar archivos');
            btn.disabled = false;
            btn.textContent = '📋 Registrar Archivos Existentes';
            return;
          }
          
          console.log('[Bulk Upload] API Key encontrado, iniciando registro...');

          try {
            const response = await fetch('/api/media/register-existing-files', {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': 'users API-Key ' + apiKey,
              },
            });

            if (!response.ok) {
              const errorData = await response.json();
              throw new Error(errorData.message || 'Error en la solicitud');
            }

            const data = await response.json();
            
            if (!data.success) {
              throw new Error(data.message || 'Error desconocido');
            }
            
            const result = data.result;
            let html = '<div class="success"><h2>✅ Registro Completado</h2>';
            html += '<div class="stats-grid">';
            html += '<div class="stat-box"><h4>Escaneados</h4><div class="value">' + result.scanned + '</div></div>';
            html += '<div class="stat-box"><h4>Registrados</h4><div class="value" style="color: green;">' + result.registered + '</div></div>';
            html += '<div class="stat-box"><h4>Omitidos</h4><div class="value" style="color: orange;">' + result.skipped + '</div></div>';
            html += '<div class="stat-box"><h4>Errores</h4><div class="value" style="color: red;">' + result.errors.length + '</div></div>';
            html += '</div>';

            if (result.errors.length > 0) {
              html += '<h3 style="margin-top: 20px; color: red;">Errores:</h3><ul>';
              result.errors.forEach(err => {
                html += '<li><strong>' + (err.filename || 'N/A') + ':</strong> ' + (err.error || 'Error desconocido') + '</li>';
              });
              html += '</ul>';
            }
            
            html += '</div>';
            resultDiv.innerHTML = html;
            resultDiv.className = 'success';
            resultDiv.style.display = 'block';
          } catch (error) {
            resultDiv.innerHTML = '<div class="error"><strong>Error:</strong> ' + (error.message || 'Error desconocido') + '</div>';
            resultDiv.className = 'error';
            resultDiv.style.display = 'block';
          } finally {
            btn.disabled = false;
            btn.textContent = '📋 Registrar Archivos Existentes';
          }
        }

        // Verificar que todas las funciones estén disponibles
        console.log('[Bulk Upload] Script inicializado. Funciones disponibles:', {
          verifyApiKey: typeof window.verifyApiKey !== 'undefined',
          uploadFiles: typeof window.uploadFiles !== 'undefined',
          clearFiles: typeof window.clearFiles !== 'undefined',
          removeFile: typeof window.removeFile !== 'undefined',
          registerExistingFiles: typeof window.registerExistingFiles !== 'undefined'
        });

        // Si alguna función no está disponible, mostrar error
        if (typeof window.verifyApiKey === 'undefined' || 
            typeof window.uploadFiles === 'undefined' || 
            typeof window.clearFiles === 'undefined' || 
            typeof window.removeFile === 'undefined' || 
            typeof window.registerExistingFiles === 'undefined') {
          console.error('[Bulk Upload] ERROR: Algunas funciones no están disponibles!');
          alert('Error: Algunas funciones no se cargaron correctamente. Por favor recarga la página.');
        }
      </script>
    </body>
    </html>
  `);
});

// Página para limpiar registros huérfanos de media
app.get('/cleanup-orphaned-media', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Limpiar Registros Huérfanos de Media</title>
      <style>
        body {
          font-family: Arial, sans-serif;
          max-width: 1200px;
          margin: 50px auto;
          padding: 20px;
          background: #f5f5f5;
        }
        .container {
          background: white;
          padding: 30px;
          border-radius: 8px;
          box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        }
        h1 {
          color: #333;
          border-bottom: 3px solid #dc3545;
          padding-bottom: 10px;
        }
        .info {
          background: #e7f3ff;
          border-left: 4px solid #007bff;
          padding: 15px;
          margin: 20px 0;
          border-radius: 4px;
        }
        .warning {
          background: #fff3cd;
          border-left: 4px solid #ffc107;
          padding: 15px;
          margin: 20px 0;
          border-radius: 4px;
        }
        .danger {
          background: #f8d7da;
          border-left: 4px solid #dc3545;
          padding: 15px;
          margin: 20px 0;
          border-radius: 4px;
        }
        button {
          background: #dc3545;
          color: white;
          border: none;
          padding: 12px 24px;
          font-size: 16px;
          border-radius: 4px;
          cursor: pointer;
          margin: 10px 5px;
        }
        button:hover {
          background: #c82333;
        }
        button:disabled {
          background: #ccc;
          cursor: not-allowed;
        }
        .btn-secondary {
          background: #6c757d;
        }
        .btn-secondary:hover {
          background: #5a6268;
        }
        #result {
          margin-top: 30px;
          padding: 20px;
          border-radius: 4px;
          display: none;
        }
        .success {
          background: #d4edda;
          border: 1px solid #c3e6cb;
          color: #155724;
        }
        .error {
          background: #f8d7da;
          border: 1px solid #f5c6cb;
          color: #721c24;
        }
        .stats-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 15px;
          margin-top: 15px;
        }
        .stat-box {
          background: #f8f9fa;
          padding: 15px;
          border-radius: 4px;
          border-left: 4px solid #dc3545;
        }
        .stat-box h4 {
          margin: 0 0 5px 0;
          color: #666;
          font-size: 14px;
        }
        .stat-box .value {
          font-size: 24px;
          font-weight: bold;
          color: #333;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 20px;
        }
        th, td {
          padding: 10px;
          border: 1px solid #ddd;
          text-align: left;
        }
        th {
          background: #f8f9fa;
          font-weight: bold;
        }
        .status-would_delete {
          color: #856404;
          font-weight: bold;
        }
        .status-deleted {
          color: #155724;
          font-weight: bold;
        }
        .status-skipped {
          color: #6c757d;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <h1>🧹 Limpiar Registros Huérfanos de Media</h1>
        
        <div class="info">
          <h3>📋 ¿Qué hace esta herramienta?</h3>
          <p>Esta herramienta identifica y elimina registros de la colección Media que:</p>
          <ul>
            <li>No tienen archivo físico en el servidor</li>
            <li>NO están siendo usados por ningún producto</li>
          </ul>
          <p><strong>Importante:</strong> Los registros que están en uso por productos NO se eliminarán a menos que lo indiques explícitamente.</p>
        </div>

        <div class="warning">
          <h3>⚠️ Modo Seguro (Dry Run)</h3>
          <p>Por defecto, la herramienta funciona en modo "dry-run" (simulación). Esto significa que te mostrará qué se eliminaría sin eliminar nada realmente. Solo cuando estés seguro, puedes ejecutar la limpieza real.</p>
        </div>

        <div class="danger">
          <h3>🚨 Advertencia</h3>
          <p>Esta operación eliminará permanentemente registros de la base de datos. Asegúrate de haber hecho un backup antes de proceder.</p>
        </div>

        <div style="margin: 1rem 0; padding: 1rem; background: #fff3cd; border: 1px solid #ffc107; border-radius: 4px;">
          <h3 style="margin-top: 0;">🔑 Configuración de API Key</h3>
          <label>
            <strong>API Key:</strong>
            <input type="text" id="apiKey" placeholder="Pega tu API Key aquí" style="width: 100%; padding: 0.5rem; margin-top: 0.5rem; font-family: monospace;" />
          </label>
          <div style="margin-top: 0.5rem;">
            <button onclick="verifyApiKey()" style="padding: 0.5rem 1rem; background: #28a745; color: white; border: none; border-radius: 4px; cursor: pointer;">
              Verificar API Key
            </button>
            <span id="apiKeyStatus" style="margin-left: 1rem;"></span>
          </div>
          <p style="font-size: 0.9rem; color: #666; margin-top: 0.5rem;">
            <strong>¿Cómo obtener tu API Key?</strong><br>
            1. Ve al panel de administración: <a href="/admin" target="_blank">/admin</a><br>
            2. Ve a "Admins" → Selecciona tu usuario<br>
            3. Activa "Enable API Key" y guarda<br>
            4. Copia el API Key generado y pégalo arriba<br>
            5. Haz clic en "Verificar API Key" para confirmar que funciona
          </p>
        </div>

        <div>
          <button onclick="diagnoseOrphaned()" class="btn-secondary">🔍 Diagnosticar Registros Huérfanos</button>
          <button onclick="cleanupOrphaned(true)" id="dryRunBtn">🔍 Analizar (Dry Run)</button>
          <button onclick="cleanupOrphaned(false)" id="cleanupBtn">🧹 Limpiar Registros Huérfanos</button>
        </div>

        <div id="result"></div>
      </div>

      <script>
        async function verifyApiKey() {
          const apiKey = document.getElementById('apiKey').value.trim();
          const statusDiv = document.getElementById('apiKeyStatus');
          
          if (!apiKey) {
            statusDiv.innerHTML = '<span style="color: red;">Por favor ingresa un API Key</span>';
            return;
          }
          
          statusDiv.innerHTML = '<span style="color: #666;">Verificando...</span>';
          
          try {
            const response = await fetch('/api/import/products/verify-key?apiKey=' + encodeURIComponent(apiKey));
            const data = await response.json();
            
            if (data.valid) {
              statusDiv.innerHTML = '<span style="color: green;">✓ API Key válido</span>';
            } else {
              statusDiv.innerHTML = '<span style="color: red;">✗ ' + (data.message || 'API Key inválido') + '</span>';
            }
          } catch (error) {
            statusDiv.innerHTML = '<span style="color: red;">✗ Error al verificar: ' + error.message + '</span>';
          }
        }
        async function diagnoseOrphaned() {
          const btn = event.target;
          const resultDiv = document.getElementById('result');
          const apiKey = document.getElementById('apiKey').value.trim();
          
          if (!apiKey) {
            alert('Por favor ingresa tu API Key antes de continuar');
            return;
          }
          
          btn.disabled = true;
          btn.textContent = 'Analizando...';
          resultDiv.style.display = 'none';

          try {
            const response = await fetch('/api/media/diagnose-orphaned-media', {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': 'users API-Key ' + apiKey,
              },
            });

            if (!response.ok) {
              const errorData = await response.json();
              throw new Error(errorData.message || 'Error en la solicitud');
            }

            const data = await response.json();
            
            if (!data.success) {
              throw new Error(data.message || 'Error desconocido');
            }
            
            const result = data.result;
            let html = '<div class="success"><h2>✅ Diagnóstico Completado</h2>';
            html += '<div class="stats-grid">';
            html += \`<div class="stat-box"><h4>Total de Registros</h4><div class="value">\${result.totalRecords}</div></div>\`;
            html += \`<div class="stat-box"><h4>Archivos Existentes</h4><div class="value" style="color: green;">\${result.existingFiles}</div></div>\`;
            html += \`<div class="stat-box"><h4>Registros Huérfanos</h4><div class="value" style="color: red;">\${result.orphanedRecords.length}</div></div>\`;
            html += '</div>';

            if (result.orphanedRecords.length > 0) {
              html += '<h3 style="margin-top: 20px;">Registros Huérfanos Encontrados:</h3>';
              html += '<table><thead><tr><th>ID</th><th>Nombre de Archivo</th><th>En Uso por Productos</th></tr></thead><tbody>';
              result.orphanedRecords.forEach(record => {
                const usedBadge = record.usedInProducts > 0 
                  ? \`<span style="color: orange; font-weight: bold;">Sí (\${record.usedInProducts})</span>\`
                  : '<span style="color: green;">No</span>';
                html += \`<tr><td>\${record.id}</td><td>\${record.filename}</td><td>\${usedBadge}</td></tr>\`;
              });
              html += '</tbody></table>';
            }
            
            html += '</div>';
            resultDiv.innerHTML = html;
            resultDiv.className = 'success';
            resultDiv.style.display = 'block';
          } catch (error) {
            resultDiv.innerHTML = \`<div class="error"><strong>Error:</strong> \${error.message}</div>\`;
            resultDiv.className = 'error';
            resultDiv.style.display = 'block';
          } finally {
            btn.disabled = false;
            btn.textContent = '🔍 Diagnosticar Registros Huérfanos';
          }
        }

        async function cleanupOrphaned(dryRun) {
          const btn = dryRun ? document.getElementById('dryRunBtn') : document.getElementById('cleanupBtn');
          const resultDiv = document.getElementById('result');
          const apiKey = document.getElementById('apiKey').value.trim();
          
          if (!apiKey) {
            alert('Por favor ingresa tu API Key antes de continuar');
            return;
          }
          
          if (!dryRun) {
            if (!confirm('¿Estás SEGURO de que deseas eliminar permanentemente los registros huérfanos? Esta acción NO se puede deshacer.')) {
              return;
            }
            if (!confirm('¿Has hecho un backup de la base de datos? Esta es tu última oportunidad para cancelar.')) {
              return;
            }
          }
          
          btn.disabled = true;
          btn.textContent = dryRun ? 'Analizando...' : 'Limpiando...';
          resultDiv.style.display = 'none';

          try {
            const response = await fetch('/api/media/cleanup-orphaned-media', {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': 'users API-Key ' + apiKey,
              },
              body: JSON.stringify({
                dryRun: dryRun,
                deleteUsed: false, // Por seguridad, no eliminar registros en uso
              }),
            });

            if (!response.ok) {
              const errorData = await response.json();
              throw new Error(errorData.message || 'Error en la solicitud');
            }

            const data = await response.json();
            
            if (!data.success) {
              throw new Error(data.message || 'Error desconocido');
            }
            
            const result = data.result;
            let html = \`<div class="\${dryRun ? 'warning' : 'success'}"><h2>\${dryRun ? '🔍 Análisis Completado (Dry Run)' : '✅ Limpieza Completada'}</h2>\`;
            html += '<div class="stats-grid">';
            html += \`<div class="stat-box"><h4>Escaneados</h4><div class="value">\${result.scanned}</div></div>\`;
            html += \`<div class="stat-box"><h4>\${dryRun ? 'Se Eliminarían' : 'Eliminados'}</h4><div class="value" style="color: red;">\${result.deleted}</div></div>\`;
            html += \`<div class="stat-box"><h4>Omitidos</h4><div class="value" style="color: orange;">\${result.skipped}</div></div>\`;
            html += \`<div class="stat-box"><h4>Errores</h4><div class="value" style="color: red;">\${result.errors.length}</div></div>\`;
            html += '</div>';

            if (result.details.length > 0 && result.details.length <= 100) {
              html += '<h3 style="margin-top: 20px;">Detalles:</h3>';
              html += '<table><thead><tr><th>ID</th><th>Nombre de Archivo</th><th>Acción</th><th>Razón</th></tr></thead><tbody>';
              result.details.forEach(detail => {
                const actionClass = detail.action === 'deleted' || detail.action === 'would_delete' ? 'status-deleted' : 'status-skipped';
                html += \`<tr><td>\${detail.id}</td><td>\${detail.filename}</td><td class="\${actionClass}">\${detail.action}</td><td>\${detail.reason}</td></tr>\`;
              });
              html += '</tbody></table>';
            } else if (result.details.length > 100) {
              html += '<p style="margin-top: 20px;"><strong>Nota:</strong> Se encontraron más de 100 registros. Los detalles completos están en los logs del servidor.</p>';
            }

            if (result.errors.length > 0) {
              html += '<h3 style="margin-top: 20px; color: red;">Errores:</h3><ul>';
              result.errors.forEach(err => {
                html += \`<li><strong>\${err.filename}:</strong> \${err.error}</li>\`;
              });
              html += '</ul>';
            }
            
            if (dryRun && result.deleted > 0) {
              html += '<div class="warning" style="margin-top: 20px;"><p><strong>⚠️ Modo Dry Run:</strong> Ningún registro fue eliminado. Si deseas proceder con la eliminación, haz clic en "Limpiar Registros Huérfanos".</p></div>';
            }
            
            html += '</div>';
            resultDiv.innerHTML = html;
            resultDiv.className = dryRun ? 'warning' : 'success';
            resultDiv.style.display = 'block';
          } catch (error) {
            resultDiv.innerHTML = \`<div class="error"><strong>Error:</strong> \${error.message}</div>\`;
            resultDiv.className = 'error';
            resultDiv.style.display = 'block';
          } finally {
            btn.disabled = false;
            btn.textContent = dryRun ? '🔍 Analizar (Dry Run)' : '🧹 Limpiar Registros Huérfanos';
          }
        }
      </script>
    </body>
    </html>
  `);
});

// Initialize Payload
payload.init({
  secret: process.env.PAYLOAD_SECRET,
  mongoURL: process.env.MONGODB_URI,
  email:
    process.env.MJ_APIKEY_PUBLIC && process.env.MJ_APIKEY_PUBLIC
      ? {
          fromAddress: "non-reply@inverloan.com",
          fromName: "Inversiones Loan",
          transport: nodemailer.createTransport(
            mailjetTransport({
              host: "in-v3.mailjet.com",
              port: 587,
              auth: {
                apiKey: process.env.MJ_APIKEY_PUBLIC,
                apiSecret: process.env.MJ_APIKEY_PRIVATE,
              },
            })
          ),
        }
      : null,
  express: app,
  onInit: async () => {
    payload.logger.info(`Payload Admin URL: ${payload.getAdminURL()}`);
    
    // Registrar rutas de importación. importProducts tiene su propia auth por API-Key;
    // los otros dos no la tenían → requireUser antes de montarlos.
    app.use("/api/import", importProductsRouter);
    app.use("/api/import", requireUser, importSuppliersRouter);
    app.use("/api/import", requireUser, associateSuppliersRouter);

    // Registrar rutas del agente de IA
    app.use("/api/chat", chatRouter);

    // Registrar rutas para asociación masiva de imágenes
    app.use("/api/images", requireUser, associateImagesRouter);

    // Registrar rutas para limpieza de referencias null
    app.use("/api/cleanup", requireUser, cleanupNullMediaRouter);

    // Registrar rutas para limpieza de registros huérfanos de media
    app.use("/api/media", cleanupOrphanedMediaRouter);

    // Registrar rutas de sincronización con A2 Softway (pull - GET)
    app.use("/api/sync", requireUser, syncA2ProductsRouter);
    
    // Registrar rutas de actualización push desde A2 (push - POST)
    app.use("/api/a2", a2PushProductsRouter);
    
    // Registrar rutas de cupones de descuento
    app.use("/api/coupons", couponsRouter);
    console.log('[Payload] Rutas de cupones registradas en /api/coupons');
    
    // Registrar rutas de autenticación unificada (SOLO para frontend, NO interfiere con admin panel)
    // El admin panel usa /api/admins/login que es manejado por Payload automáticamente
    const authRouter = require("./routes/auth").default;
    app.use("/api/auth", authRouter);
    
    // test-vendedor-login desmontado: filtraba datos de vendedor (dni, código,
    // si tiene password) por email sin autenticación.
    const setPasswordRouter = require("./routes/set-vendedor-password").default;
    app.use("/api/test", setPasswordRouter); // valida admin internamente
    
    payload.logger.info("Rutas de importación registradas en /api/import");
    payload.logger.info("Rutas del agente IA registradas en /api/chat");
    payload.logger.info("Rutas de autenticación unificada registradas en /api/auth");
    payload.logger.info("Rutas de diagnóstico registradas en /api/test");
    payload.logger.info("Rutas de asociación de imágenes registradas en /api/images");
    payload.logger.info("Rutas de sincronización A2 (pull) registradas en /api/sync");
    payload.logger.info("Rutas de actualización A2 (push) registradas en /api/a2");
    payload.logger.info("Página de importación disponible en /import-products");
    payload.logger.info("Página de asociación de imágenes disponible en /associate-images");
    payload.logger.info("NOTA: El admin panel usa /api/admins/login (manejado por Payload)");
    
    app.use("/api/reports", reportsRouter);
    payload.logger.info("Rutas de reportes registradas en /api/reports");
    
    app.use("/api/cxp/reports", cxpReportsRouter);
    payload.logger.info("Rutas de reportes de CxP registradas en /api/cxp/reports");

    // Herramientas de admin gateadas por PERMISO DE DOMINIO (no solo autenticado):
    // respetan la matriz de roles. Las que escriben vía Mongo crudo usan 'update'
    // (la ruta es el único gate); las que escriben vía payload.* usan 'read' de
    // entrada y el CRUD real lo enforcean las colecciones.
    app.use("/api/inventory-fix", requirePermission("inventory", "update"), inventoryFixRouter);
    payload.logger.info("Rutas de corrección de inventario registradas en /api/inventory-fix");

    app.use("/api/inventory-transformation", requirePermission("inventory", "update"), inventoryTransformationRouter);
    payload.logger.info("Rutas de transformación de inventario registradas en /api/inventory-transformation");

    app.use("/api/lot-management", requirePermission("inventory", "update"), lotManagementRouter);
    payload.logger.info("Rutas de gestión de lotes registradas en /api/lot-management");

    app.use("/api/sistema-picking", requirePermission("inventory", "read"), pickingRouter);
    payload.logger.info("Rutas de picking registradas en /api/sistema-picking/lista");

    // purchase-suggestion: herramienta de compras (rutas absolutas /api/purchases/*).
    // OJO: el permiso se acota al prefijo /api/purchases. Antes iba como middleware SIN
    // path en app.use(...), por lo que requirePermission('purchasing','read') se aplicaba
    // a TODAS las rutas montadas después (admin-users, server-logs) → un usuario sin ese
    // permiso (p.ej. recién creado con mustChangePassword) recibía 403 "Sin permiso" al
    // cambiar su propia contraseña. La creación de O.C. la enforcea además la colección
    // purchase-orders (crudAccess 'purchasing').
    app.use("/api/purchases", requirePermission("purchasing", "read"));
    app.use(purchaseSuggestionRouter);
    payload.logger.info("Rutas de sugerencia de compra registradas en /api/purchases");

    app.use("/api/admin-users", require("./routes/admin-users").default);
    payload.logger.info("Rutas de alta/reset de usuarios backoffice en /api/admin-users");

    app.use("/api/server-logs", require("./routes/server-logs").default);
    payload.logger.info("Dashboard de logs del servidor en /api/server-logs (super-admin)");

    // Roles base + asignación a admins existentes (migración transparente)
    await seedRoles();

    // Auditoría: índice TTL de 90 días en request-logs + arranque del flush por lotes
    try {
      const RLModel = (payload as any).collections?.["request-logs"]?.Model;
      if (RLModel) {
        await RLModel.collection.createIndex({ timestamp: 1 }, { expireAfterSeconds: 7776000 });
        payload.logger.info("Índice TTL (90 días) creado en request-logs");
      }
    } catch (e: any) {
      console.error("[audit] no se pudo crear índice TTL de request-logs:", e?.message || e);
    }
    startRequestLogFlush();

    // Iniciar sincronización automática con A2 Softway
    startAutoSync();

    // Job nocturno de reconciliación de inventario (env-gated: RECON_ENABLED)
    startReconciliationJob(payload);

    // Sembrar los contadores de secuencia al máximo número existente (idempotente).
    // Sin esto, la numeración atómica arrancaría en 1 y chocaría con los documentos ya creados.
    try {
      await seedSequence(payload, 'ordenes', 'ordenes', 'number');
      await seedSequence(payload, 'purchase-orders', 'purchase-orders', 'poNumber');
      payload.logger.info('[Secuencias] Contadores de numeración sembrados.');
    } catch (err) {
      payload.logger.error('[Secuencias] Error sembrando contadores:', err);
    }
  },
});

// Add your own express routes here

// Manejar errores de payload demasiado grande
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err.type === 'entity.too.large') {
    console.error('[Server] Error entity.too.large detectado');
    console.error('[Server] Ruta:', req.path);
    console.error('[Server] Método:', req.method);
    console.error('[Server] Content-Type:', req.headers['content-type']);
    console.error('[Server] Content-Length:', req.headers['content-length']);
    
    // Si es una ruta de upload de archivos, dar un mensaje más específico
    if (req.path.includes('/upload-files')) {
      return res.status(413).json({
        success: false,
        error: "El tamaño total de la solicitud es demasiado grande",
        message: "El tamaño total de todos los archivos combinados excede el límite. El límite actual es de 500MB para el body completo. Intenta subir menos archivos a la vez.",
        hint: "Considera dividir la subida en lotes más pequeños (por ejemplo, 10-20 archivos por lote).",
      });
    }
    
    return res.status(413).json({
      error: "El archivo es demasiado grande",
      message: "El límite actual es de 500MB. El archivo enviado excede este límite.",
      hint: "Considera dividir la importación en lotes más pequeños o contacta al administrador para aumentar el límite.",
    });
  }
  next(err);
});

app.listen(Number(process.env.PORT) || 8000);
