# SmartFace Database: ACID Compliance

SmartFace stores all students, face profiles, attendance sessions and attendance
records in **PostgreSQL**, a fully transactional database. This document explains
how the application uses PostgreSQL so that every operation satisfies the four
ACID properties. It also shows where each guarantee lives in the code and how to
prove it with a live test.

| Property | In one sentence | Where it is enforced |
|---|---|---|
| **Atomicity** | A request's changes are saved completely or not at all. | `backend/app/database.py`: `get_db` (one transaction per request) |
| **Consistency** | The database rejects any row that breaks a business rule. | `backend/app/models.py` (54 CHECK, 22 FK, UNIQUE and partial UNIQUE rules), installed by `backend/app/schema.py` |
| **Isolation** | Concurrent users cannot produce duplicate, lost or contradictory data. | Row locks in `backend/app/attendance_service.py`, `lock_session`; advisory locks in `database.py`; REPEATABLE READ snapshots for backups |
| **Durability** | Once SmartFace says "saved", the data survives a crash or power cut. | `database.py`: `synchronous_commit = on` for every connection; fsync'd files |

Run the proof yourself (about 10 seconds; it uses temporary test data and cleans up):

```powershell
cd backend
.\venv\Scripts\Activate.ps1
python scripts\verify_acid.py
```

Expected result: **`16/16 ACID checks passed.`** The same information is shown live
in the app under **System Health → ACID protection**.

---

## A: Atomicity (all or nothing)

**Rule:** every API request runs inside exactly one database transaction.

* `get_db()` opens a session for the request. The route handler calls
  `database.commit()` **once**, when all of its work is complete. If anything
  raises before that point (a validation error, a constraint violation, a lock
  timeout or a bug), `get_db()` calls `rollback()` and nothing from the request
  is stored.
* Helper functions never commit by themselves. Previously
  `get_recognition_settings()`, `get_or_create_settings()` and
  `finalize_absent_records(commit=True)` could commit **halfway through** another
  request. Those mid-request commits were removed, and the singleton settings
  rows are now created once at startup.

Examples of operations that are now one atomic unit:

| Operation | Rows that succeed or fail together |
|---|---|
| Close attendance session | session status + end time + one *absent* record for every missing student |
| Manual attendance correction | attendance record change + its `attendance_correction_logs` history row |
| First-teacher setup | the account + its first sign-in time (previously two commits) |
| Activate academic term | deactivate the old term + activate the new one |
| Face-enrollment photo | photo file on disk + `face_samples` row + updated profile centroid (the file is deleted if the DB commit fails) |
| Reset face enrollment | DB rows are deleted and committed **first**; files are removed only after a successful commit (previously files were deleted before the commit, so a failed commit left rows pointing to missing photos) |

**Proof (`verify_acid.py`):** a session is closed and 6 absent records are written,
then a crash is simulated before COMMIT. Afterwards the session is still `active`
and there are 0 records. A batch of 5 valid records plus 1 invalid record stores 0 rows.

---

## C: Consistency (only valid states)

The rules are declared in `backend/app/models.py` and enforced **by PostgreSQL**,
so they protect the data even from manual SQL or future code bugs. On startup,
`backend/app/schema.py` adds any missing rule to an existing database (idempotent
and inside one transaction). The full DDL is in `database/smartface_schema.sql`.

| Type | Count | Examples |
|---|---|---|
| PRIMARY KEY | 18 | every table |
| FOREIGN KEY | 22 | attendance → student (`RESTRICT`: a student with history cannot be deleted), sample → profile (`CASCADE`) |
| UNIQUE | 8 | one record per (session, student); one email per account; one seat number per student |
| Partial UNIQUE | 2 | `ux_attendance_sessions_one_active_per_class`: only **one active** session per course+section. `ux_academic_terms_single_active`: only **one active** academic term |
| CHECK | 54 | see below |

Selected CHECK rules:

* `ck_students_seat_number_format`: seat number matches `^B[0-9]{11}$`
* `ck_students_batch_matches_seat`: `batch_year` equals the year encoded in the seat number
* `ck_attendance_records_status`: status ∈ {present, absent}
* `ck_attendance_records_method`: method ∈ {face_head_movement, face_liveness, automatic_absent, manual_correction}
* `ck_attendance_records_automatic_absent_status`: an automatic-absent record can never be "present"
* `ck_attendance_records_similarity_range`: recognition similarity ∈ [-1, 1]
* `ck_attendance_sessions_closed_has_end_time`: closed ⇔ `ended_at` is set
* `ck_attendance_sessions_time_order`: `ended_at ≥ started_at`
* `ck_attendance_corrections_status_changes`: a correction must actually change the status
* `ck_face_profiles_registered_is_complete`: a profile can be "registered" only with enough samples and a centroid
* `ck_calibration_samples_expected_student`: known probes name a student; unknown probes do not
* `ck_recognition_settings_singleton` / `ck_system_settings_singleton`: exactly one settings row (id = 1)
* range checks on thresholds, retention counts, brightness, detection scores and term numbers

