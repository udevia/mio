import express, { Request, Response } from 'express';
import payload from 'payload';
import { PayloadRequest } from 'payload/types';

const router = express.Router();

/**
 * Endpoint para establecer/actualizar contraseña de vendedor (solo admins)
 * POST /api/test/set-vendedor-password
 * Body: { email: string, password: string }
 */
router.post('/set-vendedor-password', async (req: Request, res: Response) => {
  try {
    const payloadReq = req as unknown as PayloadRequest;
    
    // Verificar que el usuario esté autenticado y sea admin
    if (!payloadReq.user || payloadReq.user.collection !== 'admins') {
      return res.status(401).json({
        error: 'No autorizado',
        message: 'Solo administradores pueden establecer contraseñas de vendedores',
      });
    }

    const { email, password } = req.body;

    if (!email || typeof email !== 'string') {
      return res.status(400).json({
        error: 'Email requerido',
        message: 'Proporciona un email en el body: { "email": "xxx@example.com", "password": "nueva_contraseña" }',
      });
    }

    if (!password || typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({
        error: 'Contraseña inválida',
        message: 'La contraseña debe tener al menos 6 caracteres',
      });
    }

    console.log(`[Set Password] Buscando vendedor con email: ${email}`);

    // Buscar vendedor
    const vendedores = await payload.find({
      collection: 'vendedores',
      where: {
        email: {
          equals: email,
        },
      },
      limit: 1,
      depth: 0,
    });

    if (vendedores.docs.length === 0) {
      return res.status(404).json({
        error: 'Vendedor no encontrado',
        message: `No existe un vendedor con el email: ${email}`,
        found: false,
      });
    }

    const vendedor = vendedores.docs[0];

    console.log(`[Set Password] Actualizando contraseña para vendedor: ${vendedor.id}`);

    // Actualizar la contraseña usando payload.update
    // Payload automáticamente hasheará la contraseña
    try {
      await payload.update({
        collection: 'vendedores',
        id: vendedor.id,
        data: {
          password: password, // Payload automáticamente hasheará esto
        },
      });

      console.log(`[Set Password] Contraseña actualizada exitosamente para: ${email}`);

      return res.json({
        success: true,
        message: 'Contraseña actualizada exitosamente',
        vendedor: {
          id: vendedor.id,
          email: vendedor.email,
          name: (vendedor as any).name,
        },
      });
    } catch (updateError: any) {
      console.error('[Set Password] Error al actualizar contraseña:', updateError);
      return res.status(500).json({
        error: 'Error al actualizar contraseña',
        message: updateError.message || 'Ocurrió un error al actualizar la contraseña',
        details: updateError.toString(),
      });
    }
  } catch (error: any) {
    console.error('[Set Password] Error:', error);
    return res.status(500).json({
      error: 'Error interno del servidor',
      message: error.message || 'Ocurrió un error al establecer la contraseña',
    });
  }
});

export default router;


