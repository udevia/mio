import { CollectionConfig } from 'payload/types';
import { hiddenUnless, userCan } from '../access';

const SellerBackups: CollectionConfig = {
  slug: 'seller-backups',
  labels: {
    singular: 'Copia de Seguridad App',
    plural: 'Copias de Seguridad App',
  },
  admin: {
    useAsTitle: 'vendedor',
    hidden: hiddenUnless('showSales'),
  },
  access: {
    // Solo el vendedor correspondiente (o un admin con permiso de fuerza de ventas)
    read: async ({ req: { user } }) => {
      if (user?.collection === 'admins') return userCan(user, 'salesforce', 'read');
      if (user?.collection === 'vendedores') {
        return {
          vendedor: {
            equals: user.id,
          },
        };
      }
      return false;
    },
    create: async ({ req: { user } }) => {
      if (user?.collection === 'admins') return userCan(user, 'salesforce', 'create');
      if (user?.collection === 'vendedores') return true;
      return false;
    },
    update: async ({ req: { user } }) => {
      if (user?.collection === 'admins') return userCan(user, 'salesforce', 'update');
      if (user?.collection === 'vendedores') {
        return {
          vendedor: {
            equals: user.id,
          },
        };
      }
      return false;
    },
    delete: async ({ req: { user } }) => {
      if (user?.collection === 'admins') return userCan(user, 'salesforce', 'delete');
      return false;
    },
  },
  fields: [
    {
      name: 'vendedor',
      type: 'relationship',
      relationTo: 'vendedores',
      required: true,
      index: true,
      admin: {
        description: 'Vendedor al que pertenece esta copia de seguridad.',
      },
    },
    {
      name: 'customersData',
      type: 'json',
      required: false,
      admin: {
        description: 'Copia exacta de los clientes locales en formato JSON.',
      },
    },
    {
      name: 'ordersData',
      type: 'json',
      required: false,
      admin: {
        description: 'Copia exacta de los pedidos locales en formato JSON.',
      },
    },
  ],
  hooks: {
    // Si el vendedor lo crea, asegurar que el campo "vendedor" sea su propio ID
    beforeChange: [
      ({ data, req, operation }) => {
        if (operation === 'create' && req?.user?.collection === 'vendedores') {
          data.vendedor = req.user.id;
        }
        return data;
      },
    ],
  },
};

export default SellerBackups;
