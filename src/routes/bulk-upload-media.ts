import express, { Request, Response } from 'express';
import payload from 'payload';
import { PayloadRequest } from 'payload/types';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import multer from 'multer';

const router = express.Router();

// Función helper para obtener el MIME type basado en la extensión
function getMimeType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  const mimeTypes: { [key: string]: string } = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
  };
  return mimeTypes[ext] || 'application/octet-stream';
}

// Middleware para verificar autenticación de administrador
// Soporta tanto sesión como API Key
// IMPORTANTE: Este middleware NO debe leer el body para no consumir el stream
const authenticateAdmin = async (req: Request, res: Response, next: Function) => {
  const payloadReq = req as PayloadRequest;
  
  // Verificar si hay usuario en sesión
  if (payloadReq.user && payloadReq.user.collection === 'admins') {
    console.log('[Bulk Upload Media] Autenticación por sesión exitosa');
    return next();
  }
  
  // Si no hay sesión, verificar API Key desde el header (NO lee el body)
  const authHeader = req.headers.authorization;
  console.log('[Bulk Upload Media] Verificando API Key. Header recibido:', authHeader ? 'Sí' : 'No');
  
  if (authHeader) {
    console.log('[Bulk Upload Media] Header completo (primeros 100 chars):', authHeader.substring(0, 100));
  }
  
  if (authHeader && authHeader.startsWith('users API-Key ')) {
    const apiKey = authHeader.replace('users API-Key ', '').trim();
    console.log('[Bulk Upload Media] API Key extraído:', apiKey ? `${apiKey.substring(0, 10)}...` : 'vacío');
    
    try {
      // Verificar que payload esté inicializado
      if (!payload) {
        console.error('[Bulk Upload Media] ERROR: Payload no está inicializado');
        return res.status(500).json({
          success: false,
          message: 'Error interno: Payload no está inicializado. Intenta nuevamente en unos segundos.',
        });
      }
      
      // Buscar admin por API Key
      // En Payload CMS v1, buscar por API Key puede requerir diferentes métodos
      console.log('[Bulk Upload Media] Buscando admin con API Key...');
      
      // Intentar búsqueda directa primero
      let adminUser = await payload.find({
        collection: 'admins',
        where: {
          apiKey: {
            equals: apiKey,
          },
        },
        limit: 1,
      });
      
      // Si no se encuentra, intentar buscar todos y filtrar manualmente
      if (adminUser.docs.length === 0) {
        console.log('[Bulk Upload Media] Búsqueda directa falló, intentando búsqueda manual...');
        const allAdmins = await payload.find({
          collection: 'admins',
          limit: 1000, // Límite razonable
        });
        
        // Buscar manualmente comparando API Keys
        for (const admin of allAdmins.docs) {
          // Verificar si tiene apiKey y coincide exactamente
          if (admin.apiKey && admin.apiKey === apiKey) {
            adminUser.docs = [admin];
            console.log('[Bulk Upload Media] Usuario encontrado mediante búsqueda manual (exacta)');
            break;
          }
          // También verificar si el apiKey está en minúsculas o mayúsculas
          if (admin.apiKey && admin.apiKey.toLowerCase() === apiKey.toLowerCase()) {
            adminUser.docs = [admin];
            console.log('[Bulk Upload Media] Usuario encontrado (comparación case-insensitive)');
            break;
          }
        }
      }
      
      console.log('[Bulk Upload Media] Resultado de búsqueda de API Key:', adminUser.docs.length > 0 ? 'encontrado' : 'no encontrado');
      
      if (adminUser.docs.length > 0) {
        // Autenticación exitosa con API Key
        payloadReq.user = adminUser.docs[0] as any;
        console.log('[Bulk Upload Media] Autenticación por API Key exitosa');
        return next();
      } else {
        console.warn('[Bulk Upload Media] API Key no encontrado en la base de datos');
        console.warn('[Bulk Upload Media] API Key buscado:', apiKey.substring(0, 20) + '...');
        
        // Debug: mostrar información sobre los admins
        const allAdmins = await payload.find({
          collection: 'admins',
          limit: 5,
        });
        console.log('[Bulk Upload Media] Total de admins en BD:', allAdmins.docs.length);
        const adminsWithKey = allAdmins.docs.filter((admin: any) => admin.apiKey);
        console.log('[Bulk Upload Media] Admins con API Key configurado:', adminsWithKey.length);
        if (adminsWithKey.length > 0) {
          console.log('[Bulk Upload Media] Ejemplo de API Key en BD (primeros 20 chars):', adminsWithKey[0].apiKey?.substring(0, 20) + '...');
          console.log('[Bulk Upload Media] API Key recibido (primeros 20 chars):', apiKey.substring(0, 20) + '...');
          console.log('[Bulk Upload Media] ¿Coinciden exactamente?:', adminsWithKey[0].apiKey === apiKey);
          console.log('[Bulk Upload Media] ¿Coinciden (case-insensitive)?:', adminsWithKey[0].apiKey?.toLowerCase() === apiKey.toLowerCase());
          console.log('[Bulk Upload Media] Longitud API Key en BD:', adminsWithKey[0].apiKey?.length);
          console.log('[Bulk Upload Media] Longitud API Key recibido:', apiKey.length);
        } else {
          console.warn('[Bulk Upload Media] ⚠️ No hay ningún admin con API Key configurado en la base de datos');
        }
      }
    } catch (error: any) {
      console.error('[Bulk Upload Media] Error verificando API Key:', error);
      console.error('[Bulk Upload Media] Mensaje de error:', error.message);
      if (error.stack) {
        console.error('[Bulk Upload Media] Stack:', error.stack);
      }
    }
  } else {
    console.warn('[Bulk Upload Media] No se encontró header de autorización o formato incorrecto');
    if (authHeader) {
      console.warn('[Bulk Upload Media] Header recibido (primeros 50 chars):', authHeader.substring(0, 50));
      console.warn('[Bulk Upload Media] ¿Empieza con "users API-Key "?', authHeader.startsWith('users API-Key '));
    }
  }
  
  return res.status(401).json({ 
    success: false, 
    message: 'No autorizado. Se requiere autenticación de administrador (sesión o API Key).',
    hint: 'Asegúrate de incluir el header: Authorization: users API-Key TU_API_KEY'
  });
};

