import type { Request, Response, NextFunction } from "express";
import { userCan, userIsSuperAdmin, Resource, CrudOp } from "./index";

// 401 si no hay usuario autenticado (Payload puebla req.user en rutas de onInit)
export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!(req as any).user) {
    return res.status(401).json({ error: "No autenticado" });
  }
  next();
}

// 403 si el usuario no tiene el permiso (super-admin siempre pasa).
// Uso: router.use(requirePermission('finance', 'read'))
export function requirePermission(resource: Resource, op: CrudOp) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const user = (req as any).user;
    if (!user) return res.status(401).json({ error: "No autenticado" });
    // Supervisores/vendedores no usan el sistema de roles: solo admins pasan por aquí.
    if (await userCan(user, resource, op)) return next();
    return res.status(403).json({ error: "Sin permiso" });
  };
}

export async function requireSuperAdmin(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const user = (req as any).user;
  if (!user) return res.status(401).json({ error: "No autenticado" });
  if (await userIsSuperAdmin(user)) return next();
  return res.status(403).json({ error: "Requiere super administrador" });
}
