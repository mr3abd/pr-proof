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

This is a real run on [Agent Stand-Up](https://github.com/mr3abd/agent_standup), an open-source Rails app, on a throwaway database with its seeded demo data.

**The ticket.** [Issue #17](https://github.com/mr3abd/agent_standup/issues/17) asks for a way to snooze an alert, with eight acceptance criteria. Among them:

1. On the page of an open or acknowledged alert, a person can snooze it for 1 day, 3 days or 1 week.
2. A snoozed alert is not shown in the default Alerts list and is not counted in the sidebar badge.
3. The Status filter has a "Snoozed" choice, and each snoozed alert shows "Snoozed until" with the date.
4. The page of a snoozed alert has an "Unsnooze" button. After Unsnooze, the alert is back in the default list.
5. When the snooze time has passed, the alert is back by itself.
6. A snoozed alert is left out of the digest, the webhook notification and the agent briefing.
7. A resolved or dismissed alert cannot be snoozed.
8. The Stand-ups page does not change.

**The change.** [Pull request #18](https://github.com/mr3abd/agent_standup/pull/18) touches 15 files: a migration, the model, a controller and routes, four views, a helper, three services and the tests.

**The run.** The app was started twice on the same database, `main` on port 4201 and the PR branch on port 4202, and then:

```
/pr-proof:verify 18
```

1. **Gather.** Claude read the PR, its diff and issue #17 with `gh`.
2. **Screen list.** Seven screens to capture on both sides: the Alerts list, the "Snoozed" and "All" filters, one alert's page, the Stand-ups page, one stand-up day and the Activity page. On the PR side only, seven more cases that use the new buttons.
3. **Cases that change data.** Snoozing writes to the database, so Claude asked first. The developer allowed the Snooze and Unsnooze buttons, nothing else, and asked for the run to end with the alert unsnoozed. One of those cases:

   ```json
   {
     "id": "unsnooze",
     "path": "/alerts/2",
     "steps": [
       { "click": "role=button[name=\"Unsnooze\"]" },
       { "waitFor": "role=button[name=\"1 week\"]" },
       { "shot": "alert-page" },
       { "click": "text=All alerts" },
       { "waitFor": "a.card" }
     ],
     "fullPage": true
   }
   ```

4. **Capture.** "Before" ran first, because both copies share one database:

   ```
   ok   before/alerts-list
   ok   before/alerts-status-snoozed
   ok   before/alerts-status-all
   ok   before/alert-page
   ok   before/standups
   ok   before/standup-day
   ok   before/activity

   7 of 7 cases clean. Output: .pr-proof/before/
   ```

   On the PR side one case failed, and not because of the app: the machine's disk was full.

   ```
   FAIL after/snoozed-alerts-status-snoozed
          - could not capture: ENOSPC: no space left on device, write

   13 of 14 cases clean. Output: .pr-proof/after/
   ```

   Claude reported the finding, ran that one case again by itself, and wrote both facts into the PR description.

5. **Verify.** The verifier got the issue text, 25 screenshots with captions, and 13 questions. Some of them:

   ```
   2. Is a snoozed alert not shown in the default Alerts list and not counted in the
      Alerts badge in the sidebar, as criterion 2 requires?
   5. When the snooze time has passed, is the alert back in the default Alerts list
      without anyone doing anything, as criterion 5 requires?
   9. Is the page of one stand-up day the same before and after, and the same while
      an alert is snoozed?
   12. With no alert snoozed, what differs on the alert page between before and
       after, and is each difference something the ticket asks for?
   ```

**The verdicts.** Seven pass, one fail, five cannot tell.

| # | Case | Verdict | Evidence the verifier gave |
|---|---|---|---|
| 1 | Snooze for 1 day, 3 days or 1 week | CANNOT TELL | Shown for an open alert: the three buttons gave "Snoozed until December 31, 2026", "January 02, 2027" and "January 06, 2027". No acknowledged alert was captured. |
| 2 | Not in the default list, not counted in the badge | PASS | The list goes from two cards to one; the badge goes from 2 to 1. |
| 3 | "Snoozed" filter shows "Snoozed until" with the date | PASS | One card with the pill "Snoozed until January 06, 2027". |
| 4 | "Unsnooze" brings the alert back | PASS | After Unsnooze: "Alert is active again.", badge 2, the alert listed again. |
| 5 | Comes back when the time has passed | CANNOT TELL | No capture was taken after a snooze end. |
| 6 | Left out of digest, notification and briefing | CANNOT TELL | None of the three is a screen. |
| 7 | Resolved or dismissed cannot be snoozed | CANNOT TELL | The data has no such alert, and changing a status was not allowed. |
| 8 | Stand-ups page does not change | PASS | Same heading and row; only the sidebar badge differs while an alert is snoozed. |
| 9 | Stand-up day page the same while an alert is snoozed | FAIL | The alert card on that page gains the pill "Snoozed until January 06, 2027", which the ticket does not ask for there. |

The other four cases compared pages that should not change (three passes) and asked what the "All" list does with a snoozed alert (CANNOT TELL: the ticket does not say).

**What this shows.**

- The FAIL is something nobody had thought about: the alert card is shared, so the snoozed pill also appears on the page of one stand-up day. It went into the PR as an open question for the ticket's author.
- Four criteria could not be proven on screen, and the verifier said so instead of passing them. The PR's tests cover three of them, and the description says which.
- The verifier noticed things outside the ticket too: a snoozed alert keeps its "Open" pill, and the Stand-ups table still says "New alerts 2" while the badge says 1.

**Before and after: the alert page.**

| Before (`main`) | After, snoozed for 1 week |
|---|---|
| ![Alert page before the change](docs/example/alert-page-before.png) | ![Alert page with the Snooze section, snoozed until January 06, 2027](docs/example/alert-page-snoozed.png) |

**Before and after: the Alerts list.**

| Before (`main`), nothing snoozed | After, one alert snoozed |
|---|---|
| ![Alerts list with two alerts and badge 2](docs/example/alerts-list-before.png) | ![Alerts list with one alert and badge 1](docs/example/alerts-list-snoozed.png) |

**The result in the PR.** The description of [pull request #18](https://github.com/mr3abd/agent_standup/pull/18) is the plugin's draft: summary, fix, decisions, a product flow and a data flow diagram, changed files by layer, risk, the full testing table with 13 screenshots, what was not checked, and a rollback plan.

The run used about $3.90 of model usage.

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
