# Phase 03 — Dashboard and storefront guide

For store administrators and content owners.

## Before customers can get a routine

The store decides with fixed rules and only from product data you have approved. **Until the steps below are done, customers are told that no checked product fits yet.**

1. **Complete and approve the products**, at least one cleanser, moisturizer and sunscreen for daily use. The [Phase 01 guide](../phase-01/PHASE_01_ADMIN_DASHBOARD_GUIDE.md) explains how.
2. **Add compatibility rules and approve them**, under **Skin Intelligence → Compatibility rules**. Two different products are used together only when an approved rule allows it. No rule means no.
3. **Set "Gentle general care"** on products that are confirmed for customers under 18 or of unknown age. Leave it on Unknown until that has been checked by someone qualified.
4. **Try it out** (below) for the common skin types, and look at **Left out** to see what is missing.

Only someone qualified should decide what is safe. Never enter guesses to fill a gap.

> Changing "Gentle general care" is a safety change. It ends the product's approval, and routines that use the product are put under review.

## Skin routine tab

Open **Skin Intelligence → Skin routine**. The button at the top switches between English and Arabic.

| Task | Permission |
|---|---|
| View the structure and try it out | `PRODUCTS_VIEW` |
| Change and publish it | "Approve Product Intelligence" |

### Try it out

1. Choose an age, skin type, sensitivity, concerns, goals, allergies and a budget.
2. Select **Show the routine**.
3. For each step, open **Passed every check** to see the products and their score, or **Left out** to see why others were not used.

This uses a made-up customer. It saves nothing and reads no customer's answers. The score only orders products that passed every check. Do not use it in advertising: it says nothing about how well a product works.

### Change the structure

1. Change titles, descriptions, order, or whether a step is included.
2. Try it out; your unsaved changes are used.
3. Select **Publish**, note what changed, and confirm.

New routines use the new version immediately. Customers with a routine keep it and are told that a new one can be made.

- Cleanser, moisturizer and sunscreen always stay required. Cleansing is first, sunscreen last.
- A published version cannot be edited. Publish another one to correct it. Earlier versions can be viewed.
- If someone else published first, you are told so and your changes stay on the screen until you load the latest version.
- Describe the step, not the use of a product. Customers read the approved instructions of the product itself.

## When a product changes

| What happens | What customers with that product in their routine see |
|---|---|
| Its safety information changes, or its approval ends | "Please don't follow this routine for now". Instructions hidden, no buying, no reminders |
| It is approved again | The same, until they make a new routine: the information they were shown may have changed |
| It is no longer sold | The same |
| Its price changes or it is out of stock | The routine stays. The new price or "Out of stock" is shown |

**Correcting a typing error in a safety field therefore interrupts customers' routines.** Collect such corrections and approve them together.

## Storefront

**My Skin Routine** (`/account/routine`) is linked in the "Your Skin" menu, the footer, the account page and the skin profile. It works in English and Arabic, right to left, on phones and computers.

Customers can:

- make a routine once their profile is complete and they allowed suggestions;
- see the morning and evening steps, why each product was chosen, how to use it and warnings;
- see why a step is empty;
- change a product, and see what the routine would then cost;
- add the missing products to the cart; nothing is added twice;
- set their own times and days, and turn on reminders;
- use an earlier routine again, or delete it.

The page calls it "My Skin Routine", not "AI", because it uses fixed rules. It shows no score and promises no results.

### What the content owner should do

1. **Have the Arabic text reviewed** by a native speaker, starting with the allergy message and the warning not to follow a routine.
2. **Have the message "This is general cosmetic guidance … not medical advice" approved** with legal advice.
3. **Keep to the name** in banners and messages. Do not announce "AI routines".
