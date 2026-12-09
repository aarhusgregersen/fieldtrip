# React onboarding example

A branching onboarding flow built with [fieldtrip](https://aarhusgregersen.github.io/fieldtrip/): large companies go to sales, e-commerce companies are asked for their store, everyone else skips it.

[Open in StackBlitz](https://stackblitz.com/github/aarhusgregersen/fieldtrip/tree/main/examples/react-onboarding)

```sh
npm install
npm run dev   # the app
npm test      # every branch, tested without a browser
```

- `src/flow.ts` — the flow: steps, fields and where each step leads.
- `src/flow.test.ts` — tests every path with `run`, and checks for dead ends with `analyze`.
- `src/App.tsx` — the UI, one component per step, with `@fieldtripjs/react`.
