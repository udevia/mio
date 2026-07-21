import { CollectionConfig, FieldHook } from "payload/types";
import { crudAccess, publicAccess, publicReadOrCan } from "../access";

const formatSlug: FieldHook = async ({ value, data }) => {
  // return formatted version of title if exists, else return unmodified value
  return data?.name?.replace(/ /g, "-").toLowerCase() ?? value;
};

const paymentsGateway: CollectionConfig = {
  slug: "paymentsGateway",
  labels: { singular: "Medio de pago", plural: "Medios de pago" },
  access: crudAccess("config", { read: publicReadOrCan("config") }),
  admin: {
    useAsTitle: "name",
  },
  fields: [
    {
      name: "name",
      label: "Nombre",
      type: "text",
      required: true,
    },
    {
      name: "slug",
      type: "text",
      unique: true,
      hooks: {
        beforeChange: [formatSlug],
      },
      admin: {
        readOnly: true,
      },
    },
    {
      name: "dataPaymentWay",
      label: "Informacion del medio de pago",
      type: "textarea",
      required: true,
    },
    {
      name: "isActive",
      label: "Activo",
      type: "checkbox",
      defaultValue: true,
      admin: {
        description: "Si está desactivado, no se mostrará en el frontend",
        position: "sidebar",
      },
    },
    {
      name: "requiresBills",
      label: "Requiere registro de billetes",
      type: "checkbox",
      defaultValue: false,
      admin: {
        description: "Activar si este medio de pago requiere registrar denominaciones de billetes (ej: efectivo)",
        position: "sidebar",
      },
    },
    {
      name: "requiresBankInfo",
      label: "Requiere datos bancarios",
      type: "checkbox",
      defaultValue: true,
      admin: {
        description: "Activar si este medio de pago requiere registrar comprobante, banco y monto. Si está desactivado, solo será de referencia sin datos adicionales.",
        position: "sidebar",
      },
    },
  ],
};

export default paymentsGateway;
