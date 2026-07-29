// Las vistas custom del panel reciben errores en tres formas distintas:
//  - Colecciones de Payload : { errors: [{ message, data?: [{ field, message }] }] }
//  - Rutas propias          : { error: "..." }
//  - Alguna ruta suelta     : { message: "..." }
// Leer solo `message` (lo que hacía PurchaseTool) da SIEMPRE undefined con Payload, así
// que el usuario veía únicamente el texto de respaldo y la causa real quedaba oculta.
export function apiErrorMessage(body: any, respaldo = "Error desconocido"): string {
  if (!body) return respaldo;

  if (Array.isArray(body.errors) && body.errors.length) {
    const partes = body.errors.map((e: any) => {
      // `data` trae el detalle por campo ("This field is required." + field), que es lo
      // único accionable cuando el mensaje es "The following field is invalid: X".
      const campos = Array.isArray(e?.data)
        ? e.data
            .map((d: any) => [d?.field, d?.message].filter(Boolean).join(": "))
            .filter(Boolean)
            .join(" · ")
        : "";
      return [e?.message, campos].filter(Boolean).join(" → ");
    });
    const texto = partes.filter(Boolean).join(" | ");
    if (texto) return texto;
  }

  return body.error || body.message || respaldo;
}

export default apiErrorMessage;
