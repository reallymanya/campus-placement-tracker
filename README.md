# Placement Tracker

A campus placement dashboard for tracking job applications, online assessments, interviews, and offer decisions. It brings deadlines and application history into one place so students can see what to do next.

## Features

- Add, edit, search, filter, and delete applications.
- See active assessments, interviews, deadlines due within seven days, and offers on the overview.
- Track one dated next action per application in **Daily Queue**. See overdue tasks, tasks due later today, and upcoming tasks. Mark a task done or snooze it for an hour or until 9 a.m. tomorrow in your local time.
- Open an application to add interview prep items, check them off, and see progress.
- Import a recruiter email as a draft. Review it, then save it as a new application or apply a stage change to an existing one.
- Update an application's stage and see its timestamped history. Forward skips accommodate companies with different recruitment processes.
- Use the dashboard on desktop or mobile. Application details open in a keyboard-accessible dialog.

## Run locally

Requirements are Node.js 22.12 or later, npm, and a running MongoDB instance. The default URI points to local MongoDB on port 27017.

```bash
npm ci
cp .env.example .env
npm run seed
npm run build
npm start
```

Open <http://127.0.0.1:3001>. Seeding is optional and adds eight fictional applications. Re-running the seed command preserves existing records and their edits. If you use a different MongoDB instance, set `MONGODB_URI` and `MONGODB_DB` in `.env`.

For development with automatic reload, run `npm run dev` for the API and `npm run client` for Vite in separate terminals. Open <http://127.0.0.1:5173>.

## Gmail import

Open **Gmail** in the tracker and paste a recruiter email, or select a message if direct Gmail access is configured. For pasted emails, put `Subject:` and `From:` at the top if available. Review the suggested company, role, and stage. A deadline is suggested only when the message labels it and gives an ISO timestamp with a timezone. You can enter other deadlines during review.

Direct Gmail access is optional. Enable the Gmail API in a Google Cloud project, configure its OAuth consent screen, and create an OAuth client of type **Web application**. Add the exact origin you use (for example, `http://localhost:3002`) to **Authorized JavaScript origins**. For an app in testing mode, add the Gmail account as a test user. Set `VITE_GOOGLE_CLIENT_ID` in the branch's local `.env` and rebuild or restart Vite.

The connection requests Gmail read access. Search results show sender and subject, and message contents are read when you select a result. The access token and email text stay in browser memory. The tracker saves only the application fields or stage change you confirm.

## Short demo

1. On **Overview**, check the application counts and open the overdue action for Chargebee.
2. Select **New application**. Enter `Campus Demo Labs` and `Software Developer Intern`. Set the next action to `Take online assessment` and pick a future deadline in your local timezone.
3. Open **Daily Queue** and confirm the assessment appears. Snooze it and check that its original deadline is still displayed. Go to **Applications**, search for `Campus Demo`, and open the record.
4. Move it directly from **Applied** to **Interview**. Confirm the stage history shows both events.
5. Choose **Edit details** and replace the next action with `Attend technical interview`. Refresh and confirm the change persists.
6. Move the application to **Offer**. The record remains in the application list and its deadline clears.

## Screenshots

Desktop and mobile views of the dashboard with fictional sample applications.

### Desktop

![Desktop dashboard showing application stages and upcoming deadlines](docs/screenshots/dashboard.png)

### Mobile

![Mobile dashboard showing the same applications and deadlines in a single column](docs/screenshots/dashboard-mobile.png)

## Architecture

| Layer | Responsibility |
| --- | --- |
| React, Vite, Radix Dialog, Lucide | Dashboard, client-side filters, accessible dialogs, and validation feedback |
| Node.js, Express, Zod | JSON API, input validation, stage rules, and error responses |
| MongoDB native driver | Application persistence and atomic conditional writes |

An application document has company, role, notes, stage, an optional next action, stage history, and a revision number. The client sends the revision when it edits, advances, or deletes a record. MongoDB only applies the operation if the stored revision matches. A stage change uses one atomic write to set the stage, append the history event, and increment the revision. A competing write receives `409 Conflict`, and the dialog loads the latest revision.

