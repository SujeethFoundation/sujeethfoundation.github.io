---
robots: "noindex"
skip: true
---

# Sujeeth Foundation Dataverse documentation standard

Last verified: 2026-11-26. The facts here come from [platform-data-model-and-portal.md](platform-data-model-and-portal.md) and the READMEs of `payments`, `chat`, `shortener` and `acs-sms-bot`. They have not been re-read from the environment since. The structure and rules were written on 2026-12-08. Names and locations only; secret values never go in this doc.

Companion docs: [github.md](github.md) (how repos document themselves), [platform-architecture.md](platform-architecture.md).

## What this doc is for

The Dataverse side of the platform has no repo. Base Camp, circles, book requests, surveys, credentials and the Career Ascent course ship as Dataverse solutions, and the solution is the source of truth. Nothing builds or lints it, so this doc has to carry what a repo's README and tests would. It says what the environment is, which contracts other code depends on, and where the seams are.

Rules that apply to code repos are in [github.md](github.md). A code repo that reads or writes Dataverse names the tables and columns it depends on in its README Seams section and links here.

## Environment

| | Prod | Dev |
|---|---|---|
| Environment | The Foundation's Dataverse environment | "Portal Dev", a sandbox |
| Power Pages site | "Program Portal" at `portal.sujeeth.org` | Its own Power Pages site |
| Solutions | All seven Foundation solutions, managed | Where changes are made |
| Who changes it | Solution import only | Direct edits |

Current practice, from the data model doc: a change goes from Dev to Prod by solution export and import. Nobody edits a managed solution in Prod. Two unmanaged solutions, Alerts and Environment, sit beside the seven managed ones.

The solution list, versions, install dates and contents are in [platform-data-model-and-portal.md](platform-data-model-and-portal.md) and are not copied here. Update that table when a version ships.

## Rules for the Dataverse side

1. **Dev first.** Make the change in Portal Dev, test it, export the solution, import it to Prod.
2. **Bump the version, update the doc.** When a solution version ships to Prod, update its row in the data model doc (version, install date, contents) and its `Last verified` date, in the same sitting.
3. **Mark what you did not read.** A fact taken from a name or an install date, and not from the solution's components, is marked "inferred" until someone opens the solution.
4. **Name new things with `suj_`.** Existing exceptions are contracts now and keep their names: `mshied_scholarship` (the Partnership table), `mshied_academicperiod`, `mshied_program`, and `tsj_discountamount` on `suj_paymentcoupon`. Renaming any of them breaks code.
5. **Record option values as integers.** Code stores and compares the integer, not the label.
6. **Check a contract before you change it.** Look in the tables below. If code depends on it, change the code and this doc in the same release, with the order stated.

## Contracts

A contract is something other code depends on. Changing one without changing the other side breaks it without any build failing.

| Contract | Depends on it | Detail |
|---|---|---|
| Course and coupon reads | `payments` | `suj_price`; coupon `tsj_discountamount`; `suj_timesused` on coupons, which `payments` writes |
| Enrollment writes | `payments` | Lookup navigation names `suj_Learner` and `suj_Online_Course` (in `payments/src/lib/dataverse.ts`) must match the environment's metadata, or Dataverse answers "undeclared property" |
| Payment issue log | `payments` | The application user needs Create and Read on `suj_paymentissue` in every environment that takes payments. A failed write is logged and the webhook still answers 200 |
| Application user rights | `payments` | Read courses, coupons and enrollments; write enrollments and `suj_timesused` |
| Book request status | Admin app, portal lists | Submitted `924720000`, Shipped `924720001`, Cancelled `924720002` |
| Enrollment access status | Course player, `payments` | Active `100000000`, Refunded `100000001`, Revoked `100000002` |
| Certificate award status | Credentials pages | Available `100000000`, Issued `100000001`, Revoked `100000002` |
| Web API tables and fields | Course player (`js/sujeeth-course-player.js`) | `Webapi/<table>/enabled` and `Webapi/<table>/fields` site settings for `suj_onlinecourse`, `suj_onlinecoursesection`, `suj_onlinecourseactivity`, `suj_onlinecourseactivityprogress`, `suj_onlinecourseenrollment`, `suj_certificate`, `suj_certificateaward`, and `contact` (`contactid,fullname` only) |
| Site settings | Course player | `OnlineCourse/CareerAscentID`, `OnlineCourse/PaymentsUrl` (`https://payments.sujeeth.org/api`) |
| Portal CSP | Course player, chat widget | `https://www.sujeeth.org` in `script-src` |
| Backend App User role | `chat`, `payments`, `shortener` and the other backend apps | One security role for all backend apps. Per the Nov 2026 decisions: staff roles are org-level, Send Email as Another User is granted, and the MCP connector stays on its own identity and is not moved to this role. Confirm against Portal Dev before relying on this |
| Power Automate flows | `shortener`, `acs-sms-bot` | Flows call `POST /api/shorten` and `SendSMS` with function keys. The shortener connector is in the Custom Connectors solution |

## Seams

A seam is where Dataverse meets something that does not move with it. These are the ones that exist today.

| Seam | Other side | What drifts |
|---|---|---|
| Web API fields list | Course player | A column the player needs is added to the table and not to the `fields` setting. The player fails on the portal and not locally |
| Option values | `payments`, player, admin app | Code holds the integers as constants. A new option value in a solution is unknown to code |
| Navigation property names | `payments` | A relationship is renamed or recreated in a solution. Writes fail at run time |
| Graph concept to table | Ontology (`dataverse-mappings`, `schema-gaps` routes) | The pairing is by name, and nothing enforces it. A new table has no concept, and a renamed table keeps its old one. Today the online course, certificates and coupons have no concept |
| Portal CSS | `css/powerpages/` in the website repo | The repo copy and the Power Pages web file differ. Neither is checked against the other |
| Dev and Prod | Solutions | A change made directly in Prod is lost on the next import, or an unmanaged layer hides the managed one |
| Texting replies | `acs-sms-bot` `RelayReply` | A mentor's reply goes to one phone and is not written back to the substitute request |
| Foundry connection | `chat` agent | The Dataverse connector `Sujeeth-Foundation-Back-End` is configured in Foundry, and no repo records it |

## What is checked, and by whom

Nothing here is checked by a build. Two things are checked automatically: this doc and the data model doc must keep `robots: "noindex"`, `skip: true` and a `Last verified` date no older than 90 days ([github.md](github.md), rule `internal-docs`).

The rest depends on a person. When you ship a solution, change a contract or find a seam that is not in these tables, update this doc.

## Open choice

If the contracts above are to be checked by a build, the solutions need to be in Git. Exporting each solution unpacked into a `dataverse` repo would let `docs_check.py` compare table names, columns, option values and the Web API settings against this doc, and would give every solution change a pull request. Until that exists, this doc is the only record, and it is only as current as its `Last verified` date.
