# Specification

Source of truth for implementation. If code and spec disagree, fix one deliberately.

| File                                     | Contents                                            |
| ---------------------------------------- | --------------------------------------------------- |
| [01-product.md](01-product.md)           | Requirements, edge cases, non-goals                 |
| [02-architecture.md](02-architecture.md) | Stack, repo layout, folder structure                |
| [03-data-model.md](03-data-model.md)     | Tables, constraints, reference and sample data      |
| [04-auth.md](04-auth.md)                 | Passwords, keystore, sessions, CSRF, permissions    |
| [05-api.md](05-api.md)                   | Shared constants, schemas, errors, endpoints        |
| [06-app.md](06-app.md)                   | Routes, pages, persistence, caching                 |
| [07-quality.md](07-quality.md)           | Error handling, logging, config, tests, conventions |

## Rules for implementation tasks

1. Touch only the files the task allows.
2. Add only dependencies listed in 02-architecture.md.
3. Shared constants, schemas and types live in `core`; never redefine them elsewhere.
4. `core` uses no Node or browser APIs.
5. Finish with `npm run typecheck` (and the task's tests) passing.
6. If the spec is ambiguous, stop and report.
