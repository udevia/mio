import { CollectionConfig } from 'payload/types';
import { crudAccess, hiddenUnless } from '../access';

const Suppliers: CollectionConfig = {
  slug: 'proveedores',
  labels: {
    singular: 'Proveedor',
    plural: 'Proveedores',
  },
  admin: {
    group: 'Compras',
    useAsTitle: 'name',
    defaultColumns: ['name', 'docNumber', 'email', 'phone'],
    hidden: hiddenUnless('showPurchasing'),
  },
  access: crudAccess('purchasing'),
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
      label: 'Nombre o Razón Social',
    },
    {
      name: 'docType',
      type: 'select',
      label: 'Tipo de Documento',
      options: [
        { label: 'J', value: 'J' },
        { label: 'V', value: 'V' },
        { label: 'E', value: 'E' },
        { label: 'G', value: 'G' },
      ],
      defaultValue: 'J',
      admin: {
        position: 'sidebar',
      }
    },
    {
      name: 'docNumber',
      type: 'text',
      required: true,
      label: 'Número de RIF / Documento',
      admin: {
        position: 'sidebar',
      }
    },
    {
      name: 'email',
      type: 'email',
      label: 'Correo Electrónico',
      required: false,
    },
    {
      name: 'phone',
      type: 'text',
      label: 'Teléfono de Contacto',
      required: false,
      admin: {
        position: 'sidebar',
      }
    },
    {
      name: 'address',
      type: 'textarea',
      label: 'Dirección Fiscal',
      required: false,
    },
    {
      name: 'notes',
      type: 'textarea',
      label: 'Notas Adicionales',
      required: false,
    }
  ],
};

export default Suppliers;
