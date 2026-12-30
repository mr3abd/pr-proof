---
description: Prove a pull request works in the real running web app. Takes before/after screenshots and has an independent verifier judge them against the ticket without seeing the code.
argument-hint: <PR number or branch>
disable-model-invocation: true
---

# pr-proof: verify a pull request in the running app

Target: `$ARGUMENTS` (a PR number or a branch name). If it is empty, ask for it.

The capture script is `${CLAUDE_PLUGIN_ROOT}/scripts/capture.mjs`. Run it with `node` from the user's project folder. Everything it writes goes to `.pr-proof/` in that folder.

Before you write any file to `.pr-proof/` yourself, create `.pr-proof/.gitignore` containing the single line `*`, so git ignores the whole folder.

## Safety rules

These hold for the whole run.

- Before anything else, tell the user: do not run this against production or an app holding real customer data. Screenshots and API responses are saved to disk. If a URL they give is not localhost or an obvious test host, ask them to confirm it is safe before continuing.
- Ask separately before each push, each PR edit and each PR comment. One approval covers one action.
- If a case would create, change or delete data in the app (submit a form, click Save or Delete), show the user that case and ask before running it.
- Never ask for, read or store a password. Never open `.pr-proof/session.json`.
- Do not start the app or its databases, query a database, upload screenshots, investigate bugs or fix code. If the user wants one of those, say it is not supported yet.

## 1. Gather

1. Read the PR with `gh pr view <target> --json number,title,body,baseRefName,headRefName,closingIssuesReferences,url` and `gh pr diff <target>`.
2. Read each linked issue with `gh issue view`. If the PR names a ticket in another tracker, ask the user to paste the ticket text.
3. Find the acceptance criteria in the ticket. If there is no ticket, or it does not say what correct behaviour is, ask the user. Never guess the criteria and never derive them from the diff.
4. Save the ticket text, exactly as written, to `.pr-proof/ticket.md`.

## 2. Screen list

From the ticket and the diff, list the screens to check in three groups:

- **new**: screens that exist only after the change (captured after only)
- **changed**: screens the change alters (captured before and after)
- **still works**: nearby screens that must not change (captured before and after)

Show the list to the user with the path of each screen, and wait for their OK before capturing. Apply their corrections.

## 3. Set up

1. Ask for the URLs. The user starts the app themselves.
   - Two URLs: BEFORE (base branch) and AFTER (PR branch).
   - One URL: capture "before" first, then ask the user to switch the app to the PR branch and tell you when it is ready, then capture "after".
2. Write two case files (format below): `.pr-proof/cases-before.json` with the "changed" and "still works" screens, and `.pr-proof/cases-after.json` with the same cases plus the "new" screens.
3. Validate each file: `node ${CLAUDE_PLUGIN_ROOT}/scripts/capture.mjs validate .pr-proof/cases-before.json`. Fix every problem it lists.

If the script says Playwright is missing, show the user the exact install command it printed and stop until they have run it.

### Case file format

A JSON array. Each case:

```json
{
  "id": "orders-list",
  "path": "/orders",
  "steps": [
    { "click": "text=Filters" },
    { "fill": "#search", "value": "ada" },
    { "press": "Enter" },
    { "waitFor": ".results" },
    { "scroll": "footer" },
    { "shot": "filtered" }
  ],
  "fullPage": true,
  "record": "/api/orders"
}
```

- `id`: lowercase letters, digits and dashes. It becomes the file name.
- `path`: starts with `/`. It is appended to the base URL.
- `steps` (optional): run in order. Selectors are Playwright selectors. `shot` takes an extra screenshot named `<id>-<name>.png`. A final screenshot `<id>.png` is always taken.
- `fullPage` (optional): capture the whole scrollable page.
- `record` (optional): part of an API path. JSON responses whose path contains it are saved to `<id>.json`. Auth endpoints are never recorded.

## 4. Login

Only if the app needs it. Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/capture.mjs login <url>`. A visible browser opens. Tell the user to sign in there and then close the window. The session is saved to `.pr-proof/session.json` and reused by later captures. With two URLs on different hosts or ports, the session of one may not work on the other; if a capture reports "redirected to login", say so and ask the user how to proceed.

## 5. Capture

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/capture.mjs capture .pr-proof/cases-before.json --url <BEFORE> --label before
node ${CLAUDE_PLUGIN_ROOT}/scripts/capture.mjs capture .pr-proof/cases-after.json --url <AFTER> --label after
```

Each run replaces the folder of its label (`.pr-proof/before/` or `.pr-proof/after/`) and writes a `results.json` there.

The script exits non-zero when any case has findings: a 5xx response, a failed step, a 4xx page, or a redirect to login. Report every finding to the user as it is printed. Do not hide findings, do not rerun silently, and do not change a case just to make a finding go away. A finding in "before" may be expected (the bug being fixed); a finding in "after" is a result to report.

## 6. Verify

Start the `pr-proof:verifier` agent. Its prompt must contain ONLY:

1. The ticket text from `.pr-proof/ticket.md`, quoted in full.
2. The screenshot files, as absolute paths, each with a neutral caption: the case id and "before" or "after". Example: `orders-list, after: /abs/path/.pr-proof/after/orders-list.png`.
3. The recorded response files (`.pr-proof/<label>/<id>.json`), as absolute paths with the same kind of caption.
4. The cases written as numbered questions, in the ticket's wording. Examples: "Does the orders list show a Status column for every order, as the ticket requires?" and "Is the About page the same before and after?"

Never give the verifier the diff, file names from the code, the PR title or description, capture findings phrased as conclusions, or your own opinion of whether the change works. Do not hint at the expected answer. Write the questions before you look at the screenshots yourself.

Take the verifier's verdicts as they are. Do not upgrade a FAIL or a CANNOT TELL. If you disagree with a verdict, report both views to the user.

## 7. Report

Write `.pr-proof/report.md`:

- the PR and the ticket it was checked against
- a before/after table: one row per case with its group (new, changed, still works) and links to both screenshots
- each question with its verdict (PASS, FAIL, CANNOT TELL), the quoted evidence and the reason
- the verifier's "Other problems"
- every capture finding
- what was not checked

Then draft a "Testing" section for the PR: what was checked, the verdicts, and a line saying the screenshots are stored locally in `.pr-proof/` and must be attached to the PR by hand. Show the user the exact text. Edit the PR only after they approve that exact text, and append to the existing PR body instead of replacing it. If they change the text, show the new version and ask again.
