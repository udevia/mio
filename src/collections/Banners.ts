import { CollectionConfig } from 'payload/types';
import { crudAccess, publicAccess, publicReadOrCan } from '../access';

const Banners: CollectionConfig = {
  slug: 'banners',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'isActive', 'clicks'],
  },
  access: crudAccess('catalog', { read: publicReadOrCan("catalog") }),
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
      label: 'Título del Banner (Interno)',
    },
    {
      type: 'row',
      fields: [
        {
          name: 'desktopImage',
          type: 'upload',
          relationTo: 'media',
          required: true,
          label: 'Imagen Desktop (Horizontal)',
          admin: {
            description: 'Recomendado: 1920x600px o similar',
          },
        },
        {
          name: 'mobileImage',
          type: 'upload',
          relationTo: 'media',
          required: true,
          label: 'Imagen Móvil (Vertical/Cuadrada)',
          admin: {
            description: 'Recomendado: 800x800px o similar',
          },
        },
      ],
    },
    {
      name: 'linkType',
      type: 'select',
      defaultValue: 'internal',
      options: [
        { label: 'Interno (Producto/Categoría)', value: 'internal' },
        { label: 'Externo (URL)', value: 'external' },
      ],
      label: 'Tipo de Enlace',
    },
    {
      name: 'internalLink',
      type: 'relationship',
      relationTo: ['productos', 'categorias'],
      label: 'Enlace Interno',
      admin: {
        condition: (data) => data.linkType === 'internal',
      },
    },
    {
      name: 'externalLink',
      type: 'text',
      label: 'URL Externa',
      admin: {
        condition: (data) => data.linkType === 'external',
      },
    },
    {
      name: 'isActive',
      type: 'checkbox',
      defaultValue: true,
      label: 'Banner Activo',
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'scheduling',
      type: 'group',
      label: 'Programación (Opcional)',
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'startDate',
              type: 'date',
              label: 'Fecha de Inicio',
              admin: {
                date: {
                  pickerAppearance: 'dayAndTime',
                },
                description: 'Si se deja vacío, comenzará de inmediato.',
              },
            },
            {
              name: 'endDate',
              type: 'date',
              label: 'Fecha de Finalización',
              admin: {
                date: {
                  pickerAppearance: 'dayAndTime',
                },
                description: 'Si se deja vacío, no caducará nunca.',
              },
            },
          ],
        },
      ],
    },
    {
      name: 'clicks',
      type: 'number',
      defaultValue: 0,
      label: 'Total de Clics',
      admin: {
        readOnly: true,
      },
    },
  ],
  endpoints: [
    {
      path: '/click/:id',
      method: 'post',
      handler: async (req, res) => {
        const { id } = req.params;
        try {
          const banner = await req.payload.findByID({
            collection: 'banners',
            id,
          });

          if (!banner) {
            return res.status(404).send({ error: 'Banner not found' });
          }

          await req.payload.update({
            collection: 'banners',
            id,
            data: {
              clicks: (banner.clicks || 0) + 1,
            },
          });

          return res.status(200).send({ success: true });
        } catch (error) {
          return res.status(500).send({ error: 'Error updating clicks' });
        }
      },
    },
  ],
};

export default Banners;
