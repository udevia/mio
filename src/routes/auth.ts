import express, { Request, Response } from 'express';
import payload from 'payload';
import { PayloadRequest } from 'payload/types';

const router = express.Router();

/**
 * Helper para determinar si el identificador es una cédula (solo números) o email
 */
const isOnlyNumbers = (value: string): boolean => /^\d+$/.test(value);

/**
 * Buscar email de usuario por cédula/RIF
 */
async function findUserEmailByDni(dni: string): Promise<string | null> {
  try {
    const users = await payload.find({
      collection: 'users',
      where: { dni: { equals: dni } },
      limit: 1,
    });
    if (users.docs.length > 0) {
      return users.docs[0].email;
    }
    return null;
  } catch (error) {
    console.error('[Auth] Error buscando usuario por DNI:', error);
    return null;
  }
}

/**
 * Buscar email de vendedor por cédula/RIF
 */
async function findVendedorEmailByDni(dni: string): Promise<string | null> {
  try {
    const vendedores = await payload.find({
      collection: 'vendedores',
      where: { dni: { equals: dni } },
      limit: 1,
    });
    if (vendedores.docs.length > 0) {
      return vendedores.docs[0].email;
    }
    return null;
  } catch (error) {
    console.error('[Auth] Error buscando vendedor por DNI:', error);
    return null;
  }
}

/**
 * Buscar email de supervisor por cédula/RIF
 */
async function findSupervisorEmailByDni(dni: string): Promise<string | null> {
  try {
    const supervisores = await payload.find({
      collection: 'supervisores',
      where: { dni: { equals: dni } },
      limit: 1,
    });
    if (supervisores.docs.length > 0) {
      return supervisores.docs[0].email;
    }
    return null;
  } catch (error) {
    console.error('[Auth] Error buscando supervisor por DNI:', error);
    return null;
  }
}

/**
 * Endpoint de login unificado que acepta usuarios normales y vendedores
 * Permite login con email O cédula/RIF + contraseña
 * POST /api/auth/login
 */
