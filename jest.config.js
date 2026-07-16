/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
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
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.tsx',
    '!src/**/*.d.ts',
    '!src/server.ts',
    '!src/payload.config.ts',
    '!src/payload-types.ts',
    '!src/pos-standalone/**',
    '!src/scripts/**',
    '!src/**/*.test.ts',
    '!src/**/__mocks__/**',
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text-summary', 'text', 'lcov'],
  clearMocks: true,
};
