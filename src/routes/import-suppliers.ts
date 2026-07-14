import express, { Request, Response } from "express";
import payload from "payload";

const router = express.Router();

router.use(express.json({ limit: '100mb' }));
router.use(express.urlencoded({ extended: true, limit: '100mb' }));

interface A2Supplier {
  nombre: string;
  rif: string;
  docType?: 'J' | 'V' | 'E' | 'G';
  email?: string;
  phone?: string;
  address?: string;
  notes?: string;
}

interface ImportResult {
  success: number;
  errors: number;
  created: number;
  updated: number;
  details: Array<{
    rif: string;
    nombre: string;
    status: "created" | "updated" | "error";
    message?: string;
  }>;
}

/**
 * Endpoint POST para importar proveedores masivamente
 * POST /api/import/suppliers
 */
router.post("/suppliers", async (req: Request, res: Response) => {
  try {
    const suppliers = Array.isArray(req.body) ? req.body : req.body.suppliers;
    const updateExisting = req.body.updateExisting || false;

    if (!Array.isArray(suppliers)) {
      return res.status(400).json({ error: "Se requiere un array de proveedores." });
    }

    const result: ImportResult = {
      success: 0,
      errors: 0,
      created: 0,
      updated: 0,
      details: [],
    };

    for (const a2Sup of suppliers) {
      try {
        if (!a2Sup.nombre || !a2Sup.rif) {
          result.errors++;
          result.details.push({
            rif: a2Sup.rif || "N/A",
            nombre: a2Sup.nombre || "N/A",
            status: "error",
            message: "Faltan campos requeridos (nombre, rif)",
          });
          continue;
        }

        // Limpiar RIF (quitar guiones, espacios)
        const cleanRif = a2Sup.rif.replace(/[-\s]/g, '').toUpperCase();
        
        // Determinar docType si no viene explícitamente
        // Si el rif empieza por una letra válida, usarla
        let docType = a2Sup.docType;
        if (!docType && /^[JVGE]/.test(cleanRif)) {
          docType = cleanRif[0] as any;
        }
        
        // Quitar la letra del número si es necesario para el docNumber (opcional, depende de cómo lo guarden)
        // En Loan Mayorista parece que guardan el RIF completo con la letra
        const docNumber = cleanRif;

        const supplierData = {
          name: a2Sup.nombre,
          docType: docType || 'J',
          docNumber: docNumber,
          email: a2Sup.email || '',
          phone: a2Sup.phone || '',
          address: a2Sup.address || '',
          notes: a2Sup.notes || '',
        };

        // Buscar si existe
        const existing = await payload.find({
          collection: 'proveedores',
          where: {
            docNumber: {
              equals: docNumber,
            },
          },
          limit: 1,
        });

        if (existing.docs.length > 0) {
          if (updateExisting) {
            await payload.update({
              collection: 'proveedores',
              id: existing.docs[0].id,
              data: supplierData,
            });
            result.updated++;
            result.success++;
            result.details.push({ rif: docNumber, nombre: a2Sup.nombre, status: "updated" });
          } else {
            result.details.push({ rif: docNumber, nombre: a2Sup.nombre, status: "error", message: "Proveedor ya existe" });
            result.errors++;
          }
        } else {
          await payload.create({
            collection: 'proveedores',
            data: supplierData,
          });
          result.created++;
          result.success++;
          result.details.push({ rif: docNumber, nombre: a2Sup.nombre, status: "created" });
        }
      } catch (err: any) {
        result.errors++;
        result.details.push({
          rif: a2Sup.rif || "N/A",
          nombre: a2Sup.nombre || "N/A",
          status: "error",
          message: err.message,
        });
      }
    }

    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
