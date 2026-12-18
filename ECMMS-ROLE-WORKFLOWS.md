# ECMMS role and workflow guide

The **Employee Complaint & Maintenance Management System (ECMMS)** handles workplace IT complaints from submission through manager review, technician dispatch, resolution, and optional dispute. This guide describes the repository implementation for the web app and ECMMS Mobile 1.5. Guest describes a signed-out visitor. The five authenticated roles are Employee, IT Manager, Technical Support, Department Head, and Super Admin.

## Architecture and workflow rules

| Layer | Implementation |
|---|---|
| Web client | React 18 and TypeScript, built with Vite and styled with Tailwind CSS. The same frontend provides desktop navigation and mobile tabs. |
| Android client | A Java Activity hosts the web app in an Android WebView. The release connects to the hosted app over HTTPS. Android supplies the file picker, permission prompts, print preview, report saving, and system Back handling. |
| API | FastAPI routers validate Pydantic models. Authentication dependencies, role checks, ownership, department scopes, and status checks govern operations. |
| Persistence | SQLAlchemy uses SQLite by default and accepts a PostgreSQL connection through configuration. The database holds accounts, complaints, assignments, contacts, comments, photo metadata, status history, notifications, feedback, and asset data. Image files are stored separately. |
| Supporting libraries | bcrypt hashes passwords, python-jose signs bearer tokens, Pillow validates and rewrites evidence images, jsQR decodes camera frames, qrcode generates sticker images, and openpyxl builds Excel exports. |

The normal path is **Submitted → Approved → Accepted → In Progress → Resolved** when a technician claims a department job. A manual assignment adds **Assigned** before acceptance, and review can pass through **Under Verification** or **More Info Required**. **Rejected** ends review. Technicians can use **On Hold**, **Waiting for Parts**, or **Cannot Be Resolved** where the current status allows it. A reporter’s dispute moves a resolved complaint to **Reopened**, displayed as **Disputed** in the interface.

SLA verification and resolution deadlines use the complaint creation time. The API selects an active rule for the category and priority, then a general rule for that priority, then the built-in defaults. Changing priority recomputes both deadlines from the original creation time. The overdue check compares the applicable deadline with the current time. The escalation sweep records a separate escalation flag.

## Guest and signed-out user

### Authentication and permissions

1. Open ECMMS. The client looks for a stored token. Without one it renders **Sign in** and calls `GET /api/auth/options` for active departments used by registration.
2. Enter an Employee ID and password and click **Sign in**. The frontend submits `POST /api/auth/login`. The API normalizes the ID, loads the employee and role profiles, checks the bcrypt hash, verifies account activation, and checks the IT department requirement for managers.
3. Success returns the employee summary and signed bearer JWT. The client stores the token in local storage and renders the workspace for the actual account role. The token carries the employee ID, role, password-hash fingerprint, and expiration. The default lifetime is 720 minutes and is configurable.
4. Bad credentials return `401`. Correct credentials for an inactive account or a manager who fails the IT checks return `403`. Invalid request fields return `422`. The sign-in screen displays the error and releases its submit state.
5. Guests can sign in, request an Employee account, and request a password reset. Protected business endpoints require authentication and return `401` for an absent token.

### Register an Employee account

1. Click **Register**, enter the Employee ID, full name, work email, department, and password, then submit. The client sends `POST /api/auth/register`.
2. The server checks that the department is active, normalizes the ID and email, and hashes the password. It inserts an inactive Employee and an account-registration record, and creates in-app notifications for active administrators.
3. The screen returns to sign-in with a pending-approval message. The account can be used once an administrator enables it. A duplicate ID or email returns `409`. Invalid fields or a department that is no longer active return `422`.

### Request a password reset

1. Click **Forgot password?**, enter the Employee ID and work email, and submit `POST /api/auth/forgot-password`.
2. The server looks for a matching active account and creates an in-app admin notification when appropriate. It suppresses repeat notifications for the same request within one hour.
3. The API returns the same `202` acknowledgment whether the account matches or not. The request itself issues neither a token nor a new password. An administrator verifies the person’s identity and uses the account reset action.

## Shared workflows for signed-in roles

### Restore a session, change a password, or sign out

