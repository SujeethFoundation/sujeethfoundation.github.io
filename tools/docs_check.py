#!/usr/bin/env python3
"""Documentation standard check for every Sujeeth Foundation repo.

The standard itself is docs/github.md in the website repo. This script is the
enforcement half: it lives here, and every other repo runs it from this repo's
main branch through .github/workflows/docs-check.yml, so the rules cannot go
out of date in one repo and not another.

  python3 tools/docs_check.py [--repo NAME] [--config FILE] [PATH]

PATH is the repo to check (default: the current folder). The repo name defaults
to the folder name. Exit code 1 if any rule fails and is not exempted.

Rules (ids are what an exemption names):
  readme            the repo has a README
  standard-link     the README links to docs/github.md
  sections          the README has Settings (when code reads settings), Run locally,
                    Deploy, Tests and Seams sections (apps only)
  links             every relative link in the Markdown resolves
  settings          every setting the code reads by literal name appears in a .md file
  example-settings  a repo that reads settings ships an example settings file
  agents            AGENTS.md exists and links to docs/github.md
  tests-exist       an app has at least one test file
  tests-in-ci       a workflow runs the tests
  docs-in-ci        a workflow calls the shared docs check
  internal-docs     (website repo) each internal doc has noindex, skip and a Last verified date
                    (drafts listed in draft_docs need noindex and skip only)

Limits, on purpose: it sees only settings named by a string literal
(os.environ.get("X"), process.env["X"], process.env.X). Names built at run time,
such as PAYMENTS_{DEV|TEST|PROD}_*, are not seen; document those as a pattern.
Exemptions live only in tools/docs_check.json in the website repo, each with a reason.
"""
import argparse
import datetime
import json
import os
import re
import subprocess
import sys
from urllib.parse import unquote

STANDARD_MARK = 'sujeethfoundation.github.io/blob/main/docs/github.md'
WEBSITE_REPO = 'sujeethfoundation.github.io'
SKIP_DIRS = {'.git', 'node_modules', '_site', '.venv', 'venv', '__pycache__', 'dist',
             '.pytest_cache', '.python_packages', '.vscode', 'bin', 'obj'}
CODE_EXT = ('.py', '.js', '.mjs', '.cjs', '.ts')
# Settings the platform sets for every app; the repo does not document these.
PLATFORM_PREFIXES = ('WEBSITE_', 'WEBSITES_', 'FUNCTIONS_', 'AzureWebJobs', 'APPLICATIONINSIGHTS_',
                     'GITHUB_', 'AZURE_FUNCTIONS_', 'SCM_', 'ENABLE_ORYX', 'RUNNER_', 'PYTHON')
PLATFORM_EXACT = {'CI', 'HOME', 'PATH', 'PORT', 'PWD', 'USER', 'TEMP', 'TMP', 'TZ', 'NODE_ENV', 'DEBUG'}
SECTIONS = {
    'Settings': r'settings|configuration',
    'Run locally': r'run (and test )?locally|local (setup|development)',
    'Deploy': r'deploy|hosting',
    'Tests': r'tests?\b|test checklist|run and test locally',
    'Seams': r'seams?\b|contracts?\b|how it fits',
}
TEST_IN_CI = re.compile(r'pytest|unittest|npm (run )?test|npm t\b|jest|vitest|node --test')
ENV_PATTERNS = [
    re.compile(r'os\.environ\.get\(\s*[\'"]([A-Za-z][A-Za-z0-9_]{2,})[\'"]'),
    re.compile(r'os\.getenv\(\s*[\'"]([A-Za-z][A-Za-z0-9_]{2,})[\'"]'),
    re.compile(r'os\.environ\[\s*[\'"]([A-Za-z][A-Za-z0-9_]{2,})[\'"]'),
    re.compile(r'process\.env\.([A-Za-z][A-Za-z0-9_]{2,})'),
    re.compile(r'process\.env\[\s*[\'"]([A-Za-z][A-Za-z0-9_]{2,})[\'"]'),
]


def files_in(root):
    out = []
    for d, dirs, names in os.walk(root):
        dirs[:] = [x for x in dirs if x not in SKIP_DIRS]
        for n in names:
            out.append(os.path.relpath(os.path.join(d, n), root))
    return sorted(out)


def read(root, rel):
    try:
        with open(os.path.join(root, rel), encoding='utf-8', errors='ignore') as f:
            return f.read()
    except OSError:
        return ''


def is_test(rel):
    p = rel.replace('\\', '/').lower()
    name = p.rsplit('/', 1)[-1]
    return (re.search(r'(^|/)(tests?|__tests__)/', p) is not None or name.startswith('test_')
            or '.test.' in name or name.endswith('_test.py') or name == 'conftest.py')


def strip_code(md):
    md = re.sub(r'```.*?```', '', md, flags=re.S)
    return re.sub(r'`[^`\n]*`', '', md)


def headings(md):
    return [m.group(2).strip() for m in re.finditer(r'^(#{1,6})\s+(.*)$', strip_code(md), flags=re.M)]


