# Phase 01: Implementation Report

For the project owner's technical team. It explains what was built, how it behaves and what remains.

## Closing Phase 00

### Invented analysis results no longer affect customers (D2)

The "AI skin analysis" derived skin types and scores from a hash of the customer's answers. Now:

- Recommendations use the questionnaire only.
- The analysis repeats what the customer declared. This also applies to older analyses when they are opened.
- The storefront no longer shows scores, confidence percentages or "detected" findings.

`confidenceScore` and `metrics` stay in the API response as placeholders, so that existing clients do not break. Removing them depends on D1.

### One list of concerns (D12)

"Premature Aging" now counts as "Fine Lines & Wrinkles", and "Hyperpigmentation & Melasma" as "Dark Spots & Hyperpigmentation". Nothing was deleted, and older ids still work. Details are in [the database document](PHASE_01_DATABASE_AND_MIGRATIONS.md).

## What was built

### Backend

The new module is `backend/src/modules/product-intelligence/`:

| File | Responsibility |
|---|---|
| `product-intelligence.rules.ts` | Completeness, eligibility, compatibility and approval rules, without database access |
| `product-intelligence.service.ts` | Editing, review, relations, bulk changes, and the eligibility service for Phase 02 |
| `intelligence-library.service.ts` | Ingredients, groups, steps, rules, templates and taxonomies |
| `product-intelligence.repository.ts` | Database access and locking |
| `product-intelligence.validation.ts`, `.routes.ts`, `.controller.ts` | Input checks, permissions and HTTP |

It uses the existing permission, audit and error handling. No dependency was added.

### Dashboard

- **Product page:** a Product Intelligence tab with all ten requested sections.
- **Product list:** filters, a status column, selection and bulk editing.
- **Skin Intelligence page:** skin types, concerns, goals, ingredients, groups, routine steps, rules and templates.
- Arabic and English, with right-to-left layout, on these screens. The rest of the dashboard remains English.
- Skin types, concerns and goals moved from the older product form to the new tab, so there is one place to edit them.

## How it behaves

### Review

`Draft` → `Pending review` → `Approved`, or `Needs revision`.

- Submitting and approving both require complete data.
- Approval needs the new permission `PRODUCT_INTELLIGENCE_APPROVE`. Nobody receives it automatically; super admins have access.
- One admin may enter and approve (D4).
- Every edit and decision is kept in the history and in the audit log.

### When an approval ends

- **An edit that can affect safe use** returns the product to Draft.
- **A shared change** that affects it, such as a new allergen flag or an approved rule, returns it to Pending review.
- **Priority, concerns, goals, links and on/off switches** keep the approval.

### Eligibility

| | Routine | Recommendations |
|---|---|---|
| Products | Face skincare only (D5) | Every active product |
| Requires complete data | Yes | No |
| Requires a current approval | Yes | No |
| Can be switched off | Yes, and it is off by default | Yes, and it is on by default |

An approved rule can exclude a product for a skin type. If it is blocked for all its skin types, it is not eligible.

A pair of products that no approved rule covers is reported as **Unknown**, never as compatible.

## Protecting INBUCO data

- Intelligence lives in its own tables. The migration does not touch the `products` table.
- The API rejects every INBUCO field.
- A test approves a product, runs the synchronisation repeatedly, and confirms two things: the INBUCO data was updated, and the approved intelligence is unchanged. It also confirms that editing intelligence does not change the product row.

## Security

- Every route checks its permission on the server.
- Unknown fields are rejected.
- A save based on an older version is refused.
- Bulk changes need a confirmation and are limited to 100 products.
- Public responses contain no intelligence or review information.

## Known limits

1. **A changed formula is not detected.** If INBUCO changes a product's name or formula, nobody is alerted. An admin must start the review.
2. **Shared lists have no conflict check**, except rules and templates. If two admins edit the same ingredient at once, the last save wins.
3. **Similar products share one priority** in both directions.
4. **Analytics and user pages** still show older concern names for older answers.
5. **Marketing texts** on the storefront still say "AI skin analysis", and the home page has a testimonial about it. This is a business decision, linked to D1.
6. **Arabic names and labels** need a check by an Arabic-speaking member of the business.

## Open decisions

| Decision | Status |
|---|---|
| D1, D7, D8, D9, D10, D11 | Not approved. Nothing was built for them |
| Should melasma be a separate concern? | New question for the business |
| Who receives the approval permission? | To be assigned by a super admin |

## Not included

As agreed: new questionnaire, routine creation, reminders, behaviour tracking, mixed scoring, recommendation analytics, mobile app, external AI and deployment.
