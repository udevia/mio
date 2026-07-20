import express, { Request, Response } from "express";
import payload from "payload";
import { userCan } from "../access";

const router = express.Router();

// Configurar límite específico para esta ruta (aunque ya está en el middleware global)
// Esto asegura que las importaciones grandes funcionen
router.use(express.json({ limit: '200mb' }));
router.use(express.urlencoded({ extended: true, limit: '200mb' }));

// Interfaz para los datos de A2 Softway
interface A2Product {
  codigo: string; // Código interno del producto
  nombre?: string; // Nombre del producto (requerido solo para creación)
  descripcion?: string; // Descripción opcional
  precio?: number; // Precio unitario (requerido solo para creación)
  precio_oferta?: number; // Precio en oferta (opcional)
  existencia?: number; // Cantidad en inventario (opcional en actualizaciones)
  categoria?: string; // Nombre de la categoría (opcional en actualizaciones)
  impuesto?: number; // Porcentaje de impuesto (default 16)
  sku?: string; // SKU (si no viene, usar codigo)
  unidad_venta?: number; // Unidades por compra (default 1)
  rubro?: string; // Rubro para clasificación de facturación (ej: viveres, licores, huevos)
  porPeso?: boolean | string; // Si es true/"True", el producto se vende por peso (kg) y permite decimales
  esPeso?: boolean | string; // Alias de porPeso (acepta "True"/"False" como string)
  peso?: boolean | string; // Alias de porPeso (acepta "True"/"False" como string)
  peso_kg?: number; // Peso unitario en kilogramos (opcional)
  detal?: boolean | string; // Campo detal (booleano defecto false)
}

interface ImportResult {
  success: number;
  errors: number;
  created: number;
  updated: number;
  details: Array<{
    codigo: string;
    nombre: string;
    status: "created" | "updated" | "error";
    message?: string;
  }>;
}

/**
 * Función para buscar o crear categoría
 */
async function findOrCreateCategory(categoryName: string): Promise<string | null> {
  try {
    // Normalizar el nombre de la categoría
    const normalizedName = categoryName.trim();
    if (!normalizedName) {
      return null;
    }

    // Buscar categoría por nombre (case-insensitive)
    const existingCategory = await payload.find({
      collection: "categorias",
      where: {
        name: {
          equals: normalizedName,
        },
      },
      limit: 1,
    });

    if (existingCategory.docs.length > 0) {
      return existingCategory.docs[0].id;
    }

    // También buscar por slug (por si acaso hay duplicados con diferentes mayúsculas/minúsculas)
    // El slug se genera automáticamente desde el nombre, así que intentamos crear
    // Si falla por slug duplicado, buscamos de nuevo
    try {
      const newCategory = await payload.create({
        collection: "categorias",
        data: {
          name: normalizedName,
          featured: false,
        },
      });

      return newCategory.id;
    } catch (createError: any) {
      // Si el error es por slug duplicado, buscar la categoría existente
      if (createError.status === 400 && createError.data?.some((err: any) => err.field === 'slug')) {
        console.log(`Slug duplicado para categoría ${normalizedName}, buscando existente...`);
        
        // Intentar buscar por slug generado (normalmente es el nombre en minúsculas con guiones)
        const slug = normalizedName.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
        const existingBySlug = await payload.find({
          collection: "categorias",
          where: {
            slug: {
              equals: slug,
            },
          },
          limit: 1,
        });

        if (existingBySlug.docs.length > 0) {
          console.log(`Categoría encontrada por slug: ${slug}`);
          return existingBySlug.docs[0].id;
        }

        // Si aún no se encuentra, buscar todas las categorías y comparar nombres (case-insensitive)
        const allCategories = await payload.find({
          collection: "categorias",
          limit: 1000,
        });

        const found = allCategories.docs.find(
          (cat: any) => cat.name?.toLowerCase().trim() === normalizedName.toLowerCase().trim()
        );

        if (found) {
          console.log(`Categoría encontrada por comparación de nombres: ${found.name}`);
          return found.id;
        }
      }

      // Si es otro tipo de error, re-lanzarlo
      throw createError;
    }
  } catch (error: any) {
    console.error(`Error al buscar/crear categoría ${categoryName}:`, error.message || error);
    return null;
  }
}

