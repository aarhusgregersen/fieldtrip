import type { FlowState } from "@fieldtripjs/core";
import type { FlowStore, FlowStoreFactory } from "./types.js";

// The part of @adonisjs/session's Session used here; typed structurally so the package stays optional.
interface SessionLike {
  get(key: string, defaultValue?: unknown): unknown;
  put(key: string, value: FlowState<any>): void;
  forget(key: string): void;
}

export interface SessionStoreOptions {
  // Session key the states are kept under. Default "fieldtrip".
  readonly prefix?: string;
}

function session({ prefix = "fieldtrip" }: SessionStoreOptions = {}): FlowStoreFactory {
  return (ctx) => {
    const session = (ctx as { session?: SessionLike }).session;
    if (!session) {
      throw new Error(
        'fieldtrip\'s session store needs @adonisjs/session: run "node ace add @adonisjs/session", ' +
          "or pick another store in config/fieldtrip.ts",
      );
    }
    // Bracket keys, so a flow key with dots isn't split into nested session values.
    const at = (key: string) => `${prefix}["${key.replaceAll('"', '\\"')}"]`;
    return {
      get: (key) => session.get(at(key)),
      set: (key, state) => session.put(at(key), state),
      delete: (key) => session.forget(at(key)),
    };
  };
}

// One map shared by every request: for tests and scripts, not for real users.
// States are copied through JSON, like a session or database would store them.
function memory(): FlowStoreFactory & { readonly states: Map<string, string> } {
  const states = new Map<string, string>();
  const store: FlowStore = {
    get: (key) => {
      const json = states.get(key);
      return json === undefined ? undefined : JSON.parse(json);
    },
    set: (key, state) => void states.set(key, JSON.stringify(state)),
    delete: (key) => void states.delete(key),
  };
  return Object.assign(() => store, { states });
}

export const stores = { session, memory };
