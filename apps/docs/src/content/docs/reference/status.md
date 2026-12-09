---
title: Status and roadmap
description: What fieldtrip does not do yet.
---

fieldtrip is at v0.5 and used in production. The API can still change between minor versions; check the release notes when upgrading.

Not yet supported:

- **Flow versioning.** A state saved under one version of a flow isn't migrated when the flow changes. `restore` only checks that its steps still exist.
- **Live validation** (`validateOn`). Issues appear after `next()`; use `canAdvance` in React to gate a button before that.
- **Condition-aware analysis for code flows.** `analyze` assumes every conditional transition can be taken. `checkDefinition` knows more about JSON conditions, but doesn't yet use it to drop never-matching transitions from `analyze`.
