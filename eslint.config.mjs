import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
    { ignores: ["dist/", "out/", "node_modules/", "test-results/"] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    { languageOptions: { globals: { ...globals.node } } },
    { files: ["src/renderer/**"], languageOptions: { globals: { ...globals.browser } } },
    {
        rules: {
            // The app never runs text as code.
            "no-eval": "error",
            "no-implied-eval": "error",
            "no-new-func": "error",
        },
    }
);
