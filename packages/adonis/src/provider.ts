import { HttpContext } from "@adonisjs/core/http";
import type { ApplicationService } from "@adonisjs/core/types";
import type { AnyFlow } from "@fieldtripjs/core";
import { defineConfig } from "./define_config.js";
import { openFlow } from "./open_flow.js";
import type { FieldtripConfig, FlowOptions } from "./types.js";

export default class FieldtripProvider {
  constructor(protected app: ApplicationService) {}

  boot() {
    // No config file means the defaults; a file from defineConfig is already complete.
    const config = defineConfig(this.app.config.get<Partial<FieldtripConfig>>("fieldtrip", {}));
    // A getter returning a bound function, so `async show({ flow })` works like `ctx.flow(...)`.
    HttpContext.getter(
      "flow",
      function (this: HttpContext) {
        return <FL extends AnyFlow>(flow: FL, options?: FlowOptions) => openFlow(this, flow, config, options);
      },
      true,
    );
  }
}
