import { CollectionConfig } from "payload/types";

const Pages: CollectionConfig = {
  slug: "paginas",
  access: {
    read: (): boolean => true, // Everyone can read Media
    update: ({ req: { user } }): boolean => user.pages.update,
    create: ({ req: { user } }): boolean => user.pages.create,
    delete: ({ req: { user } }): boolean => user.pages.delete,
  },
  admin: {
    useAsTitle: "title",
  },
  fields: [
    {
      name: "title",
      label: "Nombre de la pagina",
      type: "text",
      required: true,
    },
    {
      type: "textarea",
      name: "description",
      label: "descripción",
    },
    {
      type: "relationship",
      relationTo: "productos",
      name: "relatedProducts",
      label: "Productos relacionados",
      hasMany: true,
    },
    {
      type: "relationship",
      relationTo: "categorias",
      name: "relatedCategories",
      label: "Categorias relacionadas",
      hasMany: true,
    },
    {
      name: "mainBanner",
      label: "Imagen destacada",
      type: "upload",
      relationTo: "media",
    },
    {
      type: "array",
      name: "banners",
      label: "Carrusel de imagenes",
      minRows: 0,
      maxRows: 8,
      fields: [
        {
          name: "banners",
          type: "upload",
          label: "Carrusel de imagenes",
          relationTo: "media",
        },
      ],
    },
  ],
};

export default Pages;
