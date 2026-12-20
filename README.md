# VoucherLand

A small site for sharing shop vouchers with family.

- **You** (admin) upload a screenshot from a shop's app, or a photo of a paper voucher (e.g. the coupon printed on a Dunnes receipt). The barcode, shop, offer, start/expiry dates and conditions are read from the picture automatically (in your browser, nothing is sent anywhere). Photos of paper get a second, black-and-white pass so the small print reads properly, and if the barcode itself won't scan, the number printed under it is used (only when its check digit is valid). Refund/return dates on receipts are ignored. You check them and save. Anything you've already typed is never overwritten.
- **Family** open one link on their phone and see only the vouchers they can use: nothing that's been used and nothing that has expired. They tap a voucher, show the big barcode at the till, then tap **I've used this voucher**. They can undo for 10 seconds afterwards.

The barcode is redrawn sharply from its number (EAN-13, Code 128, etc.), which scans better than a resized screenshot. The original picture is always one tap away. For QR codes and other 2D codes, the screenshot itself is shown.

## How it's built

- **Cloudflare Pages** hosts the static pages in `public/`.
- **Pages Functions** in `functions/api/` provide the API. Shared code is in `lib/store.js`.
- **Workers KV** stores the vouchers and pictures. It's free and doesn't go to sleep when it isn't used.
- No build step and no frameworks. JsBarcode (draws barcodes), ZXing (reads barcodes) and Tesseract.js (reads text) are included in `public/vendor/`. The text reader (about 7 MB) is only downloaded when you upload a voucher. The wording rules live in `public/parse.js`.

| Page | Who | What |
|---|---|---|
| `/` | Family | List of usable vouchers, barcode view, mark as used |
| `/admin.html` | You | Upload, edit, delete, mark used/unused, copy the family link |

Access is by two secret codes:

- `ADMIN_KEY` can do everything.
- `FAMILY_KEY` can only view vouchers and mark them used.

The family link is `https://your-site/#code=FAMILY_KEY`. Because the code is after the `#`, it is never sent to the server in the URL. It's saved on the phone the first time the link is opened.

## Setup (about 5 minutes)

1. **Create the Pages project:** In the Cloudflare dashboard, go to Workers & Pages → Create → Pages → *Connect to Git* and pick this repo.
   - Framework preset: *None*
   - Build command: *(leave empty)*
   - Build output directory: `public`
2. **Create the storage:** Go to Storage & Databases → KV → *Create namespace* (for example `voucherland`).
3. **Bind it:** In the Pages project, go to Settings → Bindings → Add → *KV namespace*. Set the variable name to `VOUCHERS` and select the namespace.
4. **Add the codes:** Go to Settings → Variables and Secrets and add two **secrets**:
   - `ADMIN_KEY`: a long random string, for example from `openssl rand -base64 24`.
   - `FAMILY_KEY`: something different. Family only type it if they lose the link, so a few random words work well, for example `green-kettle-41`. Capital letters don't matter.
5. **Redeploy:** Go to Deployments → ⋯ → *Retry deployment* so the binding and secrets are picked up.
6. Open `https://<project>.pages.dev/admin.html`, sign in with `ADMIN_KEY`, add a voucher and press **Copy** or **Share** on the family link.
7. On the family member's phone, open the link and choose *Add to Home Screen*. The site then opens like an app called "Vouchers".

To use your own domain, go to the Pages project → Custom domains.

## Deploying from the command line

If you'd rather not connect the repo in the dashboard, you can deploy from your computer. Run this once:

```sh
npm install
npx wrangler login
npx wrangler kv namespace create voucherland   # prints an id; put it in wrangler.toml
npx wrangler pages project create voucherland --production-branch main
npx wrangler pages secret put ADMIN_KEY --project-name voucherland
npx wrangler pages secret put FAMILY_KEY --project-name voucherland
```

Then deploy (and run this again after every change; merging to GitHub does **not** deploy in this setup):

```sh
git pull
npx wrangler pages deploy public --project-name voucherland
```

### Your web address

Creating the project named `voucherland` gives you **https://voucherland.pages.dev**. It always shows the latest production deploy, so use it for the family link and bookmarks. The admin page is at **https://voucherland.pages.dev/admin.html**.

Each deploy also prints its own address with a random prefix, such as `https://3fcc6394.voucherland.pages.dev`. That is only a snapshot of that one deploy. Don't share it. Open the admin page on `voucherland.pages.dev` before copying the family link, because the link is built from the address you're on.

If the name `voucherland` had already been taken on Cloudflare, you'd get something like `voucherland-abc.pages.dev` instead.

To get automatic deploys when you merge to `main`, create the Pages project with *Connect to Git* in the dashboard instead (see Setup above). Pull request previews share the live storage, so don't add test vouchers from a preview.

## Local development

```sh
npm install
cp .dev.vars.example .dev.vars
npm run dev    # http://localhost:8788  (local KV, nothing touches Cloudflare)
```

## Notes

- "Today" is worked out in Irish time (Europe/Dublin). A voucher stays on the list until the end of its expiry day.
- Vouchers with a future "valid from" date appear under *Coming soon*, with a warning if they're opened.
- While a voucher is open, the screen is kept on where the browser supports it.
- The admin page stops the same barcode being added twice by accident.
- When a voucher is marked used, its screenshot is deleted. The small record (shop, offer, dates, barcode number) stays so the admin can see the history and undo it. Picture-only vouchers (QR codes) can't be undone, because the picture was all there was. Expired vouchers keep their picture. Delete them from the admin page when you like.
