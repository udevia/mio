import { CollectionConfig } from 'payload/types';
import { crudAccess, publicAccess, hiddenUnless } from '../access';

export type MediaType = {
  filename: string
  width: number
  height: number
  alt: string
  sizes: {
    card?: {
      filename: string
      width: number
      height: number
    }
    feature?: {
      filename: string
      width: number
      height: number
    }
  }
}

const Media: CollectionConfig = {
  slug: 'media',
  admin: {
    group: 'Catálogo',
    hidden: hiddenUnless('showUtils'),
  },
  access: crudAccess('media', { read: publicAccess }),
  upload: {
    adminThumbnail: 'card',
    imageSizes: [
      {
        name: 'card',
        width: 640,
        height: 480,
      },
      {
        name: 'feature',
        width: 1024,
        height: 576,
      },
    ],
  },
  fields: [
    {
      name: 'alt',
      label: 'Texto de la imagen',
      type: 'text',
      required: true,
    },
  ],
};

export default Media;