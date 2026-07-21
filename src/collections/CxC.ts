import { CollectionConfig } from "payload/types";

import { CurrencyCell, OrderCell, CustomerCell, VendedorCell, StatusCell } from "./cxc-components/CxCCells";
import { can, userCan } from "../access";

const CxC: CollectionConfig = {
  slug: "cxc",
  admin: {
    useAsTitle: "id",
    group: "Ventas",
    description: "Control de Cuentas por Cobrar (Créditos)",
    defaultColumns: ['id', 'order', 'customer', 'vendedor', 'totalAmount', 'pendingBalance', 'status'],
  },
  access: {
    // Oculta anuladas y monto 0 (data sucia). Supervisores/vendedores mantienen
    // acceso (monitor de CxC del storefront); admins gateados por ventas.
    read: async ({ req: { user } }) => {
      if (!user) return false;
      const clean = {
        and: [
          { status: { not_equals: 'cancelled' } },
          { totalAmount: { greater_than: 0 } },
        ],
      };
      if (user.collection === 'admins') return (await userCan(user, 'sales', 'read')) ? clean : false;
      return clean;
    },
    create: () => false, // Solo se crean vía webhook de orders
    update: can('sales', 'update'),
    delete: can('sales', 'delete'),
  },
  fields: [
    {
      name: "order",
      type: "relationship",
      relationTo: "ordenes",
      required: true,
      hasMany: false,
      admin: {
        description: "Orden original asociada a este crédito",
        components: {
          Cell: OrderCell,
        },
      },
    },
    {
      name: "customer",
      type: "relationship",
      relationTo: "users",
      required: true,
      hasMany: false,
      index: true,
      admin: {
        description: "Cliente deudor",
        components: {
          Cell: CustomerCell,
        },
      },
    },
    {
      name: "vendedor",
      type: "relationship",
      relationTo: "vendedores",
      required: false,
      hasMany: false,
      admin: {
        description: "Vendedor que emitió el crédito",
        components: {
          Cell: VendedorCell,
        },
      },
    },
    {
      name: "totalAmount",
      type: "number",
      required: true,
      label: "Monto Total (Bs)",
      admin: {
        components: {
          Cell: CurrencyCell,
        }
      }
    },
    {
      name: "totalAmountUsd",
      type: "number",
      required: false,
      label: "Monto Total (USD)",
      admin: {
        description: "Deuda original fijada en dólares al momento de la compra",
      }
    },
    {
      name: "pendingBalance",
      type: "number",
      required: true,
      label: "Saldo Pendiente (Bs)",
      admin: {
        description: "Monto histórico restante en Bs. Actualizado con abonos.",
        components: {
          Cell: CurrencyCell,
        }
      },
    },
    {
      name: "pendingBalanceUsd",
      type: "number",
      required: false,
      label: "Saldo Pendiente (USD)",
      admin: {
        description: "Deuda real restante en USD. Este es el saldo duro que debe llegar a 0.",
      }
    },
    {
      name: "status",
      type: "select",
      required: true,
      defaultValue: "open",
      options: [
        { label: "Abierta", value: "open" },
        { label: "Pago Parcial", value: "partial" },
        { label: "Pagada", value: "paid" },
        { label: "Cancelada/Anulada", value: "cancelled" },
      ],
      admin: {
        components: {
          Cell: StatusCell,
        }
      }
    },
    {
      name: "expirationDate",
      type: "date",
      required: true,
      admin: {
        description: "Fecha de vencimiento del crédito (típicamente el mismo día)",
      },
    },
  ],
};

export default CxC;
