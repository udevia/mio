import React from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "payload/components/utilities";

const AfterNav: React.FC = () => {
  const { user }: any = useAuth();
  
  const showPurchasing = user?.menuConfig?.showPurchasing !== false;
  const showInventory = user?.menuConfig?.showInventory !== false;
  const showUtils = user?.menuConfig?.showUtils !== false;

  return (
    <div className="after-nav">
      {/* Grupo Compras Personalizado para Respetar el Orden Solicitado */}
      {showPurchasing && (
        <div className="nav__group" style={{ marginTop: "20px" }}>
          <h3 className="nav__label">Compras</h3>
          <nav className="nav__wrap">
            <NavLink
              to="/admin/purchase-suggestion"
              activeClassName="active"
              className="nav__link"
              style={{ textDecoration: "none", color: '#059669', fontWeight: 'bold' }}
            >
              <span className="nav__link-indicator" />
              <span className="nav__link-label">💡 Sugerido inteligente</span>
            </NavLink>
            <NavLink
              to="/admin/collections/purchase-orders"
              activeClassName="active"
              className="nav__link"
              style={{ textDecoration: "none" }}
            >
              <span className="nav__link-indicator" />
              <span className="nav__link-label">Orden de compra</span>
            </NavLink>
            <NavLink
              to="/admin/collections/receptions"
              activeClassName="active"
              className="nav__link"
              style={{ textDecoration: "none" }}
            >
              <span className="nav__link-indicator" />
              <span className="nav__link-label">Recepcion de compra</span>
            </NavLink>
            <NavLink
              to="/admin/reception-tool"
              activeClassName="active"
              className="nav__link"
              style={{ textDecoration: "none", color: '#228be6', fontWeight: 'bold' }}
            >
              <span className="nav__link-indicator" />
              <span className="nav__link-label">📥 Herramienta de Recepción</span>
            </NavLink>
            <NavLink
              to="/admin/purchase-tool"
              activeClassName="active"
              className="nav__link"
              style={{ textDecoration: "none", color: '#e67700', fontWeight: 'bold' }}
            >
              <span className="nav__link-indicator" />
              <span className="nav__link-label">🛒 Carga de Compra PRO</span>
            </NavLink>
            <NavLink
              to="/admin/collections/compras"
              activeClassName="active"
              className="nav__link"
              style={{ textDecoration: "none" }}
            >
              <span className="nav__link-indicator" />
              <span className="nav__link-label">Compra de mercancia</span>
            </NavLink>
          </nav>
        </div>
      )}

      {/* Otras Herramientas */}
      <div className="nav__group" style={{ marginTop: "20px" }}>
        <h3 className="nav__label">Utilidades</h3>
        <nav className="nav__wrap">
          <NavLink
            to="/admin/globals/pos"
            activeClassName="active"
            className="nav__link"
            style={{ textDecoration: "none" }}
          >
            <span className="nav__link-indicator" />
            <span className="nav__link-label">Punto de Venta (POS)</span>
          </NavLink>
          
          {showInventory && (
            <>
              <NavLink
                to="/admin/kardex-report"
                activeClassName="active"
                className="nav__link"
                style={{ textDecoration: "none" }}
              >
                <span className="nav__link-indicator" />
                <span className="nav__link-label">Reporte Kardex</span>
              </NavLink>
              <NavLink
                to="/admin/expiry-report"
                activeClassName="active"
                className="nav__link"
                style={{ textDecoration: "none", color: '#d9480f', fontWeight: 'bold' }}
              >
                <span className="nav__link-indicator" />
                <span className="nav__link-label">📅 Vencimiento de Lotes</span>
              </NavLink>
              <NavLink
                to="/admin/lot-regularizer"
                activeClassName="active"
                className="nav__link"
                style={{ textDecoration: "none" }}
              >
                <span className="nav__link-indicator" />
                <span className="nav__link-label">🧩 Regularizar Lotes</span>
              </NavLink>
              <NavLink
                to="/admin/reconciliation"
                activeClassName="active"
                className="nav__link"
                style={{ textDecoration: "none", color: '#c2255c', fontWeight: 'bold' }}
              >
                <span className="nav__link-indicator" />
                <span className="nav__link-label">🔍 Reconciliación de Inventario</span>
              </NavLink>
            </>
          )}

          {showUtils && (
            <NavLink
              to="/admin/reporting"
              activeClassName="active"
              className="nav__link"
              style={{ textDecoration: "none", color: '#228be6', fontWeight: 'bold' }}
            >
              <span className="nav__link-indicator" />
              <span className="nav__link-label">📊 Módulo de Reportes</span>
            </NavLink>
          )}

          <NavLink
            to="/admin/supplier-payments"
            activeClassName="active"
            className="nav__link"
            style={{ textDecoration: "none", color: '#e67700', fontWeight: 'bold' }}
          >
            <span className="nav__link-indicator" />
            <span className="nav__link-label">💳 Pagar a Proveedor</span>
          </NavLink>

          <NavLink
            to="/admin/cxp-aging"
            activeClassName="active"
            className="nav__link"
            style={{ textDecoration: "none", color: '#e67700', fontWeight: 'bold' }}
          >
            <span className="nav__link-indicator" />
            <span className="nav__link-label">📅 Vencimientos CxP</span>
          </NavLink>

          <NavLink
            to="/admin/warehouse-picking"
            activeClassName="active"
            className="nav__link"
            style={{ textDecoration: "none", color: '#40c057', fontWeight: 'bold' }}
          >
            <span className="nav__link-indicator" />
            <span className="nav__link-label">📦 Despacho (Picking)</span>
          </NavLink>
        </nav>
      </div>

      {/* Sistema — vistas nuevas del 1.3.0 (sin gateo por rol: RBAC va apagado) */}
      <div className="nav__group" style={{ marginTop: "20px" }}>
        <h3 className="nav__label">Sistema</h3>
        <nav className="nav__wrap">
          <NavLink
            to="/admin/create-user"
            activeClassName="active"
            className="nav__link"
            style={{ textDecoration: "none" }}
          >
            <span className="nav__link-indicator" />
            <span className="nav__link-label">👤 Crear usuario</span>
          </NavLink>
          <NavLink
            to="/admin/change-password"
            activeClassName="active"
            className="nav__link"
            style={{ textDecoration: "none" }}
          >
            <span className="nav__link-indicator" />
            <span className="nav__link-label">🔑 Cambiar mi contraseña</span>
          </NavLink>
          <NavLink
            to="/admin/server-logs"
            activeClassName="active"
            className="nav__link"
            style={{ textDecoration: "none" }}
          >
            <span className="nav__link-indicator" />
            <span className="nav__link-label">🖥️ Monitor del servidor</span>
          </NavLink>
        </nav>
      </div>
    </div>
  );
};

export default AfterNav;
