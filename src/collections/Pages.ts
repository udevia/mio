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
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showUtils,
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
      label: "Productos destacados",
      hasMany: true,
    },
    {
      type: "relationship",
      relationTo: "categorias",
      name: "relatedCategories",
      label: "Categorias destacadas",
      hasMany: true,
    },
    {
      type: "array",
      name: "mainBanner",
      label: "Carrusel de imagenes destacadas",
      minRows: 0,
      maxRows: 4,
      fields: [
        {
          name: "banners",
          type: "upload",
          label: "Imagen destacada",
          relationTo: "media",
        },
        {
          name: "redirectTo",
          label: "Redireccionar a (URL)",
          type: "text",
          required: false,
        },
      ],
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
        {
          name: "redirectTo",
          label: "Redireccionar a (URL)",
          type: "text",
          required: false,
        },
      ],
    },
    {
      name: "layout",
      label: "Diseño de la Página (Bloques)",
      type: "blocks",
      blocks: [
        {
          slug: "bannerBlock",
          labels: {
            singular: "Bloque de Banner",
            plural: "Bloques de Banners",
          },
          fields: [
            {
              name: "banners",
              type: "relationship",
              relationTo: "banners",
              required: true,
              hasMany: true,
              label: "Seleccionar Banners",
              admin: {
                description: "Si seleccionas más de uno, se convertirá automáticamente en un carrusel.",
              },
            },
            {
              type: "row",
              fields: [
                {
                  name: "size",
                  type: "select",
                  defaultValue: "full",
                  options: [
                    { label: "Ancho Completo", value: "full" },
                    { label: "Contenido (Centrado)", value: "container" },
                  ],
                  label: "Tamaño del bloque",
                },
                {
                  name: "height",
                  type: "select",
                  defaultValue: "original",
                  options: [
                    { label: "Original (Basado en la imagen)", value: "original" },
                    { label: "Pequeño (Cintillo)", value: "small" },
                    { label: "Mediano (Estándar)", value: "medium" },
                    { label: "Grande (Hero)", value: "large" },
                  ],
                  label: "Altura del Banner",
                },
                {
                  name: "autoPlay",
                  type: "checkbox",
                  defaultValue: true,
                  label: "Auto-reproducir carrusel",
                  admin: {
                    condition: (data, siblingData) => siblingData?.banners?.length > 1,
                  },
                },
                {
                  name: "timer",
                  type: "number",
                  defaultValue: 5000,
                  label: "Tiempo (ms)",
                  admin: {
                    condition: (data, siblingData) => siblingData?.banners?.length > 1 && siblingData?.autoPlay,
                  },
                },
              ],
            },
          ],
        },
        {
          slug: "carouselBlock",
          labels: {
            singular: "Bloque de Carrusel (Multi)",
            plural: "Bloques de Carruseles (Multi)",
          },
          fields: [
            {
              name: "title",
              type: "text",
              label: "Título de la Sección (Opcional)",
            },
            {
              name: "banners",
              type: "relationship",
              relationTo: "banners",
              required: true,
              hasMany: true,
              label: "Seleccionar Banners para el Carrusel",
              admin: {
                description: "Se mostrarán 4 imágenes simultáneamente en escritorio.",
              },
            },
            {
              type: "row",
              fields: [
                {
                  name: "size",
                  type: "select",
                  defaultValue: "container",
                  options: [
                    { label: "Ancho Completo", value: "full" },
                    { label: "Contenido (Centrado)", value: "container" },
                  ],
                  label: "Tamaño del bloque",
                },
                {
                  name: "itemsMobile",
                  type: "select",
                  defaultValue: "2",
                  options: [
                    { label: "1 Imagen", value: "1" },
                    { label: "2 Imágenes", value: "2" },
                  ],
                  label: "Imágenes en Móvil",
                },
                {
                    name: "imageSize",
                    type: "select",
                    defaultValue: "medium",
                    options: [
                      { label: "Pequeño (Compacto)", value: "small" },
                      { label: "Mediano (Estándar)", value: "medium" },
                      { label: "Grande (Enfocado)", value: "large" },
                    ],
                    label: "Tamaño de Imágenes",
                  },
              ],
            },
            {
                type: "row",
                fields: [
                  {
                    name: "aspectRatio",
                    type: "select",
                    defaultValue: "4/3",
                    options: [
                      { label: "Cuadrado (1:1)", value: "1/1" },
                      { label: "Cámara (4:3)", value: "4/3" },
                      { label: "Video (16:9)", value: "16/9" },
                      { label: "Panorámico (21:9)", value: "21/9" },
                    ],
                    label: "Proporción de Imagen",
                  },
                  {
                    name: "autoPlay",
                    type: "checkbox",
                    defaultValue: true,
                    label: "Auto-reproducir",
                  },
                  {
                    name: "timer",
                    type: "number",
                    defaultValue: 4000,
                    label: "Tiempo entre cambios (ms)",
                    admin: {
                      condition: (data, siblingData) => siblingData?.autoPlay,
                    },
                  },
                ],
              },
          ],
        },
        {
          slug: "productGridBlock",
          labels: {
            singular: "Bloque de Productos",
            plural: "Bloques de Productos",
          },
          fields: [
            {
              name: "title",
              type: "text",
              required: true,
              label: "Título de la Sección (ej. Nuestras Ofertas)",
            },
            {
              name: "products",
              type: "relationship",
              relationTo: "productos",
              required: true,
              hasMany: true,
              label: "Seleccionar Productos",
            },
            {
                name: "viewAllLink",
                type: "text",
                label: "Enlace 'Ver todo' (Opcional)",
                admin: {
                    description: "Ej: /buscar?category=ofertas"
                }
            }
          ],
        },
        {
          slug: "categoriesGridBlock",
          labels: {
            singular: "Bloque de Categorías",
            plural: "Bloques de Categorías",
          },
          fields: [
            {
              name: "title",
              type: "text",
              required: true,
              label: "Título de la Sección",
            },
            {
              name: "categories",
              type: "relationship",
              relationTo: "categorias",
              required: true,
              hasMany: true,
              label: "Seleccionar Categorías",
            },
          ],
        },
        {
          slug: "featuredProductsBlock",
          labels: {
            singular: "Bloque de Más Vendidos",
            plural: "Bloques de Más Vendidos",
          },
          fields: [
            {
              name: "title",
              type: "text",
              required: true,
              defaultValue: "Productos Más Vendidos",
              label: "Título de la Sección",
            },
          ],
        },
        {
          slug: "categoryProductsBlock",
          labels: {
            singular: "Bloque de Productos por Categoría",
            plural: "Bloques de Productos por Categoría",
          },
          fields: [
            {
              name: "category",
              type: "relationship",
              relationTo: "categorias",
              required: true,
              label: "Seleccionar Categoría",
            },
          ],
        },
      ],
    },
  ],
};

export default Pages;
