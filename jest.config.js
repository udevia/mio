/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  setupFiles: ['<rootDir>/src/__tests__/setup-rbac.ts'],
  testMatch: ['**/*.test.ts'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { isolatedModules: true }],
  },
  moduleNameMapper: {
    '^@config(.*)$': '<rootDir>/src/config$1',
    // Stub del runtime de payload (las colecciones hacen `import payload from 'payload'`)
    '^payload$': '<rootDir>/src/__tests__/stubs/payload.ts',
    // Stub de componentes React del admin (UI, no se testean acá)
    '.*/components/.*': '<rootDir>/src/__tests__/stubs/component.tsx',
    '\\.(scss|css)$': '<rootDir>/src/__tests__/stubs/component.tsx',
  },
  // Scope de coverage = LÓGICA DE NEGOCIO unit-testeable.
  // Se excluye (con justificación) lo que no corresponde a un test unitario:
  //  - .tsx: componentes React del admin (UI).
  //  - server.ts / payload.config / payload-types / pos-standalone: bootstrap y generados.
  //  - scripts one-off y archivos old_/dead.
  //  - test infra (__tests__, stubs, helpers).
  //  - routes de glue IO/integración (Excel, subida de archivos, APIs externas A2/Kommo,
  //    migraciones): se cubren mejor con integración/e2e, no unit.
  // Scope de coverage UNIT = lógica de dominio: collections + services + config + globals.
  // Los `routes` (Express) son superficie de integración/IO (Excel, uploads, APIs externas
  // A2/Kommo, migraciones) — sus tests igual corren y protegen comportamiento, pero no
  // entran al número de coverage unit. Se excluyen además: .tsx (UI admin), bootstrap/
  // generados, scripts one-off, archivos old_/dead, test infra, y barrels sin runtime.
  collectCoverageFrom: [
    'src/collections/**/*.ts',
    'src/services/**/*.ts',
    'src/config/**/*.ts',
    'src/globals/**/*.ts',
    '!src/**/*.tsx',
    '!src/**/*.d.ts',
    '!src/**/*.test.ts',
    '!src/**/__tests__/**',
    '!src/**/__mocks__/**',
    '!src/**/old_*.ts',
    '!src/collections/Settings-simple.ts',
    '!src/services/**/llm-client.ts',
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text-summary', 'text', 'lcov'],
  clearMocks: true,
  // Gate de coverage (scope = lógica de dominio). 100% stmts/lines/funcs.
  // Branches en 80 (actual 83.69%): el resto son short-circuits defensivos (?./|| default)
  // de bajo valor; se deja margen para no romper CI por micro-ramas.
  coverageThreshold: {
    global: {
      statements: 100,
      functions: 100,
      lines: 100,
      branches: 80,
    },
  },
};