def check(root, repo, config):
    files = files_in(root)
    md_files = [f for f in files if f.lower().endswith('.md')]
    results = []  # (rule, ok, message)

    def add(rule, ok, msg=''):
        results.append((rule, ok, msg))

    kind = 'site' if os.path.exists(os.path.join(root, '_config.yml')) else 'app'
    readme = next((f for f in files if f.lower() == 'readme.md'), None)
    readme_text = read(root, readme) if readme else ''

    add('readme', bool(readme), '' if readme else 'no README.md')
    add('standard-link', STANDARD_MARK in readme_text,
        f'README must link to the documentation standard (docs/github.md in {WEBSITE_REPO})')

    # settings the code reads
    used = {}
    for f in files:
        if f.lower().endswith(CODE_EXT) and not is_test(f):
            text = read(root, f)
            for pat in ENV_PATTERNS:
                for name in pat.findall(text):
                    if name in PLATFORM_EXACT or name.startswith(PLATFORM_PREFIXES):
                        continue
                    used.setdefault(name, f)
    all_md = '\n'.join(read(root, f) for f in md_files)

    # sections
    if kind == 'app':
        hs = headings(readme_text)
        missing = []
        for label, rx in SECTIONS.items():
            if label == 'Settings' and not used:
                continue
            if not any(re.search(rx, h, flags=re.I) for h in hs):
                missing.append(label)
        add('sections', not missing, 'README has no heading for: ' + ', '.join(missing))

    # links
    broken = []
    for f in md_files:
        for target in re.findall(r'\]\(([^)\s]+)', strip_code(read(root, f))):
            t = target.split('#')[0]
            if not t or t.startswith(('http:', 'https:', 'mailto:', '/', '{{', '<')):
                continue
            path = os.path.normpath(os.path.join(root, os.path.dirname(f), unquote(t)))
            if not os.path.exists(path):
                broken.append(f'{f} -> {target}')
    add('links', not broken, 'broken relative links: ' + '; '.join(broken[:8]))

    # settings documented
    undocumented = sorted(n for n in used if n not in all_md)
    add('settings', not undocumented,
        f'{len(undocumented)} setting(s) read by code but in no .md file: ' + ', '.join(undocumented[:25]))

    if used:
        has_example = any(re.search(r'example|sample', f, flags=re.I) and
                          not f.lower().endswith(('.md', '.py', '.js', '.ts')) for f in files)
        add('example-settings', has_example, 'code reads settings but no *example* settings file ships')

    agents = next((f for f in files if f.lower() == 'agents.md'), None)
    add('agents', bool(agents) and STANDARD_MARK in read(root, agents),
        'AGENTS.md missing' if not agents else 'AGENTS.md must link to docs/github.md')

    workflows = [f for f in files if f.replace('\\', '/').startswith('.github/workflows/')]
    wf_text = '\n'.join(read(root, f) for f in workflows)
    if kind == 'app':
        test_files = [f for f in files if is_test(f) and f.lower().endswith(CODE_EXT)]
        add('tests-exist', bool(test_files), 'no test files (a placeholder npm test script does not count)')
        add('tests-in-ci', bool(TEST_IN_CI.search(wf_text)), 'no workflow runs the tests')
    add('docs-in-ci', 'docs-check.yml' in wf_text or 'docs_check.py' in wf_text,
        'no workflow calls the shared docs check (.github/workflows/docs-check.yml)')

    # website repo only: internal docs
    if repo == WEBSITE_REPO:
        bad = []
        today = datetime.date.today()
        drafts = set(config.get('draft_docs', []))
        for rel in config.get('internal_docs', []) + sorted(drafts):
            text = read(root, rel)
            if not text:
                bad.append(f'{rel}: missing')
                continue
            fm = re.match(r'---\n(.*?)\n---', text, flags=re.S)
            front = fm.group(1) if fm else ''
            if not re.search(r'^robots:\s*["\']?noindex', front, flags=re.M):
                bad.append(f'{rel}: front matter lacks robots: "noindex"')
            if not re.search(r'^skip:\s*true', front, flags=re.M):
                bad.append(f'{rel}: front matter lacks skip: true')
            m = re.search(r'Last verified:\s*(\d{4}-\d{2}-\d{2})', text)
            if rel in drafts:
                continue  # a draft is checked for noindex and skip only
            if not m:
                bad.append(f'{rel}: no "Last verified: YYYY-MM-DD" line')
            elif (today - datetime.date.fromisoformat(m.group(1))).days > config.get('max_age_days', 90):
                bad.append(f'{rel}: last verified {m.group(1)}, older than {config.get("max_age_days", 90)} days')
        add('internal-docs', not bad, '; '.join(bad))
    return results


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('path', nargs='?', default='.')
    ap.add_argument('--repo', help='repo name (default: folder name)')
    ap.add_argument('--config', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'docs_check.json'))
    ap.add_argument('--json', action='store_true', help='print results as JSON')
    args = ap.parse_args()

    root = os.path.abspath(args.path)
    repo = args.repo or os.path.basename(root)
    try:
        with open(args.config, encoding='utf-8') as f:
            config = json.load(f)
    except (OSError, ValueError) as e:
        print(f'cannot read {args.config}: {e}', file=sys.stderr)
        return 2
    exempt = config.get('exempt', {}).get(repo, {})

    results = check(root, repo, config)
    failed = 0
    rows = []
    for rule, ok, msg in results:
        if ok:
            status = 'ok'
        elif rule in exempt:
            status, msg = 'exempt', f'{msg} [exempt: {exempt[rule]}]'
        else:
            status = 'FAIL'
            failed += 1
        rows.append({'rule': rule, 'status': status, 'detail': '' if ok else msg})
    if args.json:
        print(json.dumps({'repo': repo, 'failed': failed, 'results': rows}, indent=2))
    else:
        print(f'docs check: {repo}')
        for r in rows:
            print(f"  {r['status']:<6} {r['rule']}" + (f"  {r['detail']}" if r['detail'] else ''))
        print(f'  {failed} failing' if failed else '  all rules pass')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
