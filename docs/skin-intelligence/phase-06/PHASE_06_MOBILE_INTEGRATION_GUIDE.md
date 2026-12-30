# Mobile integration guide: Skin Intelligence

For the developer of the ORE Care mobile app. State of 30 December 2026.

You need nothing else from the server project. The package has four documents and two Postman files:

| File | Use it for |
|---|---|
| **This guide** | What changes, what can crash today's app, the order of work, reminders, how to test |
| [API contracts](PHASE_06_MOBILE_API_CONTRACTS.md) | Every request, field, code and error, with recorded answers |
| [Screen flows](PHASE_06_MOBILE_SCREEN_FLOWS.md) | What each screen shows in every state |
| [Models and examples](PHASE_06_MOBILE_MODELS_AND_EXAMPLES.md) | Dart classes and API methods to copy |
| `ore-care-skin-intelligence.postman_collection.json` and `…_environment.json` | 74 ready requests with checks. The environment is empty; fill in your own test server and test customers |

**What was tested:** every contract here against a local server with a real database, by automated tests that fail when a field changes. The Dart models read all recorded answers. **Nothing was tested in the app or on a device**, because its source was not available to us.

## 1. What is new

| Feature | In short |
|---|---|
| **Skin questionnaire** | Its questions come from the server and can change without a new app version |
| **Skin routine** | Morning and evening steps with approved products, reminders, swapping, buying |
| **Personal suggestions** | Ready-made sections for the home and product pages, with the reason for every product |
| **Privacy choices** | The customer allows or refuses personal suggestions and can delete everything |

Routine and suggestions are switched on **separately on the server**. Both are off today and can be switched off again at any time. The questionnaire, the profile and the privacy choices always work.

All of it follows fixed rules on the server. There is no photo analysis, no artificial intelligence and no score. Do not mention any of these in the app.

## 2. What can break the app that is installed today

These changes reach **every** app as soon as the new server version is deployed, even with both features off.

| # | Request | Change | What the app must do |
|---|---|---|---|
| 1 | `GET /skin-profile` | `skinType` can be `null` ("not sure") | Show "Not sure" |
| 2 | `GET /skin-profile` | `questionnaire.ageRange` and `questionnaire.productPreference` can be `null` | Show nothing, or "Not answered" |
| 3 | `/skin-analysis` | `result.confidenceScore` is **always** `null` | Remove the score |
| 4 | `/skin-analysis` | `result.metrics` is **always** `[]` | Remove the bars and charts. Do not read the first element |
| 5 | `/skin-analysis` | `result.skinType` can be `null`; `result.concerns` can be empty | Show the `summary` text |
| 6 | `/skin-analysis` | Earlier results change too: they are worked out again from the customer's answers. The old scores were invented and are no longer sent | Do not keep old results on the device |
| 7 | `GET /recommendations` | `items` is empty much more often: for every customer until products are approved, for customers under 18 or of unknown age, and for those who did not agree | Show an empty state. Never read the first item without a check |
| 8 | `GET /skin-profile/concerns` and product details | The merged concerns `AGING` and `PIGMENTATION` no longer appear; `WRINKLES` and `DARK_SPOTS` stand for them | Do not keep a fixed list of concerns or their ids |
| 9 | Notifications | Messages of the type `ROUTINE` start to arrive when the routine is released | Accept types you do not know. Open the list of notifications for them |

Points 1 and 2 need a customer who used the new questionnaire, for example in the web store. **Points 3, 4, 6, 7 and 8 affect everyone at once.**

`POST` and `PATCH /skin-profile` still take the same values as before. They cannot store "not sure", "under 18" or allergies.

An app that is already installed cannot be protected by the server, because it does not say which version it is. **So the updated app must come first.** It also works with today's server.

## 3. Order of work and release

| Step | Who | What | Needs |
|---|---|---|---|
| 1 | Mobile | **Compatibility release:** section 2 only. No new screens | Nothing |
| 2 | Mobile and owner | Wait until enough customers have it, or make the update compulsory | Step 1 in the stores |
| 3 | Server team | Deploy the server with both features **off** | Step 2 |
| 4 | Mobile | Questionnaire, profile, privacy choices, products the customer has | Step 3 on a test server |
| 5 | Mobile | Home and product sections. They answer with general lists while the feature is off | Step 3 |
| 6 | Mobile | Routine, reminders, alternatives, history, adding to the cart | Step 4 |
| 7 | Mobile | Activity reporting, "Not interested", deleting the history | Steps 4 and 5 |
| 8 | Everyone | Test on devices against a test server with the features **on** | Steps 4 to 7 |
| 9 | Owner | Switch on one feature, then the other | Legal text, approved products, step 8 |

Steps 4 to 7 can be released in any order after step 3, as long as each screen asks for its feature first. An app without them keeps working.

**Open for the mobile team:** the oldest version still in use, whether an update can be made compulsory, and the oldest supported Android and iOS versions.

## 4. Rules for the whole app