/**
 * Endpoint para registrar archivos ya subidos al servidor en la colección Media
 * Este endpoint asume que los archivos ya están en el directorio de media del servidor
 */
router.post('/register-existing-files', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const { mediaDirectory } = req.body;
    
    // Directorio por defecto donde Payload almacena los archivos
    // En producción, puede estar en dist/media o en la raíz del proyecto
    const possiblePaths = [
      path.resolve(process.cwd(), 'dist', 'media'), // Producción compilada
      path.resolve(process.cwd(), 'media'), // Desarrollo o producción sin dist
      path.resolve(__dirname, '..', '..', 'media'), // Relativo al archivo compilado
      path.resolve(__dirname, '..', 'media'), // Relativo al src
      path.resolve(process.cwd(), 'src', 'media'), // src/media (desarrollo)
      '/home/remoto/webloan/front_back/backend/src/media', // Ruta absoluta específica del servidor
    ];
    
    let defaultMediaDir: string | null = null;
    if (mediaDirectory) {
      defaultMediaDir = mediaDirectory;
    } else {
      for (const possiblePath of possiblePaths) {
        if (fs.existsSync(possiblePath)) {
          defaultMediaDir = possiblePath;
          break;
        }
      }
    }
    
    const mediaDir = defaultMediaDir;

    if (!mediaDir || !fs.existsSync(mediaDir)) {
      return res.status(400).json({
        success: false,
        message: `No se encontró el directorio de media. Rutas probadas: ${possiblePaths.join(', ')}`,
        possiblePaths: possiblePaths,
      });
    }

    console.log(`[Bulk Upload Media] Directorio de media encontrado: ${mediaDir}`);
    console.log(`[Bulk Upload Media] Escaneando directorio: ${mediaDir}`);

    // Leer todos los archivos del directorio
    const files = fs.readdirSync(mediaDir);
    const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg'];
    
    const results = {
      scanned: 0,
      registered: 0,
      skipped: 0,
      errors: [] as Array<{ filename: string; error: string }>,
    };

    for (const filename of files) {
      results.scanned++;
      
      try {
        // Verificar que es un archivo de imagen
        const ext = path.extname(filename).toLowerCase();
        if (!imageExtensions.includes(ext)) {
          results.skipped++;
          continue;
        }

        // Verificar si ya existe en la base de datos
        const existingMedia = await payload.find({
          collection: 'media',
          where: {
            filename: {
              equals: filename,
            },
          },
          limit: 1,
        });

        if (existingMedia.docs.length > 0) {
          results.skipped++;
          console.log(`[Bulk Upload Media] Archivo ya registrado: ${filename}`);
          continue;
        }

        // Obtener información del archivo
        const filePath = path.join(mediaDir, filename);
        const stats = fs.statSync(filePath);
        
        // Leer el archivo para obtener dimensiones (solo para imágenes)
        let width = 0;
        let height = 0;
        
        try {
          const metadata = await sharp(filePath).metadata();
          width = metadata.width || 0;
          height = metadata.height || 0;
        } catch (sharpError) {
          // Si sharp falla, dejar dimensiones en 0
          console.warn(`[Bulk Upload Media] No se pudieron obtener dimensiones para ${filename}:`, sharpError);
        }

        // Crear entrada en la colección Media
        // Si el archivo ya está en el directorio de media, necesitamos crear el registro
        // de manera que Payload lo reconozca. Usamos un enfoque directo con el stream del archivo.
        const fileStream = fs.createReadStream(filePath);
        
        // Payload espera un objeto File o un stream con propiedades específicas
        // Crear un objeto que simule un File con las propiedades necesarias
        const fileData: any = {
          data: fileStream,
          name: filename,
          size: stats.size,
          mimetype: getMimeType(filename),
          encoding: 'binary',
        };
        
        const newMedia = await payload.create({
          collection: 'media',
          data: {
            filename: filename,
            alt: path.parse(filename).name, // Usar el nombre del archivo sin extensión como alt
            width: width,
            height: height,
          },
          file: fileData, // Payload procesará el archivo
        });

        results.registered++;
        console.log(`[Bulk Upload Media] Archivo registrado: ${filename} (ID: ${newMedia.id})`);
      } catch (error: any) {
        const errorMsg = error.message || 'Error desconocido';
        results.errors.push({ filename, error: errorMsg });
        console.error(`[Bulk Upload Media] Error procesando ${filename}:`, error);
      }
    }

    return res.json({
      success: true,
      message: 'Proceso de registro completado',
      result: results,
    });
  } catch (error: any) {
    console.error('[Bulk Upload Media] Error general:', error);
    return res.status(500).json({
      success: false,
      message: 'Error al procesar el registro',
      error: error.message,
    });
  }
});

