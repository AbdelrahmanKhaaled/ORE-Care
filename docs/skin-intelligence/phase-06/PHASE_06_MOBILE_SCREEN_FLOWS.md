# Mobile screen flows: Skin Intelligence

For the designer and developer of the ORE Care mobile app. State of 30 December 2026. The fields and errors named here are explained in the [API contracts](PHASE_06_MOBILE_API_CONTRACTS.md).

This describes behaviour, not layout. The web store works in the same way and is available as an example.

## 1. For every screen

| State | Rule |
|---|---|
| **Loading** | A placeholder in the shape of the content. No empty message before the answer is there |
| **Error** | Say what happened, offer "Try again", keep what the customer entered |
| **Offline** | The same. Do not show a routine that was stored earlier: it may have been withdrawn |
| **Feature off** | No entry in menus. If the screen is open already: "This is not available at the moment", and back |
| **Signed out** | Offer to sign in, then return to the same place |
| **Changed elsewhere** (409 `STALE_VERSION`) | "This was changed on another device." Load again, let the customer repeat the change |
| **Arabic** | Right to left. Texts from the server in Arabic, or in English when there is none. Prices, times and numbers in the format of the app |
| **Accessibility** | Never show a state by colour alone. Every button names its product, such as "Not interested in Hydrating Serum" |

**Order of the main path**

```text
Start ─ GET /features
  │
  ├─ Questionnaire ─ notice ─ questions ─ save ─ permission ─ products I have
  │                                                 │
  ├─ Routine ◄──────────────────────────────────────┘
  │     ├─ step: details, alternatives, days
  │     ├─ times and reminders
  │     ├─ add to cart ─ cart
  │     └─ earlier routines
  │
  ├─ Home sections, product sections, recently viewed
  │
  └─ Account ─ skin profile ─ privacy choices ─ delete
```

## 2. Feature availability

- **Calls:** `GET /features` at the start and when the app returns to the front.
- `skinRoutine` controls the routine, its entry in the account and its reminders. `personalizedRecommendations` controls the page "Recommended for you", activity and "Not interested".
- **Questionnaire, skin profile and privacy choices stay visible** when both are off. Home and product sections stay too and show general lists.
- If the request fails, treat both as off. Do not remember the last answer for longer than the session.

## 3. Skin questionnaire

**Calls:** `GET /skin-profile/questionnaire`, `GET /skin-profile/details`, `PUT /skin-profile/answers`. Guests can read the questions, but must sign in to save.

1. **Notice first.** Show `notice` completely with a "Continue" button. This is information, not yet the permission.
2. One page per entry of `screens`, with progress "3 of 8". Fill in the stored answers.
3. Show a question only when `visibleWhen` applies. Hide `adultsOnly` options after "Under 18".
4. An `exclusive` option clears the others, and the other way round.
5. **Allergies:** "Yes, I know the ingredient" opens the search. "Not in the list" and "Not sure" explain at once that no products can then be chosen.
6. Optional questions have "Skip". Required ones offer "Not sure" where the server sends it.
7. **Save at the end with one request.** Before that, show all answers with "Change".
8. Then ask for the permission (section 5) and offer the routine.

| State | Show |
|---|---|
| First time | Notice, then questions |
| Customer of the old form (`provenance: EARLIER_FORM`) | "A few answers are missing", starting with the first key in `completion.missing` |
| Newer version of the questionnaire | "We have updated the questions. Please check your answers." Never delete the old answers |
| Age from the account (`age.source: DATE_OF_BIRTH`) | Show it, not editable here |
| 422 | Go to the first page with a problem and show the message at the question |
| `NOTICE_CHANGED` | New notice, then save again with the same answers |
| `STALE_VERSION` | Load the details, keep this customer's changes, ask before saving |

## 4. Skin profile

**Calls:** `GET /skin-profile/details`, `GET /skin-profile/questionnaire` for the labels of the options.

- Show each answer with its status: "Not sure" and "Not answered" are different.
- Always show `notices`.
- Buttons: "Change answers", "Products I have", "Privacy choices", "My routine" when the feature is on.
- Empty (`exists: false`): one sentence about the purpose and "Start".
- Never show a score, a percentage, a photo or the words "analysis" and "diagnosis".

## 5. Privacy choices

