import { buildConfig } from "payload/config";
import path from "path";
import React from "react";
import Products from "./collections/Products";
import Users from "./collections/Users";
import Media from "./collections/Media";
import Categories from "./collections/Categories";
import Orders from "./collections/Orders";
import Tags from "./collections/Tags";
import Pages from "./collections/Pages";
import Addresses from "./collections/Adresses";
import paymentsGateway from "./collections/PaymentGateway";
import statusOrders from "./collections/statusOrders";
import Exchange from "./collections/exchange";
import Invoices from "./collections/invoices";
import { Logo } from "./graphics/Logo";
import { Icon } from "./graphics/Icon";
import Admins from "./collections/Admins";
import Vendedores from "./collections/Vendedores";
import Supervisores from "./collections/Supervisores";
import AgentConversations from "./collections/AgentConversations";
import Settings from "./collections/Settings";
import Coupons from "./collections/Coupons";
import Suppliers from "./collections/Suppliers";
import Purchases from "./collections/Purchases";
import InventoryMovements from "./collections/InventoryMovements";
import InventoryAdjustments from "./collections/InventoryAdjustments";
import TransformationOrders from "./collections/TransformationOrders";
import CxP from "./collections/CxP";
import PurchasesPayments from "./collections/Payments";
import Retentions from "./collections/Retentions";
import SupplierAdvances from "./collections/Advances";
import SupplierCreditNotes from "./collections/CreditNotes";
import FinancialDocuments from "./collections/FinancialDocuments";
import PrintTemplates from "./collections/PrintTemplates";
import InternalTransfers from "./collections/InternalTransfers";
import PurchaseOrders from "./collections/PurchaseOrders";
import Receptions from "./collections/Receptions";
import InventoryLots from "./collections/InventoryLots";
import Taxes from "./collections/Taxes";
import Banners from "./collections/Banners";
import Brands from "./collections/Brands";
import ReportTemplates from "./collections/ReportTemplates";
import SellerBackups from "./collections/SellerBackups";
import Roles from "./collections/Roles";
import AuditLogs from "./collections/AuditLogs";
import RequestLogs from "./collections/RequestLogs";
import Counters from "./collections/Counters";
import { withAuditHooks } from "./hooks/audit";
import { withMenuVisibility } from "./access/applyMenu";
import { withLegacyAccess } from "./access/legacy";
import ServerLogsDashboard from "./components/ServerLogsDashboard";
import ForcePasswordChange from "./components/ForcePasswordChange";
import CreateUserView from "./components/CreateUserView";
import ChangeMyPasswordView from "./components/ChangeMyPasswordView";
import CxC from "./collections/CxC";
import CxCPayments from "./collections/CxCPayments";
import { ALLOWED_ORIGINS, CURRENT_BACKEND_URL } from "./config/domains";
import POSGlobal from "./globals/POS";
import AfterNav from "./components/AfterNav";
import KardexReportView from "./components/KardexReportView";
import InventoryTransformer from './components/InventoryTransformer';
import ReportingCentral from './components/ReportingCentral';
import PurchaseSuggestionView from './components/PurchaseSuggestionView';
import ReceptionTool from './components/ReceptionTool';
import PurchaseTool from './components/PurchaseTool';
import SupplierPaymentTool from './components/SupplierPaymentTool';
import CxPReportView from './components/CxPReportView';
import PickingView from './components/PickingView';
import LotRegularizer from './components/LotRegularizer';
import ExpiryReportView from './components/ExpiryReportView';
import ReconciliationView from './components/ReconciliationView';
import { DefaultTemplate } from 'payload/components/templates';

const corsOrigins: string[] = (ALLOWED_ORIGINS && Array.isArray(ALLOWED_ORIGINS) && ALLOWED_ORIGINS.length > 0) 
  ? [...ALLOWED_ORIGINS] 
  : ['https://loanmayorista.site', 'https://galpon.loanmayorista.site', 'http://localhost:3000', 'http://localhost:5000'];