Stage transitions move forward through **Applied**, **Assessment**, and **Interview**. **Offer** and **Rejected** are final. On entering a final stage, that same write clears the outstanding action. MongoDB stores deadlines in UTC, and the client displays them in the browser’s timezone.

The UI uses editorial hierarchy and whitespace from the [Squarespace template gallery](https://www.squarespace.com/templates/browse/topic/popular-designs), compact dashboard layouts from [Recent](https://recent.design/) and [shadcn/ui](https://ui.shadcn.com/blocks?category=dashboard), and a CSS-only glow for the overview header inspired by [Aceternity UI](https://ui.aceternity.com/). The layouts and styling are custom.

## API

| Method | Route | Behavior |
| --- | --- | --- |
| GET | `/api/health` | Ping MongoDB and return service status |
| GET | `/api/applications` | List applications, optionally filtered by `q` or `stage` |
| POST | `/api/applications` | Create an application and its initial history event |
| GET | `/api/applications/:id` | Read a single application |
| PATCH | `/api/applications/:id` | Edit details or set or clear the next action |
| PATCH | `/api/applications/:id/stage` | Move to a valid stage and append a history event |
| PATCH | `/api/applications/:id/next-action` | Complete or snooze the active task using the current application revision |
| POST | `/api/applications/:id/prep-checklist` | Add an interview prep item |
| PATCH | `/api/applications/:id/prep-checklist/:itemId` | Set an interview prep item's completion status |
| DELETE | `/api/applications/:id` | Delete the specified revision |

The API returns a JSON error with a message and field details where applicable. It uses `400` for invalid input, `404` for missing records, `409` for stale revisions, `413` for oversized requests, and `422` for invalid stage operations. Unexpected server errors return a generic `500` response.

## Tests

| Command | Coverage |
| --- | --- |
| `npm run test:quick` | Stage rules, validation before database access, malformed JSON, bad IDs, unknown routes, oversized requests, and health response |
| `npm run test:integration` | Real MongoDB writes, date normalization, filters, edits, deletion, competing stage changes, and final-stage behavior |
| `npm test` | All tests, including queue grouping and task actions against MongoDB |
| `npm run build` | Production client build |

The integration suite creates and drops a uniquely named test database. It defaults to local MongoDB on port 27017. Set `TEST_MONGODB_URI` for another test server with create and drop access. It never uses `MONGODB_DB`.

## Code0 usage

I used the Code0 VS Code extension to review the implementation and identify cases to test. I checked its suggestions against the source and verified the outcomes separately.

| Task | How Code0 helped | Verification and outcome |
| --- | --- | --- |
| Review input validation | Traced how the API validates next actions and deadlines when creating or editing an application. | Confirmed from the schema that a next action is optional and overdue deadlines are valid. Added tests that reject incomplete actions and impossible dates with HTTP 400. |
| Trace concurrent stage updates | Identified the MongoDB update that checks the application ID and revision before writing. | Ran two competing requests against MongoDB. One succeeded, one returned HTTP 409, and exactly one history entry was added. |
| Improve database regression coverage | Helped review which validation cases the database tests covered. | Added a test that submits an incomplete next action, checks for HTTP 400, and compares the stored document before and after the request. The document was unchanged. |
| Review stale edits in the dialog | Traced what **Use latest details** and **Keep my draft** do after a conflict. | Reproduced the conflict in two browser tabs and added regression tests for the fix. Retrying a draft now preserves fields changed in another tab that the draft did not edit. |

See [the Code0 verification notes](docs/code0.md) for the prompts, checks, and outcomes.

## Known limitations

- Single-user local workspace. Public hosting would require authentication and authorization.
- One active next action per application. Dates are shown in the browser’s timezone. There are no email or push reminders.
- The application list loads all records, which is suitable for a student’s placement season. A multi-user version would need server-side pagination and indexes for its query patterns.
- Final stages cannot be reopened. Deletion removes both the record and its history.
