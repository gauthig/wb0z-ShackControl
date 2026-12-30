/**
 * eslint.config.js - Enforces the house style (see AGENTS.md / CLAUDE.md "Style guide").
 *
 * Philosophy: keep the existing hand-written style (compact guards, aligned
 * literals) and let ESLint catch real bugs + the few mechanical conventions:
 * 2-space indent, single quotes, semicolons, no trailing commas.
 *
 * Run: npm run lint      (or npm run lint:fix to auto-fix)
 */
const js = require('@eslint/js');
const stylistic = require('@stylistic/eslint-plugin');
const globals = require('globals');

const houseRules = {
  // Correctness
  'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
  'no-empty': ['error', { allowEmptyCatch: true }], // `catch {}` is idiomatic here
  'eqeqeq': ['error', 'always', { null: 'ignore' }], // `x != null` covers null+undefined
  'no-var': 'error',
  'prefer-const': ['error', { destructuring: 'all' }],

  // Formatting (house style)
  '@stylistic/indent': ['error', 2, {
    SwitchCase: 1,
    // Manually aligned ternaries/continuations are house style — leave them be.
    ignoredNodes: ['ConditionalExpression']
  }],
  '@stylistic/quotes': ['error', 'single', { avoidEscape: true, allowTemplateLiterals: 'always' }],
  '@stylistic/semi': ['error', 'always'],
  '@stylistic/comma-dangle': ['error', 'never'],
  '@stylistic/no-trailing-spaces': 'error',
  '@stylistic/eol-last': ['error', 'always']
};

module.exports = [
  { ignores: ['node_modules/', 'mcp/node_modules/'] },

  // Server + MCP + Tests: Node.js, CommonJS modules
  {
    files: ['server/**/*.js', 'mcp/**/*.js', 'test/**/*.js', 'eslint.config.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...globals.node }
    },
    plugins: { '@stylistic': stylistic },
    rules: { ...js.configs.recommended.rules, ...houseRules }
  },

  // Client: browser scripts (no bundler). `vars: 'local'` keeps top-level
  // script globals (shared across <script> tags) from tripping no-unused-vars.
  {
    files: ['client/js/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'script',
      globals: { ...globals.browser }
    },
    plugins: { '@stylistic': stylistic },
    rules: {
      ...js.configs.recommended.rules,
      ...houseRules,
      'no-unused-vars': ['error', { vars: 'local', argsIgnorePattern: '^_', caughtErrors: 'none' }]
    }
  },

  // api.js defines these shared globals; every other page script consumes them.
  {
    files: ['client/js/**/*.js'],
    ignores: ['client/js/api.js'],
    languageOptions: {
      globals: {
        API: 'readonly',
        UI: 'readonly',
        applyThemeColors: 'readonly',
        loadActiveTheme: 'readonly'
      }
    }
  }
];
