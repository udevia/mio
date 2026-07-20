import { CollectionConfig } from 'payload/types';
import { crudAccess, publicAccess } from '../access';

const Brands: CollectionConfig = {
  slug: 'brands',
  labels: {
    singular: 'Marca',
    plural: 'Marcas',
  },
  admin: {
    useAsTitle: 'name',
    group: 'Inventario',
  },
  access: crudAccess('catalog', { read: publicAccess }),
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
