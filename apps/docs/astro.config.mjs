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
                exactOptionalPropertyTypes: true,
                noUncheckedIndexedAccess: true,
                customConditions: ["@fieldtripjs/source"],
              },
            },
          }),
        ],
      },
      sidebar: [
        { label: "Start here", items: ["getting-started"] },
      ],
    }),
  ],
});
