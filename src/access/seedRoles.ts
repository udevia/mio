import payload from "payload";
import { RESOURCES } from "./index";

const allPermissions = (value: boolean) =>
  Object.fromEntries(
    RESOURCES.map((r) => [
      r,
      { create: value, read: value, update: value, delete: value },
    ])
  );

const readOnlyPermissions = () =>
  Object.fromEntries(
    RESOURCES.map((r) => [
      r,
      { create: false, read: true, update: false, delete: false },
    ])
  );

// Migración transparente: al primer arranque crea roles base y asigna
// super-admin a todos los admins existentes — nadie pierde acceso.
export async function seedRoles(): Promise<void> {
  try {
    const existing = await payload.find({
      collection: "roles",
      limit: 1,
      overrideAccess: true,
    });

    let superAdminId: string;

    if (existing.totalDocs === 0) {
      const superAdmin = await payload.create({
        collection: "roles",
        overrideAccess: true,
        data: {
          name: "super-admin",
          description: "Acceso total. Rol asignado automáticamente a los administradores existentes en la migración inicial.",
          isSuperAdmin: true,
          canAccessAdminPanel: true,
          permissions: allPermissions(true),
        },
      });
      superAdminId = String(superAdmin.id);

      await payload.create({
        collection: "roles",
        overrideAccess: true,
        data: {
          name: "operador",
          description: "Solo lectura en todos los módulos.",
          isSuperAdmin: false,
          canAccessAdminPanel: true,
          permissions: readOnlyPermissions(),
        },
      });
      payload.logger.info("[seedRoles] roles base creados: super-admin, operador");
    } else {
      const superAdmin = await payload.find({
        collection: "roles",
        where: { isSuperAdmin: { equals: true } },
        limit: 1,
        overrideAccess: true,
      });
      if (superAdmin.totalDocs === 0) return; // roles gestionados a mano, no tocar
      superAdminId = String(superAdmin.docs[0].id);
    }

    // Asignar super-admin a admins sin rol
    const orphans = await payload.find({
      collection: "admins",
      where: { role: { exists: false } },
      limit: 500,
      overrideAccess: true,
    });
    for (const admin of orphans.docs) {
      await payload.update({
        collection: "admins",
        id: admin.id,
        overrideAccess: true,
        data: { role: superAdminId },
      });
    }
    if (orphans.totalDocs > 0) {
      payload.logger.info(
        `[seedRoles] rol super-admin asignado a ${orphans.totalDocs} admin(s) sin rol`
      );
    }
  } catch (e) {
    // El seed jamás debe tumbar el arranque del server
    console.error("[seedRoles] error:", e);
  }
}
