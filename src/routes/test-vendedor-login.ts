import express, { Request, Response } from 'express';
import payload from 'payload';

const router = express.Router();

/**
 * Endpoint de diagnóstico para verificar vendedores y su autenticación
 * GET /api/test-vendedor-login?email=xxx
 */
router.get('/test-vendedor-login', async (req: Request, res: Response) => {
  try {
    const { email } = req.query;

    if (!email || typeof email !== 'string') {
      return res.status(400).json({
        error: 'Email requerido',
        message: 'Proporciona un email como query parameter: ?email=xxx@example.com',
      });
    }

    console.log(`[Test] Buscando vendedor con email: ${email}`);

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

    // Verificar si tiene contraseña
    // En Payload, el password se guarda hasheado, así que verificamos si existe el campo
    // También podemos intentar hacer un login de prueba para verificar
    let hasPassword = false;
    let passwordTestResult = null;
    
    try {
      // Intentar hacer un login de prueba con una contraseña falsa para ver si el password está configurado
      // Si el password no existe, dará un error diferente que si existe pero es incorrecto
      await payload.login({
        collection: 'vendedores',
        data: { email: email, password: 'test_password_that_should_fail' },
        req: req as any,
      });
    } catch (loginError: any) {
      // Si el error es "Invalid credentials" o similar, significa que el password existe pero es incorrecto
      // Si el error es "No user found" o "Password not set", significa que no hay password
      const errorMsg = loginError.message || loginError.toString() || '';
      if (errorMsg.includes('Invalid') || errorMsg.includes('incorrect') || errorMsg.includes('wrong')) {
        hasPassword = true;
        passwordTestResult = 'Password existe pero es incorrecto (esperado en este test)';
      } else if (errorMsg.includes('not set') || errorMsg.includes('no password') || errorMsg.includes('missing password')) {
        hasPassword = false;
        passwordTestResult = 'Password NO está configurado';
      } else {
        // Otro tipo de error, asumir que el password existe
        hasPassword = true;
        passwordTestResult = `Error de login: ${errorMsg}`;
      }
    }

    return res.json({
      found: true,
      vendedor: {
        id: vendedor.id,
        email: vendedor.email,
        name: (vendedor as any).name,
        dni: (vendedor as any).dni,
        codigo: (vendedor as any).codigo,
        hasPassword: hasPassword,
        // NO devolver la contraseña por seguridad
      },
      message: hasPassword 
        ? 'El vendedor tiene contraseña configurada. Puede intentar hacer login.'
        : 'ADVERTENCIA: El vendedor NO tiene contraseña configurada. Debe establecer una contraseña desde el panel de administración.',
    });
  } catch (error: any) {
    console.error('[Test] Error:', error);
    return res.status(500).json({
      error: 'Error interno del servidor',
      message: error.message || 'Ocurrió un error al verificar el vendedor',
    });
  }
});

export default router;

