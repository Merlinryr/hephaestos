import antfu from '@antfu/eslint-config'

export default antfu(
  {
    ignores: [
      '**/*.gen.ts',
      'docs',
      '.claude',
      'crates',
      'tests/golden/out',
      'bench/**/*.json',
    ],
  },
  {
    files: ['tools/**', 'apps/*/src/main.ts'],
    languageOptions: {
      globals: { __heph: 'readonly' },
    },
    rules: {
      'no-console': 'off',
      'antfu/no-top-level-await': 'off',
      'node/prefer-global/process': 'off',
      'node/prefer-global/buffer': 'off',
    },
  },
)
