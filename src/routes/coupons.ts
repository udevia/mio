import express, { Router, Request, Response } from "express";
import payload from "payload";

const router: Router = express.Router();

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/coupons/validate
// Valida un código de cupón contra el carrito actual y devuelve el descuento
// No aplica el descuento definitivamente — solo lo calcula para la UI
// ─────────────────────────────────────────────────────────────────────────────
router.post("/validate", async (req: Request, res: Response) => {
  try {
    const { code, userId, cartItems, subtotal, totalWeight } = req.body;

    if (!code) {
      return res.status(400).json({ valid: false, message: "Código de cupón requerido" });
    }

    // 1. Buscar el cupón por código (case-insensitive)
    const couponResult = await payload.find({
      collection: "cupones",
      where: {
        code: { equals: code.toUpperCase().trim() },
      },
      limit: 1,
      overrideAccess: true,
    });

    if (couponResult.docs.length === 0) {
      return res.status(404).json({ valid: false, message: "Cupón no encontrado" });
    }

    const coupon = couponResult.docs[0] as any;

    // 2. Verificar que esté activo
    if (!coupon.isActive) {
      return res.status(400).json({ valid: false, message: "Este cupón no está activo" });
    }

    // 3. Verificar fecha de expiración
    if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
      return res.status(400).json({ valid: false, message: "Este cupón ha expirado" });
    }

    // 4. Verificar límite de usos totales
    if (coupon.maxUses && coupon.usedCount >= coupon.maxUses) {
      return res.status(400).json({ valid: false, message: "Este cupón ha alcanzado su límite de usos" });
    }

    // 5. Verificar firstOrderOnly
    if (coupon.conditions?.firstOrderOnly && userId) {
      const userOrders = await payload.find({
        collection: "ordenes",
        where: { user: { equals: userId } },
        limit: 1,
        overrideAccess: true,
      });
      if (userOrders.docs.length > 0) {
        return res.status(400).json({ valid: false, message: "Este cupón es exclusivo para tu primer pedido" });
      }
    }

    // 6. Verificar usuarios permitidos
    if (coupon.conditions?.allowedUsers && coupon.conditions.allowedUsers.length > 0 && userId) {
      const allowedIds = coupon.conditions.allowedUsers.map((u: any) =>
        typeof u === "object" ? u.id : u
      );
      if (!allowedIds.includes(userId)) {
        return res.status(400).json({ valid: false, message: "Este cupón no está disponible para tu cuenta" });
      }
    }

    // 7. Verificar subtotal mínimo
    const cartSubtotal = Number(subtotal) || 0;
    if (coupon.conditions?.minSubtotal && cartSubtotal < coupon.conditions.minSubtotal) {
      return res.status(400).json({
        valid: false,
        message: `El subtotal mínimo para este cupón es $${coupon.conditions.minSubtotal.toFixed(2)}`,
      });
    }

    // 8. Verificar peso mínimo
    const cartWeight = Number(totalWeight) || 0;
    if (coupon.conditions?.minWeight && cartWeight < coupon.conditions.minWeight) {
      return res.status(400).json({
        valid: false,
        message: `El peso mínimo del pedido para este cupón es ${coupon.conditions.minWeight} kg`,
      });
    }

    // 9. Verificar productos requeridos
    if (coupon.conditions?.requiredProducts && coupon.conditions.requiredProducts.length > 0) {
      const requiredIds = coupon.conditions.requiredProducts.map((p: any) =>
        typeof p === "object" ? p.id : p
      );
      const cartItemIds = (cartItems || []).map((item: any) => item.id || item.productId);
      const allPresent = requiredIds.every((reqId: string) => cartItemIds.includes(reqId));
      if (!allPresent) {
        return res.status(400).json({
          valid: false,
          message: "Tu carrito no tiene los productos requeridos para este cupón",
        });
      }
    }

    // 10. Calcular descuento según tipo
    let discountAmount = 0;
    let discountDetails = "";

    if (coupon.type === "percentage") {
      // Calcular sobre productos aplicables o sobre todo el carrito
      let baseAmount = cartSubtotal;
      if (coupon.conditions?.applicableProducts?.length > 0) {
        const applicableIds = coupon.conditions.applicableProducts.map((p: any) =>
          typeof p === "object" ? p.id : p
        );
        baseAmount = (cartItems || []).reduce((acc: number, item: any) => {
          const isApplicable = applicableIds.includes(item.id || item.productId);
          const isOnSale = coupon.conditions?.excludeSaleItems && item.sale_price;
          if (isApplicable && !isOnSale) {
            return acc + item.price * item.quantity;
          }
          return acc;
        }, 0);
      }
      discountAmount = (baseAmount * coupon.value) / 100;
      discountDetails = `${coupon.value}% de descuento`;

    } else if (coupon.type === "fixed") {
      discountAmount = Math.min(coupon.value, cartSubtotal);
      discountDetails = `$${coupon.value.toFixed(2)} de descuento`;

    } else if (coupon.type === "product") {
      // Producto gratis: el descuento visual es el precio del producto
      const freeProductId = typeof coupon.freeProduct === "object"
        ? coupon.freeProduct.id
        : coupon.freeProduct;
      if (freeProductId) {
        const freeProduct = await payload.findByID({
          collection: "productos",
          id: freeProductId,
          overrideAccess: true,
        }) as any;
        if (freeProduct) {
          discountAmount = freeProduct.sale_price || freeProduct.price || 0;
          discountDetails = `Producto gratis: ${freeProduct.title}`;
        }
      }

    } else if (coupon.type === "referral") {
      // El cupón de referido tiene DOS beneficios:
      // 1. El cliente que lo usa obtiene un % de descuento en su compra
      // 2. El dueño del cupón acumula crédito (se procesa en afterChange de Orders)
      const userDiscountPct = coupon.referralConfig?.userDiscountPercentage || 0;
      if (userDiscountPct > 0) {
        discountAmount = (cartSubtotal * userDiscountPct) / 100;
        const ownerRewardPct = coupon.referralConfig?.rewardPercentage || 0;
        discountDetails = ownerRewardPct > 0
          ? `${userDiscountPct}% de descuento por código de referido`
          : `${userDiscountPct}% de descuento por código de referido`;
      } else {
        discountAmount = 0;
        discountDetails = "Cupón de referido registrado — gracias por compartir";
      }

    } else if (coupon.type === "progressive") {
      // Buscar el nivel de descuento que aplica
      const levels = (coupon.progressiveConfig || []).sort(
        (a: any, b: any) => b.minSubtotal - a.minSubtotal
      );
      const activeLevel = levels.find((l: any) => cartSubtotal >= l.minSubtotal);
      if (activeLevel) {
        discountAmount = (cartSubtotal * activeLevel.discountPercentage) / 100;
        discountDetails = `${activeLevel.discountPercentage}% progresivo por superar $${activeLevel.minSubtotal}`;
      } else {
        return res.status(400).json({
          valid: false,
          message: `Tu compra no alcanza el monto mínimo requerido para este cupón progresivo`,
        });
      }
    }

    return res.json({
      valid: true,
      couponId: coupon.id,
      couponCode: coupon.code,
      type: coupon.type,
      discountAmount: Math.round(discountAmount * 100) / 100,
      discountDetails,
      freeProductId: coupon.type === "product"
        ? (typeof coupon.freeProduct === "object" ? coupon.freeProduct.id : coupon.freeProduct)
        : undefined,
    });

  } catch (error: any) {
    console.error("[Coupons] Error validando cupón:", error);
    return res.status(500).json({ valid: false, message: "Error interno al validar el cupón" });
  }
});

export default router;
