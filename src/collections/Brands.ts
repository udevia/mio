import { CollectionConfig } from 'payload/types';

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
  access: {
    read: () => true,
    create: ({ req: { user } }) => Boolean(user),
    update: ({ req: { user } }) => Boolean(user),
    delete: ({ req: { user } }) => user?.collection === 'admins',
  },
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
