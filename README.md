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

**One URL.** Claude captures "before", asks you to switch the app to the PR branch, then captures "after".

## The PR description

The draft has these sections:

- **Summary**: the product view. The ticket, the problem and what a user now sees.
- **Fix**: the technical view. What changed in each file and why, the decisions a reviewer might question, a product flow and a data flow diagram, and the changed files by layer.
- **Risk**
- **Testing**: how the app was run, a table with one row per case (result and evidence), before/after screenshots side by side, new behaviour, screens that still work, what was not checked, and the tests and lint commands that were really run.
- **Rollback plan**

The results in the Testing table come only from the verifier. A FAIL or CANNOT TELL is never dropped or softened.

To show screenshots inside the PR, Claude asks first, then pushes only the screenshots you agreed on to a branch named `pr-proof/pr-<number>` in the same repository and links them from the description. Delete that branch when the PR is merged. If you say no, the draft lists the files to attach by hand.

## A real example

This is a real run on [Agent Stand-Up](https://github.com/mr3abd/agent_standup), an open-source Rails app, with its seeded demo data.

**The ticket.** [Issue #15](https://github.com/mr3abd/agent_standup/issues/15) asks the Alerts page to show how many alerts are listed:

1. Above the list, show "N alerts", or "1 alert" when there is exactly one.
2. The number follows the filters. With Status set to "All", it counts every alert in the list.
3. When no alerts are listed, no count is shown.
4. The Stand-ups page does not change.

**The change.** [Pull request #16](https://github.com/mr3abd/agent_standup/pull/16) adds one line to one view.

**The run.** The app was started twice, `main` on port 4201 and the PR branch on port 4202, and then:

```
/pr-proof:verify 16
```

1. Claude read the PR, its diff and issue #15 with `gh`.
2. It proposed 14 screens: the Alerts page with each value of the Status, Kind and Severity filters as "changed", and the Stand-ups page as "still works".
3. The app needs a login, so a browser window opened. The developer signed in and closed it. The saved session worked for both copies.
4. Capture ran on each side:

   ```
   ok   before/alerts-default
   ok   before/alerts-status-all
   ...
   ok   before/standups

   14 of 14 cases clean. Output: .pr-proof/before/
   ```

5. The verifier was started. Its whole prompt was the issue text, the 28 screenshot paths with captions such as `alerts-status-all, after`, and six questions:

   ```
   1. In each "after" Alerts screenshot where alerts are listed, does the page show,
      above the list of alerts, the number of alerts listed, written as "N alerts"?
      For each such screenshot, state the number shown and the number of alert cards
      you count in the list.
   2. Is there an "after" Alerts screenshot where exactly one alert is listed, and if
      so, is the number written as "1 alert"?
   ...
   6. Is the Stand-ups page ("standups") the same before and after?
   ```

   It opened all 28 screenshots and nothing else.

**The verdicts.**

| # | Criterion | Verdict | Evidence the verifier quoted |
|---|---|---|---|
| 1 | Count above the list as "N alerts", or "1 alert" for one | PASS | `/alerts` shows "1 alert" above 1 card; Status "All" shows "2 alerts" above 2 cards |
| 2 | The number follows the filters | PASS | Open, Resolved, Kind "Conflicting changes" and Severity Medium each show "1 alert" with 1 card |
| 3 | No count when no alerts are listed | PASS | 7 filtered views show "No alerts match these filters." and no count |
| 4 | Stand-ups page does not change | PASS | Looks the same before and after |

**Before and after, Status "All".**

| Before (`main`) | After (PR branch) |
|---|---|
| ![Alerts page before the change](docs/example/before.png) | ![Alerts page after the change, with "2 alerts" above the list](docs/example/after.png) |

**What it did not prove.** The report said so plainly: the demo data has only two alerts, so plurals were seen only as "1 alert" and "2 alerts"; the Where and Squad filters were not captured; and the page loads at most 200 alerts, so the line would read "200 alerts" when more match. The verifier also pointed out that the sidebar badge reads "1" while the page says "2 alerts". That is the same before and after (the badge counts active alerts only), but nobody had asked about it.

**The result in the PR.** The description of [pull request #16](https://github.com/mr3abd/agent_standup/pull/16) is written in the format the plugin drafts: summary, fix, flows, risk, the testing table and the before/after screenshots.

The run used about $2.30 of model usage.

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
