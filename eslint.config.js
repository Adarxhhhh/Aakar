import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import hooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

/** Sinks that would let text from a file or a model become markup or code. */
const unsafeSinks = [
  { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: 'Render text as text.' },
  {
    selector: 'AssignmentExpression[left.property.name=/^(inner|outer)HTML$/]',
    message: 'Use DOM text nodes.',
  },
  { selector: "CallExpression[callee.property.name='insertAdjacentHTML']", message: 'Use DOM text nodes.' },
  {
    selector: "CallExpression[callee.object.name='document'][callee.property.name='write']",
    message: 'Not allowed.',
  },
];

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-bench/**',
      'apps/web/public/ort/**',
      'apps/web/public/models/**',
      'packages/aakar/app/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': hooks },
    rules: {
      ...hooks.configs.recommended.rules,
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-restricted-syntax': ['error', ...unsafeSinks],
    },
  },
  {
    files: ['apps/web/build/sw.template.js'],
    languageOptions: {
      globals: { ...globals.serviceworker, __PRECACHE__: 'readonly', __MEANING__: 'readonly' },
    },
  },
  {
    // Architecture rule 1: the engine, renderer, editor and serializer never import from React or the app shell.
    files: [
      'apps/web/src/engine/**',
      'apps/web/src/render/**',
      'apps/web/src/editor/**',
      'apps/web/src/serialize/**',
      'apps/web/src/check/**',
      'apps/web/src/review/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: ['react', 'react/*', 'react-dom', 'react-dom/*', 'zustand', '**/app/**'] },
      ],
    },
  },
  {
    files: ['apps/web/src/engine/**', 'apps/web/src/serialize/**', 'apps/web/src/check/**'],
    rules: { '@typescript-eslint/no-explicit-any': 'error' },
  },
);
