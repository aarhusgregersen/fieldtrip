---
title: ESM and CommonJS
description: Core and React ship ESM and CommonJS builds; the AdonisJS package is ESM only.
---

`@fieldtripjs/core` and `@fieldtripjs/react` ship ESM and CommonJS builds with their own type declarations, so `import` and `require` both work. That includes TypeScript projects on `"module": "commonjs"` with node10 resolution (the default in TypeScript 5 and older, e.g. NestJS) and test runners like ts-jest.

If one app ends up loading both builds (say ESM in one place, CommonJS in another), it gets two copies of the library, and `instanceof` checks against the error classes (`FlowStuckError`, `FlowStateError`, …) fail across them. Stick to one module format per app, or check `error.name` instead.

`@fieldtripjs/adonis` is ESM only, like AdonisJS itself.