/**
 * Función helper para convertir valores a booleano
 * Acepta: true, false, "True", "False", "true", "false", "1", "0", 1, 0
 */
function toBoolean(value: any): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return normalized === 'true' || normalized === '1' || normalized === 'yes' || normalized === 'si';
  }
  return false;
}

/**
 * Función para mapear producto de A2 Softway a estructura del ecommerce
 */
async function mapA2ProductToEcommerce(
  a2Product: A2Product
): Promise<{
  title: string;
  sku: string;
  code: string;
  descripcion: string;
  tax: number;
  price: number;
  sale_price?: number;
  quantity: number;
  unit: number;
  categories: string[];
  showInCatalog: boolean;
  images?: any[];
  rubro?: string;
  allowDecimals?: boolean;
  unitLabel?: string;
  weight?: number; // Peso en kilos
  detal?: boolean;
}> {
  // Buscar o crear categoría si viene informada
  let categories: string[] = [];
  if (a2Product.categoria) {
    const categoryId = await findOrCreateCategory(a2Product.categoria);
    if (categoryId) categories = [categoryId];
  }

  // Procesar rubro: si viene vacío o solo espacios, dejarlo como undefined
  let rubro: string | undefined = undefined;
  if (a2Product.rubro && typeof a2Product.rubro === 'string') {
    const rubroTrimmed = a2Product.rubro.trim();
    if (rubroTrimmed.length > 0) {
      rubro = rubroTrimmed.toLowerCase(); // Normalizar a minúsculas
    }
  }

  // Determinar si el producto es por peso (acepta cualquiera de los alias)
  // Convierte strings como "True", "False" a booleanos
  const esPorPeso = toBoolean(a2Product.porPeso) || 
                    toBoolean(a2Product.esPeso) || 
                    toBoolean(a2Product.peso);

  return {
    title: a2Product.nombre,
    sku: a2Product.sku || a2Product.codigo,
    code: a2Product.codigo,
    descripcion: a2Product.descripcion || a2Product.nombre,
    // Usar nullish coalescing para permitir 0 como valor válido
    tax: a2Product.impuesto !== undefined && a2Product.impuesto !== null ? a2Product.impuesto : 16,
    price: a2Product.precio || 0,
    sale_price: a2Product.precio_oferta || undefined,
    quantity: a2Product.existencia || 0,
    unit: a2Product.unidad_venta || 1,
    categories,
    showInCatalog: true,
    rubro: rubro, // Incluir rubro (puede ser undefined si no viene o está vacío)
    // Campos para productos por peso
    allowDecimals: esPorPeso, // Si es por peso, permite decimales
    unitLabel: esPorPeso ? 'kg' : 'unidad', // Si es por peso, usar kg
    weight: a2Product.peso_kg !== undefined ? a2Product.peso_kg : undefined, // Asignar el peso si viene en el JSON
    detal: toBoolean(a2Product.detal), // Mapear campo detal
  };
}

/**
 * Endpoint POST para importar productos masivamente
 * POST /api/import/products
 */
