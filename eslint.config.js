// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import stylelistic from "@stylistic/eslint-plugin";
import perfectionist from "eslint-plugin-perfectionist";
import tsParser from "@typescript-eslint/parser";
import {defineConfig, globalIgnores} from "eslint/config";


export default defineConfig([
  globalIgnores(["src/runesets/contract.generated.ts", "node_modules/*", "*/node_modules/**/*", "**/*.spec.mjs", "tmp/*", "scripts/*",
    "**/*.test.mjs", "**/*.int.mjs", "test/**", "local/**", "dist/**",
    "docs/review-*.mjs", "journal/review-*.mjs", "releases/**", "coverage/**", ".claude/**",
    "**/.consumer-contract-*/**", "**/.review-build-*/**"]),
  {
    files: ["**/*.{js,mjs,cjs,ts,mts,cts}"],
    plugins: {js, "@stylistic": stylelistic, "perfectionist": perfectionist},
    extends: ["js/recommended", ...tseslint.configs.recommended, ...tseslint.configs.stylistic],
    languageOptions: {
      globals: {
        ...globals.browser, ...globals.node,
      },
      parser: tsParser,
      "ecmaVersion": 12,
      "sourceType": "module",
      parserOptions: {
        tsconfigRootDir: import.meta.dirname,
        "createDefaultProgram": true,
        "projectService": {
          allowDefaultProject: ["*.js", "node/*/*.ts", "node/*.ts", "*.d.ts", "examples/*.mjs", "vitest.config.ts"],
          maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 9
        }
      },
    },
    rules: {
      "no-var": "error",
      "prefer-rest-params": "off",
      "prefer-spread": "off",

      "prefer-arrow-callback": ["error", {
        "allowNamedFunctions": true,
      }],

      "one-var": ["error", {
        "var": "consecutive",
        "let": "consecutive",
        "const": "consecutive",
      }],

      "no-loss-of-precision": "error",
      "no-console": "error",
      "accessor-pairs": "error",
      "block-scoped-var": "error",
      "complexity": ["warn", 20],
      "curly": "error",
      "default-case": "error",
      "default-case-last": "error",
      "default-param-last": ["error"],
      "eqeqeq": "error",
      "dot-location": "off",
      "grouped-accessor-pairs": "off",
      "max-classes-per-file": ["error", 6],
      "no-alert": "error",
      "no-caller": "error",
      "no-constructor-return": "error",
      "no-eq-null": "error",
      "no-floating-decimal": "error",
      "no-invalid-this": "error",
      "no-labels": "error",
      "no-lone-blocks": "error",

      "no-multi-spaces": ["error", {
        "ignoreEOLComments": false,
      }],

      "no-new-wrappers": "error",
      "no-return-assign": "error",
      "no-script-url": "error",
      "no-self-compare": "error",
      "no-throw-literal": "error",
      "no-unmodified-loop-condition": "error",
      "no-useless-concat": "error",
      "no-useless-return": "error",

      "no-use-before-define": ["error", {
        "functions": true,
        "classes": true,
        "variables": true,
      }],

      "array-bracket-spacing": ["error", "never"],
      "block-spacing": "error",
      "comma-style": ["error", "last"],
      "computed-property-spacing": ["error", "never"],
      "consistent-this": ["error", "that"],
      "max-depth": ["error", 5],

      "max-lines": ["warn", {
        "max": 500,
        "skipBlankLines": true,
        "skipComments": true,
      }],

      "max-lines-per-function": ["warn", {
        "max": 50,
        "skipBlankLines": true,
        "skipComments": true,
      }],

      "max-len": ["error", {
        "code": 140,
        "comments": 140,
        "ignoreRegExpLiterals": true,
      }],

      "max-nested-callbacks": ["error", 6],
      "no-lonely-if": "error",
      "no-unneeded-ternary": "error",
      "no-nested-ternary": "error",
      "no-plusplus": "error",
      "no-whitespace-before-property": "error",
      "object-curly-spacing": ["error", "never"],
      "@typescript-eslint/array-type": ["warn", {"default": "array-simple"}],
      "object-property-newline": ["error", {
        "allowAllPropertiesOnSameLine": true,
      }],

      "no-duplicate-imports": "error",
      "brace-style": ["error", "1tbs"],
      "id-match": "off",
      "no-underscore-dangle": "off",
      "prefer-const": "off",

      "quotes": ["error", "double"],
      "arrow-parens": ["error", "always"],
      "no-confusing-arrow": "error",

      "arrow-body-style": ["error", "as-needed", {
        "requireReturnForObjectLiteral": true,
      }],

      "arrow-spacing": "error",
      "no-shadow": "off",
      "no-unused-expressions": ["error"],
      "radix": "error",
      "no-extra-semi": "error",
      "camelcase": "off",
      "dot-notation": "off",

      "@typescript-eslint/dot-notation": ["warn", {"allowIndexSignaturePropertyAccess":  true}],

      "@stylistic/semi": "error",
      "@stylistic/indent": ["warn", 2],

      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": "warn",

      "@typescript-eslint/explicit-module-boundary-types": "off",
      "@typescript-eslint/explicit-function-return-type": "off",

      "@typescript-eslint/restrict-plus-operands": "warn",

      "@typescript-eslint/explicit-member-accessibility": ["off", {
        "accessibility": "explicit",
      }],
      "perfectionist/sort-classes": ["warn", {
        type: "unsorted",
        order: "asc",
        groups: [
          "static-property",
          "protected-static-property",
          "private-static-property",
          "property",
          "protected-property",
          "private-property",
          "constructor",
          "method",
          "protected-method",
          "private-method",
          "static-method",
          "protected-static-method",
          "private-static-method",
        ],
      }],

      "@typescript-eslint/no-empty-function": ["warn", {
        "allow": [
          "private-constructors",
          "protected-constructors",
          "decoratedFunctions",
          "methods",
          "constructors",
        ],
      }],

      "@typescript-eslint/no-empty-interface": ["error"],
      "no-implied-eval": ["error"],

      "@typescript-eslint/no-inferrable-types": ["error", {
        "ignoreParameters": true,
        "ignoreProperties": true,
      }],

      "@stylistic/quotes": ["off"],
      "@typescript-eslint/no-misused-new": ["error"],
      "@typescript-eslint/no-non-null-assertion": ["error"],

      "@typescript-eslint/naming-convention": ["error", {
        "selector": "variable",
        "format": ["PascalCase", "camelCase", "UPPER_CASE"],
        "leadingUnderscore": "allow",
      }, {
        "selector": "interface",
        "format": ["PascalCase"],
      }, {
        "selector": "parameter",
        "format": ["camelCase", "snake_case"],
        "leadingUnderscore": "allow",
      }, {
        "selector": "class",
        "format": ["PascalCase"],
      }, {
        "selector": "memberLike",
        "modifiers": ["private"],
        "format": ["camelCase", "snake_case"],
        "leadingUnderscore": "allow",
      }],
      "@typescript-eslint/consistent-type-assertions":["error", {
        "arrayLiteralTypeAssertions": "never",
        "assertionStyle": "angle-bracket",
        "objectLiteralTypeAssertions": "allow-as-parameter"
      }],
      "@typescript-eslint/no-empty-object-type": "error",
      "@typescript-eslint/no-unsafe-function-type": "warn",
      "@typescript-eslint/no-wrapper-object-types": "error",

      "@typescript-eslint/no-restricted-types": ["error", {
        "types": {
          "object": "Don't use undefined open 'object'",
          "Object": "Don't use undefined open 'Object'",
        }
      }],
    }
  }
]);
