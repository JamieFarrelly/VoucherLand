# VoucherLand

- Do not mention Claude in commit messages or pull requests (no "Co-Authored-By" or "Generated with" lines).
- Hosting: Cloudflare Pages. Static files in `public/`, API in `functions/api/`, shared server code in `lib/`.
- Storage: one KV namespace bound as `VOUCHERS`. Secrets: `ADMIN_KEY`, `FAMILY_KEY`.
- The family page (`public/index.html`) is used by someone who isn't tech savvy: keep it big, plain and simple.
- No build step. Front-end libraries are vendored in `public/vendor/` (the CSP only allows same-origin scripts).
