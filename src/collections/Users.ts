import { CollectionAfterChangeHook, CollectionBeforeChangeHook, CollectionConfig } from "payload/types";
import { NewUser } from "../graphics/emails/new-user";
import payload from "payload";
import { ForgotPassword } from "../graphics/emails/forgot";

const beforeChangeHook: CollectionBeforeChangeHook = async ({ req, data, operation }) => {
  if (operation === 'create') {
    const isVendedor = req?.user && req.user.collection === 'vendedores';
    const isUser = req?.user && req.user.collection === 'users';
    
    if (isVendedor) {
      data.createdBy = {
        relationTo: 'vendedores',
        value: req.user.id,
      };
    } else if (isUser) {
      data.createdBy = {
        relationTo: 'users',
        value: req.user.id,
      };
    }
  }
  return data;
};

const afterChangeHook: CollectionAfterChangeHook = async ({
  doc, // full document data
  req, // full express request
  previousDoc, // document data before updating the collection
  operation, // name of the operation ie. 'create', 'update'
}) => {
  if (operation == "create") {
    // Obtener configuración de registro
    const settingsResult = await payload.find({
      collection: "settings",
      where: {
        isActive: {
          equals: true,
        },
      },
      limit: 1,
    });
    
    const registrationSettings = settingsResult.docs[0]?.registration;
    const requireEmailVerification = registrationSettings?.requireEmailVerification === true;
    
    // Si se requiere verificación de email, no enviar email de bienvenida aún
    // y marcar el usuario como no verificado
    if (requireEmailVerification) {
      // Generar token de verificación (usar el ID del usuario como base)
      const verificationToken = Buffer.from(`${doc.id}-${Date.now()}`).toString('base64');
      
      // Actualizar el usuario con el token de verificación
      await payload.update({
        collection: "users",
        id: doc.id,
        data: {
          emailVerified: false,
          verificationToken: verificationToken,
        },
      });
      
      // Enviar email de verificación
      // Usar la URL del frontend para el enlace de verificación
      const frontendUrl = process.env.NEXT_PUBLIC_WEBSITE_URL || process.env.PAYLOAD_PUBLIC_SERVER_URL || 'http://localhost:3000';
      const verificationUrl = `${frontendUrl}/verificar-email?token=${verificationToken}`;
      payload.sendEmail({
        to: doc.email,
        subject: "Verifica tu email - Inversiones Loan",
        from: "non-reply@inverloan.com",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2>Bienvenido a Inversiones Loan</h2>
            <p>Hola ${doc.name},</p>
            <p>Gracias por registrarte. Por favor verifica tu dirección de email haciendo clic en el siguiente enlace:</p>
            <p style="text-align: center; margin: 30px 0;">
              <a href="${verificationUrl}" style="background-color: #013fb8; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; display: inline-block;">
                Verificar Email
              </a>
            </p>
            <p>O copia y pega este enlace en tu navegador:</p>
            <p style="word-break: break-all; color: #666;">${verificationUrl}</p>
            <p>Si no creaste esta cuenta, puedes ignorar este email.</p>
            <p>Saludos,<br>Equipo de Inversiones Loan</p>
          </div>
        `,
      });
      
      console.log(`[Users] Email de verificación enviado a: ${doc.email}`);
    } else {
      // Si no se requiere verificación, enviar email de bienvenida normal
      payload.sendEmail({
        to: doc.email,
        subject: "Bienvenido a Inversiones Loan",
        from: "non-reply@inverloan.com",
        html: NewUser(doc.name),
      });
    }

    // Crear Address e Invoice automáticamente si se proporcionaron en el registro
    // Los datos adicionales vienen en req.body cuando se crea desde el frontend
    const bodyData = req?.body || {};
    const address = bodyData.address;
    const dniType = bodyData.dniType;

    try {
      // Crear Address si se proporcionó dirección
      if (address && typeof address === 'string' && address.trim().length > 0) {
        try {
          const newAddress = await payload.create({
            collection: "addresses",
            data: {
              name: doc.name || "Dirección principal",
              address: address.trim(),
              usedByUsers: doc.id,
              is_active: true,
            },
          });
          console.log(`[Users] Dirección creada automáticamente para usuario: ${doc.email}`);
        } catch (addressError: any) {
          console.error(`[Users] Error al crear dirección automáticamente:`, addressError);
          // No lanzar error, permitir que continúe
        }
      }

      // Crear Invoice si se proporcionó dniType
      if (dniType && doc.dni) {
        try {
          const newInvoice = await payload.create({
            collection: "invoices",
            data: {
              name: doc.name || "Cliente",
              dni: doc.dni,
              dniType: dniType,
              email: doc.email,
              phone: doc.phone || "",
              user: doc.id,
              is_active: true,
            },
          });
          console.log(`[Users] Invoice creado automáticamente para usuario: ${doc.email}`);
        } catch (invoiceError: any) {
          console.error(`[Users] Error al crear invoice automáticamente:`, invoiceError);
          // No lanzar error, permitir que continúe
        }
      }
    } catch (error) {
      /* istanbul ignore next -- inalcanzable: los bloques internos ya capturan y tragan sus errores; este catch externo nunca se ejecuta */
      console.error(`[Users] Error en proceso de creación automática de Address/Invoice:`, error);
      // No lanzar error para no bloquear la creación del usuario
    }
  }
};

const Users: CollectionConfig = {
  slug: "users",
  auth: {
    tokenExpiration: 34560000,
    useAPIKey: true,
    forgotPassword: {
      generateEmailHTML: ({ req, token, user }) =>
        ForgotPassword({ req, token, user }),
      generateEmailSubject: ({ req, token, user }) =>
        `Hola! ${user.name}, cambia aqui tu contraseña`,
    },
    depth: 5,
  },
  admin: {
    useAsTitle: "email",
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showSales,
  },
  access: {
    read: ({ req: { user } }): boolean => {
      if (user?.collection === 'vendedores') return true;
      return user?.users?.read || false;
    },
    create: ({ req: { user } }): boolean => true,
    update: ({ req: { user } }): boolean => {
      if (user?.collection === 'vendedores') return true;
      return user?.users?.update || false;
    },
    delete: ({ req: { user } }): boolean => user?.users?.delete || false,
  },
  hooks: {
    beforeChange: [beforeChangeHook],
    afterChange: [afterChangeHook],
  },
  fields: [
    // Email added by default
    // Add more fields as needed
    {
      name: "dni",
      type: "text",
      label: "Cédula / RIF",
      required: true,
      unique: true,
      index: true,
      admin: {
        description: "Solo números. Ej: 12345678 o 123456789 (sin letras ni guiones)",
        placeholder: "Ej: 12345678",
      },
      validate: (value: string | null | undefined) => {
        if (!value) return 'La cédula/RIF es obligatoria';
        // Solo permitir números
        if (!/^\d+$/.test(value)) {
          return 'La cédula/RIF debe contener solo números (sin letras ni guiones)';
        }
        // Mínimo 6 dígitos, máximo 12
        if (value.length < 6 || value.length > 12) {
          return 'La cédula/RIF debe tener entre 6 y 12 dígitos';
        }
        return true;
      },
    },
    {
      name: "dniType",
      label: "Tipo de documento",
      type: "select",
      options: [
        { label: "Cedula", value: "V" },
        { label: "RIF", value: "J" },
        { label: "Extranjero", value: "E" },
        { label: "Gobierno", value: "G" },
      ],
      defaultValue: "V",
    },
    {
      name: "name",
      type: "text",
      label: "Nombre",
      defaultValue: " ",
      required: true,
    },
    {
      name: "emailVerified",
      type: "checkbox",
      label: "Email verificado",
      defaultValue: false,
      admin: {
        description: "Indica si el usuario ha verificado su dirección de email",
        readOnly: true,
        position: "sidebar",
      },
    },
    {
      name: "verificationToken",
      type: "text",
      label: "Token de verificación",
      admin: {
        description: "Token usado para verificar el email del usuario",
        readOnly: true,
        hidden: true,
        position: "sidebar",
      },
    },
    {
      name: "phone",
      type: "text",
      label: "Telefono",
      required: true,
    },
    {
      name: "isTaxWithholdingAgent",
      type: "checkbox",
      label: "Es Agente de Retención",
      defaultValue: false,
      admin: {
        description: "Marcar si el cliente es agente de retención de impuestos (75%)",
        position: "sidebar",
      },
    },
    {
      type: "group",
      name: "products",
      label: "Productos",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: false,
          label: "Crear productos",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer productos",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar productos",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: false,
          label: "Eliminar productos",
        },
      ],
    },
    {
      type: "group",
      name: "pages",
      label: "roles paginas",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: false,
          label: "Crear paginas",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer paginas",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: false,
          label: "Actualizar paginas",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: false,
          label: "Eliminar paginas",
        },
      ],
    },
    {
      type: "group",
      name: "categories",
      label: "Rol para las categorias",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: false,
          label: "Crear categoria",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer categoria",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: false,
          label: "Actualizar categoria",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: false,
          label: "Eliminar categoria",
        },
      ],
    },
    {
      type: "group",
      name: "orders",
      label: "Roles para ordenes",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear ordenes",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer ordenes",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: false,
          label: "Actualizar ordenes",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: false,
          label: "Eliminar ordenes",
        },
      ],
    },
    {
      type: "group",
      name: "tags",
      label: "Roles para las etiquetas",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: false,
          label: "Crear etiquetas",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer etiquetas",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: false,
          label: "Actualizar etiquetas",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: false,
          label: "Eliminar etiquetas",
        },
      ],
    },
    {
      type: "group",
      name: "users",
      label: "Roles para los usuarios",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear usuarios",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer usuarios",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar usuarios",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: true,
          label: "Eliminar usuarios",
        },
      ],
    },
    {
      type: "group",
      name: "addresses",
      label: "Roles para las direcciones",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear direcciones",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer direcciones",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar direcciones",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: false,
          label: "Eliminar direcciones",
        },
      ],
    },
    {
      type: "group",
      name: "payments",
      label: "Roles para los pagos",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: false,
          label: "Crear medios de pago",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer medios de pago",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: false,
          label: "Actualizar medios de pago",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: false,
          label: "Eliminar medios de pago",
        },
      ],
    },
    {
      type: "group",
      name: "statusOrders",
      label: "Roles para los estado de ordenes",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: false,
          label: "Crear estados de ordenes",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer estados de ordenes",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: false,
          label: "Actualizar estados de ordenes",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: false,
          label: "Eliminar estados de ordenes",
        },
      ],
    },
    {
      type: "group",
      name: "exchange",
      label: "Roles para la tasa de cambio",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: false,
          label: "Crear tasa de cambio",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer tasa de cambio",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: false,
          label: "Actualizar tasa de cambio",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: false,
          label: "Eliminar tasa de cambio",
        },
      ],
    },
    {
      type: "group",
      name: "invoices",
      label: "Roles para la facturación",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear facturas",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer facturas",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar facturas",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: false,
          label: "Eliminar facturas",
        },
      ],
    },
    {
      name: "cart",
      label: "Carrito Guardado",
      type: "json",
      admin: {
        description: "Almacena los productos pendientes por comprar del usuario.",
        position: "sidebar",
      }
    },
    {
      name: "cartUpdatedAt",
      label: "Fecha de Actualización del Carrito",
      type: "date",
      admin: {
        position: "sidebar",
        readOnly: true,
        description: "Fecha en la que el usuario modificó su carrito por última vez.",
      }
    },
    {
      name: "gps_location",
      label: "Ubicación GPS",
      type: "group",
      admin: {
        position: "sidebar",
        description: "Coordenadas GPS capturadas desde la aplicación.",
      },
      fields: [
        { name: "lat", type: "number", label: "Latitud" },
        { name: "lng", type: "number", label: "Longitud" },
      ]
    },
    {
      name: "document_images",
      label: "Documentos / Fachada",
      type: "array",
      admin: {
        description: "Imágenes de documentos o ubicación física del cliente.",
      },
      fields: [
        {
          name: "image",
          type: "upload",
          relationTo: "media",
          required: true,
        }
      ]
    },
    {
      name: "createdBy",
      type: "relationship",
      relationTo: ["vendedores", "users"],
      admin: {
        position: "sidebar",
        readOnly: true,
        description: "El vendedor o usuario que creó este perfil.",
      },
    },
  ],
};

export default Users;
