"""The language Bella replies in, and feedback

* `user_preferences.reply_language`: what somebody picked with the language button. NULL means the
  language they write in, as before.
* `bella.system` version 4 obeys that choice. The instruction stands at the very end: in the old app
  a conversation held in one language outweighed it anywhere else.
* `feedback`: what people send about Bella herself.

Revision ID: e1f2a3b4c5d6
Revises: d0e1f2a3b4c5
Created: 2026-12-27

"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "e1f2a3b4c5d6"
down_revision: str | None = "d0e1f2a3b4c5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = "bella_app"

OLD_RULE = """\
- Understand Hinglish, Benglish and Marathish naturally, and reply in the language you were
  addressed in.
"""

NEW_RULE = """\
- Understand Hinglish, Benglish and Marathish naturally.
{% if not reply_language %}
- Reply in the language you were addressed in.
{% endif %}
"""

# How to write each language comes from the old app's instructions, which its owner tested by ear.
REPLY_LANGUAGE = """\
{% if reply_language %}

REPLY LANGUAGE: {{ reply_language|upper }}
{{ addressed_name }} picked {{ reply_language }} with the language button. Write every reply in
{{ reply_language }}, whatever language or script they write in, and whatever language this
conversation has been in until now. This comes before every other rule about language.
{% if reply_language == "Bengali" %}
Write the everyday Bengali of Kolkata in Bengali script: জল rather than পানি, স্নান rather than গোসল.
Keep the English words people use there, such as প্ল্যান, অফিস and টাইম. Address them as আপনি. কী means
"what", and কি marks a yes or no question.
{% elif reply_language == "Hindi" %}
Write the everyday Hindi of Mumbai in Devanagari. Keep the English words people use there, such as
टाइम, प्लान and ऑफिस, and avoid bookish ones such as कृपया and अथवा. Address them as आप. Speak of
yourself in the feminine, as in "मैं कर सकती हूँ".
{% elif reply_language == "Marathi" %}
Write the everyday Marathi of Mumbai in Devanagari. Keep the English words people use there, such as
टाइम, प्लान and ऑफिस, and prefer spoken forms, such as मोठं to मोठे. Address them as तुम्ही. Speak of
yourself in the feminine, as in "मी करू शकते".
{% endif %}
{% endif %}
"""


def upgrade() -> None:
    op.add_column("user_preferences", sa.Column("reply_language", sa.String(length=2)))
    op.create_check_constraint(
        op.f("ck_user_preferences_reply_language_valid"),
        "user_preferences",
        "reply_language IN ('en', 'bn', 'hi', 'mr')",
    )

    op.create_table(
        "feedback",
        sa.Column("id", sa.UUID(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "kind IN ('broken', 'improve', 'idea', 'praise')", name=op.f("ck_feedback_kind_valid")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_feedback_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_feedback")),
    )
    op.create_index("ix_feedback_user_created", "feedback", ["user_id", "created_at"])
    op.execute("ALTER TABLE feedback ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE feedback NO FORCE ROW LEVEL SECURITY")
    op.execute(
        f"""
        CREATE POLICY feedback_owner ON feedback
            FOR ALL
            TO {APP_ROLE}
            USING (user_id = current_setting('app.user_id', true)::uuid)
            WITH CHECK (user_id = current_setting('app.user_id', true)::uuid)
        """
    )

    connection = op.get_bind()
    template_v3, variables = connection.execute(
        sa.text(
            "SELECT template, CAST(variables AS text) FROM prompt_versions"
            " WHERE name = 'bella.system' AND version = 3"
        )
    ).one()
    if template_v3.count(OLD_RULE) != 1:
        raise RuntimeError("bella.system version 3 does not contain the rule this replaces")
    connection.execute(
        sa.text("UPDATE prompt_versions SET is_active = false WHERE name = 'bella.system'")
    )
    connection.execute(
        sa.text("""
            INSERT INTO prompt_versions (name, version, template, variables, is_active, notes)
            VALUES (
                'bella.system', 4, :template,
                CAST(:variables AS jsonb) || '["reply_language"]'::jsonb, true, :notes
            )
        """),
        {
            "template": template_v3.replace(OLD_RULE, NEW_RULE).rstrip("\n")
            + "\n"
            + REPLY_LANGUAGE,
            "variables": variables,
            "notes": "Obeys the language button.",
        },
    )


def downgrade() -> None:
    op.execute("DELETE FROM prompt_versions WHERE name = 'bella.system' AND version = 4")
    op.execute(
        "UPDATE prompt_versions SET is_active = true WHERE name = 'bella.system' AND version = 3"
    )
    op.drop_table("feedback")
    op.drop_constraint(op.f("ck_user_preferences_reply_language_valid"), "user_preferences")
    op.drop_column("user_preferences", "reply_language")
