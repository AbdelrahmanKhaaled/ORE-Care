# Product Intelligence: Admin Guide

For the ORE Care team members who enter and review product information.

## What this is for

Product Intelligence describes what a product is, who it suits and how it is used. ORE Care keeps this information itself. It is separate from INBUCO, and a synchronisation never changes it.

- **Recommendations** already use the skin types, concerns, goals and the "Can be recommended" switch.
- **Routines** are not available to customers yet. The data you enter now prepares for them.

Approving a product is an internal data review. It is not a medical certification or a guarantee of safety.

## Who can do what

| Permission | What you can do |
|---|---|
| View Products | See everything |
| Update Products | Enter data, submit for review, bulk edit, manage the shared lists |
| Approve Product Intelligence | Approve products, request a revision, approve or withdraw rules |

Super admins can do all of this. One person may enter and approve the same product. A super admin grants the approval permission where the other admin permissions are managed.

## Where to find it

- **Products**, then a product, then the **Product Intelligence** tab: one product.
- **Products** list: filters, status and bulk editing.
- **Skin Intelligence** in the menu: the shared lists.

The button **العربية / English** switches these screens between Arabic and English. The rest of the dashboard stays in English.

## Before you start: prepare the shared lists

Open **Skin Intelligence** and work in this order:

1. **Ingredients.** Add the ingredients printed on your labels, with their other names. Mark known allergens. Record the source, for example a supplier document.
2. **Ingredient groups.** Group ingredients that share a rule.
3. **Compatibility rules.** Add a rule only when you have a source for it. A new rule is a draft and has no effect until someone with the approval permission approves it.
4. **Templates.** Save values that many products share, such as the classification and the routine step.

Routine steps, skin types, concerns and goals are already filled in. Entries are never deleted: switch them to inactive instead.

## Completing a product

1. Open the product and choose the **Product Intelligence** tab.
2. Choose the **Classification**. Only face skincare can be used in routines.
3. Fill in the sections:

| Section | What to enter |
|---|---|
| Skin Suitability | Skin types, concerns, goals, and whether it suits sensitive skin |
| Ingredients and Allergens | What the label states, in the same order, with the source |
| Routine Configuration | Step, morning or evening, how often, and instructions in both languages |
| Warnings and Restrictions | Whether there are restrictions, and what they are |
| Similar and Complementary Products | Links to other products |
| Recommendation Settings | Whether it can be recommended or used in routines, and its priority |

4. Select **Save changes**. You can save an unfinished product and continue later.
5. **Data Completeness** lists what is still missing.
6. When it is complete, select **Submit for review**.

**If you do not know something, leave it as it is.** "Not provided" and "Not reviewed yet" are honest answers. "None declared on the label" and "No restrictions" are statements that somebody checked.

The old ingredients and usage texts are shown for reference. They are not copied automatically; check them against the label.

## Reviewing a product

1. In the products list, filter **Review** by **Pending review**.
2. Compare the data with the label or supplier document.
3. Select **Approve**, or select **Request revision** and explain what needs to change.

| Status | Meaning |
|---|---|
| Draft | Being filled in |
| Pending review | Waiting for a decision |
| Approved | The current data was approved |
| Needs revision | Sent back with a note |

## When an approval is withdrawn

| What changed | What happens |
|---|---|
| Classification, ingredients, allergens, skin types, sensitive skin, routine step, usage, instructions or warnings | The product goes back to **Draft**. The form warns you before you save |
| A shared ingredient, group or step the product uses, or a rule that affects it | The product goes back to **Pending review** |
| Concerns, goals, priority, linked products, or the "Can be recommended" and "Can be used in routines" switches | The approval stays |
| An INBUCO synchronisation of price, stock or name | The approval stays |

If INBUCO data shows that a product's **formula** changed, review the product yourself. The system cannot detect that.

## Editing many products

1. In the products list, select up to 100 products and choose **Bulk edit intelligence**.
2. Choose **Edit fields**, **Apply a template** or **Copy from a product**.
3. Select **Preview**. Nothing has been saved yet.
4. Check the values before and after, and any approvals that would be withdrawn.
5. Confirm, then apply. The result is shown for each product.

- **Fill only what is empty** is the safe default. **Replace existing values** needs an extra confirmation.
- Templates cannot contain ingredients, allergens, sensitive-skin status or warnings.
- Copy those from another product only when both have the same formula, such as two sizes of one product.
- Bulk editing never approves anything.

## Compatibility results

| Result | Meaning |
|---|---|
| Do not combine | An approved rule blocks it. The products cannot be linked as complementary |
| Combine with care | An approved rule gives a warning |
| Can be combined | An approved rule allows it |
| Unknown | No approved rule covers it. This does **not** mean it is safe |

## Common messages

| Message | What to do |
|---|---|
| "Someone else changed this in the meantime" | Select **Reload latest version**, then enter your change again |
| "Complete the missing information first" | Fill in what Data Completeness lists |
| "Withdraw the rule to change it" | An approved rule is locked. Withdraw it, change it, and have it approved again |
| "Your account does not have permission for this" | Ask a super admin |

## Suggested order for the first products

1. Classify every product, using bulk edit.
2. Begin with your best-selling face products in the core steps: cleanser, moisturizer and sunscreen.
3. Enter their ingredients from the labels.
4. Submit and review them in small batches.