router.post("/products", async (req: Request, res: Response) => {
  try {
    // Validar que el body sea válido JSON
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({
        error: "El cuerpo de la petición debe ser un objeto JSON válido.",
        received: typeof req.body,
      });
    }

    // Verificar autenticación - soporta API Key y JWT
    let user;
    const authHeader = req.headers.authorization;

    console.log("Authorization header recibido:", authHeader ? "Sí" : "No");
    
    if (authHeader) {
      // Intentar con API Key (método más confiable en Payload v1)
      if (authHeader.startsWith("users API-Key ")) {
        const apiKey = authHeader.replace("users API-Key ", "").trim();
        console.log("API Key extraído (longitud):", apiKey.length, "caracteres");
        console.log("API Key completo:", apiKey);
        
        // En Payload CMS v1, buscar por API Key puede requerir diferentes métodos
        // Intentar búsqueda directa primero
        let userResult = await payload.find({
          collection: "admins",
          where: {
            apiKey: {
              equals: apiKey,
            },
          },
          limit: 1,
        });
        
        // Si no se encuentra, intentar buscar todos y filtrar manualmente
        if (userResult.docs.length === 0) {
          console.log("Búsqueda directa falló, intentando búsqueda manual...");
          const allAdmins = await payload.find({
            collection: "admins",
            limit: 100, // Buscar en más registros
          });
          
          console.log("Total de admins encontrados:", allAdmins.docs.length);
          
          // Buscar manualmente en todos los admins
          for (const admin of allAdmins.docs) {
            // Verificar si tiene apiKey y coincide
            if (admin.apiKey && admin.apiKey === apiKey) {
              userResult.docs = [admin];
              console.log("Usuario encontrado mediante búsqueda manual");
              break;
            }
            // También verificar si el apiKey está en minúsculas o mayúsculas
            if (admin.apiKey && admin.apiKey.toLowerCase() === apiKey.toLowerCase()) {
              userResult.docs = [admin];
              console.log("Usuario encontrado (comparación case-insensitive)");
              break;
            }
          }
        }
        
        console.log("Usuarios encontrados con API Key:", userResult.docs.length);
        
        if (userResult.docs.length > 0) {
          user = userResult.docs[0];
          console.log("Usuario autenticado:", user.email || user.name);
          console.log("Permisos de productos:", user.products);
        } else {
          console.log("No se encontró usuario con ese API Key");
          // Debug: mostrar información sobre los admins
          const allAdmins = await payload.find({
            collection: "admins",
            limit: 5,
          });
          console.log("Total de admins en BD:", allAdmins.docs.length);
          const adminsWithKey = allAdmins.docs.filter(admin => admin.apiKey);
          console.log("Admins con API Key configurado:", adminsWithKey.length);
          if (adminsWithKey.length > 0) {
            console.log("Ejemplo de API Key en BD (primeros 20 chars):", adminsWithKey[0].apiKey?.substring(0, 20) + "...");
            console.log("API Key recibido (primeros 20 chars):", apiKey.substring(0, 20) + "...");
            console.log("¿Coinciden exactamente?:", adminsWithKey[0].apiKey === apiKey);
            console.log("¿Coinciden (case-insensitive)?:", adminsWithKey[0].apiKey?.toLowerCase() === apiKey.toLowerCase());
            console.log("Longitud API Key en BD:", adminsWithKey[0].apiKey?.length);
            console.log("Longitud API Key recibido:", apiKey.length);
          } else {
            console.log("⚠️ No hay ningún admin con API Key configurado en la base de datos");
          }
        }
      }
      // Intentar con JWT Token (para uso desde el admin panel)
      else if (authHeader.startsWith("JWT ")) {
        const token = authHeader.replace("JWT ", "");
        // En Payload v1, los tokens JWT se pueden verificar buscando en la colección
        // Por ahora, permitimos acceso si viene desde el admin (cookie session)
        // Para mayor seguridad, se recomienda usar API Key
        // Si viene desde el admin panel, las cookies ya validan la sesión
        // Por simplicidad, permitimos acceso si hay cookie de sesión
        if (req.headers.cookie && req.headers.cookie.includes("payload-token")) {
          // Si hay cookie de sesión del admin, permitir acceso
          // Nota: Para producción, deberías validar el token JWT correctamente
          // Por ahora, esto permite usar desde el admin panel
          user = { products: { create: true } }; // Usuario temporal para admin panel
        }
      } else {
        console.log("Formato de Authorization header no reconocido. Debe ser 'users API-Key ...' o 'JWT ...'");
      }
    } else {
      console.log("No se recibió header Authorization");
    }

    // Si no hay autenticación, rechazar
    if (!user || !user.products?.create) {
      const errorMsg = !authHeader 
        ? "No se recibió header Authorization. Asegúrate de incluir: 'Authorization: users API-Key {tu_api_key}'"
        : !user
        ? "API Key inválido o usuario no encontrado. Verifica que el API Key sea correcto y que el usuario tenga permisos de creación de productos."
        : "El usuario no tiene permisos de creación de productos.";
      
      return res.status(401).json({
        error: errorMsg,
        debug: process.env.NODE_ENV !== "production" ? {
          authHeaderReceived: !!authHeader,
          authHeaderFormat: authHeader ? (authHeader.startsWith("users API-Key ") ? "API Key" : authHeader.startsWith("JWT ") ? "JWT" : "Desconocido") : "N/A"
        } : undefined
      });
    }

    // Validar estructura del body
    if (!req.body.products && !Array.isArray(req.body)) {
      return res.status(400).json({
        error: "El cuerpo debe contener un campo 'products' con un array, o ser directamente un array.",
        bodyKeys: Object.keys(req.body || {}),
      });
    }

    // Obtener productos: puede venir como req.body.products o directamente como array
    const products = Array.isArray(req.body) ? req.body : req.body.products;
    const updateExisting = req.body.updateExisting || false;

    if (!Array.isArray(products) || products.length === 0) {
      return res.status(400).json({
        error: "Se requiere un array de productos válido.",
        productsType: typeof products,
        productsLength: Array.isArray(products) ? products.length : 'N/A',
      });
    }

    console.log(`Iniciando importación de ${products.length} productos...`);

    const result: ImportResult = {
      success: 0,
      errors: 0,
      created: 0,
      updated: 0,
      details: [],
    };

    // Procesar en lotes para evitar timeouts y mejorar rendimiento
    const BATCH_SIZE = 100; // Procesar 100 productos a la vez
    const totalBatches = Math.ceil(products.length / BATCH_SIZE);
    
    console.log(`Procesando en ${totalBatches} lotes de ${BATCH_SIZE} productos cada uno...`);

    // Procesar cada producto en lotes
    for (let batchIndex = 0; batchIndex < totalBatches; batchIndex++) {
      const startIndex = batchIndex * BATCH_SIZE;
      const endIndex = Math.min(startIndex + BATCH_SIZE, products.length);
      const batch = products.slice(startIndex, endIndex);
      
      console.log(`Procesando lote ${batchIndex + 1}/${totalBatches} (productos ${startIndex + 1}-${endIndex} de ${products.length})...`);
      
      for (let a2Product of batch) {
        try {
        // Soporte para formato rápido "codigo;detal" (string)
        if (typeof a2Product === 'string') {
          const parts = a2Product.split(';');
          if (parts.length >= 2) {
            a2Product = {
              codigo: parts[0].trim(),
              detal: parts[1].trim()
            } as any;
          }
        }

        // Validar datos mínimos requeridos
        if (!a2Product.codigo) {
          result.errors++;
          result.details.push({
            codigo: "N/A",
            nombre: "N/A",
            status: "error",
            message: "Falta el campo requerido 'codigo'",
          });
          continue;
        }

        // Si es producto nuevo, requiere nombre y precio
        const existingProduct = await payload.find({
          collection: "productos",
          where: {
            code: {
              equals: a2Product.codigo,
            },
          },
          limit: 1,
        });

        const exists = existingProduct.docs.length > 0;

        if (!exists && (!a2Product.nombre || a2Product.precio === undefined)) {
          result.errors++;
          result.details.push({
            codigo: a2Product.codigo,
            nombre: a2Product.nombre || "N/A",
            status: "error",
            message: "Los productos nuevos requieren 'nombre', 'precio' y 'categoria'",
          });
          continue;
        }

        // Mapear producto
        const productData = await mapA2ProductToEcommerce(a2Product);
        
        // Asignar imagen por defecto si no tiene imágenes y es nuevo
        if (!exists) {
          const DEFAULT_IMAGE_ID = "69302f9bc143c251c2b57b85";
          if (!productData.images || !Array.isArray(productData.images) || productData.images.length === 0) {
            (productData as any).images = [
              {
                image: DEFAULT_IMAGE_ID,
              },
            ];
          }
        }

        if (exists && updateExisting) {
          // ACTUALIZAR producto existente
          const currentStock = Number(existingProduct.docs[0].quantity) || 0;
          const newStock = a2Product.existencia !== undefined ? Number(a2Product.existencia) : currentStock;
          const delta = Math.round((newStock - currentStock) * 10000) / 10000;

          const updateData: any = {
            detal: productData.detal,           // Siempre actualizar detal si viene
          };

          // Solo actualizar otros campos si vienen definidos en el JSON
          if (a2Product.nombre) updateData.title = productData.title;
          if (a2Product.descripcion) updateData.descripcion = productData.descripcion;
          if (a2Product.precio !== undefined) updateData.price = productData.price;
          if (a2Product.precio_oferta !== undefined) updateData.sale_price = productData.sale_price;
          if (a2Product.sku) updateData.sku = productData.sku;
          if (a2Product.codigo) updateData.code = productData.code;
          if (a2Product.unidad_venta !== undefined) updateData.unit = productData.unit;
          if (a2Product.impuesto !== undefined) updateData.tax = productData.tax;
          if (productData.categories.length > 0) updateData.categories = productData.categories;
          
          // Solo actualizar el peso si viene definido
          if (productData.weight !== undefined) {
            updateData.weight = productData.weight;
          }
          
          // Solo incluir rubro si viene definido en el productData
          if (productData.rubro !== undefined) {
            updateData.rubro = productData.rubro;
          }
          
          // Solo actualizar allowDecimals y unitLabel si vienen en el JSON original
          // (para productos por peso) - verifica si alguno de los campos está presente
          const tieneCampoPeso = a2Product.porPeso !== undefined || 
                                 a2Product.esPeso !== undefined || 
                                 a2Product.peso !== undefined;
          
          if (tieneCampoPeso) {
            // Actualizar siempre si viene el campo (incluso si es "False", para resetear)
            updateData.allowDecimals = productData.allowDecimals;
            updateData.unitLabel = productData.unitLabel;
            console.log(`[Import] Actualizando producto por peso: ${a2Product.codigo} - allowDecimals: ${productData.allowDecimals}, unitLabel: ${productData.unitLabel}`);
          }
          
          // Verificar si el producto existente tiene imágenes
          const existingImages = existingProduct.docs[0].images;
          // Solo si NO tiene imágenes, asignar imagen por defecto
          if (!existingImages || !Array.isArray(existingImages) || existingImages.length === 0) {
            const DEFAULT_IMAGE_ID = "69302f9bc143c251c2b57b85";
            updateData.images = [
              {
                image: DEFAULT_IMAGE_ID,
              },
            ];
          }
          // Si ya tiene imágenes, NO las tocamos (no incluimos images en updateData)
          
          // NO incluimos categories - mantiene las categorías asignadas en el ecommerce
          
          await payload.update({
            collection: "productos",
            id: existingProduct.docs[0].id,
            data: updateData,
          });

          // v17: INTEGRACIÓN CON KARDEX ALPHA - Registro de ajuste por importación
          if (Math.abs(delta) > 0.0001) {
            await payload.create({
              collection: 'inventory-movements',
              data: {
                product: existingProduct.docs[0].id,
                type: delta > 0 ? 'in' : 'out',
                concept: 'manual_adjustment',
                quantity: Math.abs(delta),
                referenceDocument: 'Importación Masiva / A2',
                notes: `Ajuste por importación masiva. Stock previo ecommerce: ${currentStock}, Importado: ${newStock}`,
              } as any
            });
            console.log(`[Import] Kardex: Registrado ajuste de ${delta} para producto ${a2Product.codigo}`);
          }
          result.updated++;
          result.success++;
          result.details.push({
            codigo: a2Product.codigo,
            nombre: a2Product.nombre || (exists ? existingProduct.docs[0].title : "N/A"),
            status: "updated",
          });
        } else if (!exists) {
          // Crear nuevo producto
          // El productData ya incluye el campo rubro si está presente en el JSON
          const newProd = await payload.create({
            collection: "productos",
            data: productData as any, // Incluye el campo rubro si está presente
          });

          // v17: Saldo inicial en Kardex
          if (Number(productData.quantity) > 0) {
            await payload.create({
              collection: 'inventory-movements',
              data: {
                product: newProd.id,
                type: 'in',
                concept: 'initial_balance',
                quantity: Number(productData.quantity),
                referenceDocument: 'Importación Inicial',
                notes: 'Carga inicial de inventario vía importación masiva.',
              } as any
            });
          }
          result.created++;
          result.success++;
          result.details.push({
            codigo: a2Product.codigo,
            nombre: a2Product.nombre,
            status: "created",
          });
        } else {
          // Producto existe pero no se actualiza
          result.details.push({
            codigo: a2Product.codigo,
            nombre: a2Product.nombre,
            status: "error",
            message: "Producto ya existe y updateExisting es false",
          });
        }
      } catch (error: any) {
        result.errors++;
        result.details.push({
          codigo: a2Product.codigo || "N/A",
          nombre: a2Product.nombre || "N/A",
          status: "error",
          message: error.message || "Error desconocido",
        });
        console.error(`Error procesando producto ${a2Product.codigo}:`, error);
        }
      }
      
      // Log de progreso cada 10 lotes o al final
      if ((batchIndex + 1) % 10 === 0 || batchIndex === totalBatches - 1) {
        console.log(`Progreso: ${batchIndex + 1}/${totalBatches} lotes procesados. Creados: ${result.created}, Actualizados: ${result.updated}, Errores: ${result.errors}`);
      }
    }

    console.log(`Importación completada. Total: ${result.success} exitosos, ${result.errors} errores`);

    // Limitar los detalles para evitar respuestas muy grandes que nginx pueda cortar
    // Si hay más de 100 productos, solo mostrar errores y los primeros 50 creados/actualizados
    let limitedDetails = result.details;
    let detailsLimited = false;
    
    if (result.details.length > 100) {
      detailsLimited = true;
      // Priorizar errores, luego creados, luego actualizados
      const errors = result.details.filter(d => d.status === 'error');
      const created = result.details.filter(d => d.status === 'created').slice(0, 50);
      const updated = result.details.filter(d => d.status === 'updated').slice(0, 50);
      limitedDetails = [...errors, ...created, ...updated];
    }

    res.json({
      message: "Importación completada",
      result: {
        ...result,
        details: limitedDetails,
      },
      summary: {
        total: products.length,
        success: result.success,
        errors: result.errors,
        created: result.created,
        updated: result.updated,
      },
      detailsLimited: detailsLimited,
      detailsMessage: detailsLimited 
        ? `Se muestran ${limitedDetails.length} de ${result.details.length} registros (todos los errores + primeros 50 creados + primeros 50 actualizados)`
        : undefined,
    });
  } catch (error: any) {
    console.error("Error en importación masiva:", error);
    console.error("Stack trace:", error.stack);
    
    // Si el error es de parsing JSON, dar un mensaje más claro
    if (error.message && error.message.includes('Unexpected token')) {
      return res.status(400).json({
        error: "Error al parsear JSON. Verifica que el formato sea correcto.",
        message: error.message,
        hint: "Asegúrate de que el JSON esté bien formado y que no haya caracteres especiales o HTML en la respuesta.",
      });
    }

    // Si el error es de tamaño, indicarlo
    if (error.type === 'entity.too.large') {
      return res.status(413).json({
        error: "El archivo es demasiado grande.",
        message: "El límite actual es de 50MB. Considera dividir la importación en lotes más pequeños.",
      });
    }

    res.status(500).json({
      error: "Error interno del servidor",
      message: error.message,
      type: error.type || 'unknown',
      stack: process.env.NODE_ENV !== "production" ? error.stack : undefined,
    });
  }
});

