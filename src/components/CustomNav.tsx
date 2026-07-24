import React, { useEffect, useMemo, useState } from "react";
import { NavLink } from "react-router-dom";

// ============================================================================
// Nav custom del panel: dominios colapsables con ícono, colecciones + herramientas
// juntas, buscador, gateado por rol (role.permissions[recurso].read). Reemplaza el
// nav nativo de Payload. Ver PLAN-MATRIZ-ACCESO.md.
// ============================================================================

type Item = { label: string; to: string; super?: boolean };
type Domain = { key: string; label: string; icon: string; items: Item[] };

const C = (s: string) => `/admin/collections/${s}`;
const V = (s: string) => `/admin${s}`;

const DOMAINS: Domain[] = [
  { key: "sales", label: "Ventas", icon: "🧾", items: [
    { label: "Órdenes", to: C("ordenes") },
    { label: "Punto de Venta (POS)", to: "/admin/globals/pos" },
    { label: "Facturas", to: C("invoices") },
    { label: "Cupones", to: C("cupones") },
    { label: "Estados de órdenes", to: C("status-orders") },
    { label: "Cuentas por Cobrar", to: C("cxc") },
    { label: "Abonos a CxC", to: C("cxc-payments") },
  ]},
  { key: "catalog", label: "Catálogo", icon: "🏷️", items: [
    { label: "Productos", to: C("productos") },
    { label: "Categorías", to: C("categorias") },
    { label: "Marcas", to: C("brands") },
    { label: "Etiquetas", to: C("etiquetas") },
    { label: "Banners", to: C("banners") },
    { label: "Páginas", to: C("paginas") },
    { label: "Multimedia", to: C("media") },
  ]},
  { key: "inventory", label: "Inventario", icon: "📦", items: [
    { label: "Reporte Kardex", to: V("/kardex-report") },
    { label: "Lotes de Inventario", to: C("inventory-lots") },
    { label: "Movimientos (Kardex)", to: C("inventory-movements") },
    { label: "Ajustes", to: C("inventory-adjustments") },
    { label: "Traslados entre almacenes", to: C("internal-transfers") },
    { label: "Transformaciones", to: C("transformation-orders") },
    { label: "Regularizar lotes", to: V("/lot-regularizer") },
    { label: "Vencimiento de lotes", to: V("/expiry-report") },
    { label: "Reconciliación de inventario", to: V("/reconciliation") },
    { label: "Despacho (Picking)", to: V("/warehouse-picking") },
  ]},
  { key: "purchasing", label: "Compras", icon: "🛒", items: [
    { label: "Sugerido inteligente", to: V("/purchase-suggestion") },
    { label: "Carga de Compra PRO", to: V("/purchase-tool") },
    { label: "Órdenes de compra", to: C("purchase-orders") },
    { label: "Herramienta de recepción", to: V("/reception-tool") },
    { label: "Recepciones", to: C("receptions") },
    { label: "Compras", to: C("compras") },
    { label: "Proveedores", to: C("proveedores") },
  ]},
  { key: "finance", label: "Cuentas por pagar", icon: "💳", items: [
    { label: "Pagar a proveedor", to: V("/supplier-payments") },
    { label: "Vencimientos CxP", to: V("/cxp-aging") },
    { label: "Cuentas por pagar", to: C("cxp") },
    { label: "Pagos a proveedores", to: C("pagos-compras") },
    { label: "Retenciones", to: C("retenciones-compras") },
    { label: "Anticipos", to: C("anticipos-proveedores") },
    { label: "Notas de crédito", to: C("notas-credito-proveedores") },
    { label: "Documentos financieros", to: C("financial-docs") },
    { label: "Impuestos", to: C("taxes") },
  ]},
  { key: "customers", label: "Clientes", icon: "👥", items: [
    { label: "Usuarios", to: C("users") },
    { label: "Direcciones", to: C("addresses") },
  ]},
  { key: "salesforce", label: "Fuerza de ventas", icon: "🧑‍💼", items: [
    { label: "Vendedores", to: C("vendedores") },
    { label: "Supervisores", to: C("supervisores") },
    { label: "Copias de seguridad", to: C("seller-backups") },
  ]},
  { key: "crm", label: "CRM", icon: "💬", items: [
    { label: "Conversaciones del agente", to: C("agent-conversations") },
  ]},
  { key: "config", label: "Configuración", icon: "⚙️", items: [
    { label: "Módulo de reportes", to: V("/reporting") },
    { label: "Configuración general", to: C("settings") },
    { label: "Tasas de cambio", to: C("exchange") },
    { label: "Medios de pago", to: C("paymentsGateway") },
    { label: "Plantillas de impresión", to: C("print-templates") },
    { label: "Plantillas de reportes", to: C("report-templates") },
  ]},
  { key: "system", label: "Sistema", icon: "🛡️", items: [
    { label: "Gestión de usuarios", to: V("/create-user") },
    { label: "Administradores", to: C("admins") },
    { label: "Roles", to: C("roles") },
    { label: "Auditoría — cambios", to: C("audit-logs") },
    { label: "Auditoría — peticiones", to: C("request-logs") },
    { label: "Monitor del servidor", to: V("/server-logs"), super: true },
  ]},
];

