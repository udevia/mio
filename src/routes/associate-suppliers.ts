import express, { Request, Response } from "express";
import payload from "payload";

const router = express.Router();

router.use(express.json({ limit: '100mb' }));

interface Association {
  codigo_producto: string;
  rif_proveedor: string;
}

interface AssociationResult {
  success: number;
  errors: number;
  details: Array<{
    codigo: string;
    rif: string;
    status: "ok" | "error";
    message?: string;
  }>;
}

/**
 * POST /api/import/associate-suppliers
 */
router.post("/associate-suppliers", async (req: Request, res: Response) => {
  try {
    const associations = req.body.associations;

    if (!Array.isArray(associations)) {
      return res.status(400).json({ error: "Se requiere un array 'associations'." });
    }

    const result: AssociationResult = {
      success: 0,
      errors: 0,
      details: [],
    };

    // Cache de proveedores para no buscar el mismo RIF mil veces
    const supplierCache: Record<string, string> = {};

    for (const assoc of associations) {
      try {
        const { codigo_producto, rif_proveedor } = assoc;

        if (!codigo_producto || !rif_proveedor) {
          throw new Error("Faltan campos requeridos.");
        }

        const cleanRif = rif_proveedor.replace(/[-\s]/g, '').toUpperCase();
        
        // 1. Obtener ID del proveedor (con búsqueda flexible)
        let supplierId = supplierCache[cleanRif];
        if (!supplierId) {
          // Intentar búsqueda exacta, luego con prefijo J, luego V
          const searchTerms = [cleanRif];
          if (!/^[JVGE]/.test(cleanRif)) {
            searchTerms.push('J' + cleanRif);
            searchTerms.push('V' + cleanRif);
            // También manejar casos donde el RIF en Excel perdió el cero a la izquierda
            if (!cleanRif.startsWith('0') && cleanRif.length < 9) {
               const withZero = cleanRif.padStart(9, '0');
               searchTerms.push('J' + withZero);
               searchTerms.push('V' + withZero);
            }
          }

          const supplierDoc = await payload.find({
            collection: 'proveedores',
            where: {
              docNumber: { in: searchTerms }
            },
            limit: 1
          });

          if (supplierDoc.docs.length === 0) {
            throw new Error(`Proveedor con RIF "${cleanRif}" no encontrado (probamos: ${searchTerms.join(', ')}).`);
          }
          supplierId = supplierDoc.docs[0].id;
          supplierCache[cleanRif] = supplierId;
        }

        // 2. Buscar producto por codigo interno o sku
        const productDoc = await payload.find({
          collection: 'productos',
          where: {
            or: [
              { code: { equals: codigo_producto } },
              { sku: { equals: codigo_producto } }
            ]
          },
          limit: 1
        });

        if (productDoc.docs.length === 0) {
          throw new Error(`Producto ${codigo_producto} no encontrado.`);
        }

        // 3. Actualizar producto (añadir al array existente)
        const currentSuppliers = Array.isArray(productDoc.docs[0].supplier) 
          ? productDoc.docs[0].supplier.map((s: any) => (typeof s === 'object' ? s.id : s))
          : [productDoc.docs[0].supplier].filter(Boolean);

        if (!currentSuppliers.includes(supplierId)) {
          await payload.update({
            collection: 'productos',
            id: productDoc.docs[0].id,
            data: {
              supplier: [...currentSuppliers, supplierId]
            }
          });
        }

        result.success++;
        result.details.push({ codigo: codigo_producto, rif: cleanRif, status: "ok" });

      } catch (err: any) {
        result.errors++;
        result.details.push({
          codigo: assoc.codigo_producto || "N/A",
          rif: assoc.rif_proveedor || "N/A",
          status: "error",
          message: err.message
        });
      }
    }

    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