/**
 * Endpoint GET para registrar archivos existentes (más fácil de usar desde el navegador)
 * Ejemplo: GET /api/media/register-existing-files?apiKey=TU_API_KEY
 */
router.get('/register-existing-files', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const { mediaDirectory } = req.query;
    
    // Directorio por defecto donde Payload almacena los archivos
    const possiblePaths = [
      path.resolve(process.cwd(), 'dist', 'media'), // Producción compilada
      path.resolve(process.cwd(), 'media'), // Desarrollo o producción sin dist
      path.resolve(__dirname, '..', '..', 'media'), // Relativo al archivo compilado
      path.resolve(__dirname, '..', 'media'), // Relativo al src
      path.resolve(process.cwd(), 'src', 'media'), // src/media (desarrollo)
      '/home/remoto/webloan/front_back/backend/src/media', // Ruta absoluta específica del servidor
    ];
    
    let defaultMediaDir: string | null = null;
    if (mediaDirectory && typeof mediaDirectory === 'string') {
      defaultMediaDir = mediaDirectory;
    } else {
      for (const possiblePath of possiblePaths) {
        if (fs.existsSync(possiblePath)) {
          defaultMediaDir = possiblePath;
          break;
        }
      }
    }
    
    const mediaDir = defaultMediaDir;

    if (!mediaDir || !fs.existsSync(mediaDir)) {
      return res.status(400).json({
        success: false,
        message: `No se encontró el directorio de media. Rutas probadas: ${possiblePaths.join(', ')}`,
        possiblePaths: possiblePaths,
      });
    }

    console.log(`[Bulk Upload Media] Directorio de media encontrado: ${mediaDir}`);
    console.log(`[Bulk Upload Media] Escaneando directorio: ${mediaDir}`);

    // Leer todos los archivos del directorio
    const files = fs.readdirSync(mediaDir);
    const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg'];
    
    const results = {
      scanned: 0,
      registered: 0,
      skipped: 0,
      errors: [] as Array<{ filename: string; error: string }>,
    };

    for (const filename of files) {
      results.scanned++;
      
      try {
        // Verificar que es un archivo de imagen
        const ext = path.extname(filename).toLowerCase();
        if (!imageExtensions.includes(ext)) {
          results.skipped++;
          continue;
        }

        // Verificar si ya existe en la base de datos
        const existingMedia = await payload.find({
          collection: 'media',
          where: {
            filename: {
              equals: filename,
            },
          },
          limit: 1,
        });

        if (existingMedia.docs.length > 0) {
          results.skipped++;
          console.log(`[Bulk Upload Media] Archivo ya registrado: ${filename}`);
          continue;
        }

        // Obtener información del archivo
        const filePath = path.join(mediaDir, filename);
        const stats = fs.statSync(filePath);
        
        // Leer el archivo para obtener dimensiones (solo para imágenes)
        let width = 0;
        let height = 0;
        
        try {
          const metadata = await sharp(filePath).metadata();
          width = metadata.width || 0;
          height = metadata.height || 0;
        } catch (sharpError) {
          // Si sharp falla, dejar dimensiones en 0
          console.warn(`[Bulk Upload Media] No se pudieron obtener dimensiones para ${filename}:`, sharpError);
        }

        // Crear entrada en la colección Media
        const fileStream = fs.createReadStream(filePath);
        
        const fileData: any = {
          data: fileStream,
          name: filename,
          size: stats.size,
          mimetype: getMimeType(filename),
          encoding: 'binary',
        };
        
        const newMedia = await payload.create({
          collection: 'media',
          data: {
            filename: filename,
            alt: path.parse(filename).name,
            width: width,
            height: height,
          },
          file: fileData,
        });

        results.registered++;
        console.log(`[Bulk Upload Media] Archivo registrado: ${filename} (ID: ${newMedia.id})`);
      } catch (error: any) {
        const errorMsg = error.message || 'Error desconocido';
        results.errors.push({ filename, error: errorMsg });
        console.error(`[Bulk Upload Media] Error procesando ${filename}:`, error);
      }
    }

    return res.json({
      success: true,
      message: 'Proceso de registro completado',
      result: results,
    });
  } catch (error: any) {
    console.error('[Bulk Upload Media] Error general:', error);
    return res.status(500).json({
      success: false,
      message: 'Error al procesar el registro',
      error: error.message,
    });
  }
});

