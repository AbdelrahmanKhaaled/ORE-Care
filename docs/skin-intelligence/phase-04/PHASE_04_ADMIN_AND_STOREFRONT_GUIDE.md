# Phase 04 — Dashboard and storefront guide

For store administrators and content owners.

## Recommendations in the dashboard

Open **Storefront → Recommendations**. The button at the top switches between English and Arabic.

| Task | Permission |
|---|---|
| View settings, status and usage | "View Settings" |
| Try it out | "View Settings", and "View Products" to search for products |
| Change settings, update now | "Update Settings" |

### Status

Shows whether personal suggestions are released, when the numbers were last calculated, and how each section was used in the last 30 days. The numbers are renewed every six hours. **Update now** asks for a run at once.

"Bought" means that the same customer opened the product in this section and ordered it within 7 days. It does not prove that the suggestion was the reason.

You never see what a single customer looked at.

**Releasing** is done in the server configuration, not here, so nobody can do it by accident.

### Settings

| Setting | What it does |
|---|---|
| Sections | Turns each section off. One that is on still stays hidden without real data |
| What decides the order | Shares of the score, together 100. Store priority is limited to 10 |
| How strongly an action counts | Points for viewing, saving, buying and rating |
| How long it counts | After this many days, half of the points are left |
| "Not interested" | How long the product stays hidden |
| Bought together | How much proof is needed |
| Limits | Products per section, and products compared for each customer. More products make it slower |
| Recorded activity | How far back activity is used. **Turn on deletion only after the period has legal approval.** It cannot be undone |

1. Change the values.
2. Use **Try it out**; your unsaved values are used.
3. Select **Save settings**. They apply at once and are noted in the audit log.

If someone else saved first, you are told so. Load the latest settings and enter your change again. Safety checks cannot be changed here.

### Try it out

Choose a made-up customer with a skin profile, activity, or both. The page shows the result, the products that passed with their scores, and those left out with the reason. It saves nothing and reads no real customer.

If it says "The same for everyone", fewer than three products passed. **Left out** shows what is missing, usually the approval of product data.

### What you control on the product

| To | Do this on the product, tab Skin Intelligence |
|---|---|
| Keep it out of recommendations | Switch off "Can be recommended" |
| Show it a little earlier | Raise its "Priority". It never outweighs what suits the customer |
| Suggest a substitute | Link it as similar |
| Suggest an addition | Link it as complementary |

A link as "complementary" is your suggestion to buy, **not a statement that the products may be used together**. Customers see a note that says so. For routines, add a compatibility rule.

### Coverage for routines

**Skin Intelligence → Skin routine** shows how far your approved products reach. See [catalogue and release readiness](../phase-03/PHASE_03_CATALOGUE_AND_RELEASE_READINESS.md).

## What customers see

### Before the release

- Home: a general section, such as popular, featured or new products.
- Product page: similar products, products you linked, and products often bought together. Without them, products of the same category or brand, as before.
- No personal suggestion, no "Not interested", and nothing is recorded.
- No menu entry for suggestions or routines.

### After the release

| Customer | Sees |
|---|---|
| Guest | The same as before the release |
| No permission yet | General sections. "Suggestions for you" explains what is used and asks for permission |
| Permission from before the new notice | Suggestions from the skin profile, and a request to read the updated notice |
| Permission, but too little data | "Nothing personal to suggest yet", with links to the profile and the shop |
| Permission and data | Personal sections with reasons |

**Suggestions for you** (`/account/recommendations`) is linked on the account page. Customers can:

- see why a product is suggested;
- choose **Not interested**, and undo it;
- **delete their viewing history**;
- turn suggestions off in the privacy settings. Recorded activity is then deleted.

### Routine page

New buttons: **Add to cart** for one product, **Buy again** for one they already have, and **Only the essential products**. Nothing is added without a tap, and never twice.

### Cart

There are no suggestions in the cart. The store has no such pattern today, and it could put pressure on customers.

## What the content owner should do

1. **Have the Arabic text reviewed** by a native speaker: titles, reasons, notes, the privacy notice and the new pages.
2. **Have the privacy notice approved** with legal advice. The text is a draft.
3. **Keep to the names.** Call it "Suggestions for you", not "AI". Never write that a product is safe for someone or treats a condition.
4. **Check banners and messages** managed in the dashboard for such claims.
