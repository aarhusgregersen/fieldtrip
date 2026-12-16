import { args, BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";
import { stubsRoot } from "../stubs/main.js";

export default class MakeFlow extends BaseCommand {
  static override commandName = "make:flow";
  static override description = "Create a new fieldtrip flow in app/flows";
  static override options: CommandOptions = { allowUnknownFlags: true };

  declare name: string;
  declare force?: boolean;

  override async run() {
    const codemods = await this.createCodemods();
    codemods.overwriteExisting = this.force === true;
    await codemods.makeUsingStub(stubsRoot, "make/flow/main.stub", {
      flags: this.parsed.flags,
      entity: this.app.generators.createEntity(this.name),
    });
  }
}

// Decorators applied by hand, so the package compiles without experimentalDecorators.
args.string({ description: "Name of the flow" })(MakeFlow.prototype, "name");
flags.boolean({ description: "Forcefully overwrite existing files", alias: "f" })(MakeFlow.prototype, "force");
