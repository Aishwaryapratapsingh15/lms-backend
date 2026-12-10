# Website forms API (new EICE website)

How the new website (`eicetech_latest_site`) sends its forms to the LMS backend.
Two endpoints cover every form except the footer newsletter, which is not wired yet.
Neither endpoint needs an OTP, login, cookie or CSRF token, and both accept calls from any origin.
Both need a Cloudflare Turnstile token in `captchaToken` (see [Captcha](#captcha-cloudflare-turnstile)).

| Website form | Component | Endpoint |
| --- | --- | --- |
| Contact page enquiry | `ContactPage/EnquiryForm.tsx` | `POST /public/forms/enquiry` |
| Home page "What are you interested in?" | `Contact/RequirementsForm.tsx` | `POST /public/forms/enquiry` |
| "Tell us about your requirements" (service, product and industry pages) | `Contact/ContactForm.tsx` | `POST /public/forms/enquiry` |
| "Talk to an Expert" panel | `TalkToExpert/TalkToExpert.tsx` | `POST /public/forms/enquiry` |
| Job application | `ContactPage/JobApplicationForm.tsx` | `POST /public/forms/careers` |

Base URL: put the LMS API origin in an env var, for example `NEXT_PUBLIC_LMS_API_URL`.
Locally it is `http://localhost:4000`. Ask the backend team for the production URL.
Paths have no `/api` prefix.

## 1. Enquiry forms: `POST /public/forms/enquiry`

Send JSON. The field names are the inputs' existing `name` attributes, so you only add `formName`:

```ts
async function sendEnquiry(form: HTMLFormElement, formName: "contact" | "requirements" | "talk-to-expert" | "enquiry") {
  const body = { ...Object.fromEntries(new FormData(form)), formName };
  const res = await fetch(`${process.env.NEXT_PUBLIC_LMS_API_URL}/public/forms/enquiry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw data; // see "Responses" below
  return data;
}
```

Call it in each form's `onSubmit` (where the `TODO (backend)` comments are). Show the thank-you
message and reset the form only after it resolves.

| `formName` | Use in |
| --- | --- |
| `enquiry` | `EnquiryForm` (contact page) |
| `requirements` | `RequirementsForm` (home page) |
| `contact` | `ContactForm` |
| `talk-to-expert` | `TalkToExpert` |

### Fields

Only `formName`, `name` and `email` are required by the API. Empty strings (unselected
dropdowns, blank inputs) are fine: they are treated as "not sent". Any field **not** in this list
is rejected with `400`, so do not add extra fields without asking the backend team.

| Field | Notes |
| --- | --- |
| `formName` | **Required.** One of the four values above. |
| `name` | **Required.** Max 200 characters. |
| `email` | **Required.** Must be a valid email. |
| `countryCode` | For example `+91`. |
| `phone` | Digits, spaces, `-`, `(` and `)`, 5 to 20 characters. |
| `company` | |
| `lookingFor` | Home page and Talk to an Expert tab (`Services` / `Products`). |
| `interest` | Contact page tab (`service` / `product`). |
| `service` | |
| `product` | |
| `industry` | |
| `projectType` | |
| `location` | |
| `timeline` | Contact page. |
| `start` | Home page start timeline. |
| `budget` | The chosen label as shown, for example `₹5 – 20 Lakh` or `Not sure yet`. |
| `currency` | `INR` or `USD`, the hidden field from `CurrencyToggle`. Send it as it is. |
| `message` | Up to 5000 characters. |
| `requirements` | Talk to an Expert's message box. |
| `consent` | Checkbox value `"on"` (or `true`). |
| `captchaToken` | Turnstile token. Not stored. See [Captcha](#captcha-cloudflare-turnstile). |

What happens on submit: the enquiry is stored and a lead is created in the LMS. If the
same email or phone already has an open lead, the enquiry is added to that lead instead.
Sales then gets a Teams ping and an email, and the visitor gets an acknowledgement email.

## 2. Job application: `POST /public/forms/careers`

Send `multipart/form-data` (the form has a file), so post the `FormData` itself.
Do **not** set a `Content-Type` header; the browser adds it with the boundary:

```ts
const res = await fetch(`${process.env.NEXT_PUBLIC_LMS_API_URL}/public/forms/careers`, {
  method: "POST",
  body: new FormData(form),
});
```

The current form already posts the right names. Required: `role`, `experience`, `currentCtc`,
`expectedCtc`, `name`, `email`, `phone`, `location`, `notice`, `resume`.
Optional: `countryCode`, `profile`, `consent`. Add `captchaToken` as a multipart field next to `resume`.

| Field | Notes |
| --- | --- |
| `currentCtc`, `expectedCtc` | Number in LPA, 0 to 1000, up to 2 decimals (for example `6.5`). |
| `profile` | Must start with `http://` or `https://` if filled; may be empty. |
| `resume` | PDF, DOC or DOCX, at most 5 MB. |

On success the application is stored and emailed to HR with the resume attached.
If that email fails, nothing is stored and the API returns `500`. Ask the applicant to try again.

## Captcha (Cloudflare Turnstile)

Send the widget's token as `captchaToken` with every submit: in the JSON body for enquiries,
and as a multipart field for careers. A token works once and expires after 5 minutes, so get
a fresh one for every attempt, including a retry after an error.

The API checks the token with Cloudflare after the rate limit and field validation, and
before anything is stored. It accepts the submit only when Cloudflare says `success` and the
token was issued on one of our site's domains: `eicetechnology.com`, `www.eicetechnology.com`,
`newstaging.eicetechnology.com` or `developer.eicetechnology.com`, plus `localhost` outside
production. Tell the backend team before the website moves to another domain.

The server env decides how strict it is:

| Env var (API server only) | Meaning |
| --- | --- |
| `TURNSTILE_SECRET_KEY` | Secret key of the Turnstile widget. Never in code, git or the website. |
| `TURNSTILE_ENFORCE` | `true`: reject submits without a valid token (`403`/`503`). `false`: check and log, but accept. Each environment starts at `false` and moves to `true` once its website sends tokens. |
| `TURNSTILE_ALLOWED_HOSTNAMES` | Optional comma-separated list that replaces the domains above. |

Local testing (`http://localhost:4000`): the API uses Cloudflare's always-pass test secret with
`TURNSTILE_ENFORCE=true`. Use the test site key `1x00000000000000000000AA` on the website.
A submit without a token gets `403`, as it will in production.

## Responses

| Status | Body | What to show |
| --- | --- | --- |
| `201` | `{ "status": 200, "message": "Enquiry received", "enquiryId": "…" }`, or `"Application received"` with `applicationId` for careers. Check `res.ok`, not a specific status code. | The thank-you message. |
| `400` | `{ "message": ["email must be an email", …] }` | "Please check the highlighted fields". The browser's own validation should catch these first. |
| `403` | `{ "message": "Captcha check failed" }`: token missing, invalid, expired, already used or from another domain | "Please complete the verification and try again." Reset the widget for a new token. |
| `429` | Too many submissions from this IP | "Please wait a few minutes and try again." |
| `503` | `{ "message": "Captcha service unavailable" }`: Cloudflare could not be reached within 5 s | "Something went wrong, please try again." Nothing was stored. |
| `500` (enquiry) | `"Form stored, but email failed to send."` | The thank-you message: the enquiry is saved and the lead exists. |
| `500` (careers) | `"We could not send your application…"` | "Something went wrong, please try again." |

Rate limits: see the "Input validation, spam screening and rate limits" section below (5 per IP per 15 minutes across both forms, among others).

Swagger, with a "Try it out" button for both endpoints: `<API URL>/api/docs`, under **Public Forms**.

## Input validation, spam screening and rate limits

Applies to `POST /public/forms/enquiry` and `POST /public/forms/careers`. Order of checks: IP/session
rate limit, field validation, per-email limit, spam score, disposable-email check, Turnstile, email-domain
DNS check, then storing and mailing.

**Cleaning.** Every text field is trimmed, Unicode-normalised (NFC), and stripped of control and invisible
characters. Messages keep their line breaks. Unexpected fields are rejected (400).

**Fields.** `name` (max 80), `company` (max 120; required on every form except the contact page),
`email` (max 254) use the exact patterns of the website's `src/lib/validity.ts`. `budget` must be one of the
website's budget options and `formName` one of `contact`, `requirements`, `talk-to-expert`, `enquiry`
(the budget list lives in `src/public-forms/protection/known-values.ts`; keep it in step with the website).
`resume`: PDF/DOC/DOCX, at most 5 MB, checked on the server.

**Email.** The domain must have MX (or A/AAAA) records, otherwise `400 "This email domain cannot receive email"`.
A DNS timeout or error does not reject: the submission is accepted and held for review. Disposable providers
are flagged (default) or rejected, set with `FORM_DISPOSABLE_EMAIL_MODE`.

**Spam.** (Held enquiries are emailed to `FORM_REVIEW_TO`, or `PUBLIC_CONTACT_BCC` if unset.) Each submission gets a score and reasons (stored as `spamScore`, `spamReasons`). Clearly spam gets
a generic `400`; borderline submissions are stored with `needsReview = true` and are **not** sent to the sales
inbox, no lead is created, and no Teams message is posted. Admins list them with
`GET /form-submissions/website-enquiries?needsReview=true` and `GET /form-submissions/job-applications?needsReview=true`.
`POST /form-submissions/website-enquiries/:id/release` (admin) approves a held enquiry: it creates or attaches the lead, posts to Teams, sends the acknowledgement and the normal sales email, and clears `needsReview`. Held job applications have no release action: the resume is only in the review email, so forward it to HR by hand.
Thresholds and weights: `form-protection.config.ts`, env keys in `.env.example`.

**Optional website fields.** Send a hidden `contactPreferenceNote` field (honeypot, must stay empty), `formStartedAt`
(epoch ms when the form was shown) for the too-fast-fill check, and an `x-form-session` header (random id,
8 to 64 chars `A-Za-z0-9_-`) for the per-session limit. The website sends the first two; the
session check stays inactive until it sends the header.

**Limits** (all shared across both forms; the website must show the `429` message): 5 per IP per 15 minutes,
20 per IP per day, 3 per email per hour, 5 per session per 15 minutes, and 3 careers submits per IP per hour.
A `429` carries a `Retry-After` header in seconds.

**Enquiry email subject:** `<Service/Product>, <Budget> | <Company Name>` (line breaks removed, about 150
characters at most; the form name stands in when there is no service or product).
