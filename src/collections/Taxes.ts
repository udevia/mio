import { CollectionConfig } from 'payload/types';
import { crudAccess, publicAccess, publicReadOrCan } from '../access';

const Taxes: CollectionConfig = {
  slug: 'taxes',
  labels: {
    singular: 'Impuesto',
    plural: 'Impuestos (Taxas)',
  },
  admin: {
    useAsTitle: 'name',
  },
  // read público: el storefront necesita impuestos para cálculos
  access: crudAccess('finance', { read: publicReadOrCan("finance") }),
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
