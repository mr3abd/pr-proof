# pr-proof

A Claude Code plugin that proves a pull request works in the real running web app.

It opens your app in a browser, takes screenshots before and after the change, and hands them to an independent verifier agent. The verifier gets the ticket and the screenshots, never the code, and answers one question per requirement: PASS, FAIL or CANNOT TELL, with the text it saw on screen as evidence.

It works with any web app, in any language or framework. You start the app; pr-proof only looks at it.

## Why a separate verifier

The agent that wrote or read the code already believes the change works. The verifier has only the `Read` tool, sees only the ticket, the screenshots and the recorded API responses, and is told to answer CANNOT TELL instead of guessing.

## Install

You need Claude Code, Node.js 18 or newer, and the GitHub CLI (`gh`) signed in.

```
claude plugin marketplace add mr3abd/pr-proof
claude plugin install pr-proof@pr-proof
```

The capture script needs Playwright. In the project you want to check, run:

```
mkdir -p .pr-proof && echo '*' > .pr-proof/.gitignore && npm install --prefix .pr-proof playwright && .pr-proof/node_modules/.bin/playwright install chromium
```

This puts Playwright inside `.pr-proof/`, which git ignores, so it does not touch your project's own dependencies. If you skip this step, the script prints the same command and stops.

## A 5-minute example

Say PR 42 adds a Status column to the orders page.

1. Start your app twice: the base branch on `http://localhost:3000` and the PR branch on `http://localhost:3001`. With only one copy, see "One URL" below.
2. In Claude Code, inside the project, run:

   ```
   /pr-proof:verify 42
   ```

3. Claude reads the PR and its linked issue. If there is no ticket or no acceptance criteria, it asks you what correct behaviour is.
4. Claude shows the screens it plans to check, in three groups: **new**, **changed** and **still works** (nearby screens that must not change). Correct the list, then approve it.
5. Give the two URLs. If the app needs a login, a browser window opens: sign in, then close the window.
6. Claude captures the screens, starts the verifier and writes `.pr-proof/report.md` with a before/after table and every verdict.
7. Claude drafts the PR description and shows it to you. It edits the PR only after you approve that exact text.

## The PR description

The draft has these sections:

- **Summary**: the product view. The ticket, the problem and what a user now sees.
- **Fix**: the technical view. What changed in each file and why, the decisions a reviewer might question, a product flow and a data flow diagram, and the changed files by layer.
- **Risk**
- **Testing**: how the app was run, a table with one row per case (result and evidence), before/after screenshots side by side, new behaviour, screens that still work, what was not checked, and the tests and lint commands that were really run.
- **Rollback plan**

The results in the Testing table come only from the verifier. A FAIL or CANNOT TELL is never dropped or softened.

To show screenshots inside the PR, Claude asks first, then pushes only the screenshots you agreed on to a branch named `pr-proof/pr-<number>` in the same repository and links them from the description. Delete that branch when the PR is merged. If you say no, the draft lists the files to attach by hand.

**One URL.** Claude captures "before", asks you to switch the app to the PR branch, then captures "after".

## The case file

Claude writes the case files for you, but you can edit them. A case file is a JSON array:

```json
[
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
]
```

| Key | Required | Meaning |
| --- | --- | --- |
| `id` | yes | Lowercase letters, digits and dashes. Used as the file name. |
| `path` | yes | Starts with `/`. Added to the base URL. |
| `steps` | no | Actions run in order, one per object: `click`, `fill` (with `value`), `press`, `waitFor`, `scroll`, `shot`. Selectors are Playwright selectors. |
| `fullPage` | no | `true` captures the whole scrollable page. |
| `record` | no | Part of an API path. JSON responses whose path contains it are saved next to the screenshot. |

`shot` takes an extra screenshot named `<id>-<name>.png`. A final screenshot `<id>.png` is always taken.

You can run the script yourself:

```
node capture.mjs validate cases.json
node capture.mjs login http://localhost:3000
node capture.mjs capture cases.json --url http://localhost:3000 --label before
```

`validate` checks the whole file and prints every problem at once. `capture` exits non-zero when any case has a finding: a 5xx response, a 4xx page, a failed step, or a redirect to the login page.

## Privacy

- Screenshots, API responses and the report stay on your machine in `.pr-proof/`. The only upload is the screenshots you approve for the PR description. They go to a branch of the same repository, so everyone who can read the repository can see them, and on a public repository that is everyone. API responses, the session and the report are never uploaded.
- The folder and its files are readable by your user only. The script refuses to write unless git ignores the folder.
- Login happens in a visible browser that you control. pr-proof never asks for, reads or stores a password. It saves the browser session (cookies) in `.pr-proof/session.json`; delete that file when you are done.
- Responses from login, session, token, password, OTP and OAuth endpoints are never recorded, even when `record` matches them. The filter blocks more than it needs to, so a path such as `/api/hotspots` (it contains "otp") is also skipped and reported.
- Claude reads the screenshots and recorded responses to verify them, so their content is sent to the model. **Do not run pr-proof against production or an app holding real customer data.**

## Limits

- **No database check.** pr-proof compares the screen with the API responses and the ticket. If the API and the screen agree but both are wrong (for example, both show a total that was saved incorrectly), it can miss the bug.
- It judges what is visible in a screenshot. It does not see hover states, animations, timing, emails or background jobs unless a case captures a screen that shows their result.
- The verifier is a language model. It can misread a screenshot. Its quoted evidence is there so that you can check it quickly.
- One browser (Chromium) at one size (1280 x 800). No mobile or cross-browser checks.
- A saved session may not work across two different hosts or ports. The capture reports "redirected to login" when that happens.

## Not supported yet

- Starting the app or its databases
- Database queries
- Bug investigation mode
- Automatic fixes
- CI integration

## Development

```
node --test plugins/pr-proof/scripts/
claude plugin validate .
claude plugin validate plugins/pr-proof
```

## License

MIT. See [LICENSE](LICENSE).