When a rule is violated, `backend/app/error_handling.py` rolls back the transaction
and converts the PostgreSQL error (SQLSTATE `23xxx`) into a clear message, for
example *"An attendance session is already running for this course and section."*

**Proof:** 7 invalid writes (bad status, bad seat number, similarity 7.3, closed
session without end time, second active session, record for a missing student,
deleting a student with history) are all rejected by the named rule.

---

## I: Isolation (no interference between users)

PostgreSQL runs in **READ COMMITTED** by default (set explicitly on the engine).
That alone does not prevent "check-then-write" races, so the critical workflows
add explicit locking:

| Workflow | Race that was possible before | Protection now |
|---|---|---|
| Mark attendance (camera) | Two frames processed at once → two records → crash on the unique key | `INSERT ... ON CONFLICT DO NOTHING` on `(session_id, student_id)`: exactly one row, the second request reports "already marked" |
| Mark vs. close session | A student marked *present* after the session was closed and absentees were finalized | Marking takes a **shared** row lock (`SELECT ... FOR SHARE`) on the session; closing takes an **exclusive** lock (`FOR UPDATE`). Close waits for in-flight marks, and later marks see `closed` and are refused |
| Manual corrections | Two teachers correcting the same session at once → wrong "previous status" in the history log | Exclusive session lock serializes corrections |
| Start session | Two teachers start the same class → two active sessions | Partial unique index + friendly 409 |
| Face enrollment capture | Two captures receive the same sample number / overwrite a photo | `SELECT ... FOR UPDATE` on the student row |
| Deactivate teachers | Two teachers deactivate each other at the same moment → **zero** active teachers (write skew) | `pg_advisory_xact_lock('account-status-change')` serializes the check and the update |
| First-teacher setup | Two simultaneous setups → two "first" teachers | `pg_advisory_xact_lock('bootstrap-first-teacher')` |
| Activate academic term | Two activations → two active terms | Advisory lock + partial unique index |
| Backup | Tables read at different moments → a record whose session is missing from the backup | Whole backup read inside one **REPEATABLE READ, READ ONLY** snapshot (`snapshot_session()`) |

Every connection also sets `lock_timeout = 8s`, so a request never waits forever.
A timeout or deadlock (`55P03`, `40P01`, `40001`) is rolled back and reported as
*"Another user was updating the same record. Nothing was saved. Please try again."*

**Proof:** 10 threads mark the same student at the same instant (1 row is created).
A close waits for a slow in-flight mark. A mark after close is refused. 5
simultaneous "start session" requests result in 1 active session. A REPEATABLE
READ snapshot sees no change while another transaction commits 6 rows.

---

## D: Durability (saved means saved)

* Every pooled connection runs `SET synchronous_commit TO on`. PostgreSQL
  acknowledges a COMMIT only **after its write-ahead-log (WAL) record is flushed
  to disk**, so a power cut right after "Saved" cannot lose the change.
* The server settings `fsync = on`, `full_page_writes = on` and `wal_level = replica`
  are verified and shown under **System Health → ACID protection**.
* Files are handled the same way: enrollment photos and backup ZIPs are written
  to a temporary file, flushed with `os.fsync`, then published with an atomic
  `os.replace`, so a crash never leaves a half-written file under the real name.
* Portable backups (System → Backups) provide recovery beyond a single disk.

**Proof:** the script prints the live settings, commits a record, discards
every pooled connection, reads the record back with a brand-new connection,
and shows that the WAL position advanced.

---

## Files changed for ACID

| File | Purpose |
|---|---|
| `backend/app/database.py` | engine isolation level, per-connection durability settings, `get_db` rollback, `snapshot_session`, `advisory_lock`, `verify_durability_settings` |
| `backend/app/models.py` | all named CHECK / UNIQUE / partial UNIQUE constraints |
| `backend/app/schema.py` | idempotent schema install/upgrade + constraint inventory |
| `backend/app/seed.py` | idempotent `ON CONFLICT DO NOTHING` reference data and singleton rows |
| `backend/app/error_handling.py` | maps constraint / lock errors to friendly responses |
| `backend/app/attendance_service.py` | `lock_session`, `insert_attendance_record` |
| `backend/app/attendance.py`, `attendance_reports.py` | locked close / mark / finalize / correct |
| `backend/app/face_enrollment.py` | locked capture/reset, durable photo writes, commit-before-delete |
| `backend/app/auth.py`, `students.py` | advisory locks for bootstrap, teacher deactivation and term activation |
| `backend/app/system_management.py` | REPEATABLE READ snapshot backups, fsync + atomic rename |
| `backend/app/diagnostics.py` | live ACID status for the System Health page |
| `backend/scripts/verify_acid.py` | automated proof of all four properties |
