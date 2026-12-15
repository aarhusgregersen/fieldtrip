import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { IgnitorFactory } from "@adonisjs/core/factories";
import { HttpContextFactory, RequestFactory, ResponseFactory } from "@adonisjs/core/factories/http";
import { ExceptionHandler, type HttpContext } from "@adonisjs/core/http";
import type { ApplicationService } from "@adonisjs/core/types";
import { SessionMiddlewareFactory } from "@adonisjs/session/factories";
import type { SessionData, SessionStoreContract } from "@adonisjs/session/types";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defineConfig } from "../src/define_config.js";
import { FlowValidationException } from "../src/errors.js";
import { stores } from "../src/stores.js";
import { onboarding } from "./flows.js";

const appRoot = new URL("./tmp/app/", import.meta.url);
let app: ApplicationService;

beforeAll(async () => {
  app = new IgnitorFactory()
    .withCoreConfig()
    .withCoreProviders()
    .merge({
      rcFileContents: { providers: [() => import("../src/provider.js")] },
      config: { fieldtrip: defineConfig({ store: stores.memory() }) },
    })
    .create(appRoot)
    .createApp("web");
  await app.init();
  await app.boot();
});

afterAll(() => app.terminate());

function context({ accept = "text/html", cookie }: { accept?: string; cookie?: string } = {}): HttpContext {
  const req = new IncomingMessage(new Socket());
  req.headers = { accept, referer: "/onboarding", ...(cookie ? { cookie } : {}) };
  const res = new ServerResponse(req);
  return new HttpContextFactory()
    .merge({
      request: new RequestFactory().merge({ req, res }).create(),
      response: new ResponseFactory().merge({ req, res }).create(),
    })
    .create();
}

// A minimal in-memory session store, so the test drives @adonisjs/session's real Session.
function sessionStore() {
  const data = new Map<string, SessionData>();
  return {
    data,
    factory: (): SessionStoreContract => ({
      read: (id) => data.get(id) ?? null,
      write: (id, values) => {
        data.set(id, structuredClone(values));
      },
      destroy: (id) => {
        data.delete(id);
      },
      touch: () => {},
    }),
  };
}

async function withSession(ctx: HttpContext, store: ReturnType<typeof sessionStore>, run: () => Promise<unknown>) {
  const middleware = await new SessionMiddlewareFactory()
    .merge({ config: { store: "memory", stores: { memory: store.factory } } })
    .create();
  await middleware.handle(ctx, async () => {
    try {
      await run();
    } catch (error) {
      await new ExceptionHandler().handle(error, ctx);
    }
  });
}

describe("provider", () => {
  it("adds ctx.flow, using the store from config/fieldtrip.ts", async () => {
    const ctx = context();
    const flow = await ctx.flow(onboarding);
    await flow.submit({ name: "Acme", employees: "5" });

    const again = await context().flow(onboarding);
    expect(again.current).toBe("useCase");
  });

  it("can be destructured from the context, as controllers do", async () => {
    const { flow } = context();
    expect((await flow(onboarding)).current).toBe("useCase");
  });

  it("shares one handle per key within a request", async () => {
    const ctx = context();
    expect(await ctx.flow(onboarding)).toBe(await ctx.flow(onboarding));
    expect(await ctx.flow(onboarding, { key: "other" })).not.toBe(await ctx.flow(onboarding));
  });

  it("needs a key for flows without an id", async () => {
    const { id: _, ...anonymous } = onboarding;
    await expect(context().flow({ ...anonymous, id: undefined })).rejects.toThrow(/needs a key/);
  });
});

describe("session store", () => {
  it("keeps the state in the visitor's session", async () => {
    const store = sessionStore();
    const ctx = context();
    await withSession(ctx, store, async () => {
      const flow = await ctx.flow(onboarding, { store: stores.session(), key: "app.42" });
      await flow.submit({ name: "Acme", employees: "5" });
    });

    const [values] = [...store.data.values()];
    expect(values).toMatchObject({ fieldtrip: { "app.42": { current: "useCase" } } });

    const cookie = String(ctx.response.getHeader("set-cookie"));
    const next = context({ cookie: cookie.split(";")[0]! });
    await withSession(next, store, async () => {
      const flow = await next.flow(onboarding, { store: stores.session(), key: "app.42" });
      expect(flow.current).toBe("useCase");
    });
  });

  it("explains what to install when there is no session", async () => {
    await expect(context().flow(onboarding, { store: stores.session() })).rejects.toThrow(/@adonisjs\/session/);
  });
});

describe("validation errors", () => {
  it("redirect back with flashed errors for forms, like VineJS's", async () => {
    const store = sessionStore();
    const ctx = context();
    await withSession(ctx, store, async () => {
      const flow = await ctx.flow(onboarding, { store: stores.session() });
      await flow.submit({ name: "Acme", employees: "0" });
    });

    expect(ctx.response.getStatus()).toBe(302);
    expect(ctx.response.getHeader("location")).toBe("/onboarding");
    expect(ctx.session.responseFlashMessages.get("inputErrorsBag")).toEqual({
      employees: ["The employees field must be at least 1"],
    });
    expect(ctx.session.responseFlashMessages.get("errorsBag")).toEqual({
      E_VALIDATION_ERROR: "The form could not be saved. Please check the errors below.",
    });
  });

  it("respond with 422 and { errors } to JSON requests", async () => {
    const ctx = context({ accept: "application/json" });
    await new ExceptionHandler().handle(new FlowValidationException("company", { employees: ["Too few"] }), ctx);
    expect(ctx.response.getStatus()).toBe(422);
    expect(ctx.response.getBody()).toEqual({
      errors: [{ field: "employees", message: "Too few", rule: "fieldtrip", meta: { step: "company" } }],
    });
  });
});
