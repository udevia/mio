import { CollectionConfig } from 'payload/types';
import { can, isSuperAdmin } from '../access';

// Contadores atómicos de secuencia para numeración de documentos (ORD-, OC-, ...).
// Un documento por secuencia (name único). El número siguiente se obtiene con un
// $inc atómico sobre este doc (ver services/sequence.ts), evitando la colisión del
// patrón "buscar última + 1" bajo concurrencia. No se edita a mano.
const Counters: CollectionConfig = {
  slug: 'counters',
  labels: { singular: 'Contador de secuencia', plural: 'Contadores de secuencia' },
  admin: { useAsTitle: 'name', hidden: true },
  access: {
    read: can('system', 'read'),
    create: () => false,
    update: () => false,
    delete: isSuperAdmin,
  },
  fields: [
    { name: 'name', type: 'text', required: true, unique: true, admin: { readOnly: true } },
    { name: 'seq', type: 'number', required: true, defaultValue: 0, admin: { readOnly: true } },
  ],
};

export default Counters;