const STORE = "cnav:collapsed";

const CustomNav: React.FC = () => {
  const [role, setRole] = useState<any>(null);
  const [ready, setReady] = useState(false);
  const [q, setQ] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem(STORE) || "{}"); } catch { return {}; }
  });

  useEffect(() => {
    fetch("/api/admins/me", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setRole(d?.user?.role ?? null))
      .finally(() => setReady(true));
  }, []);

  const isSuper = role?.isSuperAdmin === true;
  const can = (key: string) => isSuper || role?.permissions?.[key]?.read === true;

  const toggle = (key: string) => {
    setCollapsed((c) => {
      const next = { ...c, [key]: !c[key] };
      try { localStorage.setItem(STORE, JSON.stringify(next)); } catch {}
      return next;
    });
  };

  // Al navegar a una opción, llevar el scroll de la PÁGINA (no el del menú) al top.
  // El admin de Payload scrollea en window y/o en su wrapper de contenido; cubrimos
  // ambos y repetimos en el siguiente frame porque el contenido nuevo monta después.
  const scrollPageTop = () => {
    const doScroll = () => {
      window.scrollTo({ top: 0 });
      document
        .querySelectorAll(".template-default__wrap, .template-default, main")
        .forEach((el) => (el as HTMLElement).scrollTo?.({ top: 0 }));
    };
    doScroll();
    requestAnimationFrame(doScroll);
  };

  const visible = useMemo(() => {
    const query = q.trim().toLowerCase();
    return DOMAINS
      .filter((d) => can(d.key))
      .map((d) => {
        const items = d.items
          .filter((it) => !it.super || isSuper)
          .filter((it) => !query || it.label.toLowerCase().includes(query) || d.label.toLowerCase().includes(query));
        return { ...d, items };
      })
      .filter((d) => d.items.length > 0);
  }, [role, q]);

  if (!ready) return <nav className="cnav" />;

  return (
    <nav className="cnav">
      <style>{CSS}</style>
      <div className="cnav__brand">Loan · ERP</div>

      <div className="cnav__search">
        <span className="cnav__search-ic">⌕</span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar en el menú…"
          aria-label="Buscar en el menú"
        />
      </div>

      <div className="cnav__scroll">
        {visible.length === 0 && <p className="cnav__empty">Sin secciones disponibles para tu rol.</p>}
        {visible.map((d) => {
          const open = q ? true : !collapsed[d.key];
          return (
            <section className="cnav__group" key={d.key}>
              <button type="button" className="cnav__head" aria-expanded={open} onClick={() => toggle(d.key)}>
                <span className="cnav__ic" aria-hidden>{d.icon}</span>
                <span className="cnav__title">{d.label}</span>
                <span className={`cnav__chev ${open ? "open" : ""}`} aria-hidden>›</span>
              </button>
              {open && (
                <ul className="cnav__items">
                  {d.items.map((it) => (
                    <li key={it.to}>
                      <NavLink to={it.to} activeClassName="active" className="cnav__link" onClick={scrollPageTop}>
                        <span className="cnav__dot" aria-hidden />
                        <span>{it.label}</span>
                      </NavLink>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      <div className="cnav__foot">
        <NavLink to="/admin/account" className="cnav__footlink">Mi cuenta</NavLink>
        <a href="/admin/logout" className="cnav__footlink">Salir</a>
      </div>
    </nav>
  );
};

const CSS = `
.cnav { --cn-accent: #0f766e; display:flex; flex-direction:column;
  height:100vh; position:sticky; top:0; align-self:flex-start; min-height:0;
  font-family: var(--font-body, ui-sans-serif, system-ui, sans-serif); color: var(--theme-elevation-800); }
@media (prefers-color-scheme: dark){ .cnav { --cn-accent: #4bc5b9; } }
.cnav__brand { font-size:15px; font-weight:800; letter-spacing:-.01em; padding:20px 20px 12px; color: var(--theme-elevation-1000); }
.cnav__search { position:relative; margin:0 16px 10px; }
.cnav__search-ic { position:absolute; left:11px; top:50%; transform:translateY(-50%); font-size:15px; color: var(--theme-elevation-500); pointer-events:none; }
.cnav__search input { width:100%; box-sizing:border-box; padding:9px 12px 9px 32px; font-size:13px; border-radius:9px;
  border:1px solid var(--theme-elevation-150); background: var(--theme-elevation-50); color: var(--theme-elevation-900); outline:none; }
.cnav__search input:focus { border-color: var(--cn-accent); box-shadow:0 0 0 3px color-mix(in srgb, var(--cn-accent) 18%, transparent); }
.cnav__scroll { flex:1 1 auto; min-height:0; overflow-y:auto; padding:4px 10px 12px; display:flex; flex-direction:column; gap:2px; }
.cnav__empty { color: var(--theme-elevation-500); font-size:12.5px; padding:10px 12px; }
.cnav__group { display:flex; flex-direction:column; }
.cnav__head { display:flex; align-items:center; gap:9px; width:100%; border:0; background:none; cursor:pointer;
  padding:9px 10px; border-radius:9px; color: var(--theme-elevation-700); font-size:11px; font-weight:700;
  letter-spacing:.07em; text-transform:uppercase; }
.cnav__head:hover { background: var(--theme-elevation-50); color: var(--theme-elevation-900); }
.cnav__ic { font-size:15px; line-height:1; filter:saturate(.9); }
.cnav__title { flex:1; text-align:left; }
.cnav__chev { font-size:16px; font-weight:700; transition:transform .18s ease; color: var(--theme-elevation-400); }
.cnav__chev.open { transform:rotate(90deg); }
.cnav__items { list-style:none; margin:1px 0 6px; padding:0 0 0 6px; display:flex; flex-direction:column; gap:1px; }
.cnav__link { display:flex; align-items:center; gap:10px; text-decoration:none; padding:7px 10px; border-radius:8px;
  font-size:13px; color: var(--theme-elevation-700); border-left:2px solid transparent; }
.cnav__link:hover { background: var(--theme-elevation-50); color: var(--theme-elevation-1000); }
.cnav__dot { width:5px; height:5px; border-radius:50%; background: var(--theme-elevation-300); flex:none; }
.cnav__link.active { background: color-mix(in srgb, var(--cn-accent) 12%, transparent); color: var(--theme-elevation-1000);
  border-left-color: var(--cn-accent); font-weight:600; }
.cnav__link.active .cnav__dot { background: var(--cn-accent); }
.cnav__foot { border-top:1px solid var(--theme-elevation-150); padding:12px 18px; display:flex; gap:16px; }
.cnav__footlink { font-size:12.5px; color: var(--theme-elevation-600); text-decoration:none; }
.cnav__footlink:hover { color: var(--cn-accent); }
`;

export default CustomNav;
