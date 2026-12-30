# Phase 02 — Questionnaire and profile specification

For developers of the storefront, the mobile app and the later phases. Exact requests are in the [API contracts](PHASE_02_API_CONTRACTS.md).

## Names

| English | Arabic | What it is |
|---|---|---|
| Skin Profile | ملف البشرة | The customer's saved answers |
| Skin Analysis | تقييم البشرة | A summary of those answers. It measures and detects nothing |
| Recommended Products | منتجات مقترحة لك | Suggestions based on the answers |
| AI Skin Routine | روتين العناية الذكي | Reserved for Phase 03. Not shown to customers |
| Morning Routine / Evening Routine | الروتين الصباحي / الروتين المسائي | On the home page only as general guidance |

## Questions in version 1

| Screen | Question | Required | Answers |
|---|---|---|---|
| 1. Your skin | Age range | Yes | Under 18, 18–25, 25–35, 35 or older |
| | Skin type | Yes | Active skin types, Not sure |
| 2. Skin sensitivity | How easily skin reacts | Yes | Rarely, Sometimes, Often, Not sure |
| 3. What would you like help with? | Concerns | Yes | Up to 10 active concerns, or No specific concerns |
| 4. Your skincare goals | Goals | No | Up to 10 active goals |
| 5. Known allergies | Allergies | Yes | None, Yes (choose from the ingredient list), Yes but not in the list, Not sure |
| 6. Your routine today | Current routine | No | None yet, Basic, Regular |
| | Products already owned | No | Store products. Shown only after Basic or Regular |
| 7. Your preferences | Simplicity, textures, fragrance, kind of products | No | Fixed choices, each with No preference |
| 8. Budget and time | Budget, morning time, evening time, time zone | No | Amount in SAR, times, time zone |

There is no free text, so customers cannot enter medical details by accident.

### Rules

- **A concern list without duplicates.** Merged concerns are shown once. Melasma is a medical diagnosis: it is never offered or concluded.
- **Conditional questions.** A question that no longer applies is cleared. A question an administrator switched off keeps its stored answer.
- **Under 18.** Wrinkle and ageing options are not offered and are removed if stored.
- **Age.** A date of birth on the account wins over the answer.

## Versions

- A published version never changes. Each set of answers records which version it was given for.
- Administrators edit one draft, preview it and publish it as the next version.
- They can change wording, order, optional questions, options and permitted conditions.
- They cannot add questions, or hide or weaken a safety question: age, skin type, sensitivity, concerns and allergies.

## What an answer means

| Status | Meaning |
|---|---|
| `NOT_ANSWERED` | Never asked, or skipped |
| `UNKNOWN` | The customer said "not sure" |
| `NONE` | The customer said "none" |
| `NO_PREFERENCE` | The customer said "no preference" |
| `SELECTED` | A real choice |

These are never merged. "Not answered" about allergies never becomes "no allergies", and "not sure" about skin type never becomes a skin type.

## Saving

- Every save creates a new set of answers. Earlier sets stay as history, so an older analysis keeps the answers it was made from.
- An answer that is not sent stays as it was.
- A save based on an outdated version is refused, never merged silently.
- The profile is complete when the five required questions are answered. "Not sure" counts as an answer.

## Skin analysis

`backend/src/modules/skin-analysis/skin-assessment.ts` is a pure function of the stored answers. The image address, customer, time and request are not inputs. Identical answers always give an identical result.

It returns no confidence and no scores. Its notices tell the customer that:

- it is not a medical diagnosis;
- an unknown skin type is not guessed;
- products cannot be checked for an allergy that is unknown or not in the list.

## Guests

Guests can see that the feature exists, and the questionnaire definition is public. They sign in before answering. No guest profile is stored on the server or in the browser.

A signed-in customer's unfinished answers stay in the browser tab only. They are removed on saving and on sign-out.

## Personal suggestions

| Customer | Suggestions |
|---|---|
| Used the new questionnaire, has not chosen | Off |
| Allowed them | On |
| Declined them | Off |
| Only used the older form, has not chosen | Stay on until they decline |

The last row avoids switching off something customers already use. It needs the owner's approval.

## Owned products

- Up to 50 products, each marked as in use or not.
- Received orders are only suggested. Nothing is added without the customer's choice.
- A product that is no longer sold can stay in the list, but cannot be newly added.

## Contract for Phases 03 and 04

Both engines must read the customer through `SkinProfileContextService.getContext(userId)` in `backend/src/modules/skin-profile/`, never from the answer tables.

| Field | Rule for the engine |
|---|---|
| `null` result | No profile: do not personalise |
| `personalization.allowed` | False: do not use the answers |
| `missing` | Not empty: do not generate a routine |
| `carePath` | `GENERAL_CARE`: gentle basics only, no strong active ingredients |
| `skinType`, `sensitivity`, `concerns`, `goals` | Read `status` before `value` |
| `allergies.ingredientIds` | Exclude every product with one of these |
| `allergies.blocksAutomaticSelection` | True: choose no product automatically |
| `ownedProducts` | Prefer products in use |
| `profileVersion` | Store with every result, to know when it is outdated |

Whether a **product** is safe and approved stays a separate question, answered by `ProductIntelligenceService.evaluateRoutineEligibility` from Phase 01.

New tables with customer skin data must be added to `skin-data-erasure.ts`. It is the single list used by "delete my skin data" and account deletion.

## Decisions that need approval

| Topic | Default built now |
|---|---|
| Data-use notice | Draft text, version `draft-2026-12` |
| Under 18, or age unknown | May use the profile; general care only; no guardian's consent |
| Arabic wording | Needs review by a native speaker |