1. On reload the client sends its stored token to `GET /api/auth/me`. Protected requests decode the JWT, check its expiry and password fingerprint, reload the active account, and use its current database role when authorizing the request. The app clears a session that fails startup validation.
2. In **Profile → Change Account Password**, enter the current and new passwords. `POST /api/auth/change-password` validates the supplied credentials, rejects an incorrect current password or reuse with `400`, updates the stored hash, and returns a new token. Previously issued tokens with the old fingerprint fail subsequent authentication.
3. Click **Sign Out** or **Switch / Sign Out** to clear the local token and cancel requests using the client’s shared session controller. Sign-out opens the login screen. An authenticated request failure while the app is open can appear in the current view as an API error.

### Open the dashboard, filter a list, or refresh

1. The workspace requests complaint summaries, categories, departments, assets, and notifications. Admins additionally load technicians and pending employee requests. The complaint list is authorized on the server before the browser applies dashboard-card shortcuts, search, and status, priority, category, and overdue filters to the loaded records.
2. Click a complaint card to load its detail. Click **Refresh**, or on mobile swipe upward at the bottom or pull downward at the top of Home, Tickets/Jobs, Alerts, or QR Assets. The gesture starts at a scroll boundary, avoids duplicate manual refreshes, and preserves filters and the current scroll position. The list API supports pagination and returns up to 100 summaries by default. The workspace filters the records it has loaded.
3. Visible sessions poll complaints and notifications about every five seconds for technicians and every fifteen seconds for other signed-in roles. Returning to the foreground can trigger another check. Failed polls keep the last successful data. Manual load failures show an error and a retry option.

### Read and clear alerts

1. Open **Alerts** on mobile or the notification bell on desktop. `GET /api/notifications` returns recent events and an unread count for the signed-in user.
2. Click an event or **Mark all read**. `POST /api/notifications/{id}/read` marks the recipient’s event read. `POST /api/notifications/read-all` updates that user’s unread events. The client refreshes the badge and opens the linked complaint or admin view when applicable.
3. An unknown event or an event addressed to someone else returns `404`. Events are stored in the database and retrieved in the app. The workflow shown here is in-app delivery through polling.

### Change appearance or navigate on mobile

1. In the top bar choose **System**, **Light**, or **Night**. The client stores the preference locally. **System** uses the device or browser color scheme. Desktop users can also switch between **Mobile App View** and **Web Dashboard**.
2. Use the in-app back arrow or Android Back. Back closes the active dialog, scanner, photo preview, or applicable panel before stepping back through the workspace. In the new-complaint form it asks whether to keep editing or discard the draft. On Android, Back at the root moves the task to the background, so reopening can resume the same session while Android keeps it alive.
3. Android displays a connection message and retry action when the hosted dashboard fails to load. File selection, camera access, and GPS depend on device permissions and browser or WebView support.

## Employee

### Authentication and landing

1. Sign in through the shared authentication flow. The authenticated `employee` role opens **Employee Workspace**. An employee from any active business department can report an IT issue.
2. Use **Home**, **Report Issue**, **My Complaints**, **Alerts**, **QR Assets**, or **Profile**. On mobile, some pages are under **More**.

### Role permissions

Employees can submit complaints, read their own records and evidence, add public comments, reply to information requests, and dispute their own resolutions. They can browse QR assets, print stickers, and request registration of a missing asset. Reads of another employee’s complaint or evidence, operational status changes, assignment, approval, reports, and admin mutations are denied.

### Report an IT issue with or without a QR asset

1. Click **Report Workplace Issue**, **Report Issue**, or an asset’s **Report Issue** button. The form loads active complaint categories. The nine built-in choices are Laptop/Desktop, Laser Printer, Network, Barcode Printer, SAP (ERP System), Server, Software, Cisco IP Phone, and Other IT Issue.
2. Select a category and enter a short summary, contact email and phone, and building, floor, and room. Additional details, workstation, location notes, GPS, and photos are optional. **Scan Asset QR Code** decodes a tag and calls `GET /api/meta/assets/lookup?code=…`. A recognized IT asset fills location and supplies its supported or inferred category. Camera or location failure leaves manual form entry available. An unregistered asset returns `404`, and a non-IT asset cannot be attached to a new complaint.
3. Typing the issue triggers a debounced `POST /api/complaints/suggest-triage`. The server compares keywords against active categories and priority terms and returns a suggestion. The reporter can apply it. Relevant hazard terms may also display the safety callout. A failed suggestion leaves manual selection available.
4. Click **Submit Complaint**. The browser sends `POST /api/complaints`. The API validates the category and any linked asset, reads the category’s support department and applicable SLA, allocates a complaint number, and writes the complaint, contact details, initial public note, and status history. It queues an approval alert for eligible managers or an attention alert for admins if no manager is configured.
5. After `201`, the browser uploads up to five selected photos individually. It shows the complaint number and **Track Complaint Timeline**. If photo uploads fail after the initial submission, the ticket still exists and the confirmation indicates how to retry the evidence. Invalid fields return `422`. Stale category or asset IDs can return `404`. After an interrupted submit, check **My Complaints** before repeating the create action.

