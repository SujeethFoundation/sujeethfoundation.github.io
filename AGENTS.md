# Instructions for agents

Read README.md first. This repo follows, and holds, the [Sujeeth Foundation documentation standard](https://github.com/SujeethFoundation/sujeethfoundation.github.io/blob/main/docs/github.md).

- `docs/github.md` is the rule set for every repo in the org. `docs/dataverse.md` covers Dataverse, which has no repo. `docs/platform-architecture.md`, `docs/platform-data-model-and-portal.md` and `docs/business-architecture.md` describe what exists.
- Change a rule in `docs/github.md`, change `tools/docs_check.py` to match, then run it against a checkout of each repo before you merge.
- Every internal doc keeps `robots: "noindex"`, `skip: true` and a `Last verified: YYYY-MM-DD` line. Update the date only when you have checked the facts, not when you edit the wording.
- Docs hold names and locations. Never put secrets, connection strings or personal data in them.
- Exemptions to the standard go in `tools/docs_check.json` with a reason, and nowhere else.
- Run `python3 tools/docs_check.py .` before you open a pull request.
- Work with this org's GitHub repos directly: attach the repo to the session (`add_repo`), then use `git` and `gh`. Don't go through the YouSpot GitHub connector to read or search them.
