"""Let the orphan sweep recover `pending` replies as well as `streaming` ones

A reply is `pending` from the moment its turn is saved until its stream is first opened. When
the reader disappears in between — a closed tab, a crash — nothing ever starts it, and the row
offers no way to retry.

Revision ID: c9d0e1f2a3b4
Revises: b8c9d0e1f2a3
Created: 2026-12-26

"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "c9d0e1f2a3b4"
down_revision: str | None = "b8c9d0e1f2a3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# CREATE OR REPLACE keeps the EXECUTE grant the original migration gave the app role.
_SWEEP = """
    CREATE OR REPLACE FUNCTION fail_orphaned_generations(p_grace_seconds integer)
    RETURNS integer
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
        affected integer;
    BEGIN
        UPDATE messages
        SET status = 'failed',
            error = jsonb_build_object(
                'code', 'generation_interrupted',
                'message', 'The reply was interrupted and can be retried.'
            )
        WHERE status IN (<statuses>)
          AND created_at < now() - make_interval(secs => p_grace_seconds);
        GET DIAGNOSTICS affected = ROW_COUNT;
        RETURN affected;
    END
    $$;
"""


def upgrade() -> None:
    op.execute(_SWEEP.replace("<statuses>", "'pending', 'streaming'"))


def downgrade() -> None:
    op.execute(_SWEEP.replace("<statuses>", "'streaming'"))
