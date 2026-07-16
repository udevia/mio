/**
 * Configuración centralizada de dominios y URLs
 * 
 * Este archivo contiene todas las URLs y dominios del proyecto.
 * Para cambiar los dominios, modifica únicamente este archivo.
 */

// ============================================
// CONFIGURACIÓN DE DOMINIOS
// ============================================

// Dominio del frontend (tienda)
export const FRONTEND_DOMAIN = 'loanmayorista.site';

// Dominio del backend (API y admin)
export const BACKEND_DOMAIN = 'galpon.loanmayorista.site';

// Protocolo (http o https)
export const PROTOCOL = 'https'; // Cambiar a 'http' si no tienes SSL

// ============================================
// URLs COMPLETAS
// ============================================

// URL base del frontend
export const FRONTEND_URL = `${PROTOCOL}://${FRONTEND_DOMAIN}`;

// URL base del backend (API y admin)
export const BACKEND_URL = `${PROTOCOL}://${BACKEND_DOMAIN}`;

// URL de la API
export const API_URL = `${BACKEND_URL}/api`;

// URL del admin panel
export const ADMIN_URL = `${BACKEND_URL}/admin`;

// URL de media (imágenes, archivos)
export const MEDIA_URL = `${BACKEND_URL}/media`;

// ============================================
// CONFIGURACIÓN PARA DESARROLLO
// ============================================

// URLs de desarrollo (localhost)
export const DEV_FRONTEND_URL = 'http://localhost:3000';
export const DEV_BACKEND_URL = 'http://localhost:8000';
export const DEV_API_URL = `${DEV_BACKEND_URL}/api`;

// Determinar si estamos en desarrollo
const isDevelopment = process.env.NODE_ENV === 'development';

// URLs según el entorno
// Priorizar PAYLOAD_URL si está definido, luego usar la lógica de desarrollo/producción
export const CURRENT_BACKEND_URL = process.env.PAYLOAD_URL || (isDevelopment ? DEV_BACKEND_URL : BACKEND_URL);
export const CURRENT_FRONTEND_URL = isDevelopment ? DEV_FRONTEND_URL : FRONTEND_URL;
export const CURRENT_API_URL = isDevelopment ? DEV_API_URL : API_URL;
export const CURRENT_MEDIA_URL = isDevelopment ? `${DEV_BACKEND_URL}/media` : MEDIA_URL;

// ============================================
// CONFIGURACIÓN PARA CORS Y CSRF
// ============================================

// Dominios permitidos para CORS y CSRF
export const ALLOWED_ORIGINS: string[] = [
  FRONTEND_URL,
  BACKEND_URL,
  DEV_FRONTEND_URL,
  DEV_BACKEND_URL,
  'https://rutas.loanmayorista.site',
  'http://localhost:3000',
  'http://localhost:5000',
  'http://localhost:8000',
  'http://localhost:8080',
];

// ============================================
// CONFIGURACIÓN PARA NEXT.JS
// ============================================

// Dominios permitidos para imágenes en Next.js
export const NEXT_IMAGE_DOMAINS = [
  FRONTEND_DOMAIN,
  BACKEND_DOMAIN,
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
export const ENV_CONFIG = {
  // Frontend
  NEXT_PUBLIC_WEBSITE_URL: CURRENT_FRONTEND_URL,
  NEXT_PUBLIC_REST_API_ENDPOINT: CURRENT_API_URL,
  
  // Backend
  PAYLOAD_URL: CURRENT_BACKEND_URL,
};

