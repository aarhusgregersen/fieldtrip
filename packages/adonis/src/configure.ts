import type Configure from "@adonisjs/core/commands/configure";
import { readFile } from "node:fs/promises";
import { stubsRoot } from "./stubs/main.js";

// Runs on `node ace add @fieldtripjs/adonis` or `node ace configure @fieldtripjs/adonis`.
export async function configure(command: Configure) {
  const codemods = await command.createCodemods();
  await codemods.makeUsingStub(stubsRoot, "config/fieldtrip.stub", {});
  await codemods.addImportAlias("#flows/*", "./app/flows/*.js");
  await codemods.updateRcFile((rcFile) => {
    rcFile.addProvider("@fieldtripjs/adonis/fieldtrip_provider");
    rcFile.addCommand("@fieldtripjs/adonis/commands");
  });

  if (!(await dependsOn(command, "@adonisjs/session"))) {
    command.logger.warning(
      'The default store keeps flows in the session: run "node ace add @adonisjs/session", or pick another store in config/fieldtrip.ts',
    );
  }
}

async function dependsOn(command: Configure, name: string): Promise<boolean> {
  try {
    const manifest = JSON.parse(await readFile(command.app.makePath("package.json"), "utf8"));
    return Boolean(manifest.dependencies?.[name] ?? manifest.devDependencies?.[name]);
  } catch {
    return true;
  }
}