### Track, comment, and attach evidence

1. Click a card in **My Complaints**. `GET /api/complaints/{id}` checks reporter ownership and returns the data for the status pipeline, history, remarks, and evidence. The server omits internal comments from employee responses. The Photos tab retrieves image bytes through authenticated `GET /api/uploads/{file_name}` and compares Before and After images when both are available.
2. Submit a public note in the complaint detail. `POST /api/complaints/{id}/comments` checks access, stores the comment, updates the complaint timestamp, and returns the new item. Employee comments remain public even if a request asks for an internal flag.
3. Add evidence from the **Photos** tab or phone camera. The client sends multipart files to `POST /api/complaints/{id}/photos`. Employee uploads can be Before or Additional Info. The server validates JPEG, PNG, or WebP, checks the configured size limit of 10 MB by default, re-encodes the image, stores the file, and inserts its metadata. Bad images return `400`, oversized files `413`, and forbidden uploads `403`.

### Reply to an information request

1. Open the information-request alert or a complaint marked **More Info Required**, enter the requested details, and click **Send Details**. The client calls `POST /api/complaints/{id}/respond-info`.
2. The server verifies the reporter and matching complaint status, writes a public response, moves the complaint to **Under Verification**, and alerts the IT manager. A user outside the permitted scope receives `403`, and an outdated status receives `400`.

### Read a resolution or raise a dispute

1. Open the resolution alert or ticket. A technician’s completion appears immediately as **Resolved**, with the technician’s remarks. A **Cannot Be Resolved** result displays the reason returned by support.
2. If the problem persists, click **Raise Dispute**, enter at least five characters, and click **Submit Dispute**. The client sends `POST /api/complaints/{id}/confirm` with `confirmed=false`. The server checks the current status and the original reporter’s identity.
3. The API moves the ticket to **Reopened**, clears its resolution timestamp, increments the reopen count, and records the dispute in history and comments. It alerts the manager and the assigned technician, or the department queue when no technician is assigned. Other users receive `403`. An ineligible status or short reason yields `400`, while a competing state change may return `409`.

### Browse, print, or request a QR asset

1. Open **QR Assets** to load the equipment registry through `GET /api/meta/assets`. Click **Sticker → Print Sticker** to generate a standalone label with the asset code, name, location, and QR image. The browser opens its print view, and the Android app uses the system print preview.
2. To register a missing asset, click **Request New QR Asset**, enter its tag, name, category, and location, then click **Send Request to Admin**. The client sends `POST /api/meta/asset-requests`. The API inserts a pending request and notifies admins. A duplicate registered or pending code returns `409`, and an inactive category returns `422`. The asset becomes available once registered.

## IT Manager

### Authentication and landing

1. An administrator provisions the account with department **Information Technology** and role **IT Manager**. The shared login and token checks require the account to remain active and associated with the active IT department.
2. Sign in to **Manager Workspace**. Open **Complaints**, **Analytics & Reports**, **Alerts**, or **Profile**. Managers receive department approval alerts.

### Role permissions

The manager’s list includes complaints routed to IT and any older records the manager originally reported. Approval, rejection, requests for information, and priority edits require the complaint to belong to the manager’s IT department. Analytics and export are scoped to the target department. The manager workspace does not expose complaint creation, QR Assets, the general comment form, employee provisioning, manual assignment, or the technician workbench.

### Approve and dispatch, request information, or reject

