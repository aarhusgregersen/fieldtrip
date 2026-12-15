import type { HttpContext } from "@adonisjs/core/http";
import type { AnyFlow, FlowState } from "@fieldtripjs/core";
import type { HttpFlow } from "./http_flow.js";

// Where a flow's state lives between requests. `get` returns what `set` stored, or undefined.
export interface FlowStore {
  get(key: string): unknown | Promise<unknown>;
  set(key: string, state: FlowState<any>): void | Promise<void>;
  delete(key: string): void | Promise<void>;
}

// Called once per request and key, so a store can read the request's session, user, etc.
export type FlowStoreFactory = (ctx: HttpContext) => FlowStore;

export interface FieldtripConfig {
  readonly store: FlowStoreFactory;
}

export interface FlowOptions {
  // Defaults to the flow's `id`. Set it to keep several runs of one flow apart, e.g. `application:${id}`.
  readonly key?: string;
  readonly store?: FlowStoreFactory;
}

declare module "@adonisjs/core/http" {
  interface HttpContext {
    // Loads the flow's state for this request (or starts it) and returns a handle that saves every change.
    // A property rather than a method, so it can be destructured: `async show({ flow }: HttpContext)`.
    flow: <FL extends AnyFlow>(flow: FL, options?: FlowOptions) => Promise<HttpFlow<FL>>;
  }
}
