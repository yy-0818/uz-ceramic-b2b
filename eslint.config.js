import js from '@eslint/js'
import { withVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import prettier from 'eslint-config-prettier'
import vue from 'eslint-plugin-vue'
import globals from 'globals'

export default withVueTs(
  {
    ignores: ['dist/**', 'coverage/**', 'public/**', '**/playwright-report/**', '**/test-results/**'],
  },
  js.configs.recommended,
  vue.configs['flat/recommended'],
  vueTsConfigs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/prefer-as-const': 'warn',
      '@typescript-eslint/no-unused-expressions': 'warn',
      'no-unused-vars': 'off',
      'vue/multi-word-component-names': 'off',
      'vue/attributes-order': 'off',
      'vue/first-attribute-linebreak': 'off',
      'vue/v-on-event-hyphenation': 'off',
      'vue/no-v-html': 'warn',
      'vue/no-mutating-props': 'warn',
      'vue/require-default-prop': 'off',
      'vue/no-side-effects-in-computed-properties': 'warn',
      'no-debugger': 'warn',
      'no-alert': 'warn',
      'prefer-const': 'warn',
      eqeqeq: ['error', 'smart'],
      'preserve-caught-error': 'warn',
      'no-empty': 'warn',
      'no-unassigned-vars': 'warn',
    },
  },
  {
    files: ['src/**/*.{js,mjs,ts,tsx,vue}'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['*.config.{js,ts}', 'scripts/**/*.mjs', 'docs/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['tests/**/*.ts', 'tests-e2e/**/*.ts'],
    rules: { 'no-empty': 'off' },
  },
  {
    // 核价脚本由 verify-ledger-pricing.mjs 在独立上下文中注入全局函数并调用。
    files: ['tests/fixtures/ledger-pricing-reference.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ptPrice: 'readonly', ptKindName: 'readonly', pfmt: 'readonly', CHECK_GRADE3: 'readonly' },
    },
    rules: { '@typescript-eslint/no-unused-vars': ['warn', { vars: 'local' }] },
  },
  {
    files: ['supabase/functions/**/*.{ts,mjs}'],
    languageOptions: { globals: globals.denoBuiltin },
    rules: {
      '@typescript-eslint/ban-ts-comment': 'off',
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  prettier,
)