1. **Ask `GET /features` at the start** and whenever the app returns to the front. If the request fails, treat both as off. A 403 with `FEATURE_NOT_AVAILABLE` means: ask again and hide the entry.
2. **Show the server's texts.** Reasons, notices, titles and problems come in English and Arabic (`textEn`, `textAr`). Use the code only for behaviour. A code you do not know must never crash the app; show its text.
3. **Always show warnings** and the notice "not medical advice", in every state of a routine.
4. **Never promise results.** No percentages, no "safe", no "clinically tested", no "AI".
5. **Send back the version you read** (`expectedVersion`, `expectedProfileVersion`). A 409 with `STALE_VERSION` means that something changed on another device: load again and let the customer repeat the change.
6. **Read the version of the privacy notice from the server.** Never keep one in the app. It will change before the release.
7. **Do not keep skin answers, allergies or routines on the device** longer than the screen needs them. Clear them when the customer signs out. Never write them into logs, analytics or crash reports.
8. **Renew the session one request at a time.** Access tokens last 15 minutes. A refresh token works once: if two requests renew at the same moment, the server ends **all** sessions of the customer. Let every other request wait for the one renewal, store both new tokens, then repeat them.
9. **Leave out the `Authorization` header for guests.** The suggestion requests accept guests, but a header with an expired token is answered with 401.

## 5. Reminders and notifications

- The customer sets the times in the routine. **The server sends the reminder**; do not schedule a local one as well, or they get two.
- A reminder needs a time, a time zone such as `Asia/Riyadh`, and `remindersEnabled: true`. Send the time zone of the device and offer to update it after a journey.
- There is at most one per period and day. Periods without a product due that day are skipped.
- Changing or deleting the routine, withdrawing the permission or a routine that must be checked again stops them. So does switching off the feature on the server.
- After a failure of the server a reminder is sent up to 60 minutes late (the owner can change this), after that not at all.
- The language follows `preferredLanguage` of the customer (`PATCH /users/me`).

**The push message.** All values in `data` are texts, as always with Firebase:

| Key | Value |
|---|---|
| `type` | `ROUTINE` |
| `event` | `ROUTINE_REMINDER` |
| `routineId` | The routine |
| `period` | `MORNING` or `NIGHT` |
| `notificationId` | To mark it as read: `PATCH /notifications/{id}/read` |

| | English | Arabic |
|---|---|---|
| Morning | Morning routine: It is time for your morning routine. Open ORE Care to see your steps. | الروتين الصباحي: حان وقت روتينك الصباحي. افتح ORE Care لعرض خطواتك. |
| Evening | Evening routine: It is time for your evening routine. Open ORE Care to see your steps. | الروتين المسائي: حان وقت روتينك المسائي. افتح ORE Care لعرض خطواتك. |

The text names no product and says nothing about the skin, because it appears on a locked phone. Keep it that way.

**Where it leads.** The server sends no link and does not define one. Open the screen of the active routine (`GET /routines/current`) and show the tab of `period`. Do not open `routineId` directly: it can have been replaced since. If the feature is off or there is no routine, open the list of notifications. A link scheme for this screen is the mobile team's choice.

## 6. Reporting activity

Report only three things to `POST /recommendations/events`: a product was opened, a section was seen, a suggested product was tapped.

- Report `PRODUCT_VIEW` only for signed-in customers with `activity: "ALLOWED"`. The server refuses anything else in any case.
- `IMPRESSION`: once per section and answer, when at least a quarter of it is visible. `CLICK`: when a product of the section is opened. Send back the `contextId` unchanged.
- Collect them and send up to 50 at once, for example every few seconds and when the app goes to the background. The limit is 60 requests a minute.
- Views from the last 24 hours can be sent later with `occurredAt`. Drop older ones, and everything when the customer signs out.
- A failed report is dropped without a message.
- **There is no field for search words, answers or allergies. Do not send them anywhere else either.** Purchases, cart and wishlist are known to the server.

## 7. How to test

1. Import both Postman files. Fill in `baseUrl` (ending in `/api/v1`) and two **test** customers of your own test server. Never use the production server or a real customer.
2. Run the folders from 0 to 5 in order with both features on. Folder 6 needs both features off. In our run all 78 requests passed all checks.
3. Try these cases on a device, in Arabic and English:

| Case | Expected |
|---|---|
| Both features off | No entry for routine or suggestions; general sections only; questionnaire works |
| Only one feature on, each way | The other one stays hidden |
| Guest | General sections, invitation to sign in, no `PRODUCT_VIEW` |
| Customer of the old app who never used the questionnaire | No crash; asked for sensitivity and allergies before a routine |
| "Not sure" for the skin type | No crash in the older screens |
| Under 18 | General lists only; "Not interested" hidden; routine for general care only |
| Unknown age | The same lists; no routine before the question is answered |
| "Not sure" about allergies | No routine, with the reason |
| Permission refused, then given, then withdrawn | Personal lists and reminders disappear at once |
| New privacy notice while the questionnaire is open | Asked to read it again; no answer is lost |
| Same routine changed on two devices | The second one is asked to load again |
| "Create routine" tapped twice, or the connection is lost | One routine |
| Product sold out, or no longer sold | Shown on the step; the cart result names it |
| Routine that must be checked again | Clear warning; no buying or swapping |
| Unknown code, section or notification type | No crash |
| Account deleted | All of it is gone |
| Reminder with the app open, in the background and closed | Opens the routine once |

## 8. Not decided yet

| Point | Effect on the app |
|---|---|
| Final names of the features in both languages | Do not fix them in artwork |
| Final privacy notice, and rules for age and guardians | The text comes from the server. A new age rule may add a screen |
| Arabic texts are not yet approved by a native speaker | Texts from the server can change |
| Whether starting and abandoning the questionnaire is counted | Not counted now. Do not add your own counting |