// Configurar multer para subida de archivos
// Helper para encontrar el directorio de media
const findMediaDirectory = (): string | null => {
  const possiblePaths = [
    path.resolve(process.cwd(), 'dist', 'media'), // Producción compilada
    path.resolve(process.cwd(), 'media'), // Desarrollo o producción sin dist
    path.resolve(__dirname, '..', '..', 'media'), // Relativo al archivo compilado
    path.resolve(__dirname, '..', 'media'), // Relativo al src
    path.resolve(process.cwd(), 'src', 'media'), // src/media (desarrollo)
    '/home/remoto/webloan/front_back/backend/src/media', // Ruta absoluta específica del servidor
  ];
  
  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      return p;
    }
  }
  
  // Si no existe, crear el directorio en la ubicación más probable
  const defaultPath = path.resolve(process.cwd(), 'media');
  try {
    fs.mkdirSync(defaultPath, { recursive: true });
    return defaultPath;
  } catch (error) {
    console.error('[Bulk Upload Media] Error creando directorio de media:', error);
    return null;
  }
};

const mediaDir = findMediaDirectory();

// Configurar almacenamiento de multer
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!mediaDir) {
      return cb(new Error('No se pudo encontrar o crear el directorio de media'), '');
    }
    cb(null, mediaDir);
  },
  filename: (req, file, cb) => {
    // Mantener el nombre original del archivo
    // Si el archivo ya existe, multer lo sobrescribirá
    // Luego verificaremos y eliminaremos el duplicado si es necesario
    cb(null, file.originalname);
  },
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 500 * 1024 * 1024, // 500MB por archivo
    files: 100, // Máximo 100 archivos a la vez
  },
  fileFilter: (req, file, cb) => {
    // Solo permitir imágenes
    const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (imageExtensions.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`Tipo de archivo no permitido: ${ext}. Solo se permiten imágenes.`));
    }
  },
});

