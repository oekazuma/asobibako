import prettier from 'eslint-config-prettier';
import js from '@eslint/js';
import { includeIgnoreFile } from '@eslint/compat';
import vitest from '@vitest/eslint-plugin';
import compat from 'eslint-plugin-compat';
import svelte from 'eslint-plugin-svelte';
import unicorn from 'eslint-plugin-unicorn';
import globals from 'globals';
import { fileURLToPath } from 'node:url';
import ts from 'typescript-eslint';
const gitignorePath = fileURLToPath(new URL('./.gitignore', import.meta.url));

// recommended は、関数からモジュールの $state へ代入する runes の書き方を違反にするので、1 つずつ選ぶ
const unicornRules = [
  'no-accidental-bitwise-operator',
  'no-async-promise-finally',
  'no-async-iterator-callback',
  'no-boolean-sort-comparator',
  'no-conflicting-constraints',
  'no-constant-zero-expression',
  'no-double-comparison',
  'no-duplicate-if-branches',
  'no-duplicate-logical-operands',
  'no-duplicate-set-values',
  'no-impossible-length-comparison',
  'no-incomplete-accessor-override',
  'no-incorrect-query-selector',
  'no-ineffective-csp-directives',
  'no-invalid-boolean-attribute-value',
  'no-invalid-character-comparison',
  'no-invalid-dom-token',
  'no-invalid-file-input-accept',
  'no-invalid-integrity',
  'no-invalid-intl-options',
  'no-invalid-property-descriptor',
  'no-invalid-response-options',
  'no-invalid-style-set-property',
  'no-invalid-temporal-arithmetic',
  'no-invalid-url-protocol-comparison',
  'no-late-current-target-access',
  'no-leading-empty-lines',
  'no-mismatched-map-key',
  'no-misrefactored-assignment',
  'no-multiple-promise-resolver-calls',
  'no-prevent-default-in-passive-listener',
  'no-redundant-comparison',
  'no-repeated-call-wrappers',
  'no-selector-as-dom-name',
  'no-shorthand-property-overrides',
  'no-subtraction-comparison',
  'no-uncalled-method',
  'no-unnecessary-boolean-comparison',
  'no-unnecessary-string-trim',
  'no-unsafe-json-serialization',
  'no-unsafe-promise-all-settled-values',
  'no-unused-builtin-method-return',
  'no-unused-iterator-helper',
  'no-url-in-search-params',
  'no-useless-boolean-cast',
  'no-useless-coercion',
  'no-useless-compound-assignment',
  'no-useless-continue',
  'no-useless-delete-check',
  'no-useless-logical-operand',
  'no-useless-set-construction',
  'no-using-resource-escape',
  'prefer-combined-guards',
  'prefer-json-import',
  'prefer-literal-ascii',
  'prefer-promise-static-methods',
  'prefer-short-escape-sequences',
  'require-text-decoder-streaming'
];

export default ts.config(
  includeIgnoreFile(gitignorePath),
  js.configs.recommended,
  ...ts.configs.recommended,
  ...svelte.configs.recommended,
  prettier,
  ...svelte.configs.prettier,
  {
    // シェルから受けても使わない props は _ で始めて受ける
    rules: { '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_' }] }
  },
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node
      }
    }
  },
  {
    files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
    languageOptions: {
      parserOptions: {
        // 型情報を使う規則は有効にしていないので、TypeScript のプログラムは組まない（lint が倍近く速い）
        extraFileExtensions: ['.svelte'],
        parser: ts.parser
      }
    },
    rules: {
      'svelte/block-lang': ['error', { script: 'ts', style: ['postcss', null] }],
      'svelte/prefer-style-directive': 'error',
      'svelte/prefer-derived-over-derived-by': 'error',
      'svelte/html-quotes': 'error',
      'svelte/spaced-html-comment': 'error',
      'svelte/valid-compile': ['error', { ignoreWarnings: true }],
      'svelte/require-optimized-style-attribute': 'error',
      // viewBox に {…} を埋め込むと markuplint が文字のまま読んで落ちるので、スクリプトで組み立てて {viewBox} で渡す
      'svelte/prefer-attribute-interpolation': 'error'
    }
  },
  {
    plugins: { unicorn },
    rules: Object.fromEntries(unicornRules.map((name) => [`unicorn/${name}`, 'error']))
  },
  {
    // 端末で動くのは src だけ。対象の iOS は package.json の browserslist に書く
    files: ['src/**'],
    plugins: { compat },
    rules: {
      'compat/compat': 'error',
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@sveltejs/kit',
              importNames: ['json', 'text'],
              message:
                'json() と text() は SvelteKit 3 で非推奨です。json() は Response.json()、text() は new Response() を使ってください。'
            }
          ],
          patterns: [
            { group: ['$lib'], message: '$lib は SvelteKit 3 に無いので、src/ は #asobibako/ で参照してください。' },
            {
              // group は .gitignore の書き方で、先頭の # がコメントになるので regex で書く
              regex: '^#asobibako/.*\\.js$',
              message: '#asobibako/ は .ts で書いてください。'
            }
          ]
        }
      ]
    }
  },
  {
    files: ['**/*.test.ts'],
    plugins: { vitest },
    rules: {
      ...vitest.configs.recommended.rules,
      'vitest/consistent-test-it': ['error', { fn: 'it', withinDescribe: 'it' }],
      // 2 つめの引数で、どの値で落ちたかを書いている
      'vitest/valid-expect': ['error', { maxArgs: 2 }],
      'vitest/expect-expect': ['error', { assertFunctionNames: ['expect*', 'check'] }],
      'vitest/no-duplicate-hooks': 'error',
      'vitest/no-test-return-statement': 'error',
      'vitest/prefer-mock-promise-shorthand': 'error',
      // 条件ごとに期待値を変えるテストがある
      'vitest/no-conditional-expect': 'off'
    }
  }
);
