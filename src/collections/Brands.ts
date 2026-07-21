import { CollectionConfig } from 'payload/types';
import { crudAccess, publicAccess, publicReadOrCan } from '../access';

const Brands: CollectionConfig = {
  slug: 'brands',
  labels: {
    singular: 'Marca',
    plural: 'Marcas',
  },
  admin: {
    useAsTitle: 'name',
  },
  access: crudAccess('catalog', { read: publicReadOrCan("catalog") }),
  fields: [
    {
      name: 'name',
      label: 'Nombre de la Marca',
      type: 'text',
      required: true,
      unique: true,
    },
    {
      name: 'description',
      label: 'Descripción / Breve historia',
      type: 'textarea',
    },
    {
      name: 'logo',
      label: 'Logo Oficial (Opcional)',
      type: 'upload',
      relationTo: 'media',
    }
  ],
};

export default Brands;
