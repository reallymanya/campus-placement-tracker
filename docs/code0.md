# Code0 extension verification

Run these tasks in the Code0 VS Code extension specified by the assessment. Record a short entry per completed task. A review that confirms existing code is a valid outcome if you can describe the exact suggestion and the independent check you ran.

| Task | Prompt to try in Code0 | Independent check |
| --- | --- | --- |
| 1. Audit validation | In `server/app.js`, review the create and edit schemas. Which inputs could result in a partial next action or an invalid date? Propose the smallest test that covers each finding. | Run `npm run test:quick`. Send a malformed or incomplete next action and confirm the API returns `400`. With MongoDB running, confirm the application count stays the same. |
| 2. Review concurrent stage updates | In `server/app.js`, trace two stage PATCH requests with the same revision. Identify the operation that determines the winner and check that history increments once. | Run `npm run test:integration`. Confirm the race test observes one `200`, one `409`, and exactly one additional history event in MongoDB. Explain why the conditional write enforces it. |
| 3. Improve a real database test | Review `test/mongodb.test.js`. Find one missing regression test and suggest assertions that inspect both the HTTP response and the stored document. | Implement or adapt one useful assertion. Run the suite. Temporarily reverse or remove the behavior under test, verify the assertion fails, restore the code, and rerun. |
| 4. Review the dialog error path | In `client/ApplicationDialog.jsx`, review how validation errors and stale edits are presented. Check keyboard access and whether a stale response discards the draft. | Open the same application in two tabs. Save a change in the first and submit a stale edit in the second. Confirm the error is visible, the draft remains, and the latest revision is identifiable before retrying. |

## Record of actual work

| Task | Date and prompt | How Code0 helped | What I verified myself | Outcome |
| --- | --- | --- | --- | --- |
| 1 | Pending | — | — | — |
| 2 | Pending | — | — | — |
| 3 | Pending | — | — | — |
| 4 | Pending | — | — | — |

Record the actual command or browser steps and the observed result. Include a screenshot of an extension interaction only if useful and free of personal data. Keep Code0 work distinct from work performed with other tools.
