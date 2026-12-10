# Legal policy API

Public, read-only endpoints shared by the website and the mobile app. The text is **not** hardcoded in the clients:
it is served from `backend/src/modules/legal/content/policies.ar.json`, generated from the source document
`docs/legal/ORE_Care_Policies_KSA.docx`.

> **The document is a draft.** It states that it must be reviewed and approved by a licensed Saudi legal adviser before
> publication. Every response therefore carries `status: "DRAFT_PENDING_LEGAL_REVIEW"` and `legalReviewRequired: true`.

## Endpoints (no authentication)

Mounted at `/api/v1/legal` (and `/api/legal`).

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/legal` | Index: version, status, `availableLanguages`, `policies[{ slug, title, language }]` |
| GET | `/legal/privacy` | Privacy policy (section 2, includes the cookie section) |
| GET | `/legal/terms` | Terms & Conditions (section 6) |
| GET | `/legal/cookies` | Only section 2.8 of the privacy policy (`derivedFrom: "privacy#2.8"`) |
| GET | `/legal/refund` | Refund / return policy (section 1) |
| GET | `/legal/cancellation` | Cancellation policy (section 5) |
| GET | `/legal/payment` | Payment policy (section 3) |
| GET | `/legal/shipping` | Shipping & delivery policy (section 4) |

Query: `language=ar|en` (default `ar`). Any other value -> `422` (the API's standard validation error). Unknown slug -> `404`.
Responses carry `Cache-Control: public, max-age=300`, an `ETag` and `Content-Language` (the language actually served).

## Response (`data`)

```json
{
  "slug": "refund",
  "title": "1. سياسة الاسترجاع والاستبدال (Refund Policy)",
  "language": "ar",
  "requestedLanguage": "ar",
  "translationAvailable": true,
  "fallback": false,
  "note": null,
  "version": "1.1",
  "lastUpdated": "2026-11-07T13:00:00.000Z",
  "status": "DRAFT_PENDING_LEGAL_REVIEW",
  "legalReviewRequired": true,
  "derivedFrom": null,
  "content": "markdown text (## headings, paragraphs, '- ' list items)",
  "sections": [{ "number": "1.1", "heading": "...", "blocks": [{ "type": "paragraph|list-item", "text": "..." }] }],
  "unresolvedPlaceholders": ["[اسم المنشأة]", "[24]", "[15]", "..."],
  "source": { "document": "docs/legal/ORE_Care_Policies_KSA.docx", "sha256": "..." }
}
```

## Language behaviour

The source document exists **only in Arabic**. No English text exists, and none is generated or machine-translated.
`?language=en` returns `200` with the Arabic text and `language: "ar"`, `requestedLanguage: "en"`,
`translationAvailable: false`, `fallback: true` and an explanatory `note`. Clients should show an
"Arabic only" hint. To add English, a legally reviewed `policies.en.json` of the same shape must be added next to
`policies.ar.json`; it is picked up automatically (`availableLanguages` then lists `en`).

## Placeholders and `lastUpdated`

Bracketed values in the draft are **unresolved** business/legal inputs and are returned verbatim (never filled in):
entity name `[اسم المنشأة]`, CR/VAT/address/contact/Maroof values `[ ]`, retention years `[__]`, DPO/contact email,
payment gateway name, refund timing `[15]` days, defect-report window `[24]` hours, cancellation refund timing `[_7_]`
days, COD refund mechanism `[IBAN / e-wallet]`, shipping regions/timings/free-shipping threshold `[X]`, COD fee,
data-transfer countries, last-update date `[التاريخ]`, etc. They are listed per policy in `unresolvedPlaceholders`.

`lastUpdated` is the modification date stored in the `.docx` file metadata. It is **not** the legal `[التاريخ]`
placeholder, which is still unresolved. `version` is the document header's "الإصدار 1.1".

The document also contains internal inconsistencies (e.g. 3-day withdrawal right in 1.1 vs a 2-day request window in
1.2) that are served unchanged; they need a legal decision.

## Regenerating the content

```
cd backend
npm run legal:extract     # docs/legal/ORE_Care_Policies_KSA.docx -> src/modules/legal/content/policies.ar.json
```

The output is deterministic and contains the document's SHA-256. `tests/modules/legal/legal.routes.test.ts` fails if the
JSON drifts from the docx or contains text that is not verbatim in it.