1. Open an **Approval Needed** notification or a pending complaint. Review the reporter, category, location, contact details, evidence, and timeline. Enter optional review notes. **Approve & Send to Technicians**, **Request More Info**, and the rejection confirmation submit actions to `POST /api/complaints/{id}/verify`.
2. The API checks manager scope and permits the actions while the complaint is submitted, under verification, or awaiting more information. Review requests cannot reroute a new IT complaint to another department.
3. **Approve** saves the verifier and time, records **Approved**, alerts the original reporter, and notifies active technicians in the target department. The ticket enters their unassigned queue. If that queue has no eligible technician accounts, the manager and admins receive an attention alert.
4. **Request More Info** requires a message of at least four characters. It records the question and **More Info Required**, notifies the reporter, and leaves the complaint awaiting review. **Reject** requires a reason of at least five characters, records **Rejected** and the reason, and notifies the reporter.
5. The action returns updated detail. An invalid state or missing text returns `400`. Unauthorized approval or out-of-scope review returns `403`. A concurrent priority, assignment, or review change can return `409`. Refresh the ticket before retrying.

### Change complaint priority

1. Open an active IT complaint, choose **Low**, **Medium**, **High**, or **Critical**, then click **Save Priority**. The frontend calls `PATCH /api/complaints/{id}/priority`. It can also send a selected priority with approval.
2. The API enforces IT manager scope and an eligible active status, updates the priority, recalculates the SLA from the creation timestamp, and records the change in history. A standalone priority change notifies the reporter and any assigned technician. Saving the same value leaves the history unchanged.
3. Resolved, closed, rejected, and cannot-resolve states do not allow this edit. Stale or invalid requests return the corresponding `400`, `403`, `409`, or `422` error.

### Review progress, analytics, and reports

1. Open the complaint timeline, Workflow, Photos, or History to see progress and the responsible technician. For aggregate figures, open **Analytics & Reports** and select department, category, and date filters.
2. `GET /api/analytics/overview` calculates the dashboard using IT-targeted complaints that match the filters. The report export uses the same manager scope. The shared analytics and export sequence below also applies to this role.

## Technical Support

### Authentication and landing

1. Sign in through the shared flow with a provisioned **Technical Support** account. The database role is `technician`. The workspace opens on **Home**, with **Jobs**, **Alerts**, and the mobile **More** menu.
2. **Department Queue** shows eligible unassigned approved or reopened work routed to the technician’s department. **My Jobs and Reports** shows assigned work and the technician’s own reports.

### Role permissions

Technicians can claim department work, update jobs assigned to them, add evidence and work notes, report their own IT issues, and search or register QR assets. They can read eligible job details before accepting. They cannot approve complaints, change manager-controlled priority, claim a job in a different department, change someone else’s assignment, provision accounts, or run management reports.

### Receive and claim work

1. Following approval, the technician’s app picks up a department-job alert during polling. **View Job** opens the detail. **Dismiss** removes the alert and attempts to mark it read. A manually assigned job also appears in their own work list and has an assignment notification.
2. Click **Accept Job** for an available queue item. `POST /api/complaints/{id}/claim` verifies department and queue state and performs a conditional database update so a single technician claims the job. It inserts an assignment, records **Accepted**, and notifies the reporter.
3. A competing claim returns `409`. An out-of-department claim returns `403`. The same technician reissuing a successful claim gets the existing detail. For a manually assigned job, **Accept Assignment** uses the technician-status endpoint and saves the acceptance time.

### Start, pause, resume, and finish a job

1. In the **Technician Workbench**, click **Start / Resume Work**, **Put On Hold**, or **Waiting for Parts** as appropriate. Enter observations or parts when useful. `POST /api/complaints/{id}/technician-status` checks assignment and validates the transition, updates relevant timestamps or parts, records history, and alerts the reporter and IT manager.
2. Add evidence from **Photos** or the resolution form. The authorized technician can use Before, Progress, After, and Additional Info. The file validation flow is the same as for employees. A technician viewing an unclaimed job must claim it before uploading evidence. Public notes and internal notes use the comment endpoint. The API omits internal notes from employee responses.
3. Enter a resolution summary and click **Mark Resolved**, or choose **Cannot Be Resolved** and enter the reason. Each outcome requires at least five characters. The API saves remarks and, on resolution, the resolution time. The reporter and manager receive in-app alerts. The complaint immediately displays the new outcome.
4. A forbidden assignment returns `403`. An invalid status transition or insufficient remarks returns `400`. A concurrent update can return `409`. A reopened complaint with the technician still assigned remains in that technician’s work list and can be accepted or started again.

