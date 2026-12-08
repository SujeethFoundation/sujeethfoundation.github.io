---
robots: "noindex"
skip: true
---

# Sujeeth Foundation GitHub documentation standard

Last verified: 2026-12-08, against the nine repos in the SujeethFoundation org. This doc records names, locations and rules only. Secret values never go in it, and `noindex` is not access control: everything in a public repo is readable.

Companion docs: [dataverse.md](dataverse.md) (the Dataverse side, which has no repo), [platform-architecture.md](platform-architecture.md) (what exists and how it connects).

## What this doc is for

Each repo documents itself the same way, and one script checks it. This doc holds the rules. [`tools/docs_check.py`](../tools/docs_check.py) enforces them, and [`.github/workflows/docs-check.yml`](../.github/workflows/docs-check.yml) runs it in every repo from this repo's `main` branch. Change a rule here and every repo sees it on its next run.

## Where documentation lives

| Layer | Lives in | Covers |
|---|---|---|
| Cross-repo standards | This repo, `docs/` | These rules, the Dataverse contracts and seams |
| Platform map | This repo, `docs/` | The repo list, Azure apps, data model, business model |
| One repo | That repo's `README.md` | What it does, how to run, test and deploy it, its settings, its seams |
| History | `CHANGELOG.md` in the repo | Release notes, once the README would otherwise carry them |

The repo list lives in one place, [platform-architecture.md](platform-architecture.md). A README links to it and does not copy it.

## What every repo must have

The rule ids are what [`tools/docs_check.json`](../tools/docs_check.json) uses for exemptions.

| Rule | Requirement |
|---|---|
| `readme` | `README.md` at the root |
| `standard-link` | The README links to this doc |
| `sections` | README headings for Settings (when the code reads settings), Run locally, Deploy, Tests and Seams (apps only; the website repo is exempt by kind) |
| `links` | Every relative Markdown link resolves |
| `settings` | Every setting the code reads by literal name appears in a `.md` file in the repo |
| `example-settings` | A repo that reads settings ships an example settings file, with names and no values |
| `agents` | `AGENTS.md` that links to this doc |
| `tests-exist` | At least one test file (an `npm test` that only prints a message does not count) |
| `tests-in-ci` | A workflow runs the tests |
| `docs-in-ci` | A workflow calls `docs-check.yml` |
| `internal-docs` | Website repo only: each internal doc has `robots: "noindex"`, `skip: true` and a `Last verified: YYYY-MM-DD` line no older than 90 days |

## README contract

Open with one paragraph: what this repo does, who calls it and what it calls. Then these sections, in any order:

- **Settings.** A table with the setting name, whether it is required, what it does, and its default. Names only; values never. A setting whose name is built at run time, such as `PAYMENTS_{DEV|TEST|PROD}_*`, is documented as a pattern with its suffixes listed.
- **Run locally.** From a clean checkout to a working local app. Name the example settings file.
- **Tests.** The command and what it covers. Say what is mocked.
- **Deploy.** Where it runs, which workflow deploys it, and what to check afterwards.
- **Seams.** The repo's connections, in the form below.

Replace the copy of the platform block (the "Platform architecture" section with the repo table) with these lines, so a change to the repo list is one edit:

```markdown
## Documentation

This repo follows the [Sujeeth Foundation documentation standard](https://github.com/SujeethFoundation/sujeethfoundation.github.io/blob/main/docs/github.md).
The platform map is in the [platform architecture doc](https://github.com/SujeethFoundation/sujeethfoundation.github.io/blob/main/docs/platform-architecture.md).
```

### Seams section

List every connection this repo has with something else, one row each:

| Direction | Other side | How | Contract lives in |
|---|---|---|---|
| Called by | The thing that calls this repo | Route, trigger or webhook | The file or doc that defines the shape |
| Calls | What this repo calls | Route, SDK or connector | The file or doc that defines the shape |

"Contract lives in" names a file or doc you can open. If the contract exists only in someone's head, write that down as a gap in the row.

## Contracts and seams between repos

A contract is a shape two parts agree on: a route, a payload, a table, a setting. A seam is the place where one part meets another, and where a change on one side breaks the other without a build failing. These are the ones that exist today. Update this table in the same pull request that changes one.

