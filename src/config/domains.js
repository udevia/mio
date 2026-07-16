/**
 * Configuración centralizada de dominios y URLs (versión JavaScript)
 * Para uso en archivos que no soportan TypeScript (como next.config.js)
 */

// Dominio del frontend (tienda)
const FRONTEND_DOMAIN = 'loanmayorista.site';

// Dominio del backend (API y admin)
const BACKEND_DOMAIN = 'galpon.loanmayorista.site';

// Protocolo (http o https)
const PROTOCOL = 'https'; // Cambiar a 'http' si no tienes SSL

// URL base del frontend
const FRONTEND_URL = `${PROTOCOL}://${FRONTEND_DOMAIN}`;

// URL base del backend (API y admin)
const BACKEND_URL = `${PROTOCOL}://${BACKEND_DOMAIN}`;

// URLs de desarrollo (localhost)
const DEV_FRONTEND_URL = 'http://localhost:3000';
const DEV_BACKEND_URL = 'http://localhost:8000';

// Dominios permitidos para imágenes en Next.js
const NEXT_IMAGE_DOMAINS = [
  FRONTEND_DOMAIN,
  BACKEND_DOMAIN,
  'localhost',
  '15.235.48.232', // Mantener para compatibilidad temporal
];

module.exports = {
  FRONTEND_DOMAIN,
  BACKEND_DOMAIN,
  PROTOCOL,
  FRONTEND_URL,
  BACKEND_URL,
  DEV_FRONTEND_URL,
  DEV_BACKEND_URL,
  NEXT_IMAGE_DOMAINS,
};

