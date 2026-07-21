import React from "react";
import { useAllFormFields } from "payload/components/forms";
import { RESOURCES } from "../access";
import { RESOURCE_GROUP } from "../access/screens";

// Matriz visual de permisos: filas = dominios (recursos), columnas = Ver/Crear/Editar/Borrar.
// Lee/escribe los campos reales `permissions.<recurso>.<op>` del form de Payload.
const OPS: Array<{ key: string; label: string }> = [
  { key: "read", label: "Ver" },
  { key: "create", label: "Crear" },
  { key: "update", label: "Editar" },
  { key: "delete", label: "Borrar" },
];

const th: React.CSSProperties = { textAlign: "center", padding: "8px 10px", fontSize: 13, fontWeight: 600, color: "#1f2937", borderBottom: "2px solid #e5e5e5" };
const td: React.CSSProperties = { textAlign: "center", padding: "6px 10px", borderBottom: "1px solid #eee" };
const rowLabel: React.CSSProperties = { textAlign: "left", padding: "6px 10px", fontSize: 13, color: "#1f2937", borderBottom: "1px solid #eee", whiteSpace: "nowrap" };

const RolePermissionMatrix: React.FC = () => {
  const [fields, dispatch] = useAllFormFields();

  const get = (r: string, op: string): boolean => Boolean(fields[`permissions.${r}.${op}`]?.value);
  const set = (r: string, op: string, value: boolean) =>
    dispatch({ type: "UPDATE", path: `permissions.${r}.${op}`, value });
  const setRow = (r: string, value: boolean) => OPS.forEach((o) => set(r, o.key, value));
  const setAll = (value: boolean) => RESOURCES.forEach((r) => setRow(r, value));

  return (
    <div style={{ marginBottom: 24 }}>
      <h3 style={{ margin: "0 0 4px" }}>Matriz de acceso</h3>
      <p style={{ margin: "0 0 12px", fontSize: 12, color: "#6b7280" }}>
        <b>Ver</b> controla también qué aparece en el menú del rol. Crear/Editar/Borrar son solo acciones.
        Un super-administrador ignora esta matriz (acceso total).
      </p>
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 480 }}>
          <thead>
            <tr>
              <th style={{ ...th, textAlign: "left" }}>Dominio</th>
              {OPS.map((o) => (
                <th key={o.key} style={th}>{o.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {RESOURCES.map((r) => (
              <tr key={r}>
                <td style={rowLabel}>{RESOURCE_GROUP[r] || r}</td>
                {OPS.map((o) => (
                  <td key={o.key} style={td}>
                    <input
                      type="checkbox"
                      checked={get(r, o.key)}
                      onChange={(e) => set(r, o.key, e.target.checked)}
                      style={{ width: 18, height: 18, cursor: "pointer" }}
                    />
                  </td>
                ))}
                <td style={td}>
                  <button type="button" onClick={() => setRow(r, true)} style={{ fontSize: 11, cursor: "pointer", marginRight: 4 }}>✓ fila</button>
                  <button type="button" onClick={() => setRow(r, false)} style={{ fontSize: 11, cursor: "pointer" }}>limpiar</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 10 }}>
        <button type="button" onClick={() => setAll(true)} style={{ fontSize: 12, cursor: "pointer", marginRight: 8 }}>Marcar todo</button>
        <button type="button" onClick={() => setAll(false)} style={{ fontSize: 12, cursor: "pointer" }}>Limpiar todo</button>
      </div>
    </div>
  );
};

export default RolePermissionMatrix;