| Seam | Contract | Lives in | Breaks when |
|---|---|---|---|
| `mcp` reads the ontology | Slim catalog `/api/ontology/catalog`, version 2, with ETag and 304; `feelings_api_edges`, `feeling_intents`, `domains`, `quick_links` | `ontology/CHANGELOG.md` (Version 1.15.15), `mcp` `expand_feelings_edges` | `ontology` ships a catalog version before `mcp` can read it. Deploy `mcp` first |
| `mcp` calls the Feelings API | `POST /api/ontology/feelings/resolve` | `ontology/README.md` | The response shape changes. The MCP says so and does not cache the failure |
| `websearch` reads the ontology | `/api/ontology/crawl-manifest`, `/api/ontology/search-manifest` | `ontology/README.md` | A domain leaves the approved list while its pages stay indexed |
| `mcp` calls `websearch` and `wikisearch` | Matched concepts and approved domains in, ranked chunks out | `mcp/README.md`, `websearch/README.md`, `wikisearch/README.md` | A concept id changes in the ontology |
| `chat` copies the ontology | `ontology_copy.py`, nightly 08:00 UTC | `chat/README.md` (Ontology copy) | The ontology file shape changes |
| `chat` calls the Foundry agent | Agent `Sujeeth-Foundation-Web`, tools: Career Compass MCP and the Dataverse connector | `chat/README.md`, [platform-architecture.md](platform-architecture.md) | The agent's tool list changes in Foundry, which is not in any repo |
| Site calls `chat` | `/api/chat`, SSE | `chat/README.md`, `js/sujeeth-chat-widget.js` | Origin or CORS settings (`CHAT_*`) drift from the site's hosts |
| Course player calls `payments` | `POST /api/checkout`, checkout status route | `payments/README.md`, [course-player.md](course-player.md) | The player's `data-payments-url` or the allowlisted origins drift |
| `wikisearch` listens to GitHub | `gollum` webhook rebuilds the index | `wikisearch/README.md` | The webhook is removed from the wiki settings |
| Power Automate calls `shortener` | `POST /api/shorten`, function key, `connector/openapi.json` | `shortener/README.md` | The route changes and the custom connector is not re-imported |
| Power Automate calls `acs-sms-bot` | `SendSMS` body `{ to, message }`, function key | `acs-sms-bot/readme.md` | The body changes; Quick Tasks in the admin app break |
| `payments` and the Dataverse application user | Tables, columns, option values | [dataverse.md](dataverse.md) | A column or option value is renamed in a solution |

Seams this table does not cover are gaps. Add the row when you find one.

## Tests and CI

- A repo that deploys code runs its tests in the workflow that deploys it, before the deploy step.
- Tests mock the outside world (PayPal, Dataverse, Azure OpenAI). Say so in the README.
- Every repo calls the shared docs check. Add this as `.github/workflows/docs.yml`:

```yaml
name: docs
on: [pull_request, push]
jobs:
  docs:
    uses: SujeethFoundation/sujeethfoundation.github.io/.github/workflows/docs-check.yml@main
```

## AGENTS.md

Every repo has an `AGENTS.md` so an AI agent that opens the repo learns the rules before it changes anything. Start from this and add what is true of the repo:

```markdown
# Instructions for agents

Read README.md first. This repo follows the [Sujeeth Foundation documentation standard](https://github.com/SujeethFoundation/sujeethfoundation.github.io/blob/main/docs/github.md).

- Change a setting in code, change the README Settings table in the same commit. Names only, never values.
- Change a route, payload or table another part depends on, update the README Seams section and the seam table in the standard.
- Run the tests and `python3 tools/docs_check.py` from a checkout of the website repo before you open a pull request.
- Never commit secrets, connection strings or personal data.
```

## Licensing

The standard does not require a license. Each repo's owner chooses one, or none, and says so in the repo. Do not add a license to a repo to satisfy this standard.

## Exemptions

A repo can skip a rule only through `tools/docs_check.json` in this repo, with the rule id and a reason a reader can judge. An exemption in any other file does not count. Review the list when you review this doc.

## Changing this standard

Change the rule here, change `tools/docs_check.py` to match, and run it against all nine repos before you merge. Then every repo's pull request shows the new rule on its next run.
