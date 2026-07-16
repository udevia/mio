import { CollectionConfig } from 'payload/types';

const AgentConversations: CollectionConfig = {
  slug: 'agent-conversations',
  access: {
    read: ({ req: { user } }) => {
      // Solo el usuario puede leer sus propias conversaciones
      if (!user) return false;
      return true;
    },
    create: ({ req: { user } }) => {
      // Solo usuarios autenticados pueden crear conversaciones
      return !!user;
    },
    update: ({ req: { user } }) => {
      // Solo el usuario puede actualizar sus propias conversaciones
      if (!user) return false;
      return true;
    },
    delete: ({ req: { user } }) => {
      // Solo el usuario puede eliminar sus propias conversaciones
      if (!user) return false;
      return true;
    },
  },
  admin: {
    useAsTitle: 'userId',
    defaultColumns: ['userId', 'messageCount', 'updatedAt'],
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showAI,
  },
  fields: [
    {
      name: 'userId',
      label: 'ID del Usuario',
      type: 'text',
      required: true,
      index: true, // Índice para búsquedas rápidas
      admin: {
        description: 'Identificador único del usuario (admin ID o email)',
      },
    },
    {
      name: 'sessionId',
      label: 'ID de Sesión',
      type: 'text',
      required: false,
      admin: {
        description: 'ID de sesión opcional para agrupar conversaciones',
      },
    },
    {
      name: 'messages',
      label: 'Mensajes',
      type: 'array',
      required: true,
      minRows: 0,
      fields: [
        {
          name: 'role',
          label: 'Rol',
          type: 'select',
          required: true,
          options: [
            { label: 'Usuario', value: 'user' },
            { label: 'Asistente', value: 'assistant' },
            { label: 'Sistema', value: 'system' },
          ],
        },
        {
          name: 'content',
          label: 'Contenido',
          type: 'textarea',
          required: true,
        },
        {
          name: 'timestamp',
          label: 'Fecha y Hora',
          type: 'date',
          required: true,
          admin: {
            date: {
              pickerAppearance: 'dayAndTime',
            },
          },
        },
        {
          name: 'toolsUsed',
          label: 'Herramientas Usadas',
          type: 'array',
          required: false,
          fields: [
            {
              name: 'tool',
              label: 'Herramienta',
              type: 'text',
            },
          ],
        },
        {
          name: 'metadata',
          label: 'Metadatos',
          type: 'json',
          required: false,
          admin: {
            description: 'Datos adicionales sobre el mensaje (filtros usados, período consultado, etc.)',
          },
        },
      ],
    },
    {
      name: 'context',
      label: 'Contexto',
      type: 'group',
      fields: [
        {
          name: 'lastQueries',
          label: 'Últimas Consultas',
          type: 'array',
          fields: [
            {
              name: 'query',
              label: 'Consulta',
              type: 'text',
            },
            {
              name: 'timestamp',
              label: 'Fecha',
              type: 'date',
            },
          ],
        },
        {
          name: 'lastPeriod',
          label: 'Último Período Consultado',
          type: 'text',
          admin: {
            description: 'Ej: "month", "week", "2024-01"',
          },
        },
        {
          name: 'lastFilters',
          label: 'Últimos Filtros',
          type: 'json',
          admin: {
            description: 'Filtros usados en la última consulta',
          },
        },
        {
          name: 'preferences',
          label: 'Preferencias del Usuario',
          type: 'json',
          admin: {
            description: 'Preferencias aprendidas del usuario',
          },
        },
      ],
    },
    {
      name: 'summary',
      label: 'Resumen de la Conversación',
      type: 'textarea',
      admin: {
        description: 'Resumen automático de la conversación para contexto rápido',
      },
    },
    {
      name: 'messageCount',
      label: 'Cantidad de Mensajes',
      type: 'number',
      defaultValue: 0,
      admin: {
        readOnly: true,
        description: 'Número total de mensajes en la conversación',
      },
    },
    {
      name: 'isActive',
      label: 'Sesión Activa',
      type: 'checkbox',
      defaultValue: true,
      admin: {
        description: 'Indica si esta es la sesión activa del usuario',
      },
    },
  ],
  hooks: {
    beforeChange: [
      async ({ data, operation }) => {
        // Actualizar el contador de mensajes
        if (data.messages && Array.isArray(data.messages)) {
          data.messageCount = data.messages.length;
        }
        return data;
      },
    ],
  },
};

export default AgentConversations;

