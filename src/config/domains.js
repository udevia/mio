/**
 * Configuración centralizada de dominios y URLs (versión JavaScript)
 * Para uso en archivos que no soportan TypeScript (como next.config.js)
 */

// Dominio del frontend (tienda)
const FRONTEND_DOMAIN = 'shop.loanmayorista.site';

// Dominio del backend (API y admin)
const BACKEND_DOMAIN = 'admin.loanmayorista.site';

// Protocolo (http o https)
const PROTOCOL = 'https'; // Cambiar a 'http' si no tienes SSL

// URL base del frontend
const FRONTEND_URL = `${PROTOCOL}://${FRONTEND_DOMAIN}`;

// URL base del backend (API y admin)
const BACKEND_URL = `${PROTOCOL}://${BACKEND_DOMAIN}`;

// URLs de desarrollo (localhost)
const DEV_FRONTEND_URL = 'http://localhost:3000';
const DEV_BACKEND_URL = 'http://localhost:8000';

const isDevelopment = process.env.NODE_ENV === 'development';

// URLs según el entorno
const CURRENT_FRONTEND_URL = process.env.NEXT_PUBLIC_WEBSITE_URL || (isDevelopment ? DEV_FRONTEND_URL : FRONTEND_URL);
const CURRENT_BACKEND_URL = process.env.PAYLOAD_URL || (isDevelopment ? DEV_BACKEND_URL : BACKEND_URL);
const CURRENT_API_URL = process.env.NEXT_PUBLIC_REST_API_ENDPOINT || (isDevelopment ? `${DEV_BACKEND_URL}/api` : `${BACKEND_URL}/api`);
const CURRENT_MEDIA_URL = process.env.NEXT_PUBLIC_MEDIA_URL || (isDevelopment ? `${DEV_BACKEND_URL}/media` : `${BACKEND_URL}/media`);

// Dominios permitidos para imágenes en Next.js
const NEXT_IMAGE_DOMAINS = [
  FRONTEND_DOMAIN,
  BACKEND_DOMAIN,
  'localhost',
  '148.113.233.61', // Mantener para compatibilidad temporal
];

module.exports = {
  FRONTEND_DOMAIN,
  BACKEND_DOMAIN,
  PROTOCOL,
  FRONTEND_URL,
  BACKEND_URL,
  DEV_FRONTEND_URL,
  DEV_BACKEND_URL,
  CURRENT_FRONTEND_URL,
  CURRENT_BACKEND_URL,
  CURRENT_API_URL,
  CURRENT_MEDIA_URL,
  NEXT_IMAGE_DOMAINS,
};