/**
 * Endpoint GET para verificar API Key
 * GET /api/import/products/verify-key?apiKey=xxx
 */
router.get("/products/verify-key", async (req: Request, res: Response) => {
  try {
    const apiKey = req.query.apiKey as string;
    
    if (!apiKey) {
      return res.status(400).json({
        error: "Se requiere el parámetro apiKey",
      });
    }
    
    const apiKeyTrimmed = apiKey.trim();
    console.log("Verificando API Key (longitud):", apiKeyTrimmed.length);
    
    // Buscar por API Key
    let userResult = await payload.find({
      collection: "admins",
      where: {
        apiKey: {
          equals: apiKeyTrimmed,
        },
      },
      limit: 1,
    });
    
    // Si no se encuentra, buscar manualmente
    if (userResult.docs.length === 0) {
      const allAdmins = await payload.find({
        collection: "admins",
        limit: 100,
      });
      
      for (const admin of allAdmins.docs) {
        if (admin.apiKey && (admin.apiKey === apiKeyTrimmed || admin.apiKey.toLowerCase() === apiKeyTrimmed.toLowerCase())) {
          userResult.docs = [admin];
          break;
        }
      }
    }
    
    if (userResult.docs.length > 0) {
      const user = userResult.docs[0];
      return res.json({
        valid: true,
        user: {
          email: user.email,
          name: user.name,
          hasProductCreatePermission: await userCan(user, "catalog", "create"),
        },
      });
    } else {
      // Debug info
      const allAdmins = await payload.find({
        collection: "admins",
        limit: 5,
      });
      const adminsWithKey = allAdmins.docs.filter(admin => admin.apiKey);
      
      return res.json({
        valid: false,
        message: "API Key no encontrado en la base de datos",
        debug: {
          apiKeyLength: apiKeyTrimmed.length,
          totalAdmins: allAdmins.docs.length,
          adminsWithKey: adminsWithKey.length,
          sampleApiKey: adminsWithKey.length > 0 ? adminsWithKey[0].apiKey?.substring(0, 10) + "..." : "N/A"
        }
      });
    }
  } catch (error: any) {
    return res.status(500).json({
      error: "Error al verificar API Key",
      message: error.message,
    });
  }
});