// IMPORTANTE: el admin es un bundle de cliente; webpack solo inyecta variables con
// prefijo PAYLOAD_PUBLIC_. PAYLOAD_URL NO llega al navegador → por eso serverURL debe
// venir de PAYLOAD_PUBLIC_SERVER_URL (si no, el cliente cae al fallback y apunta al
// dominio equivocado). Debe estar presente EN EL BUILD (ver build:payload que carga .env).
const serverURL = process.env.PAYLOAD_PUBLIC_SERVER_URL || process.env.PAYLOAD_URL || (process.env.NODE_ENV === 'production' ? 'https://galpon.loanmayorista.site' : CURRENT_BACKEND_URL) || 'https://galpon.loanmayorista.site';

// Envuelve una vista custom con el layout del admin (nav lateral + chrome), igual
// que CreateUserView/ServerLogsDashboard que ya usan <DefaultTemplate> por dentro.
// Así las demás vistas dejan de verse "sueltas" sin menú. Se usa React.createElement
// (no JSX) porque este archivo es .ts. No envolver componentes que YA traen el
// template por dentro (doble chrome).
const withTemplate = (Comp: React.ComponentType<any>): React.FC => () =>
  React.createElement(DefaultTemplate as any, null, React.createElement(Comp));

export default buildConfig({
  serverURL: serverURL,
  admin: {
    user: Admins.slug,
    meta: {
      titleSuffix: "- Administrativo web",
      favicon: "/assets/logo.png",
      ogImage: "/assets/logo.png",
    },
    components: {
      graphics: { Logo, Icon },
      // El nav custom (CustomNav) queda FUERA de este release: iba gateado por rol y
      // RBAC va apagado. Se mantiene el nav por defecto de Payload + AfterNav, igual
      // que en prod. Al activar RBAC, cambiar por `Nav: CustomNav` y quitar afterNavLinks.
      providers: [ForcePasswordChange],
      routes: [
        { path: '/kardex-report', Component: withTemplate(KardexReportView) },
        { path: '/reporting', Component: withTemplate(ReportingCentral) },
        { path: '/purchase-suggestion', Component: withTemplate(PurchaseSuggestionView) },
        { path: '/reception-tool', Component: withTemplate(ReceptionTool) },
        { path: '/purchase-tool', Component: withTemplate(PurchaseTool) },
        { path: '/supplier-payments', Component: withTemplate(SupplierPaymentTool) },
        { path: '/cxp-aging', Component: withTemplate(CxPReportView) },
        { path: '/warehouse-picking', Component: withTemplate(PickingView) },
        { path: '/lot-regularizer', Component: withTemplate(LotRegularizer) },
        { path: '/expiry-report', Component: withTemplate(ExpiryReportView) },
        { path: '/reconciliation', Component: withTemplate(ReconciliationView) },
        { path: '/server-logs', Component: ServerLogsDashboard },
        { path: '/create-user', Component: CreateUserView },
        { path: '/change-password', Component: ChangeMyPasswordView },
      ],
      afterNavLinks: [AfterNav],
    },
  },
  cors: corsOrigins,
  csrf: corsOrigins,
  rateLimit: { trustProxy: true },
  // withLegacyAccess va por FUERA: con RBAC apagado su gateo por flags viejos y su
  // `hidden` por menuConfig deben ganarle a lo que puso withMenuVisibility. Con RBAC
  // activo es un no-op y manda la matriz de roles.
  collections: withLegacyAccess(withMenuVisibility([
    ...withAuditHooks([
      Users, Pages, Products, Media, Categories, Orders, Tags, Addresses, paymentsGateway, statusOrders,
      Exchange, Invoices, Admins, Vendedores, Supervisores, AgentConversations, Settings, Coupons,
      Suppliers, Purchases, InventoryMovements, InventoryAdjustments, TransformationOrders, CxP,
      PurchasesPayments, Retentions, SupplierAdvances, SupplierCreditNotes, FinancialDocuments,
      PrintTemplates, InternalTransfers, PurchaseOrders, Receptions, InventoryLots, Taxes, Brands,
      ReportTemplates, Banners, CxC, CxCPayments, SellerBackups, Roles,
    ]),
    // Colecciones de auditoría (NO se auto-auditan — excluidas en withAuditHooks)
    AuditLogs, RequestLogs,
    // Contadores de secuencia (cambian en cada creación; no tiene sentido auditarlos)
    Counters,
  ])),
  globals: [ POSGlobal ],
  typescript: { outputFile: path.resolve(__dirname, "payload-types.ts") },
  graphQL: { schemaOutputFile: path.resolve(__dirname, "generated-schema.graphql") },
});
