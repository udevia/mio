import express, { Request, Response } from "express";
import payload from "payload";
import crypto from "crypto";
import { requirePermission } from "../access/middleware";
import { userIsSuperAdmin } from "../access";

const router = express.Router();

// Contraseña temporal legible-ish y fuerte (~14 chars, con mayúscula y dígito garantizados).
function genTempPassword(): string {
  const base = crypto.randomBytes(12).toString("base64").replace(/[^a-zA-Z0-9]/g, "").slice(0, 12);
  return `A${base}9`;
}

// Un admin NO super no puede asignar/crear un rol super-admin (anti-escalada).
async function assertCanAssignRole(req: any, roleId: string, res: Response): Promise<boolean> {
  const role = await payload.findByID({ collection: "roles", id: roleId, overrideAccess: true }).catch(() => null);
  if (!role) { res.status(400).json({ error: "Rol inválido" }); return false; }
  if ((role as any).isSuperAdmin && !(await userIsSuperAdmin(req.user))) {
    res.status(403).json({ error: "Solo un super-admin puede asignar el rol super-admin" });
    return false;
  }
  return true;
}

// POST /api/admin-users/create  { email, name, role }
// Crea un admin con contraseña temporal AUTOGENERADA y mustChangePassword=true.
// Devuelve la contraseña UNA sola vez.
router.post("/create", requirePermission("system", "create"), async (req: Request, res: Response) => {
  try {
    const { email, name, role } = req.body || {};
    if (!email || !role) return res.status(400).json({ error: "email y role son obligatorios" });
    if (!(await assertCanAssignRole(req, role, res))) return;

    const tempPassword = genTempPassword();
    const created = await payload.create({
      collection: "admins",
      overrideAccess: true, // la ruta ya validó permiso + rol; overrideAccess evita el bloqueo de escritura por otros checks
      data: { email, name: name || email.split("@")[0], role, password: tempPassword, mustChangePassword: true } as any,
    });
    return res.json({ success: true, id: created.id, email: created.email, tempPassword });
  } catch (e: any) {
    const msg = e?.data?.[0]?.message || e?.message || "Error al crear usuario";
    return res.status(400).json({ error: msg });
  }
});

// POST /api/admin-users/reset-password  { id }
// Regenera una contraseña temporal para OTRO admin + mustChangePassword=true.
router.post("/reset-password", requirePermission("system", "update"), async (req: Request, res: Response) => {
  try {
    const { id } = req.body || {};
    if (!id) return res.status(400).json({ error: "id es obligatorio" });
    const target = await payload.findByID({ collection: "admins", id, overrideAccess: true }).catch(() => null);
    if (!target) return res.status(404).json({ error: "Admin no encontrado" });

    const tempPassword = genTempPassword();
    await payload.update({
      collection: "admins",
      id,
      overrideAccess: true,
      data: { password: tempPassword, mustChangePassword: true } as any,
    });
    return res.json({ success: true, id, email: (target as any).email, tempPassword });
  } catch (e: any) {
    return res.status(400).json({ error: e?.message || "Error al resetear contraseña" });
  }
});

// POST /api/admin-users/change-my-password  { newPassword }
// El usuario cambia SU PROPIA contraseña. Seguridad: usa SIEMPRE req.user.id de la
// sesión y NUNCA un id del body → es imposible modificar la credencial de otro
// usuario. Al guardar, limpia mustChangePassword.
router.post("/change-my-password", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user || user.collection !== "admins") {
      return res.status(401).json({ error: "No autenticado" });
    }
    const { newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ error: "La contraseña debe tener al menos 8 caracteres" });
    }
    await payload.update({
      collection: "admins",
      id: user.id, // SIEMPRE el usuario autenticado — nunca un id recibido del cliente
      overrideAccess: true,
      data: { password: newPassword, mustChangePassword: false } as any,
    });
    return res.json({ success: true });
  } catch (e: any) {
    return res.status(400).json({ error: e?.message || "Error al cambiar contraseña" });
  }
});

export default router;