router.post('/login', async (req: Request, res: Response) => {
  try {
    console.log('[Auth] Intento de login recibido');
    const { email: identifier, password } = req.body;

    if (!identifier || !password) {
      console.log('[Auth] Faltan identificador o password');
      return res.status(400).json({
        error: 'Email/Cédula y contraseña son requeridos',
      });
    }

    // Determinar si el identificador es cédula (solo números) o email
    const isCedula = isOnlyNumbers(identifier);
    let userEmail: string | null = null;
    let vendedorEmail: string | null = null;
    let supervisorEmail: string | null = null;

    if (isCedula) {
      console.log(`[Auth] Identificador es cédula: ${identifier}`);
      // Buscar email por cédula
      userEmail = await findUserEmailByDni(identifier);
      vendedorEmail = await findVendedorEmailByDni(identifier);
      supervisorEmail = await findSupervisorEmailByDni(identifier);
      
      if (!userEmail && !vendedorEmail && !supervisorEmail) {
        console.log('[Auth] No se encontró usuario, vendedor ni supervisor con esa cédula');
        return res.status(401).json({
          error: 'Credenciales inválidas',
          message: 'No existe una cuenta con esa cédula/RIF',
        });
      }
    } else {
      // Es un email, usar directamente
      userEmail = identifier;
      vendedorEmail = identifier;
      supervisorEmail = identifier;
    }

    console.log(`[Auth] Intentando login para: ${identifier} (cédula: ${isCedula})`);

    // Crear un objeto request compatible con Payload
    const payloadReq = {
      ...req,
      payload,
      user: undefined,
      collection: undefined,
    } as unknown as PayloadRequest;

    // Intentar login como usuario normal primero (si tenemos email de usuario)
    if (userEmail) {
      try {
        console.log(`[Auth] Intentando login como usuario con email: ${userEmail}`);
        const userResult = await payload.login({
          collection: 'users',
          data: { email: userEmail, password },
          req: payloadReq as any,
        });

        if (userResult.token && userResult.user) {
          console.log(`[Auth] Login exitoso como usuario: ${userResult.user.email}`);
          return res.json({
            token: userResult.token,
            user: {
              id: userResult.user.id,
              email: userResult.user.email,
              name: userResult.user.name,
              dni: (userResult.user as any).dni,
              collection: 'users',
              isVendedor: false,
            },
          });
        }
      } catch (userError: any) {
        console.log('[Auth] Login como usuario falló:', userError.message || userError);
      }
    }

    // Intentar login como vendedor (si tenemos email de vendedor)
    if (vendedorEmail) {
      try {
        console.log(`[Auth] Intentando login como vendedor con email: ${vendedorEmail}`);
        const vendedorResult = await payload.login({
          collection: 'vendedores',
          data: { email: vendedorEmail, password },
          req: payloadReq as any,
        });

        if (vendedorResult.token && vendedorResult.user) {
          console.log(`[Auth] Login exitoso como vendedor: ${vendedorResult.user.email}`);
          return res.json({
            token: vendedorResult.token,
            user: {
              id: vendedorResult.user.id,
              email: vendedorResult.user.email,
              name: vendedorResult.user.name,
              dni: (vendedorResult.user as any).dni,
              collection: 'vendedores',
              isVendedor: true,
              isSupervisor: false,
            },
          });
        }
      } catch (vendedorError: any) {
        console.log('[Auth] Login como vendedor también falló:', vendedorError.message || vendedorError);
      }
    }

    // Intentar login como supervisor (si tenemos email de supervisor)
    if (supervisorEmail) {
      try {
        console.log(`[Auth] Intentando login como supervisor con email: ${supervisorEmail}`);
        const supervisorResult = await payload.login({
          collection: 'supervisores',
          data: { email: supervisorEmail, password },
          req: payloadReq as any,
        });

        if (supervisorResult.token && supervisorResult.user) {
          console.log(`[Auth] Login exitoso como supervisor: ${supervisorResult.user.email}`);
          return res.json({
            token: supervisorResult.token,
            user: {
              id: supervisorResult.user.id,
              email: supervisorResult.user.email,
              name: supervisorResult.user.name,
              dni: (supervisorResult.user as any).dni,
              collection: 'supervisores',
              isVendedor: false,
              isSupervisor: true,
            },
          });
        }
      } catch (supervisorError: any) {
        console.log('[Auth] Login como supervisor también falló:', supervisorError.message || supervisorError);
      }
    }

    // Si todos fallan, retornar error
    console.log('[Auth] Ambos intentos de login fallaron');
    return res.status(401).json({
      error: 'Credenciales inválidas',
      message: isCedula 
        ? 'La cédula/RIF o la contraseña son incorrectos' 
        : 'El email o la contraseña son incorrectos',
    });
  } catch (error: any) {
    console.error('[Auth] Error inesperado en login:', error);
    console.error('[Auth] Stack:', error.stack);
    return res.status(500).json({
      error: 'Error interno del servidor',
      message: error.message || 'Ocurrió un error al procesar el login',
    });
  }
});

/**
 * Endpoint para obtener información del usuario actual
 * GET /api/auth/me
 */
router.get('/me', async (req: Request, res: Response) => {
  try {
    // Verificar si hay token en el header
    const token = req.headers.authorization?.replace('JWT ', '') || req.cookies?.['payload-token'];
    
    if (!token) {
      return res.status(401).json({
        error: 'No autenticado',
      });
    }

    // Convertir Express Request a PayloadRequest para acceder a req.user
    const payloadReq = req as unknown as PayloadRequest;

    // Intentar obtener usuario de la sesión
    if (payloadReq.user) {
      const isVendedor = payloadReq.user.collection === 'vendedores';
      const isSupervisor = payloadReq.user.collection === 'supervisores';
      return res.json({
        user: {
          id: payloadReq.user.id,
          email: (payloadReq.user as any).email,
          name: (payloadReq.user as any).name,
          dni: (payloadReq.user as any).dni,
          collection: payloadReq.user.collection,
          isVendedor: isVendedor,
          isSupervisor: isSupervisor,
        },
      });
    }

    return res.status(401).json({
      error: 'No autenticado',
    });
  } catch (error: any) {
    console.error('[Auth] Error obteniendo usuario:', error);
    return res.status(500).json({
      error: 'Error interno del servidor',
      message: error.message || 'Ocurrió un error al obtener el usuario',
    });
  }
});

/**
 * Endpoint para buscar clientes por cédula (solo para vendedores)
 * GET /api/auth/buscar-cliente/:dni
 */
