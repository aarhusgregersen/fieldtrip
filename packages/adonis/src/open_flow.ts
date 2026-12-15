import type { HttpContext } from "@adonisjs/core/http";
import type { AnyFlow } from "@fieldtripjs/core";
import { HttpFlow } from "./http_flow.js";
import type { FieldtripConfig, FlowOptions } from "./types.js";

const opened = new WeakMap<HttpContext, Map<string, Promise<HttpFlow<AnyFlow>>>>();

// Repeated calls within one request (say, a middleware and a controller) share one handle.
export function openFlow<FL extends AnyFlow>(
  ctx: HttpContext,
  flow: FL,
  config: FieldtripConfig,
  options: FlowOptions = {},
): Promise<HttpFlow<FL>> {
  try {
    return open(ctx, flow, config, options);
  } catch (error) {
    return Promise.reject(error);
  }
}

function open<FL extends AnyFlow>(
  ctx: HttpContext,
  flow: FL,
  config: FieldtripConfig,
  options: FlowOptions,
): Promise<HttpFlow<FL>> {
  const key = options.key ?? flow.id;
  if (key === undefined) {
    throw new Error('ctx.flow() needs a key to store the flow under: give the flow an `id`, or pass `{ key }`');
  }
  let handles = opened.get(ctx);
  if (!handles) opened.set(ctx, (handles = new Map()));
  const cached = handles.get(key);
  if (cached && !options.store) {
    return cached.then((handle) => {
      if (handle.flow !== flow) throw new Error(`ctx.flow(): key "${key}" is already used by another flow in this request`);
      return handle as unknown as HttpFlow<FL>;
    });
  }
  const handle = HttpFlow.load(flow, key, (options.store ?? config.store)(ctx));
  if (!options.store) handles.set(key, handle as unknown as Promise<HttpFlow<AnyFlow>>);
  return handle;
}
