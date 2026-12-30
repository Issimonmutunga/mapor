"""Logical schema of the central spreadsheet: one tab per record type."""

TABLES: dict[str, list[str]] = {
    "USERS": ["user_id", "email", "display_name", "status", "created_at", "last_login"],
    "PROJECTS": [
        "project_id", "user_id", "project_name", "description",
        "geographic_level", "status", "created_at", "updated_at",
    ],
    "CLASSES": ["class_id", "project_id", "class_name", "colour_hex", "description", "created_at"],
    "ASSIGNMENTS": [
        "assignment_id", "project_id", "geographic_unit_id", "class_id", "updated_at", "updated_by",
    ],
    "ACTIVITY_LOG": [
        "operation_id", "user_id", "project_id", "operation_type", "entity_id", "timestamp", "status",
    ],
    "WALLET": ["user_id", "balance", "updated_at"],
    "CREDIT_TRANSACTIONS": [
        "transaction_id", "user_id", "transaction_type", "amount", "reference", "status", "created_at",
    ],
    "ANALYTICS_JOBS": [
        "job_id", "user_id", "project_id", "analysis_type", "credits_charged",
        "status", "result_reference", "created_at",
    ],
    "SYNC_QUEUE": ["operation_id", "operation_type", "payload", "created_at", "attempts", "status"],
}
