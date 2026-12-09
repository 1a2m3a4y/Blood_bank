# ADR-0003: Optimistic Locking and `FOR UPDATE SKIP LOCKED` for Blood Units

## Status
Accepted

## Context
In emergencies, multiple hospitals or blood bank staff members may attempt to reserve or update the same blood unit concurrently. Double-allocating a single physical unit is unacceptable.

## Decision
1. Every `blood_units` row carries an integer `version` column. Manual status updates (`PATCH /api/units/:id`) verify `WHERE id = $1 AND version = $2` and return `409 Conflict` (`STALE_VERSION_CONFLICT`) on mismatch.
2. Automatic FEFO allocation uses PostgreSQL row-level locking (`SELECT ... ORDER BY expires_on ASC LIMIT $n FOR UPDATE SKIP LOCKED`) inside a transaction to ensure concurrent requests never lock or reserve the same unit.

## Consequences
- Zero double-allocations under concurrent emergency requests.
- Stale UI updates fail loudly with `409` instead of silently overwriting state.
