"use strict";
/**
 * Configuración centralizada de dominios y URLs
 *
 * Este archivo contiene todas las URLs y dominios del proyecto.
 * Para cambiar los dominios, modifica únicamente este archivo.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ENV_CONFIG = exports.NEXT_IMAGE_DOMAINS = exports.ALLOWED_ORIGINS = exports.CURRENT_MEDIA_URL = exports.CURRENT_API_URL = exports.CURRENT_FRONTEND_URL = exports.CURRENT_BACKEND_URL = exports.DEV_API_URL = exports.DEV_BACKEND_URL = exports.DEV_FRONTEND_URL = exports.MEDIA_URL = exports.ADMIN_URL = exports.API_URL = exports.BACKEND_URL = exports.FRONTEND_URL = exports.PROTOCOL = exports.BACKEND_DOMAIN = exports.FRONTEND_DOMAIN = void 0;
// ============================================
// CONFIGURACIÓN DE DOMINIOS
// ============================================
// Dominio del frontend (tienda)
exports.FRONTEND_DOMAIN = 'shop.loanmayorista.site';
// Dominio del backend (API y admin)
exports.BACKEND_DOMAIN = 'admin.loanmayorista.site';
// Protocolo (http o https)
exports.PROTOCOL = 'https'; // Cambiar a 'http' si no tienes SSL
// ============================================
// URLs COMPLETAS
// ============================================
// URL base del frontend
exports.FRONTEND_URL = `${exports.PROTOCOL}://${exports.FRONTEND_DOMAIN}`;
// URL base del backend (API y admin)
exports.BACKEND_URL = `${exports.PROTOCOL}://${exports.BACKEND_DOMAIN}`;
// URL de la API
exports.API_URL = `${exports.BACKEND_URL}/api`;
// URL del admin panel
exports.ADMIN_URL = `${exports.BACKEND_URL}/admin`;
// URL de media (imágenes, archivos)
exports.MEDIA_URL = `${exports.BACKEND_URL}/media`;
// ============================================
// CONFIGURACIÓN PARA DESARROLLO
// ============================================
// URLs de desarrollo (localhost)
exports.DEV_FRONTEND_URL = 'http://localhost:3000';
exports.DEV_BACKEND_URL = 'http://localhost:8000';
exports.DEV_API_URL = `${exports.DEV_BACKEND_URL}/api`;
// Determinar si estamos en desarrollo
const isDevelopment = process.env.NODE_ENV === 'development';
// URLs según el entorno
// Priorizar PAYLOAD_URL si está definido, luego usar la lógica de desarrollo/producción
exports.CURRENT_BACKEND_URL = process.env.PAYLOAD_URL || (isDevelopment ? exports.DEV_BACKEND_URL : exports.BACKEND_URL);
exports.CURRENT_FRONTEND_URL = isDevelopment ? exports.DEV_FRONTEND_URL : exports.FRONTEND_URL;
exports.CURRENT_API_URL = isDevelopment ? exports.DEV_API_URL : exports.API_URL;
exports.CURRENT_MEDIA_URL = isDevelopment ? `${exports.DEV_BACKEND_URL}/media` : exports.MEDIA_URL;
// ============================================
// CONFIGURACIÓN PARA CORS Y CSRF
// ============================================
// Dominios permitidos para CORS y CSRF
exports.ALLOWED_ORIGINS = [
    exports.FRONTEND_URL,
    exports.BACKEND_URL,
    'https://loanmayorista.site',
    'https://galpon.loanmayorista.site',
    exports.DEV_FRONTEND_URL,
    exports.DEV_BACKEND_URL,
    'http://localhost:3000',
    'http://localhost:5000',
    'http://localhost:8000',
    'http://localhost:8080',
];
// ============================================
// CONFIGURACIÓN PARA NEXT.JS
// ============================================
// Dominios permitidos para imágenes en Next.js
exports.NEXT_IMAGE_DOMAINS = [
    exports.FRONTEND_DOMAIN,
    exports.BACKEND_DOMAIN,
    'localhost',
    '15.235.48.232', // Mantener para compatibilidad temporal
];
// ============================================
// EXPORTACIÓN DE CONFIGURACIÓN PARA ENV
// ============================================
/**
 * Configuración para variables de entorno
 * Usar en archivos .env o en runtime
 */
exports.ENV_CONFIG = {
    // Frontend
    NEXT_PUBLIC_WEBSITE_URL: exports.CURRENT_FRONTEND_URL,
    NEXT_PUBLIC_REST_API_ENDPOINT: exports.CURRENT_API_URL,
    // Backend
    PAYLOAD_URL: exports.CURRENT_BACKEND_URL,
};
