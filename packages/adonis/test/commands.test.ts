import { mkdir, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { AceFactory } from "@adonisjs/core/factories";
import type { Kernel } from "@adonisjs/core/ace";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import CheckFlows from "../src/commands/check_flows.js";
import MakeFlow from "../src/commands/make_flow.js";
import { getCommand, getMetaData } from "../src/commands/main.js";

const appRoot = new URL("./tmp/commands/", import.meta.url);
let ace: Kernel;

beforeEach(async () => {
  await rm(appRoot, { recursive: true, force: true });
  await mkdir(appRoot, { recursive: true });
  ace = await new AceFactory().make(appRoot);
  await ace.app.init();
  ace.ui.switchMode("raw");
});

afterEach(() => rm(appRoot, { recursive: true, force: true }));

describe("commands loader", () => {
  it("lists both commands", async () => {
    const commands = await getMetaData();
    expect(commands.map((c) => c.commandName)).toEqual(["make:flow", "flow:check"]);
    expect(await getCommand(commands[0]!)).toBe(MakeFlow);
  });
});

describe("make:flow", () => {
  it("creates a flow in app/flows", async () => {
    const command = await ace.create(MakeFlow, ["company/Onboarding"]);
    await command.exec();
    command.assertLog("green(DONE:)    create app/flows/company/onboarding.ts");

    const contents = await readFile(new URL("app/flows/company/onboarding.ts", appRoot), "utf8");
    expect(contents).toContain("export const onboarding = defineFlow({");
    expect(contents).toContain("id: 'onboarding',");
    expect(contents).toContain("fields: vineFields({ name: vine.string().trim() }),");
  });

  it("names multi-word flows", async () => {
    const command = await ace.create(MakeFlow, ["CompanySignup"]);
    await command.exec();
    const contents = await readFile(new URL("app/flows/company_signup.ts", appRoot), "utf8");
    expect(contents).toContain("export const companySignup = defineFlow({");
    expect(contents).toContain("id: 'company_signup',");
  });
});

describe("flow:check", () => {
  const fixtures = fileURLToPath(new URL("./fixtures/app/flows/", import.meta.url));

  it("passes for sound flows", async () => {
    const command = await ace.create(CheckFlows, [`${fixtures}good.ts`]);
    await command.exec();
    expect(command.exitCode).toBe(0);
    expect(command.logger.getLogs().map((l) => l.message)).toEqual([
      expect.stringMatching(/^\[ green\(success\) \] .*good\.ts onboarding \(2 routes\)$/),
    ]);
  });

  it("reports diagnostics and fails", async () => {
    const command = await ace.create(CheckFlows, [fixtures]);
    await command.exec();
    expect(command.exitCode).toBe(1);
    const logs = command.logger.getLogs().map((l) => l.message);
    expect(logs).toContainEqual(expect.stringMatching(/bad\.ts$/));
    expect(logs).toContain(`  red(unreachable) "orphan" can't be reached from the start`);
    expect(logs).toContain(
      `  red(no-fallback) "a" has only conditional transitions, so no match means the user is stuck`,
    );
  });

  it("warns when there are no flows", async () => {
    const command = await ace.create(CheckFlows, []);
    await command.exec();
    expect(command.exitCode).toBe(0);
    expect(command.logger.getLogs().map((l) => l.message)).toEqual([
      "[ yellow(warn) ] No flows found. Pass files, or put flows in app/flows",
    ]);
  });
});
