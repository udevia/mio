import { apiErrorMessage } from "../apiErrorMessage";

// Formas verificadas contra el backend desplegado en quality (POST /api/compras).
describe("apiErrorMessage", () => {
  it("saca el detalle por campo de una validación de Payload", () => {
    const body = {
      errors: [
        {
          name: "ValidationError",
          message: "The following field is invalid: supplier",
          data: [{ message: "This field is required.", field: "supplier" }],
        },
      ],
    };
    expect(apiErrorMessage(body)).toBe(
      "The following field is invalid: supplier → supplier: This field is required."
    );
  });

  it("muestra el mensaje de una regla de negocio lanzada en un hook", () => {
    const body = { errors: [{ message: "El costo unitario debe ser mayor a 0 en todos los ítems." }] };
    expect(apiErrorMessage(body)).toBe("El costo unitario debe ser mayor a 0 en todos los ítems.");
  });

  it("junta varios errores", () => {
    const body = { errors: [{ message: "uno" }, { message: "dos" }] };
    expect(apiErrorMessage(body)).toBe("uno | dos");
  });

  it("soporta las rutas propias, que devuelven { error }", () => {
    expect(apiErrorMessage({ error: "Sin permiso" })).toBe("Sin permiso");
  });

  it("soporta { message } suelto", () => {
    expect(apiErrorMessage({ message: "algo" })).toBe("algo");
  });

  it("cae al respaldo con body vacío, nulo o errors inservible", () => {
    expect(apiErrorMessage(null, "respaldo")).toBe("respaldo");
    expect(apiErrorMessage({}, "respaldo")).toBe("respaldo");
    expect(apiErrorMessage({ errors: [] }, "respaldo")).toBe("respaldo");
    expect(apiErrorMessage({ errors: [{}] }, "respaldo")).toBe("respaldo");
    expect(apiErrorMessage({ errors: [{ data: "no-array" }] }, "respaldo")).toBe("respaldo");
  });
});
