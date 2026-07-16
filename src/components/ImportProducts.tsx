import React, { useState } from "react";
import { useConfig } from "payload/components/utilities";

interface ImportResult {
  success: number;
  errors: number;
  created: number;
  updated: number;
  details: Array<{
    codigo: string;
    nombre: string;
    status: "created" | "updated" | "error";
    message?: string;
  }>;
}

const ImportProducts: React.FC = () => {
  const config = useConfig();
  const [products, setProducts] = useState<string>("");
  const [updateExisting, setUpdateExisting] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string>("");

  const handleImport = async () => {
    try {
      setLoading(true);
      setError("");
      setResult(null);

      // Parsear JSON
      let productsData;
      try {
        productsData = JSON.parse(products);
      } catch (e) {
        throw new Error("JSON inválido. Por favor verifica el formato.");
      }

      // Obtener token de autenticación
      const token = localStorage.getItem("payload-token");
      if (!token) {
        throw new Error("No estás autenticado. Por favor inicia sesión.");
      }

      // Realizar petición
      const response = await fetch(`${config.serverURL}/api/import/products`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `JWT ${token}`,
        },
        body: JSON.stringify({
          products: productsData.products || productsData,
          updateExisting,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || data.message || "Error en la importación");
      }

      setResult(data.result);
    } catch (err: any) {
      setError(err.message || "Error desconocido");
    } finally {
      setLoading(false);
    }
  };

  const loadExample = async () => {
    try {
      const token = localStorage.getItem("payload-token");
      const response = await fetch(
        `${config.serverURL}/api/import/products/example`,
        {
          headers: {
            Authorization: `JWT ${token}`,
          },
        }
      );
      const data = await response.json();
      setProducts(JSON.stringify(data, null, 2));
    } catch (err) {
      setError("Error al cargar ejemplo");
    }
  };

  return (
    <div style={{ padding: "2rem", maxWidth: "1200px" }}>
      <h1 style={{ marginBottom: "2rem" }}>Importación Masiva de Productos</h1>
      <p style={{ marginBottom: "2rem", color: "#666" }}>
        Importa productos desde A2 Softway. Los productos deben estar en formato JSON.
      </p>

      <div style={{ marginBottom: "1.5rem" }}>
        <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "bold" }}>
          <input
            type="checkbox"
            checked={updateExisting}
            onChange={(e) => setUpdateExisting(e.target.checked)}
            style={{ marginRight: "0.5rem" }}
          />
          Actualizar productos existentes (por código interno)
        </label>
      </div>

      <div style={{ marginBottom: "1.5rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem" }}>
          <label style={{ fontWeight: "bold" }}>Datos de productos (JSON):</label>
          <button
            type="button"
            onClick={loadExample}
            style={{
              padding: "0.5rem 1rem",
              background: "#666",
              color: "white",
              border: "none",
              borderRadius: "4px",
              cursor: "pointer",
            }}
          >
            Cargar Ejemplo
          </button>
        </div>
        <textarea
          value={products}
          onChange={(e) => setProducts(e.target.value)}
          style={{
            width: "100%",
            minHeight: "400px",
            padding: "1rem",
            fontFamily: "monospace",
            fontSize: "14px",
            border: "1px solid #ddd",
            borderRadius: "4px",
          }}
          placeholder='Pega aquí el JSON con los productos. Ejemplo: {"products": [{"codigo": "PROD001", "nombre": "Producto 1", "precio": 10.50, "existencia": 100, "categoria": "Categoría 1"}]}'
        />
      </div>

      <div style={{ marginBottom: "1.5rem" }}>
        <button
          type="button"
          onClick={handleImport}
          disabled={loading || !products.trim()}
          style={{
            padding: "0.75rem 2rem",
            background: loading ? "#ccc" : "#007bff",
            color: "white",
            border: "none",
            borderRadius: "4px",
            cursor: loading ? "not-allowed" : "pointer",
            fontSize: "16px",
            fontWeight: "bold",
          }}
        >
          {loading ? "Importando..." : "Importar Productos"}
        </button>
      </div>

      {error && (
        <div
          style={{
            padding: "1rem",
            background: "#fee",
            border: "1px solid #fcc",
            borderRadius: "4px",
            color: "#c00",
            marginBottom: "1rem",
          }}
        >
          <strong>Error:</strong> {error}
        </div>
      )}

      {result && (
        <div
          style={{
            padding: "1.5rem",
            background: "#f5f5f5",
            border: "1px solid #ddd",
            borderRadius: "4px",
          }}
        >
          <h2 style={{ marginTop: 0 }}>Resultado de la Importación</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "1rem", marginBottom: "1.5rem" }}>
            <div>
              <strong>Total Procesados:</strong> {result.success + result.errors}
            </div>
            <div>
              <strong style={{ color: "#28a745" }}>Exitosos:</strong> {result.success}
            </div>
            <div>
              <strong style={{ color: "#007bff" }}>Creados:</strong> {result.created}
            </div>
            <div>
              <strong style={{ color: "#ffc107" }}>Actualizados:</strong> {result.updated}
            </div>
            <div>
              <strong style={{ color: "#dc3545" }}>Errores:</strong> {result.errors}
            </div>
          </div>

          {result.details.length > 0 && (
            <div>
              <h3>Detalles:</h3>
              <div style={{ maxHeight: "400px", overflowY: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ background: "#ddd" }}>
                      <th style={{ padding: "0.5rem", textAlign: "left", border: "1px solid #ccc" }}>Código</th>
                      <th style={{ padding: "0.5rem", textAlign: "left", border: "1px solid #ccc" }}>Nombre</th>
                      <th style={{ padding: "0.5rem", textAlign: "left", border: "1px solid #ccc" }}>Estado</th>
                      <th style={{ padding: "0.5rem", textAlign: "left", border: "1px solid #ccc" }}>Mensaje</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.details.map((detail, index) => (
                      <tr key={index}>
                        <td style={{ padding: "0.5rem", border: "1px solid #ccc" }}>{detail.codigo}</td>
                        <td style={{ padding: "0.5rem", border: "1px solid #ccc" }}>{detail.nombre}</td>
                        <td style={{ padding: "0.5rem", border: "1px solid #ccc" }}>
                          <span
                            style={{
                              padding: "0.25rem 0.5rem",
                              borderRadius: "4px",
                              color: "white",
                              background:
                                detail.status === "created"
                                  ? "#28a745"
                                  : detail.status === "updated"
                                  ? "#007bff"
                                  : "#dc3545",
                            }}
                          >
                            {detail.status === "created"
                              ? "Creado"
                              : detail.status === "updated"
                              ? "Actualizado"
                              : "Error"}
                          </span>
                        </td>
                        <td style={{ padding: "0.5rem", border: "1px solid #ccc" }}>{detail.message || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <div style={{ marginTop: "2rem", padding: "1rem", background: "#e7f3ff", borderRadius: "4px" }}>
        <h3>Formato de Datos Requerido:</h3>
        <pre style={{ background: "white", padding: "1rem", borderRadius: "4px", overflow: "auto" }}>
          {`{
  "products": [
    {
      "codigo": "PROD001",           // Requerido: Código interno
      "nombre": "Producto 1",        // Requerido: Nombre del producto
      "descripcion": "Descripción",  // Opcional
      "precio": 10.50,               // Requerido: Precio unitario
      "precio_oferta": 9.99,         // Opcional: Precio en oferta
      "existencia": 100,              // Requerido: Cantidad en inventario
      "categoria": "Categoría 1",    // Requerido: Nombre de categoría
      "impuesto": 16,                 // Opcional: % de impuesto (default 16)
      "sku": "SKU-001",               // Opcional: SKU (si no viene usa codigo)
      "unidad_venta": 1               // Opcional: Unidades por compra (default 1)
    }
  ],
  "updateExisting": false            // Opcional: Actualizar productos existentes
}`}
        </pre>
      </div>
    </div>
  );
};

export default ImportProducts;

