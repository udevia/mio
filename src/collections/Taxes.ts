import { CollectionConfig } from 'payload/types';

const Taxes: CollectionConfig = {
  slug: 'taxes',
  labels: {
    singular: 'Impuesto',
    plural: 'Impuestos (Taxas)',
  },
  admin: {
    useAsTitle: 'name',
    group: 'Configuración',
  },
  access: {
    read: () => true, // Todos deben leer los impuestos para cálculos
    create: ({ req: { user } }) => user?.collection === 'admins',
    update: ({ req: { user } }) => user?.collection === 'admins',
    delete: ({ req: { user } }) => user?.collection === 'admins',
  },
  fields: [
    {
      name: 'name',
      label: 'Nombre comercial (ej: IVA General, IVA Reducido)',
      type: 'text',
      required: true,
      unique: true,
    },
    {
      name: 'rate',
      label: 'Porcentaje de Impuesto (%)',
      type: 'number',
      required: true,
      min: 0,
      max: 100,
      admin: {
        description: 'Ej: Para el 16%, coloque 16.',
      }
    },
    {
      name: 'description',
      label: 'Descripción / Base Legal',
      type: 'textarea',
    },
    {
      name: 'isDefault',
      label: 'Impuesto por defecto',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        description: 'Se seleccionará automáticamente para nuevos productos.',
        position: 'sidebar'
      }
    }
  ],
};

export default Taxes;
