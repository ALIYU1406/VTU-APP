# Project guide

- `public/` contains the browser UI and static assets; `src/app.js` is bundled by esbuild.
- `server.mjs` is the Render-compatible Node HTTP API. It uses `pg`, signed HttpOnly session cookies, and Node scrypt password hashing. Netlify Identity and Netlify database runtime dependencies have been removed.
- `db/schema.ts` and the checked-in SQL migrations document the `amuazu_` PostgreSQL tables. The running server adds the password hash column and email uniqueness index.
- Store money as integer kobo. Wallet movements and transaction records should be committed atomically and concurrent balance changes must lock the customer row.
- Do not seed supplier prices, enable supplier delivery, or expose credentials in browser assets/logs. ASGByte and Rcards remain disabled until their APIs are verified.
