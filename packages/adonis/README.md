# @fieldtripjs/adonis

[AdonisJS](https://adonisjs.com) integration for [@fieldtripjs/core](https://www.npmjs.com/package/@fieldtripjs/core): `ctx.flow()` keeps a flow's state between requests, validation errors are flashed like VineJS's, fields can be VineJS schemas, and ace generates and checks flows.

```sh
npm install @fieldtripjs/core @fieldtripjs/adonis
node ace configure @fieldtripjs/adonis
```

```ts
async submit({ flow, request, response }: HttpContext) {
  const state = await flow(onboarding)
  await state.submit(request.all(), { step: request.input('_step') })
  return state.isComplete ? response.redirect('/welcome') : response.redirect('/onboarding')
}
```

**[Documentation](https://aarhusgregersen.github.io/fieldtrip/guides/adonis/)**