**Calls:** `GET /skin-profile/privacy`, `PUT /skin-profile/privacy`, `DELETE /recommendations/history`, `DELETE /skin-profile/data`. The text comes from the `notice` of the questionnaire.

| State | Show |
|---|---|
| `NOT_SET` | The notice, "Allow personal suggestions" and "No, thank you". **Both equally visible, nothing chosen beforehand** |
| `GRANTED` | "Allowed", the date, "Withdraw" |
| `DECLINED` | "Not allowed", "Allow" |
| `GRANTED` with `NOTICE_OUTDATED` | "Our information has changed", the new notice, both choices |
| `GRANTED` with `AGE_RESTRICTED` | "Personal suggestions are for customers who told us that they are 18 or older." If the age is unknown, a link to the question |

- The notice version sent must be the one that is on the screen. On `NOTICE_CHANGED`, load and show the new text.
- **Delete history:** ask first. "This deletes the products you looked at and your 'Not interested' choices."
- **Delete all skin data:** ask first and say what goes: answers, assessments, products you have, routines and reminders. Orders stay. Then say that the permission is kept and offer to withdraw it as well.
- After withdrawing or deleting, remove everything personal from the screens and from memory, including events that were not sent yet.

## 6. Products I have

**Calls:** `GET /skin-profile/owned-products`, `…/suggestions`, `PUT`, `DELETE`; the search of the catalogue.

- List with "I use it" or "I do not use it at the moment", and "Remove".
- "From your orders": the suggestions, each with "Add". Add nothing without a tap.
- Search the store to add more. Products of other stores cannot be added; say so.
- Empty: "Add products you already have, so that your routine uses them."
- At 50 products: "You can add up to 50 products."

## 7. Routine: start

**Call:** `GET /routines/current`

| State | Show |
|---|---|
| `routine` null, `canGenerate` true | Short explanation, a switch "Use products I already have", "Create my routine" |
| `routine` null, `canGenerate` false | The first entry of `readiness.reasons` and its button: |
| · `NO_PROFILE` | "Answer the questions" |
| · `PROFILE_INCOMPLETE` | "Complete your answers" |
| · `PERSONALIZATION_NOT_ALLOWED` | "Privacy choices" |
| · `ALLERGY_INFORMATION_INSUFFICIENT` | Only the text. Do not push the customer to change a true answer |
| Creating | Busy button, one key per tap. Usually less than a second |
| `NO_ELIGIBLE_PRODUCTS` | The text. A normal result, not an error |
| `PARTIAL` | The routine, and "Some steps are still empty" |
| 429 `ROUTINE_LIMIT` | "You have changed your routine many times today. Please try again tomorrow." |
| Network lost | "Try again" with **the same** key |

Ask before making a new routine when one is active: "Your current routine moves to your earlier routines."

## 8. Morning and evening routine

**Data:** `periods` of the active routine. Two tabs or one list. Open the evening after about 3 pm.

- Head: title, `notices`, cost of what must still be bought with the budget, state.
- Steps numbered 1, 2, 3 by position, not by `order`.
- Step with product: name of the step, picture, name, price, "You have it" or availability, first reason, how often, warnings.
- Empty step: name of the step and the text of `unavailable`. Offer "Find another product".
- Days, where they were chosen: "Monday, Thursday". Today's steps can be emphasised.
- **There is no "done" button.** The server does not store it; do not imitate it.

| State | Show |
|---|---|
| `OUTDATED` | Yellow notice with the reasons, "Create a new routine". The steps stay readable. Hide swapping |
| `NEEDS_REVIEW` | Red notice at the top: "Please do not follow this routine for now." Reasons, and `review` at each step concerned. Hide buying, swapping and reminders. Warnings stay visible |

## 9. Routine step in detail

**Data:** the same step; the product page for more.

- Instructions, notes, frequency, days if `canChooseDays`.
- **Warnings and `cautions` before the instructions.** Never collapse them.
- `usage.status: WITHDRAWN`: "The instructions are being checked again." Do not show older ones.
- All `reasons` under "Why this product".
- Buttons: "Other products", "Add to cart", "I already have it".

## 10. Alternatives

**Calls:** `GET …/alternatives`, then `PATCH …/steps/{stepId}`

