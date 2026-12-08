import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Dates are shown in Brasília time, through src/lib/dates.ts. The local-time
// getters and the locale formatters below use the runtime's timezone instead:
// UTC on the server, whatever the browser has on the client. A response
// window ending 23:59 BRT then shows as the next day (bugs found 30/06 and
// 08/12/2026).
const BRT_DATES_MESSAGE =
  "Uses the runtime timezone (UTC on the server). Format dates with src/lib/dates.ts (formatDateBRT, toDateInputBRT); for numbers use Intl.NumberFormat.";
const LOCAL_TIME_PROPERTIES = [
  "getDate",
  "getDay",
  "getMonth",
  "getFullYear",
  "getHours",
  "toLocaleDateString",
  "toLocaleTimeString",
  "toLocaleString",
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/dates.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        ...LOCAL_TIME_PROPERTIES.map((property) => ({
          property,
          message: BRT_DATES_MESSAGE,
        })),
        { object: "Intl", property: "DateTimeFormat", message: BRT_DATES_MESSAGE },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
