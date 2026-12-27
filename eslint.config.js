import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'node_modules/', '.claude/', 'src/**/*.d.ts'] },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  js.configs.recommended,
  {
    rules: {
      eqeqeq: 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      'no-unused-vars': ['error', { ignoreRestSiblings: true }],
      'id-length': ['error', { min: 2, properties: 'never', exceptions: ['i', 'j'] }],
    },
  },
  { files: ['src/**/*.js'], languageOptions: { globals: globals.browser } },
  { files: ['src/pcm-capture-worklet.js'], languageOptions: { globals: globals.audioWorklet } },
  { files: ['bin/**/*.js', 'eslint.config.js'], languageOptions: { globals: globals.node } },
  { files: ['scripts/**/*.js', 'test/**/*.js'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
