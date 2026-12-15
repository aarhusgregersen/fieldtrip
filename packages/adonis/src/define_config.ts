import { stores } from "./stores.js";
import type { FieldtripConfig } from "./types.js";

export function defineConfig(config: Partial<FieldtripConfig> = {}): FieldtripConfig {
  return { store: config.store ?? stores.session() };
}
