# Phase 06 — Security and privacy report

For the project owner and the technical team. State of 30 December 2026.

**No secret or customer data was found outside its place. One privacy defect was found and corrected.** This is a technical review, not legal approval.

## Secrets

| Question | Result |
|---|---|
| Real secrets in files that could be committed | None. The nine long secret values of the local settings were searched, without showing them, in every changed and new file, in the Git history and in the temporary test folder: no match |
| `.env`, `.secrets`, uploads, private uploads | Ignored by Git, and not in the staging list |
| Source references, Postman files, recorded answers, test files | Only invented accounts. The Postman environment is empty |
| Test artefacts | Outside the project or ignored by Git. They contain invented customers only |

**Copy of `.secrets` in Phase 05.** For a short time a copy of `backend/.secrets` lay in the temporary folder of this computer, because a test copy of the project had taken it along. It was deleted at once. There is no sign that it left the computer: no upload, no commit, no container had access to it. The copy script now leaves out `.env`, `.secrets`, uploads, private uploads and backups, and this was checked again.

- **No key was changed.** Rotating is not necessary from what was found. If you want to be completely sure, rotate the Firebase key when convenient.
- **Limit of the check:** the database password of the development computer is too short to search for reliably. Files were checked by hand for connection addresses instead; only addresses of test databases were found.

**Containers.** `orecare-qa-phase05` was ours (label `orecare-phase05`), held invented data in memory only and had no volume. It was removed. The container of this phase was treated in the same way at the end. No other container, volume or database was touched.

## Privacy

### Corrected

A customer **under 18 or of unknown age** who had allowed personal suggestions could get a list chosen from their skin answers: from the older `GET /recommendations`, and in the profile part of the new sections. Activity was already protected.

Now there is one rule in one place (`skin-profile/activity-permission.ts`): **only customers who told us that they are 18 or older get anything personal.** It covers the older request, every section, the trial run in the dashboard and "Not interested". A new test asks every list as such a customer.

### Who gets what

| Customer | Personal suggestions | Activity stored | Older list |
|---|---|---|---|
| Adult, agreed to the current notice | Yes | Yes | Yes |
| Adult, agreed to an earlier notice | From the answers | No | Yes |
| Adult of the older form, never asked | No | No | Yes, until they refuse |
| Adult, used the new questionnaire, not yet asked | No | No | Empty |
| Refused or withdrawn | No | No | Empty |
| Under 18 or unknown age | No | No | Empty |
| Guest | No | No | Needs sign-in |

Silence never counts as agreement: no permission is created for customers of the older form, also not by the upgrade of the database.

### Withdrawing and deleting

| Action | Effect | Tested |
|---|---|---|
| Withdraw the permission | Activity deleted, personal lists and reminders stop at once | Also against requests at the same moment (20 trials) |
| Delete the history | Activity and "Not interested" deleted | Yes |
| Delete skin data | Answers, assessments, owned products, routines, reminders and their messages, activity. The choice itself stays | Also against saving at the same moment (20 trials) |
| Delete the account | All of this and the choice | 15 trials |
| Age becomes under 18 or unknown | Activity deleted in the same step | Yes |
| Feature switched off | Nothing new is stored; deleting still works | Yes |

Orders, payments and reviews are not skin data and stay. Totals per product and day contain nobody.

### Allergies and safety

- Personal lists and routines use only products with complete, approved data. An unknown value never counts as suitable.
- A declared allergen removes a product from every section, for minors too.
- "Not sure" or "not in the list": nothing is chosen.
- This depends on correct ingredient lists. **The software cannot notice a wrong one.**

### What administrators see

- Customers' answers need the permission `SKIN_PROFILES_VIEW`, and each opening is recorded without the answers.
- Analytics show no names, answers or allergies. Groups of fewer than 10 are hidden.
- Files are protected against formulas, and every download is recorded.

## Access

| Check | Result |
|---|---|
| Every customer request without or with a wrong token | 401 |
| Someone else's routine, profile or owned products | 404 |
| Administrators without the permission, on the page and directly | Refused |
| Fields an app may not send, such as a purchase, a search word or a skin answer in an event | 422 |
| A changed or foreign `contextId` | Not counted |
| Session renewal used twice | All sessions end, as before |
| Too many events | 429 after 60 a minute, for each API process |

## Open

| Point | Who | Blocks |
|---|---|---|
| Privacy notice `draft-2026-12-b` is a draft | Legal advice | Releasing features |
| Age and guardian | Legal advice, owner | Releasing features |
| Adults of the older form keep the older list without having been asked | Legal advice, owner | Owner decides before deployment |
| Answers are already collected with the draft notice as soon as the version is deployed, because the questionnaire is always available | Legal advice, owner | **Clarify before production** |
| How long activity is kept; automatic deletion is off | Legal advice, owner | Releasing suggestions |