### Report an issue or manage QR assets

1. Technicians can use the Employee reporting, information-response, and dispute flows for their own complaints. The report scanner also offers manual tag entry for technicians.
2. In **QR Assets**, type a tag or product name to filter the fetched registry. Click **Add New Product** and optionally scan the identifier, then enter the remaining fields and click **Save Asset & Generate QR**. `POST /api/admin/assets` allows Technician and Admin roles. The API validates the unique code and active equipment category, writes the asset, and returns an `ECMM-ASSET:` QR payload.
3. The registry refreshes and filters to the new asset’s code. **Sticker → Print Sticker** opens the shared print workflow. Duplicate tags return `409`. Inactive categories return `422`. Asset stickers contain the registered identifier, and reporting still checks IT eligibility.

## Department Head

### Authentication and landing

1. Sign in with a provisioned **Department Head** account. The shared authentication flow resolves database role `dept_head` and opens **Analytics & Reports** as the first screen.
2. **Home** and **Complaints** provide operational oversight. **Alerts** shows escalation notices and other events addressed to that account. The role also has the reporting form, QR registry and requests, and profile tools.

### Role permissions

Department Heads can review complaints across departments, read evidence and internal discussion, submit complaints, add notes and evidence through the complaint detail, and use reporter actions on their own tickets. They can run SLA escalations and access the audit-log API. They have no Admin Console for employee or configuration management and cannot approve, assign, change manager-controlled priority, or use the technician workbench.

### Monitor departmental performance

1. From **Analytics & Reports**, select department, category, and date range. The browser sends the filters to the shared analytics API. The department filter matches either the reporter’s department or the support department.
2. The server reads authorized complaints across departments and calculates open and completed totals, overdue and escalated counts, turnaround, reopen rate, satisfaction, and other report metrics. Click export or print using the shared sequence below.
3. Open **Complaints** for a ticket-level view or open an alert to inspect the chronology, contact details, assignment, and evidence. The **Audit Trail** screen is in the Admin Console, while `GET /api/admin/audit-logs` also allows Department Heads and returns complaint status changes.

### Run an SLA escalation check

1. On **Home**, click **Check SLA Escalations**. The frontend sends `POST /api/notifications/escalate`.
2. The API examines eligible, previously un-escalated records, flags those past their SLA, saves escalation times, and creates in-app notifications for the IT manager where applicable, active Department Heads, and an assigned technician where present.
3. The client reloads the workspace and displays a summary of newly flagged complaints or a zero-result message. Repeating the sweep skips previously escalated complaints. Roles outside Admin and Department Head receive `403`. The endpoint is a manual sweep and does not itself install a periodic scheduler.

### Report issues or request assets

1. Use the Employee complaint and QR request workflows for a new issue or missing asset. The server records the Department Head as the reporter or requester. The same manager approval rule applies.
2. Use the shared complaint detail for cross-department comments and evidence. The API accepts the role’s permitted note and evidence writes and retains the original reporter’s exclusive right to dispute resolution. QR search and direct asset registration are restricted to Admin and Technical Support in the interface.

## Super Admin

### Authentication and landing

1. Sign in with an active Super Admin account. The live database role is `admin`. The shared login flow opens **Admin Workspace**, and the app exposes **Admin Console** in desktop navigation or **Admin** on mobile.
2. The console defaults to **Users**. It loads employees, pending registrations, categories, SLA rules, and recent complaint audit entries using admin-authorized endpoints. Pending registrations appear above provisioning, with a badge on Admin navigation.

### Role permissions

Admins have cross-department complaint access and can provision or deactivate accounts, reset passwords, create departments, create or disable categories, edit SLA rules, register assets, review registration requests, run escalations, and produce reports. They can request more information or reject an eligible pending complaint, manually assign approved work, and perform supported workbench transitions. Approval still requires the IT Manager role. A dispute still requires the original reporter. The documented console uses enable/disable operations, and the exposed API has no hard-delete route for these records.

### Review a new member request and enable access