- Show picture, name, price, reasons, "You have it", and the cost of the routine after the change.
- When `appliesTo` has two entries, ask: "Only here" (`STEP`) or "Morning and evening" (`SAME_PRODUCT`), each with its cost.
- After success, replace the whole routine on the screen: **the id has changed.**
- Empty: "No other checked product fits this step."
- `ALTERNATIVE_NOT_AVAILABLE`: load the list again and say so. `ROUTINE_OUTDATED` or `ROUTINE_NEEDS_REVIEW`: back to the routine and load it again.

## 11. Times and reminders

**Call:** `PUT /routines/{id}/schedule`

- Morning time, evening time, a switch for reminders, days of the products that allow it.
- Ask for the permission of the phone only when the customer switches reminders on. If it is refused: "Reminders are off in the settings of your phone", with a link there. The message still appears in the list of notifications.
- The switch needs at least one time. Send the time zone of the device.
- 422 at `steps.0.days`: show the message at that product.
- Save once with a button, not after every change.

## 12. Adding the routine to the cart

**Call:** `POST /routines/{id}/cart`

- "Add routine to cart", and per step "Add to cart".
- Then summarise the outcomes: "3 added, 1 already in your cart, 1 sold out", with the products concerned. "Open cart".
- Say "Nothing was added" when that is the case, although the request succeeded.
- "Buy again although I have it" only for a single step.
- Read price and stock from the cart, not from the routine.

## 13. Earlier routines

**Calls:** `GET /routines`, `GET /routines/{id}`, `POST …/activate`, `DELETE`

- List with date, number of steps, cost at the time; the active one is marked. Load more pages while scrolling.
- An earlier one opens read-only, under the heading "Earlier routine", with its warnings.
- "Use again": on 409, show that it no longer fits and offer a new one.
- "Delete": ask first. Deleting the active one ends its reminders.
- Empty: "You have no earlier routines yet."

## 14. Home

**Call:** `GET /recommendations/home?limit=10`

- One row per entry of `sections`, in that order, with the server's title and `note`.
- Under each product its first reason. "You have it" when `isOwned`.
- **No sections: show nothing**, neither a title nor an empty box. The rest of the home page does not wait for this request, and an error here is silent.
- `personalization: SIGN_IN`: a small invitation to sign in. `OFF`: a small link "Get personal suggestions" to the privacy choices, which can be dismissed. `NOT_AVAILABLE`: neither.
- Load again after signing in or out, after new answers or privacy choices, and when the customer pulls to refresh.

**Page "Recommended for you"** (only when the feature is on): the same sections, each complete with `GET /recommendations/sections/{section}?limit=20`, and a line on what they are based on with links to answers and privacy choices.

## 15. Product page

**Call:** `GET /recommendations/products/{productId}?limit=10`, after the product itself has loaded

- `SIMILAR`, `COMPLEMENTARY`, `BOUGHT_TOGETHER`, `ALSO_LIKE`, as on the home page.
- **Always show the `note`** of `COMPLEMENTARY` and `BOUGHT_TOGETHER`: nobody has checked whether these products suit each other on the customer's skin.
- "Add to cart" on a suggested product is the normal cart request. The server itself recognises that it came from a suggestion.
- Report `PRODUCT_VIEW` once when the page opens, only with `activity: ALLOWED`.

## 16. Recently viewed and "Not interested"

- `RECENTLY_VIEWED` comes from the server and exists only for signed-in adults who agreed. If the app already keeps its own list on the device, show one of the two, not both, and clear the own one when the customer deletes the history.
- "Not interested" in the menu of a suggested product, only when `activity` is `ALLOWED`. Not in `RECENTLY_VIEWED`, `BUY_AGAIN` and `ROUTINE_PRODUCTS`.
- After the tap replace the product with "We will not suggest it for now" and "Undo". Do not load the page again at once.

## 17. Who sees what

| Customer | Questionnaire | Routine | Suggestions | Activity |
|---|---|---|---|---|
| Guest | Read only | No | General | Impressions and clicks without a person |
| Signed in, no answers | Yes | After the questions | General | None |
| Adult, permission given | Yes | Yes | Personal | Yes |
| Adult, permission refused | Yes | No | General | None |
| Under 18, permission given | Yes | General care only | General, without products containing a declared allergen | None |
| Age unknown, permission given | Yes | After the question about the age | As under 18 | None |
| Not sure about allergies, or not in the list | Yes | No, with the reason | General | As above |

"General" means the same lists for everyone.
