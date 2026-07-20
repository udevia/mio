import React from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "payload/components/utilities";

// ponytail: un solo componente de link reutilizado por todas las secciones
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
  const { user }: any = useAuth();

  const menu = user?.role?.menuVisibility;
  const showPurchasing = menu?.showPurchasing !== false;
  const showInventory = menu?.showInventory !== false;
  const showUtils = menu?.showUtils !== false;
  const showAdmin = menu?.showAdmin !== false;
  const isSuperAdmin = user?.role?.isSuperAdmin === true;

  return (
    <div className="after-nav">
      <Group title="Ventas">
        <Tool to="/admin/globals/pos" label="Punto de Venta (POS)" />
      </Group>

      {showInventory && (
        <Group title="Inventario">
          <Tool to="/admin/kardex-report" label="Reporte Kardex" />
          <Tool to="/admin/expiry-report" label="📅 Vencimiento de Lotes" color="#d9480f" />
          <Tool to="/admin/lot-regularizer" label="🧬 Regularizar Lotes" color="#7048e8" />
          <Tool to="/admin/warehouse-picking" label="📦 Despacho (Picking)" color="#40c057" />
        </Group>
      )}

      {showPurchasing && (
        <Group title="Compras">
          <Tool to="/admin/purchase-suggestion" label="💡 Sugerido inteligente" color="#059669" />
          <Tool to="/admin/collections/purchase-orders" label="Orden de compra" />
          <Tool to="/admin/collections/receptions" label="Recepcion de compra" />
          <Tool to="/admin/reception-tool" label="📥 Herramienta de Recepción" color="#228be6" />
          <Tool to="/admin/purchase-tool" label="🛒 Carga de Compra PRO" color="#e67700" />
          <Tool to="/admin/collections/compras" label="Compra de mercancia" />
        </Group>
      )}

      {showPurchasing && (
        <Group title="Cuentas por pagar">
          <Tool to="/admin/supplier-payments" label="💳 Pagar a Proveedor" color="#e67700" />
          <Tool to="/admin/cxp-aging" label="📅 Vencimientos CxP" color="#e67700" />
        </Group>
      )}

      {showUtils && (
        <Group title="Configuración">
          <Tool to="/admin/reporting" label="📊 Módulo de Reportes" color="#228be6" />
        </Group>
      )}

      {(showAdmin || isSuperAdmin) && (
        <Group title="Sistema">
          {showAdmin && <Tool to="/admin/create-user" label="👤 Gestión de usuarios" color="#1971c2" />}
          {isSuperAdmin && <Tool to="/admin/server-logs" label="📈 Monitor del servidor" color="#7048e8" />}
        </Group>
      )}
    </div>
  );
};

export default AfterNav;