1. Open **Admin Console → Users** and inspect the pending requests at the top. The browser calls `GET /api/admin/employee-requests`, and the server returns pending inactive accounts newest first.
2. After verifying the employee’s identity, click **Enable Account**. `PATCH /api/admin/employees/{id}` sets `is_active=true` and records review on the registration. The client reloads the user list and pending count.
3. The employee can sign in with the password chosen at registration. An inactive account before approval receives `403` on a valid-credentials login. A missing account on update returns `404`. A failed requests fetch offers a retry in the console.

### Provision employee and role accounts

1. In **Add Employee / Role Account**, enter the Employee ID, full name, work email, department, designation, role, and initial password. Add work phone if available. For Technical Support, optionally provide team name and specialty. To provision a manager, select **Information Technology** before selecting **IT Manager**.
2. Click **Provision User**. `POST /api/admin/employees` validates the account and department, writes an enabled employee with a bcrypt password hash, and creates a Manager or Technician profile when required.
3. The console reloads the roster and shows a success message. A duplicate ID or email returns `409`. A missing department returns `404`. Placing the Manager role outside active IT returns `422`. The employee signs in with the provisioned credentials.

### Enable, deactivate, and reset a user

1. On the Users roster click **Enable** or **Deactivate**. The frontend sends a PATCH to the employee endpoint. The API saves the active flag. Deactivated users’ stored tokens fail the active-account check on later requests.
2. For password assistance, click **Reset password** on the employee’s row, enter a new password, and click **Set password**. The client sends `POST /api/admin/employees/{id}/reset-password`. The server validates and hashes the new credential and invalidates tokens tied to the previous hash. The admin shares the new credential with the verified person. Use **Profile** to change your own password. The admin endpoint returns `400` for a self-reset.
3. The API also supports authorized edits to employee identity fields, role, department, and technician profile fields via PATCH. The current Users roster exposes provision, activation, and reset as its main controls. Manager moves and role changes remain subject to active IT validation.

### Manage department, category, and SLA configuration

1. Under **Departments**, complete the form and click **Add Department**. `POST /api/admin/departments` normalizes the department code, stores the unit and optional escalation contact, and refreshes the directory. Duplicate names or codes return `409`.
2. Under **Categories**, enter a slug, label, default routing department, and any applicable team or safety settings. **Create Category** calls `POST /api/admin/categories`. Enable or disable a category with `PATCH /api/admin/categories/{id}`. A duplicate slug or label returns `409`. The new-complaint form draws from the active IT allowlist, so adding a catalog category alone does not add a new complaint choice.
3. Under **SLA Rules**, edit verification and resolution hours and click **Save**. `PUT /api/admin/sla-rules/{id}` updates the selected rule. The full API payload also carries the active flag and escalation-role field. Existing stored complaint deadlines stay as recorded until a workflow recomputes them. The current sweep calculates its recipients through the escalation service.
4. Under **Audit Trail**, the console calls `GET /api/admin/audit-logs`. The server reads complaint status-history rows with the actor, prior and new state, timestamp, and comments. The list is bounded and newest first. It reports complaint workflow history rather than a log of every admin operation.

### Register assets and fulfill requests

1. Open **QR Assets** and search the registry by tag or name, click **Add New Product**, or open a pending request. For a pending request the form preloads the submitted asset details for review. The requests API is `GET /api/admin/asset-requests`.
2. Confirm or edit the asset details and register it. `POST /api/admin/assets` validates the natural key and active category and writes the asset with its QR identifier. Requests for tags with matching registered assets drop out of the pending list.
3. The registered asset becomes available for lookup and sticker printing. Invalid or duplicate registrations show a form error with the server’s validation response. Refer to the Technician QR workflow for scanning, data entry, and label behavior.

### Operate the complaint queue and reports

1. Open a complaint from any department. An admin may request further details or reject an eligible pending complaint using the same review API and validation described for managers. The admin cannot take over the manager’s approval action.
2. After approval, select a technician and click **Assign Task** or **Reassign Technician**. `POST /api/complaints/{id}/assign` validates the state, role, selected technician, and supporting department for current IT categories. It closes the previous active assignment when applicable, creates the new assignment, sets **Assigned**, records history, and notifies both technician and reporter.
3. A pre-approval or otherwise unassignable state returns `400`. A missing or inactive technician returns `404`. The wrong support department returns `422`. A competing claim or reassignment can return `409`. The dropdown can show technicians from other departments, and the server enforces the correct assignment scope.
4. Use **Technician Workbench** on eligible records, the Photos and History tabs, and public or internal notes. Admins can file their own complaints and can respond to a pending information request through the authorized admin path. The **Cannot Be Resolved** control is shown for Technical Support in the interface.
5. Use **Check SLA Escalations** as described for Department Heads, and open **Analytics & Reports** for organization-wide data, exports, and print.

