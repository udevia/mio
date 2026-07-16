import express, { Request, Response } from "express";
import payload from "payload";

const router = express.Router();

// API Key para autenticación (configurar en .env)
const A2_API_KEY = process.env.A2_API_KEY || "cambiar-por-una-clave-segura";

/**
 * Middleware de autenticación con API Key
 */
function authenticateA2(req: Request, res: Response, next: express.NextFunction) {
  const apiKey = req.headers["x-a2-api-key"];
  
  // PRUEBA DE ORO: Acepta una clave fija temporalmente
  const MI_LLAVE_PRUEBA = "12345"; 

  if (!apiKey || apiKey !== MI_LLAVE_PRUEBA) {
    console.log("Recibí en Header:", apiKey); // Esto saldrá en la consola de Node
    return res.status(401).json({
      error: "No autorizado",
      recibido: apiKey // Esto te dirá qué está llegando a Delphi
    });
  }
  next();
}

/**
 * Mapeo de campos desde JSON de A2 a MongoDB
 * Permite flexibilidad: acepta nombres en español o inglés
 */
function mapA2FieldsToMongo(a2Data: any): any {
  const mapped: any = {};

  // Mapeo directo de campos comunes
  const fieldMapping: Record<string, string> = {
    // Campos básicos
    codigo: "code", // Solo para búsqueda, no se actualiza
    code: "code", // Alias
    titulo: "title",
    title: "title",
    nombre: "title", // Alias común
    descripcion: "descripcion",
    description: "descripcion", // Alias
    sku: "sku",
    precio: "price",
    price: "price",
    precio_oferta: "sale_price",
    sale_price: "sale_price",
    existencia: "quantity",
    quantity: "quantity",
    stock: "quantity", // Alias común
    iva: "tax",
    tax: "tax",
    impuesto: "tax", // Alias
    unidad: "unit",
    unit: "unit",
    unidades: "unit", // Alias
    // Campos adicionales
    featured: "featured",
    destacado: "featured", // Alias
    allowDecimals: "allowDecimals",
    permite_decimales: "allowDecimals", // Alias
    unitLabel: "unitLabel",
    etiqueta_unidad: "unitLabel", // Alias
    showInCatalog: "showInCatalog",
    mostrar_catalogo: "showInCatalog", // Alias
    unitsPerBulto: "unitsPerBulto",
    unidades_bulto: "unitsPerBulto", // Alias
    bultoLabel: "bultoLabel",
    etiqueta_bulto: "bultoLabel", // Alias
    rubro: "rubro",
  };

  // Procesar cada campo del JSON de A2
  for (const [a2Field, mongoField] of Object.entries(fieldMapping)) {
    if (a2Data[a2Field] !== undefined) {
      // Si es "codigo", solo lo usamos para búsqueda, no lo agregamos al update
      if (a2Field === "codigo" || a2Field === "code") {
        continue; // No actualizamos el código, solo lo usamos para buscar
      }
      mapped[mongoField] = a2Data[a2Field];
    }
  }

  // También aceptar campos que ya vengan con el nombre correcto de MongoDB
  // (para máxima flexibilidad)
  const directFields = [
    "title",
    "descripcion",
    "sku",
    "price",
    "sale_price",
    "quantity",
    "tax",
    "unit",
    "featured",
    "allowDecimals",
    "unitLabel",
    "showInCatalog",
    "unitsPerBulto",
    "bultoLabel",
    "rubro",
  ];

  for (const field of directFields) {
    if (a2Data[field] !== undefined && !mapped[field]) {
      mapped[field] = a2Data[field];
    }
  }

  return mapped;
}

/**
 * Actualizar un producto individual
 * POST /api/a2/products/update
 * 
 * Body:
 * {
 *   "codigo": "PROD001",
 *   "precio": 10.5,
 *   "existencia": 100,
 *   "iva": 16,
 *   "descripcion": "Texto opcional"
 * }
 */
