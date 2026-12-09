# Business Rules

## 1. Blood Compatibility by Component
Packed red-cell compatibility is stored in `blood_compatibility` and copied into the component-specific `component_blood_compatibility` table in `request_db` (not hard-coded conditionals):

| Recipient | Compatible Donor Blood Groups |
|---|---|
| `O-` | `O-` |
| `O+` | `O-`, `O+` |
| `A-` | `O-`, `A-` |
| `A+` | `O-`, `O+`, `A-`, `A+` |
| `B-` | `O-`, `B-` |
| `B+` | `O-`, `O+`, `B-`, `B+` |
| `AB-` | `O-`, `A-`, `B-`, `AB-` |
| `AB+` | `O-`, `O+`, `A-`, `A+`, `B-`, `B+`, `AB-`, `AB+` |

For automated donor discovery, `WHOLE_BLOOD`, `PLATELETS`, and `PLASMA` use exact blood-group matches. This is deliberately conservative: their compatibility is not inferred from the packed red-cell matrix. A blood bank remains responsible for verifying clinical suitability and all required testing before scheduling or transfusion. This application is not a transfusion decision system.

## 2. Donor Eligibility
- `last_donation_date` is stored on the donor profile.
- The minimum waiting period is stored in `eligibility_config` (default `90` days for whole-blood / red-cell donations in India per NBTC reference; confirm national guidance before any production use).
- Attempting to record a donation before the waiting period ends fails with `400 DONOR_NOT_ELIGIBLE`.

## 3. Blood Unit Lifecycle & FEFO Allocation
- Statuses: `AVAILABLE -> RESERVED -> USED`, or `AVAILABLE -> EXPIRED` / `DISCARDED`.
- Shelf life is configurable in `component_expiry_config` (default `35` days for `WHOLE_BLOOD`, `42` days for `RED_CELLS`).
- Daily job marks units past `expires_on` as `EXPIRED` and emits `unit.expired`; units expiring within 7 days emit `unit.expiring`.
- Unit allocation orders by `expires_on ASC` (First Expiry, First Out) with `FOR UPDATE SKIP LOCKED`.

## 4. Request and Volunteer Workflow

Hospital requests are addressed to one verified blood bank. The bank reviews each request and chooses which eligible donor offers to confirm. Automatic matching does not contact donors.

```text
Hospital                 Blood bank                    Donor
   │ POST request           │                             │
   ├───────────────────────►│ SUBMITTED                   │
   │                        ├── accept and publish ──────►│ sees compatible need
   │                        │                             ├── volunteer
   │                        │◄────────────────────────────┤ VOLUNTEERED
   │                        ├── confirm schedule ────────►│ CONFIRMED
   │                        ├── mark donated              │
   │◄───────────────────────┤ units and history updated   │ DONATED
```

- Request: `SUBMITTED → PUBLISHED → PARTIALLY_FULFILLED → FULFILLED`.
- Bank may reject a submitted request; a hospital may cancel before full fulfilment; requests may expire after their deadline.
- Volunteer: `VOLUNTEERED → CONFIRMED → DONATED`, or exit to `DECLINED` or `WITHDRAWN`.
- Blood banks can act only on requests addressed to their own account. Hospitals can read and cancel only their own requests.
- Donors see compatible published requirements in their city. They can withdraw only before confirmation.
- Donor contact information is shared with the selected blood bank after volunteering. Hospitals receive no donor profile; donors see bank contact details only after confirmation.
- Every request status transition is written to `request_status_history`. Donation and inventory creation are idempotent by volunteer ID.
- Urgency levels: `CRITICAL`, `URGENT`, `ROUTINE`.

## 5. Role Permissions

| Action | Admin | Hospital | Blood bank | Donor |
|---|:---:|:---:|:---:|:---:|
| Create/manage accounts and view audit logs | ✓ | | | |
| Create and track own requests | | ✓ | | |
| Review, publish, reject requests | | | ✓ | |
| Confirm, decline, record donations | | | ✓ | |
| View own bank inventory | | | ✓ | |
| View compatible local needs and volunteer | | | | ✓ |

## 6. Account Access

- Admin-created accounts receive a one-time temporary password and must change it on first sign-in.
- Disabled and soft-deleted users are rejected at the gateway. Changing `token_version` revokes existing access tokens immediately.
- An admin cannot disable or demote their own account. The last active admin cannot be disabled, demoted, or deleted.
- Role changes are blocked while a user has an open hospital request or volunteer commitment.
- Administrative changes are recorded in `audit_logs`.