## Shared analytics, export, and print sequence

Applies to **IT Manager**, **Department Head**, and **Super Admin**.

1. Open **Analytics & Reports** and choose department, category, and date range. The UI loads `GET /api/analytics/overview` when filters change. The endpoint intersects the filters with the role’s data scope and returns totals, SLA and cycle-time metrics, trend, category and department breakdowns, technician workload, satisfaction, and repeat equipment or location hotspots.
2. Click **Export CSV** or **Export Excel**. The client sends the same filters to `GET /api/analytics/export?format=csv|xlsx`. The server builds an attachment from the authorized records. Excel includes additional fields such as contact information, approval and acceptance timestamps, and resolution remarks.
3. A browser saves the returned file. The hosted APK uses an origin-scoped message channel and an authenticated native download. Supported Android versions save to Downloads or present a save-file picker. Canceling the picker cancels the save. The reporting UI exposes load or export failures.
4. Click **Print** after results load. The client renders the existing report and filter labels in a separate light print document. On browsers it opens the browser print dialog. On Android it hands the document to the operating system’s print preview, which can save a PDF. A print error or timeout appears in the report or sticker view. Printing does not write a complaint or change its status.

## Edge cases, compatibility, and implementation references

| Condition | Behavior |
|---|---|
| Missing or expired token | Protected requests return `401`. Reopen or reload the app to run the startup session check and sign in again if needed. |
| Insufficient role, ownership, or department | The API rejects the operation, usually with `403`. Recipient-only notifications use `404` for an inaccessible ID. |
| Invalid form or status | Invalid schema fields produce `422`. A valid request applied to an ineligible workflow state generally produces `400`. The frontend displays the server detail where the view handles the error. |
| Stale or competing update | Dispatch and review use conditional updates. Refresh the detail or queue after `409`. Inspect the latest state before retrying a mutation whose response was interrupted. |
| Ordinary network timeout | The generic JSON client uses fetch and session cancellation. It has no universal application-defined timeout for all endpoints. Failure handling is screen-specific, and polling preserves the last successful data. Android connection, native report download, and print paths have their own timeout handling. |
| Historical confirmation and feedback | The API retains reporter confirmation for legacy `employee_confirmation` records and `POST /api/complaints/{id}/feedback` for eligible closed records. Feedback is limited to one record. New resolutions display **Resolved** immediately, and the usual reporter action is **Raise Dispute** when needed. |
| Legacy configuration and permission differences | The server retains older categories and complaints for history. API-only actions include `start_review` in the verification endpoint, the Department Head audit read, and some employee profile edits. |

### Source map

- Authentication and access control. [Auth routes](backend/app/routers/auth.py), [Security dependencies](backend/app/security.py), [Account models](backend/app/models.py), [API client](frontend/src/api.ts)
- Workflow and state. [Complaint routes](backend/app/routers/complaints.py), [SLA and notification services](backend/app/services.py), [IT category catalog](backend/app/complaint_categories.py), [Complaint detail](frontend/src/components/ComplaintDetailModal.tsx), [Report form](frontend/src/components/ReportIssueView.tsx)
- Administration and reporting. [Admin and metadata routes](backend/app/routers/admin.py), [Notifications](backend/app/routers/notifications.py), [Analytics API](backend/app/routers/analytics.py), [Admin Console](frontend/src/components/AdminConsoleView.tsx), [QR Assets view](frontend/src/components/AssetsQrView.tsx)
- Web and Android controls. [Workspace](frontend/src/App.tsx), [Refresh gestures](frontend/src/useSwipeRefresh.ts), [Back handling](frontend/src/workspaceBack.ts), [Print document](frontend/src/printDocument.ts), [Android Activity](android/src/com/ecmms/maintenance/MaintenanceActivity.java)
