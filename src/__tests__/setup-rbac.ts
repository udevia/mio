// La suite unit ejercita la matriz de permisos, así que corre con RBAC ACTIVO aunque
// el release salga con el kill switch apagado (ver src/access/index.ts). Así los tests
// siguen protegiendo la lógica de roles para cuando se active en prod.
// El camino con RBAC apagado se cubre aparte en access/__tests__/rbac-killswitch.test.ts.
process.env.RBAC_ENABLED = "true";