router.post("/products/update", authenticateA2, async (req: Request, res: Response) => {
  try {
    const a2Data = req.body;

    // Validar que venga el código (obligatorio para buscar)
    if (!a2Data.codigo && !a2Data.code) {
      return res.status(400).json({
        error: "Campo requerido",
        message: "Se requiere el campo 'codigo' o 'code' para identificar el producto",
      });
    }

    const productCode = a2Data.codigo || a2Data.code;

    // Buscar producto en MongoDB por código
    const existingProduct = await payload.find({
      collection: "productos",
      where: {
        code: {
          equals: productCode,
        },
      },
      limit: 1,
    });

    if (existingProduct.docs.length === 0) {
      return res.status(404).json({
        error: "Producto no encontrado",
        message: `No se encontró producto con código: ${productCode}`,
        codigo: productCode,
      });
    }

    // Mapear campos de A2 a MongoDB (solo los que vengan en el JSON)
    const updateData = mapA2FieldsToMongo(a2Data);

    // Si no hay campos para actualizar (solo vino el código), retornar error
    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({
        error: "Sin campos para actualizar",
        message: "Debes enviar al menos un campo además del código (precio, existencia, etc.)",
      });
    }

    // Actualizar producto
    await payload.update({
      collection: "productos",
      id: existingProduct.docs[0].id,
      data: updateData,
    });

    console.log(`[A2 Push] Producto actualizado: ${productCode}`, updateData);

    res.json({
      success: true,
      message: "Producto actualizado exitosamente",
      codigo: productCode,
      updatedFields: Object.keys(updateData),
    });
  } catch (error: any) {
    console.error("[A2 Push] Error al actualizar producto:", error);
    res.status(500).json({
      error: "Error al actualizar producto",
      message: error.message,
    });
  }
});

/**
 * Actualizar múltiples productos (bulk)
 * POST /api/a2/products/bulk-update
 * 
 * Body:
 * {
 *   "products": [
 *     { "codigo": "PROD001", "precio": 10.5, "existencia": 100 },
 *     { "codigo": "PROD002", "precio": 5.0, "iva": 0 }
 *   ]
 * }
 */
router.post("/products/bulk-update", authenticateA2, async (req: Request, res: Response) => {
  try {
    const { products } = req.body;

    if (!Array.isArray(products) || products.length === 0) {
      return res.status(400).json({
        error: "Formato inválido",
        message: "Se requiere un array 'products' con al menos un producto",
      });
    }

    const results = {
      success: 0,
      errors: 0,
      updated: 0,
      notFound: 0,
      details: [] as Array<{
        codigo: string;
        status: "updated" | "not_found" | "error";
        message?: string;
      }>,
    };

    // Procesar cada producto
    for (const a2Product of products) {
      try {
        const productCode = a2Product.codigo || a2Product.code;

        if (!productCode) {
          results.errors++;
          results.details.push({
            codigo: "N/A",
            status: "error",
            message: "Falta el campo 'codigo' o 'code'",
          });
          continue;
        }

        // Buscar producto
        const existingProduct = await payload.find({
          collection: "productos",
          where: {
            code: {
              equals: productCode,
            },
          },
          limit: 1,
        });

        if (existingProduct.docs.length === 0) {
          results.notFound++;
          results.details.push({
            codigo: productCode,
            status: "not_found",
            message: "Producto no existe en ecommerce",
          });
          continue;
        }

        // Mapear y actualizar
        const updateData = mapA2FieldsToMongo(a2Product);

        if (Object.keys(updateData).length === 0) {
          results.errors++;
          results.details.push({
            codigo: productCode,
            status: "error",
            message: "No hay campos para actualizar",
          });
          continue;
        }

        await payload.update({
          collection: "productos",
          id: existingProduct.docs[0].id,
          data: updateData,
        });

        results.updated++;
        results.success++;
        results.details.push({
          codigo: productCode,
          status: "updated",
        });

        // Log cada 50 productos
        if (results.updated % 50 === 0) {
          console.log(`[A2 Push Bulk] Progreso: ${results.updated} productos actualizados...`);
        }
      } catch (error: any) {
        results.errors++;
        results.details.push({
          codigo: a2Product.codigo || a2Product.code || "N/A",
          status: "error",
          message: error.message || "Error desconocido",
        });
        console.error(`[A2 Push Bulk] Error en producto:`, error);
      }
    }

    console.log(
      `[A2 Push Bulk] Completado: ${results.updated} actualizados, ${results.notFound} no encontrados, ${results.errors} errores`
    );

    res.json({
      success: true,
      message: "Actualización masiva completada",
      result: results,
    });
  } catch (error: any) {
    console.error("[A2 Push Bulk] Error:", error);
    res.status(500).json({
      error: "Error en actualización masiva",
      message: error.message,
    });
  }
});

export default router;

