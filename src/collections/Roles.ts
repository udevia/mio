import { CollectionConfig, Field } from "payload/types";
import { RESOURCES, isSuperAdmin, can, invalidateRoleCache } from "../access";
import RolePermissionMatrix from "../components/RolePermissionMatrix";

// Estructura de datos de la matriz (un grupo CRUD por recurso). La UI la pinta el
// componente grid RolePermissionMatrix; estos campos definen el schema/tipos.
const permissionFields: Field[] = RESOURCES.map(
  (resource): Field => ({
    type: "group",
    name: resource,
    fields: [
      {
        type: "row",
        fields: (["create", "read", "update", "delete"] as const).map(
          (op): Field => ({
            type: "checkbox",
            name: op,
            defaultValue: false, // defaults seguros: rol nuevo = sin permisos
            admin: { width: "25%" },
          })
        ),
      },
    ],
  })
);

const Roles: CollectionConfig = {
  slug: "roles",
  labels: { singular: "Rol", plural: "Roles" },
  admin: {
    useAsTitle: "name",
    description:
      "Roles de acceso del panel. Los permisos aplican a los administradores que tengan asignado el rol.",
  },
  access: {
    // Solo super-admin gestiona roles; cualquier admin puede leerlos
    // (necesario para mostrar el rol asignado en el panel).
    read: can("system", "read"),
    create: isSuperAdmin,
    update: isSuperAdmin,
    delete: isSuperAdmin,
  },
  hooks: {
    afterChange: [
      ({ doc }) => {
        invalidateRoleCache(doc?.id ? String(doc.id) : undefined);
      },
    ],
    afterDelete: [
      ({ id }) => {
        invalidateRoleCache(id ? String(id) : undefined);
      },
    ],
  },
  fields: [
    {
      name: "name",
      type: "text",
      label: "Nombre del rol",
      required: true,
      unique: true,
    },
    {
      name: "description",
      type: "textarea",
      label: "Descripción",
    },
    {
      name: "isSuperAdmin",
      type: "checkbox",
      label: "⭐ Super administrador (acceso total, ignora la matriz de permisos)",
      defaultValue: false,
    },
    {
      name: "canAccessAdminPanel",
      type: "checkbox",
      label: "Puede entrar al panel de administración",
      defaultValue: true,
    },
    {
      type: "group",
      name: "permissions",
      label: "Matriz de permisos",
      admin: { components: { Field: RolePermissionMatrix } },
      fields: permissionFields,
    },
  ],
};

export default Roles;