router.get('/buscar-cliente/:dni', async (req: Request, res: Response) => {
  try {
    const payloadReq = req as unknown as PayloadRequest;
    
    // Verificar que el usuario esté autenticado y sea vendedor o admin
    if (!payloadReq.user) {
      return res.status(401).json({
        error: 'No autenticado',
        message: 'Debes iniciar sesión para buscar clientes',
      });
    }

    const isVendedor = payloadReq.user.collection === 'vendedores';
    const isAdmin = payloadReq.user.collection === 'admins';
    
    if (!isVendedor && !isAdmin) {
      return res.status(403).json({
        error: 'No autorizado',
        message: 'Solo vendedores y administradores pueden buscar clientes',
      });
    }

    const { dni } = req.params;

    if (!dni || !isOnlyNumbers(dni)) {
      return res.status(400).json({
        error: 'Cédula inválida',
        message: 'La cédula debe contener solo números',
      });
    }

    console.log(`[Auth] Vendedor/Admin buscando cliente por cédula: ${dni}`);

    // Buscar cliente por cédula
    const users = await payload.find({
      collection: 'users',
      where: { dni: { equals: dni } },
      limit: 1,
      depth: 0,
    });

    if (users.docs.length === 0) {
      return res.status(404).json({
        error: 'Cliente no encontrado',
        message: `No existe un cliente con la cédula ${dni}`,
        found: false,
      });
    }

    const cliente = users.docs[0];
    
    // Buscar direcciones del cliente
    const direcciones = await payload.find({
      collection: 'addresses',
      where: { user: { equals: cliente.id } },
      depth: 0,
    });

    // Buscar datos de facturación del cliente
    const facturacion = await payload.find({
      collection: 'invoices',
      where: { user: { equals: cliente.id } },
      depth: 0,
    });

    console.log(`[Auth] Cliente encontrado: ${cliente.name} (${cliente.email})`);

    return res.json({
      found: true,
      cliente: {
        id: cliente.id,
        email: cliente.email,
        name: cliente.name,
        dni: cliente.dni,
        phone: cliente.phone,
      },
      direcciones: direcciones.docs,
      facturacion: facturacion.docs,
    });
  } catch (error: any) {
    console.error('[Auth] Error buscando cliente:', error);
    return res.status(500).json({
      error: 'Error interno del servidor',
      message: error.message || 'Ocurrió un error al buscar el cliente',
    });
  }
});

/**
 * Endpoint para buscar clientes por nombre o email (solo para vendedores)
 * GET /api/auth/buscar-clientes?q=texto
 */
router.get('/buscar-clientes', async (req: Request, res: Response) => {
  try {
    const payloadReq = req as unknown as PayloadRequest;
    
    // Verificar que el usuario esté autenticado y sea vendedor o admin
    if (!payloadReq.user) {
      return res.status(401).json({
        error: 'No autenticado',
        message: 'Debes iniciar sesión para buscar clientes',
      });
    }

    const isVendedor = payloadReq.user.collection === 'vendedores';
    const isAdmin = payloadReq.user.collection === 'admins';
    
    if (!isVendedor && !isAdmin) {
      return res.status(403).json({
        error: 'No autorizado',
        message: 'Solo vendedores y administradores pueden buscar clientes',
      });
    }

    const { q } = req.query;

    if (!q || typeof q !== 'string' || q.length < 2) {
      return res.status(400).json({
        error: 'Búsqueda inválida',
        message: 'El término de búsqueda debe tener al menos 2 caracteres',
      });
    }

    console.log(`[Auth] Vendedor/Admin buscando clientes: "${q}"`);

    // Buscar clientes por nombre, email o cédula
    const users = await payload.find({
      collection: 'users',
      where: {
        or: [
          { name: { contains: q } },
          { email: { contains: q } },
          { dni: { contains: q } },
          { phone: { contains: q } },
        ],
      },
      limit: 20,
      depth: 0,
    });

    console.log(`[Auth] Encontrados ${users.docs.length} clientes`);

    return res.json({
      total: users.totalDocs,
      clientes: users.docs.map(cliente => ({
        id: cliente.id,
        email: cliente.email,
        name: cliente.name,
        dni: cliente.dni,
        phone: cliente.phone,
      })),
    });
  } catch (error: any) {
    console.error('[Auth] Error buscando clientes:', error);
    return res.status(500).json({
      error: 'Error interno del servidor',
      message: error.message || 'Ocurrió un error al buscar clientes',
    });
  }
});

export default router;

