import { readdir, stat } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { args, BaseCommand } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";
import { type AnyFlow, analyze, type Diagnostic, paths } from "@fieldtripjs/core";

const describe: { [K in Diagnostic["kind"]]: (d: Extract<Diagnostic, { kind: K }>) => string } = {
  unreachable: (d) => `"${d.step}" can't be reached from the start`,
  "no-fallback": (d) => `"${d.step}" has only conditional transitions, so no match means the user is stuck`,
  "dead-transition": (d) => `"${d.step}" → "${d.to}" comes after an unconditional transition and never runs`,
  "cannot-finish": (d) => `"${d.step}" can't reach the end of the flow`,
  "dead-end": (d) => `"${d.step}" has no transitions but doesn't end the flow`,
};

const isFlow = (value: unknown): value is AnyFlow =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as AnyFlow).start === "string" &&
  typeof (value as AnyFlow).steps === "object" &&
  Object.values((value as AnyFlow).steps).every((step) => Array.isArray((step as { transitions?: unknown }).transitions));

export default class CheckFlows extends BaseCommand {
  static override commandName = "flow:check";
  static override description = "Find unreachable steps, dead ends and dead transitions in your flows";
  static override options: CommandOptions = { startApp: false };

  declare files: string[];

  override async run() {
    const files = await this.#files();
    if (files.length === 0) {
      this.logger.warning("No flows found. Pass files, or put flows in app/flows");
      return;
    }

    let problems = 0;
    let checked = 0;
    for (const file of files) {
      const module: Record<string, unknown> = await import(pathToFileURL(file).href);
      for (const [name, flow] of Object.entries(module).filter((entry): entry is [string, AnyFlow] => isFlow(entry[1]))) {
        checked++;
        const label = `${relative(fileURLToPath(this.app.appRoot), file)} ${name === "default" ? "" : name}`.trim();
        const diagnostics = analyze(flow);
        problems += diagnostics.length;
        if (diagnostics.length === 0) {
          this.logger.success(`${label} (${this.#routes(flow)})`);
          continue;
        }
        this.logger.error(label);
        for (const diagnostic of diagnostics) {
          this.logger.log(`  ${this.colors.red(diagnostic.kind)} ${(describe[diagnostic.kind] as (d: Diagnostic) => string)(diagnostic)}`);
        }
      }
    }

    if (checked === 0) this.logger.warning("No flows found in the given files");
    if (problems > 0) this.exitCode = 1;
  }

  #routes(flow: AnyFlow): string {
    const count = paths(flow, { limit: 1000 }).length;
    return count >= 1000 ? "1000+ routes" : `${count} route${count === 1 ? "" : "s"}`;
  }

  async #files(): Promise<string[]> {
    const given = this.files ?? [];
    const roots = given.length > 0 ? given.map((file) => this.app.makePath(file)) : [this.app.makePath("app/flows")];
    return (await Promise.all(roots.map((root) => scripts(root)))).flat();
  }
}

args.spread({ description: "Flow files or directories (default: app/flows)", required: false })(
  CheckFlows.prototype,
  "files",
);

async function scripts(path: string): Promise<string[]> {
  const info = await stat(path).catch(() => undefined);
  if (!info) return [];
  if (info.isFile()) return [path];
  const entries = await readdir(path, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && [".ts", ".js", ".mts", ".mjs"].includes(extname(e.name)) && !/\.(d|test|spec)\.[mc]?[tj]s$/.test(e.name))
    .map((e) => join(e.parentPath, e.name))
    .sort();
}
