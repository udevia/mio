import React, { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";

// ponytail: un solo Tool/Group reutilizado por todas las secciones
const Tool: React.FC<{ to: string; label: string; color?: string }> = ({ to, label, color }) => (
  <NavLink
    to={to}
    activeClassName="active"
    className="nav__link"
    style={{ textDecoration: "none", ...(color ? { color, fontWeight: "bold" } : {}) }}
  >
    <span className="nav__link-indicator" />
    <span className="nav__link-label">{label}</span>
  </NavLink>
);

const Group: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="nav__group" style={{ marginTop: "20px" }}>
    <h3 className="nav__label">{title}</h3>
    <nav className="nav__wrap">{children}</nav>
  </div>
);

const AfterNav: React.FC = () => {
  // useAuth().user no trae role.permissions poblado en este contexto → pedimos /me,
  // que sí devuelve el rol completo. Mismo criterio que el menú de colecciones:
  // se ve la sección sii el rol puede leer el recurso.
  const [role, setRole] = useState<any>(null);
  useEffect(() => {
    fetch("/api/admins/me", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setRole(d?.user?.role ?? null))
      .catch(() => {});
  }, []);

  const isSuper = role?.isSuperAdmin === true;
  const can = (resource: string): boolean => isSuper || role?.permissions?.[resource]?.read === true;

  return (
    <div className="after-nav">
      {can("sales") && (
        <Group title="Ventas">
          <Tool to="/admin/globals/pos" label="Punto de Venta (POS)" />
        </Group>
      )}

      {can("inventory") && (
        <Group title="Inventario">
          <Tool to="/admin/kardex-report" label="Reporte Kardex" />
          <Tool to="/admin/expiry-report" label="📅 Vencimiento de Lotes" color="#d9480f" />
          <Tool to="/admin/lot-regularizer" label="🧬 Regularizar Lotes" color="#7048e8" />
          <Tool to="/admin/warehouse-picking" label="📦 Despacho (Picking)" color="#40c057" />
        </Group>
      )}

      {can("purchasing") && (
        <Group title="Compras">
          <Tool to="/admin/purchase-suggestion" label="💡 Sugerido inteligente" color="#059669" />
          <Tool to="/admin/collections/purchase-orders" label="Orden de compra" />
          <Tool to="/admin/collections/receptions" label="Recepcion de compra" />
          <Tool to="/admin/reception-tool" label="📥 Herramienta de Recepción" color="#228be6" />
          <Tool to="/admin/purchase-tool" label="🛒 Carga de Compra PRO" color="#e67700" />
          <Tool to="/admin/collections/compras" label="Compra de mercancia" />
        </Group>
      )}

      {can("finance") && (
        <Group title="Cuentas por pagar">
          <Tool to="/admin/supplier-payments" label="💳 Pagar a Proveedor" color="#e67700" />
          <Tool to="/admin/cxp-aging" label="📅 Vencimientos CxP" color="#e67700" />
        </Group>
      )}

      {can("config") && (
        <Group title="Configuración">
          <Tool to="/admin/reporting" label="📊 Módulo de Reportes" color="#228be6" />
        </Group>
      )}

      {can("system") && (
        <Group title="Sistema">
          <Tool to="/admin/create-user" label="👤 Gestión de usuarios" color="#1971c2" />
          {isSuper && <Tool to="/admin/server-logs" label="📈 Monitor del servidor" color="#7048e8" />}
        </Group>
      )}
    </div>
  );
};

export default AfterNav;
