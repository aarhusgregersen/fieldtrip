import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import ecTwoSlash from "expressive-code-twoslash";

export default defineConfig({
  site: "https://aarhusgregersen.github.io",
  base: "/fieldtrip",
  integrations: [
    starlight({
      title: "fieldtrip",
      description: "State machines for human input: typed, testable, analyzable multi-step flows.",
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/aarhusgregersen/fieldtrip" }],
      editLink: { baseUrl: "https://github.com/aarhusgregersen/fieldtrip/edit/main/apps/docs/" },
      expressiveCode: {
        plugins: [
          ecTwoSlash({
            twoslashOptions: {
              compilerOptions: {
                strict: true,
                jsx: 4,
                target: 9,
                module: 99,
                moduleResolution: 100,
                exactOptionalPropertyTypes: true,
                noUncheckedIndexedAccess: true,
                customConditions: ["@fieldtripjs/source"],
              },
            },
          }),
        ],
      },
      sidebar: [
        { label: "Start here", items: ["getting-started", "concepts"] },
        {
          label: "Guides",
          items: [
            "guides/defining-flows",
            "guides/visibility",
            "guides/validation",
            "guides/running",
            "guides/testing",
            "guides/react",
            "guides/server",
            "guides/analysis",
          ],
        },
        { label: "Flows from JSON", items: ["runtime/definitions", "runtime/checking"] },
        { label: "Reference", items: ["reference/core", "reference/react", "reference/module-formats", "reference/status"] },
      ],
    }),
  ],
});
