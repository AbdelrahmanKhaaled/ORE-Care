# Phase 02 — Dashboard and storefront guide

For store administrators and content owners.

## Dashboard

### Who can do what

| Task | Permission |
|---|---|
| Read the questionnaire | `PRODUCTS_VIEW` or `SKIN_QUESTIONNAIRE_MANAGE` |
| Edit and publish the questionnaire | `SKIN_QUESTIONNAIRE_MANAGE` |
| Open a customer's skin answers | `SKIN_PROFILES_VIEW` |

Nobody receives the new permissions automatically. Super admins have access.

### Change the questionnaire

1. Open **Skin Intelligence**, then the **Questionnaire** tab. Use the button at the top for Arabic or English.
2. Open a screen. Change the wording in both languages, the order, or switch an optional question off.
3. Select **Save draft**. Customers see no change yet.
4. Select **Preview** and check it.
5. Select **Publish** and confirm. Customers see the new version immediately.

Good to know:

- A published version cannot be edited. Publish a new one to correct it.
- Age, skin type, sensitivity, concerns and allergies cannot be hidden, because suggestions depend on them.
- Skin types, concerns and goals are edited in their own tabs and appear in the questionnaire automatically.
- If someone else saved first, you are told so and your text stays on the screen until you load the latest version.
- Do not add medical words or promises. Customers must never think the store makes a diagnosis.

### See a customer's answers

On the customer's page, select **Show answers** under Skin Profile. Every opening is recorded in the audit log with your name. Open them only when you need them to help the customer. The answers cannot be edited.

### Products that need checking after a synchronisation

When INBUCO changes a product's barcode, SKU or brand, its safety approval ends and it returns to **Pending review** with an explanation. Price and stock changes have no effect.

**INBUCO sends no ingredient data.** If a supplier changes the formula under the same barcode, the system cannot notice it. When you learn about such a change, open the product, correct its ingredients and submit it for review again.

## Storefront

### What the customer sees

- **Skin Profile** (`/account/skin-profile`): eight short screens, a progress bar, and Skip on optional screens. Answers can be changed one screen at a time.
- **Skin Analysis** (`/account/skin-analysis`): a summary of the answers, and suggested products if the customer allowed them.
- **Privacy**, on the profile page: allow or stop personal suggestions, and delete all skin data.

These pages work in Arabic, right to left, and in English. The rest of the storefront is English only.

### Content that was removed or changed

The store does not analyse photos, and no evidence was found for these claims. **Nothing was rewritten to look like a real quote.**

| Where | Before | Now |
|---|---|---|
| Home, testimonials | Three "Verified Customer" quotes, "4.9/5", "Loved by 50,000+ skincare shoppers" | Hidden |
| Category and brand pages | "50K+ Happy Customers 4.9/5", "Dermatologist Tested", "clinically verified" | Removed |
| Home, main banner | "AI Beauty Assistant" with a face-scan photo | "Your Personal Skin Profile", without a photo |
| Home, three steps | Selfie, face scan, "95% match" | Answer questions, keep your profile, see products |
| Home, routine section | AI wording | General guidance for everyone |
| Menus, footer, sign-up, page titles | "AI Beauty", "AI Skin Analysis" | "Your Skin", "Skin Analysis" |
| Suggested products | "% match" | Not shown |

The removed pictures are still in `customer/public/images`.

### What the content owner should do

1. **Check the banners published from the dashboard.** They are stored in the database and may still mention AI or show a face scan. They were not examined.
2. **Provide a cut-out product photo** for the main banner. Every existing one shows face-scan markings.
3. **Decide about testimonials.** They can return when they are real and customers agreed to them.
4. **Have the Arabic text reviewed** by a native speaker, starting with the notice, the allergy questions and the under-18 text.
5. **Check other claims in the store**, such as "100% authentic products", "Clean ingredients. Real results." and "Free shipping on orders over $50" (the store sells in SAR). They are not about skin analysis and were left as they are.