/**
 * Endpoint para subir múltiples archivos y registrarlos en Media
 * Este endpoint recibe archivos mediante FormData y los sube al servidor
 */
// IMPORTANTE: El middleware de autenticación debe ejecutarse ANTES de multer
// pero multer debe procesar el body antes de que Express intente parsearlo
router.post('/upload-files', 
  // Middleware para verificar Content-Length antes de procesar
  (req: Request, res: Response, next: Function) => {
    const contentLength = req.headers['content-length'];
    const contentType = req.headers['content-type'];
    
    console.log('[Bulk Upload Media] Preparando procesamiento...');
    console.log('[Bulk Upload Media] Content-Type:', contentType);
    console.log('[Bulk Upload Media] Content-Length:', contentLength);
    
    // Verificar que es multipart
    if (!contentType || !contentType.includes('multipart/form-data')) {
      return res.status(400).json({
        success: false,
        message: 'Content-Type debe ser multipart/form-data',
      });
    }
    
    // Verificar que hay Content-Length
    if (!contentLength) {
      console.warn('[Bulk Upload Media] Advertencia: No se recibió Content-Length header');
    }
    
    next();
  },
  // Procesar archivos con multer PRIMERO (sin autenticación previa)
  // La autenticación se hará después de que multer procese el stream
  // Luego procesar los archivos con multer
  (req: Request, res: Response, next: Function) => {
    console.log('[Bulk Upload Media] Iniciando procesamiento con multer...');
    console.log('[Bulk Upload Media] Content-Type:', req.headers['content-type']);
    console.log('[Bulk Upload Media] Content-Length:', req.headers['content-length']);
    
    // Verificar que el stream no se haya consumido
    // Nota: req.readableEnded puede ser true si el stream ya terminó, pero eso no significa que se consumió
    // Verificamos mejor si req.body ya existe (lo que indicaría que Express lo parseó)
    if (req.body && Object.keys(req.body).length > 0 && !req.files) {
      console.error('[Bulk Upload Media] ERROR: El body ya fue parseado antes de llegar a multer');
      console.error('[Bulk Upload Media] Body parseado:', Object.keys(req.body));
      return res.status(400).json({
        success: false,
        message: 'El body fue parseado prematuramente. El endpoint de upload debe estar antes de los middlewares de Payload.',
      });
    }
    
    // Usar multer directamente con manejo de errores
    // Usar 'as any' para evitar conflictos de tipos entre @types/express y @types/multer
    (upload.array('files', 100) as any)(req as any, res as any, (err: any) => {
      if (err) {
        console.error('[Bulk Upload Media] Error de multer:', err);
        console.error('[Bulk Upload Media] Código de error:', err.code);
        console.error('[Bulk Upload Media] Mensaje de error:', err.message);
        console.error('[Bulk Upload Media] Stack:', err.stack);
        
        // Error específico: "Unexpected end of form"
        if (err.message && err.message.includes('Unexpected end of form')) {
          console.error('[Bulk Upload Media] El formulario se cortó antes de completarse. Posibles causas:');
          console.error('  1. Nginx/proxy está cortando la conexión');
          console.error('  2. El Content-Length no coincide con el tamaño real');
          console.error('  3. La conexión se perdió durante la transferencia');
          
          return res.status(400).json({
            success: false,
            message: 'Error: El formulario se cortó antes de completarse. Esto puede ser causado por Nginx o un proxy que está limitando el tamaño de la solicitud. Verifica la configuración de client_max_body_size en Nginx.',
            error: err.message,
            code: 'UNEXPECTED_END_OF_FORM',
            hint: 'Verifica la configuración de Nginx (client_max_body_size) o intenta subir menos archivos a la vez.',
          });
        }
        
        if (err.code === 'LIMIT_FILE_SIZE') {
          console.error('[Bulk Upload Media] Error LIMIT_FILE_SIZE - Archivo individual demasiado grande');
          return res.status(413).json({
            success: false,
            message: 'El archivo es demasiado grande. El límite máximo es 500MB por archivo.',
            error: err.message,
            code: err.code,
          });
        }
        if (err.code === 'LIMIT_FILE_COUNT') {
          console.error('[Bulk Upload Media] Error LIMIT_FILE_COUNT - Demasiados archivos');
          return res.status(413).json({
            success: false,
            message: 'Demasiados archivos. El límite máximo es 100 archivos por solicitud.',
            error: err.message,
            code: err.code,
          });
        }
        if (err.code === 'LIMIT_UNEXPECTED_FILE') {
          console.error('[Bulk Upload Media] Error LIMIT_UNEXPECTED_FILE - Campo inesperado');
          return res.status(400).json({
            success: false,
            message: 'Campo de archivo inesperado. Use el campo "files" para subir archivos.',
            error: err.message,
            code: err.code,
          });
        }
        // Si el error no tiene código específico, podría ser un error de Express (entity.too.large)
        // o un error de conexión
        console.error('[Bulk Upload Media] Error desconocido de multer:', err);
        return res.status(400).json({
          success: false,
          message: 'Error al procesar archivos: ' + (err.message || 'Error desconocido'),
          error: err.message || 'Error desconocido',
          code: err.code || 'UNKNOWN',
        });
      }
      console.log('[Bulk Upload Media] Multer procesó correctamente, continuando...');
      next();
    });
  },
  // Autenticar DESPUÉS de que multer procese el stream
  async (req: Request, res: Response, next: Function) => {
    console.log('[Bulk Upload Media] Verificando autenticación después de multer...');
    await authenticateAdmin(req, res, next);
  },
  async (req: Request, res: Response) => {
  try {
    console.log('[Bulk Upload Media] Procesando solicitud de subida...');
    const files = req.files as Express.Multer.File[];
    
    console.log('[Bulk Upload Media] Archivos recibidos:', files ? files.length : 0);
    if (files && files.length > 0) {
      console.log('[Bulk Upload Media] Tamaños de archivos:');
      files.forEach((file, index) => {
        console.log(`  [${index + 1}] ${file.originalname}: ${(file.size / 1024 / 1024).toFixed(2)} MB`);
      });
    }
    
    if (!files || files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No se recibieron archivos para subir',
      });
    }

    if (!mediaDir) {
      return res.status(500).json({
        success: false,
        message: 'No se pudo encontrar o crear el directorio de media',
      });
    }

    console.log(`[Bulk Upload Media] Procesando ${files.length} archivos...`);

    const results = {
      uploaded: 0,
      registered: 0,
      skipped: 0,
      errors: [] as Array<{ filename: string; error: string }>,
    };

    for (const file of files) {
      try {
        // Usar el nombre original del archivo
        const originalFilename = file.originalname || file.filename;
        
        // Verificar si ya existe en la base de datos
        const existingMedia = await payload.find({
          collection: 'media',
          where: {
            filename: {
              equals: originalFilename,
            },
          },
          limit: 1,
        });

        // El archivo ya está guardado por multer en mediaDir
        // Multer guarda con el nombre original, así que el path será con originalFilename
        const filePath = path.join(mediaDir, originalFilename);
        
        // Verificar si el archivo físico ya existía antes de la subida
        // Como multer ya guardó el archivo, necesitamos detectar si ya existía
        // Estrategia: verificar la fecha de modificación del archivo
        // Si el archivo tiene más de 3 segundos de antigüedad, probablemente ya existía
        // (los archivos recién subidos tienen menos de 1 segundo)
        let fileAlreadyExisted = false;
        
        if (fs.existsSync(filePath)) {
          const stats = fs.statSync(filePath);
          const fileAge = Date.now() - stats.mtimeMs;
          
          // Si el archivo tiene más de 3 segundos de antigüedad, probablemente ya existía
          // Esto es porque multer acaba de guardarlo, así que debería ser muy reciente
          if (fileAge > 3000) {
            fileAlreadyExisted = true;
            console.log(`[Bulk Upload Media] Archivo físico ya existía: ${originalFilename} (edad: ${Math.round(fileAge / 1000)}s)`);
          }
        }

        // Si ya existe en la base de datos O el archivo físico ya existía, omitirlo
        if (existingMedia.docs.length > 0 || fileAlreadyExisted) {
          // Si multer sobrescribió un archivo existente, eliminar el archivo que acaba de guardar
          // para evitar duplicados y mantener el archivo original
          if (fileAlreadyExisted && fs.existsSync(filePath)) {
            try {
              fs.unlinkSync(filePath);
              console.log(`[Bulk Upload Media] Archivo duplicado eliminado (se mantiene el original): ${originalFilename}`);
            } catch (unlinkError) {
              console.warn(`[Bulk Upload Media] No se pudo eliminar archivo duplicado ${originalFilename}:`, unlinkError);
            }
          }
          
          results.skipped++;
          const reason = existingMedia.docs.length > 0 ? 'ya registrado en BD' : 'archivo físico ya existía';
          console.log(`[Bulk Upload Media] Archivo omitido (${reason}): ${originalFilename}`);
          continue;
        }
        
        // Verificar que el archivo existe (debería existir porque multer lo guardó)
        if (!fs.existsSync(filePath)) {
          throw new Error(`El archivo no existe en ${filePath}`);
        }

        console.log(`[Bulk Upload Media] Creando entrada en Media para ${originalFilename}...`);
        console.log(`[Bulk Upload Media] File path: ${filePath}`);
        console.log(`[Bulk Upload Media] File size: ${file.size} bytes`);
        
        // Leer el archivo como buffer en lugar de usar stream
        // Payload puede tener problemas procesando streams, especialmente si ya se consumieron
        const fileBuffer = fs.readFileSync(filePath);
        
        // Payload espera un objeto con propiedades específicas
        // Usar buffer en lugar de stream para evitar problemas de consumo
        const fileData: any = {
          data: fileBuffer,
          name: originalFilename, // Usar el nombre original
          size: file.size,
          mimetype: file.mimetype || getMimeType(originalFilename),
          encoding: 'binary',
        };
        
        console.log(`[Bulk Upload Media] File data preparado:`, {
          name: fileData.name,
          size: fileData.size,
          mimetype: fileData.mimetype,
          hasBuffer: !!fileData.data,
          bufferLength: fileData.data ? fileData.data.length : 0,
        });
        
        // NO pasar width y height en el data, Payload los calculará automáticamente
        // Si los pasamos y Payload también los calcula, puede haber conflictos
        const newMedia = await payload.create({
          collection: 'media',
          data: {
            filename: originalFilename,
            alt: path.parse(originalFilename).name,
          },
          file: fileData,
        });

        results.uploaded++;
        results.registered++;
        console.log(`[Bulk Upload Media] Archivo subido y registrado: ${file.filename} (ID: ${newMedia.id})`);
      } catch (error: any) {
        const errorMsg = error.message || 'Error desconocido';
        results.errors.push({ filename: file.filename, error: errorMsg });
        console.error(`[Bulk Upload Media] Error procesando ${file.filename}:`, error);
      }
    }

    return res.json({
      success: true,
      message: 'Proceso de subida completado',
      result: results,
    });
  } catch (error: any) {
    console.error('[Bulk Upload Media] Error general:', error);
    return res.status(500).json({
      success: false,
      message: 'Error al procesar la subida',
      error: error.message,
    });
  }
});

export default router;

