import { CollectionConfig } from 'payload/types';
import InventoryTransformer from '../components/InventoryTransformer';
import { crudAccess } from '../access';
import { reglaNegocio } from './inventory-doc-integrity';

const TransformationOrders: CollectionConfig = {
  slug: 'transformation-orders',
  labels: {
    singular: 'Orden de Transformación',
    plural: 'Órdenes de Transformación',
  },
  admin: {
    useAsTitle: 'id',
    defaultColumns: ['id', 'createdAt', 'status', 'totalItems'],
    components: {
      views: {
        List: InventoryTransformer,
      }
    }
  },
  access: crudAccess('inventory'),
  hooks: {
    beforeChange: [
      ({ data, originalDoc, req, operation }) => {
        // H-01 y H-02: Bloqueo inquebrantable de estatus "Completada"
        if (data.status === 'completed') {
           // H-01: No permitir inyectar "completed" al crear un borrador
           if (operation === 'create') {
             throw reglaNegocio('Bloqueo de Seguridad (H-01): No puedes crear una orden directamente como "Completada". Usa el estatus "Pendiente".');
           }
           
           // H-02: Si se está actualizando un borrador, bloquear si no viene del Local API interno
           if (operation === 'update' && originalDoc?.status !== 'completed') {
             // El router de transformación usa payload.update() SIN req.user / SIN req de express.
             // Si existe req y su payloadAPI no es 'local', significa que es un usuario humano (Admin UI o REST API).
             if (req && req.payloadAPI !== 'local') {
               throw reglaNegocio('Bloqueo de Seguridad (H-02): Prohibido marcar una orden como "Completada" a mano. Debes procesarla con el botón oficial de Transformación para descontar inventario.');
             }
           }
        }

        // H-03: el estado 'processing' es el lock del endpoint /execute; ningún humano
        // lo pone ni lo quita a mano (quitarlo re-habilitaría la doble ejecución).
        if (
          operation === 'update' &&
          (data.status === 'processing' || originalDoc?.status === 'processing') &&
          req && req.payloadAPI !== 'local'
        ) {
          throw reglaNegocio('Bloqueo de Seguridad (H-03): el estado "En Proceso" lo gestiona el sistema durante la transformación. Espere a que termine o reintente desde la herramienta.');
        }
        return data;
      }
    ]
  },
  fields: [
    {
      name: 'status',
      type: 'select',
      defaultValue: 'pending',
      required: true,
      options: [
        { label: 'Pendiente (Borrador)', value: 'pending' },
        { label: 'En Proceso (Sistema)', value: 'processing' },
        { label: 'Completada (Solo vía Sistema)', value: 'completed' },
        { label: 'Cancelada', value: 'cancelled' },
      ],
      admin: {
        position: 'sidebar',
      }
    },
    {
      name: 'items',
      type: 'array',
      required: true,
      fields: [
        {
          name: 'unitProduct',
          type: 'relationship',
          relationTo: 'productos',
          required: true,
        },
        {
          name: 'bulkProduct',
          type: 'relationship',
          relationTo: 'productos',
          required: true,
        },
        {
          name: 'qtyToTransform',
          label: 'Bultos a Transformar',
          type: 'number',
          required: true,
          min: 0.0001,
        },
        {
          name: 'unitsPerBulto',
          type: 'number',
          required: true,
          min: 1,
        }
      ]
    },
    {
      name: 'notes',
      type: 'textarea',
      label: 'Notas / Observaciones',
    },
    {
      name: 'processedAt',
      type: 'date',
      admin: {
        readOnly: true,
        position: 'sidebar',
      }
    },
    {
      name: 'processedBy',
      type: 'relationship',
      relationTo: ['admins', 'supervisores'],
      admin: {
        readOnly: true,
        position: 'sidebar',
      }
    }
  ],
};

export default TransformationOrders;