/**
 * Endpoint GET para obtener formato de ejemplo
 * GET /api/import/products/example
 */
router.get("/products/example", (req: Request, res: Response) => {
  const example = {
    products: [
      {
        codigo: "PROD001",
        nombre: "Aceite de Maíz Mazeite 1L",
        descripcion: "Aceite de maíz en presentación de 1 litro",
        precio: 5.50,
        precio_oferta: 4.99,
        existencia: 150,
        categoria: "Aceites",
        impuesto: 16,
        sku: "MAZ-001-L",
        unidad_venta: 1,
        rubro: "viveres",
        detal: false,
      },
      {
        codigo: "PROD002",
        nombre: "Aceite de Maíz Mazeite Caja 12x1L",
        descripcion: "Caja con 12 unidades de aceite de maíz 1L",
        precio: 60.00,
        existencia: 25,
        categoria: "Aceites",
        impuesto: 16,
        sku: "MAZ-001-CX",
        unidad_venta: 12,
        rubro: "viveres",
        detal: false,
      },
      {
        codigo: "PROD003",
        nombre: "Cerveza Polar 350ml",
        descripcion: "Cerveza en lata 350ml",
        precio: 2.50,
        existencia: 200,
        categoria: "Bebidas",
        impuesto: 16,
        sku: "CER-POL-350",
        unidad_venta: 1,
        rubro: "licores",
      },
      {
        codigo: "PROD004",
        nombre: "Huevos AA x30",
        descripcion: "Huevos tipo AA, cartón de 30 unidades",
        precio: 8.00,
        existencia: 50,
        categoria: "Huevos",
        impuesto: 0,
        sku: "HUE-AA-30",
        unidad_venta: 1,
        rubro: "huevos",
      },
      {
        codigo: "PROD005",
        nombre: "Queso Blanco Llanero",
        descripcion: "Queso blanco llanero, precio por kg",
        precio: 12.50,
        existencia: 45.500, // Existencia con decimales (kg)
        categoria: "Lácteos",
        impuesto: 0,
        sku: "QUE-BLA-KG",
        unidad_venta: 1,
        rubro: "viveres",
        porPeso: true, // Producto por peso - permite decimales, unidad en kg
      },
      {
        codigo: "PROD006",
        nombre: "Carne Molida",
        descripcion: "Carne molida de res, precio por kg",
        precio: 8.75,
        existencia: 120.250,
        categoria: "Carnes",
        impuesto: 0,
        sku: "CAR-MOL-KG",
        unidad_venta: 1,
        rubro: "carnes",
        esPeso: true, // También acepta 'esPeso' o 'peso' como alias
      },
    ],
  };

  res.json(example);
});

export default router;

