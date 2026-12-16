# Tests

```bash
npm test            # everything (unit + integration)
npm run test:unit   # only the calculations, no database
node --test test/integration/auth.test.js   # one file
```

- `test/unit` — the calculation libraries (risk levels, EAL, NPV, incident amounts, BIA, loss forecast).
  Expected numbers come from the old TERM app.
- `test/integration` — the real Express app against a real MongoDB running in memory:
  sign-in, company isolation, roles, company settings, sample data, users.

The first `npm test` downloads MongoDB once (about 85 MB, cached in `~/.cache/mongodb-binaries`) before
the tests start. Running a single file with `node --test` skips that step, so run `npm test` once first.
To use a `mongod` you already have, set `MONGOMS_SYSTEM_BINARY=/path/to/mongod`.

Helpers in `test/helpers/api.js`: `startApi()`, `t.reset()`, `t.company()`, `t.user()`,
`await t.as(user)` for a signed-in client, and `eventually()` for background jobs.
