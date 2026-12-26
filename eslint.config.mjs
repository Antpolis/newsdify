import path from "node:path";
import tsPlugin from "@typescript-eslint/eslint-plugin";
import tsParser from "@typescript-eslint/parser";
import checkFile from "eslint-plugin-check-file";
import vueParser from "vue-eslint-parser";

const ALLOWED_PACKAGES = new Set(["core", "cli", "sdk"]);

const newsdifyPlugin = {
  rules: {
    "packages-allowed-dirs": {
      meta: {
        type: "problem",
        docs: {
          description: "Allow only core, cli, and sdk directories under packages/"
        },
        schema: []
      },
      create(context) {
        return {
          Program(node) {
            const rel = path.relative(context.cwd, context.filename);
            const parts = rel.split(path.sep);
            if (parts[0] === "packages" && parts.length >= 2 && !ALLOWED_PACKAGES.has(parts[1])) {
              context.report({
                node,
                message: `Package directory "packages/${parts[1]}" is not allowed. Only core, cli, and sdk are permitted in packages/.`
              });
            }
          }
        };
      }
    }
  }
};

export default [
  {
    ignores: ["**/node_modules/**", "**/dist/**", "**/.git/**"]
  },
  {
    files: ["packages/**/*.{js,mjs}"],
    plugins: {
      newsdify: newsdifyPlugin
    },
    rules: {
      "newsdify/packages-allowed-dirs": "error"
    }
  },
  {
    files: ["packages/**/*.ts"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module"
      }
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
      "check-file": checkFile,
      newsdify: newsdifyPlugin
    },
    rules: {
      "newsdify/packages-allowed-dirs": "error"
    }
  },
  {
    files: ["packages/core/src/service/*.ts"],
    ignores: ["packages/core/src/service/index.ts"],
    rules: {
      "check-file/filename-naming-convention": [
        "error",
        { "packages/core/src/service/*.ts": "+([a-z0-9-]).service" }
      ],
      "@typescript-eslint/naming-convention": [
        "error",
        {
          selector: "class",
          modifiers: ["exported"],
          format: ["PascalCase"],
          suffix: ["Service"]
        }
      ],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["drizzle-orm", "drizzle-orm/*", "../db/schema/*", "./db/schema/*"],
              message: "Services must not access the database directly. Move database logic into a repository under packages/core/src/repo/."
            }
          ]
        }
      ]
    }
  },
  {
    files: ["packages/core/src/repo/*.ts"],
    ignores: ["packages/core/src/repo/index.ts"],
    rules: {
      "check-file/filename-naming-convention": [
        "error",
        { "packages/core/src/repo/*.ts": "+([a-z0-9-]).repo" }
      ],
      "@typescript-eslint/naming-convention": [
        "error",
        {
          selector: "class",
          modifiers: ["exported"],
          format: ["PascalCase"],
          suffix: ["Repository"]
        }
      ]
    }
  },
  {
    files: ["packages/core/src/ulti/*.ts"],
    ignores: ["packages/core/src/ulti/index.ts"],
    rules: {
      "check-file/filename-naming-convention": [
        "error",
        { "packages/core/src/ulti/*.ts": "+([a-z0-9-]).ulti" }
      ]
    }
  },
  {
    files: ["packages/core/src/dto/*.ts"],
    ignores: ["packages/core/src/dto/index.ts"],
    rules: {
      "check-file/filename-naming-convention": [
        "error",
        { "packages/core/src/dto/*.ts": "+([a-z0-9-]).dto" }
      ],
      "@typescript-eslint/naming-convention": [
        "error",
        {
          selector: "interface",
          modifiers: ["exported"],
          format: ["PascalCase"],
          suffix: ["Dto"]
        }
      ]
    }
  },
  {
    files: ["packages/core/src/db/schema/*.ts"],
    ignores: ["packages/core/src/db/schema/index.ts"],
    rules: {
      "check-file/filename-naming-convention": [
        "error",
        { "packages/core/src/db/schema/*.ts": "+([a-z0-9-]).schema" }
      ],
      "@typescript-eslint/naming-convention": [
        "error",
        {
          selector: "variable",
          modifiers: ["exported", "const"],
          format: ["PascalCase"],
          suffix: ["Schema"]
        },
        {
          selector: ["class", "interface", "typeAlias", "function"],
          modifiers: ["exported"],
          format: ["PascalCase"]
        }
      ]
    }
  },
  {
    files: ["packages/**/*.vue"],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tsParser,
        ecmaVersion: "latest",
        sourceType: "module"
      }
    },
    plugins: {
      "check-file": checkFile,
      newsdify: newsdifyPlugin
    },
    rules: {
      "newsdify/packages-allowed-dirs": "error"
    }
  },
  {
    files: ["packages/core/**/*.{js,mjs,ts,vue}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@newsdify/sdk", "@newsdify/sdk/*", "@newsdify/cli", "@newsdify/cli/*"],
              message: "core cannot depend on sdk or cli. Only sdk and cli may depend on core."
            }
          ]
        }
      ]
    }
  },
  {
    files: ["packages/sdk/src/ui/**/*.vue"],
    rules: {
      "check-file/filename-naming-convention": [
        "error",
        { "packages/sdk/src/ui/**/*.vue": "N+([A-Z])*([a-zA-Z0-9])" }
      ]
    }
  }
];
