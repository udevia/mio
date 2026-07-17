module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  parserOptions: { ecmaVersion: 2021, sourceType: 'module' },
  plugins: ['@typescript-eslint'],
  env: { node: true, es2021: true, jest: true },
  // El backend no tenía lint. Se arranca con un set MÍNIMO de alta señal (errores
  // casi siempre reales y raros) para que el gate pase hoy y se pueda endurecer por
  // fases sin frenar el pipeline. no-undef/no-unused-vars OFF: los cubre TypeScript.
  rules: {
    'no-debugger': 'error',
    'no-dupe-keys': 'error',
    'no-dupe-args': 'error',
    'no-duplicate-case': 'error',
    'no-unsafe-negation': 'error',
    'no-cond-assign': ['error', 'always'],
    'valid-typeof': 'error',
    'no-undef': 'off',
    'no-unused-vars': 'off',
  },
  ignorePatterns: [
    'dist/',
    'build/',
    'node_modules/',
    'coverage/',
    'src/pos-standalone/',
    'src/payload-types.ts',
    '**/*.js',
  ],
};
