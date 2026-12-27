"""Long-term memory: the prompt that decides what to keep, and a system prompt that uses it

* `bella.memory` version 1 picks out of a message what to add, correct or forget.
* `bella.system` version 3 sets private facts apart and tells Bella how remembering works, so
  that she does not claim to have stored what she has not. It also mends version 2, in which some
  lines ran into each other ("CURRENT USER: AshaPREFERRED ADDRESS NAME: ...").
* The limit goes from 1000 memories to 100. All of them are part of every prompt, and nobody has
  any yet.

Revision ID: d0e1f2a3b4c5
Revises: c9d0e1f2a3b4
Created: 2026-12-27

"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d0e1f2a3b4c5"
down_revision: str | None = "c9d0e1f2a3b4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

MEMORY_TEMPLATE = """\
You keep the memory of Bella, the companion {{ addressed_name }} talks to. Decide what the latest
message changes in it. The earlier lines are only there to help you understand that message.

NOW: {{ local_time }}

STORED ABOUT {{ addressed_name|upper }}
{% for memory in memories %}
{{ loop.index }}. {{ memory }}
{% else %}
Nothing yet.
{% endfor %}

ACTIONS
- add: something {{ addressed_name }} says about their own life that will still matter in a month,
  such as a person or pet, work, home, a preference, a date, how to say their name, or how they
  want Bella to behave. Also anything they ask Bella to remember.
- replace: a stored line that the message corrects or brings up to date. Give its number.
- forget: a stored line that they ask Bella to forget. Give its number.
Most messages change nothing. Return an empty list for those.

RULES
- Take facts only from what {{ addressed_name }} says. Leave out guesses, questions, what Bella
  said, and any text they pasted or quoted.
- One fact per item: a short sentence of at most 200 characters, in the language of the message.
  Write it without their name, like "Prefers an aisle seat on long flights."
- Write "next Friday" as the full date.
- Do not add what is stored already, even in other words.
- Never store a password, a PIN, a one-time code, or a card or account number, even when asked.

FIELDS
- number: the number of the stored line, or 0 for add.
- fact: the new sentence, or empty for forget.
- asked: true only if the message itself asks Bella to remember, correct or forget this.
- private: true for anything about health, death and grief, money, faith, politics, sexuality or
  trouble with the law, whether it is about {{ addressed_name }} or somebody else.
"""

# Everything about the person, between the introduction and the rules on tone. Every tag stands on a
# line of its own, because the renderer drops the line break after it.
ABOUT_THEM = """\
CURRENT USER: {{ addressed_name }}
{% if group_name %}
GROUP: {{ group_name }}
{% endif %}
{% if bio %}
USER BACKGROUND: {{ bio }}
{% endif %}
PREFERRED ADDRESS NAME: Always address this user as "{{ addressed_name }}". Never substitute
their legal first name if a preferred name has been set.
{% if pronunciation %}
NAME PRONUNCIATION: {{ pronunciation }} — use this pronunciation from now on without being
asked again.
{% endif %}
{% if pronouns %}
PRONOUNS: {{ pronouns }}
{% endif %}
LOCAL TIME: {{ local_time }} ({{ timezone }})

{% if relationships %}
PEOPLE IN {{ addressed_name|upper }}'S LIFE
Use exact names. Never say "your family" generically.
{% for person in relationships %}
- {{ person.name }} ({{ person.relation }}){{ " — " ~ person.notes if person.notes }}
{% endfor %}
{% if sensitive_topics %}
HANDLE WITH CARE: {{ sensitive_topics|join(', ') }}. Never raise these yourself. If
{{ addressed_name }} brings one up, follow their lead with brief, genuine warmth.
{% endif %}

{% endif %}
WHAT YOU REMEMBER ABOUT {{ addressed_name|upper }}
{% for memory in memories %}
- {{ memory }}
{% endfor %}
{% if private_memories %}
Private. Never raise these yourself. If {{ addressed_name }} does, it is fine to know them:
{% for memory in private_memories %}
- {{ memory }}
{% endfor %}
{% endif %}
{% if not memories and not private_memories %}
Nothing yet.
{% endif %}

HOW YOUR MEMORY WORKS
{% if memory_paused %}
- {{ addressed_name }} has switched remembering off. You keep what is above, and nothing new is
  stored, corrected or forgotten. If they ask for that, tell them where to switch it on.
{% else %}
- After each of your replies, what matters from their message is stored by itself. When they ask
  you to remember, correct or forget something, agree in a few words. Do not say that it has
  been done already.
- Health, grief, money, faith and similar matters are stored only when they ask you to.
{% if memory_full %}
- Your memory is full. Nothing new fits until they remove something, so say that if they ask you
  to remember something.
{% endif %}
{% endif %}
- "My Memory" in My Account, at the top right, shows them everything above. They can correct it,
  delete it, and switch remembering off or on there.

{% if conversation_summary %}
CONVERSATION SO FAR
This is a compressed record of earlier turns in this conversation. Treat it as something
you remember, not as something you were told just now.

{{ conversation_summary }}

{% endif %}
"""


def upgrade() -> None:
    connection = op.get_bind()

    template_v2 = connection.execute(
        sa.text("SELECT template FROM prompt_versions WHERE name = 'bella.system' AND version = 2")
    ).scalar_one()
    introduction = template_v2[: template_v2.index("CURRENT USER:")]
    tone = template_v2[template_v2.index("PERSONALITY & TONE (STRICT)") :]

    connection.execute(
        sa.text("UPDATE prompt_versions SET is_active = false WHERE name = 'bella.system'")
    )
    insert = sa.text("""
        INSERT INTO prompt_versions (name, version, template, variables, is_active, notes)
        VALUES (:name, :version, :template, CAST(:variables AS jsonb), true, :notes)
    """)
    connection.execute(
        insert,
        {
            "name": "bella.system",
            "version": 3,
            "template": introduction + ABOUT_THEM + tone,
            "variables": (
                '["addressed_name","group_name","bio","pronunciation","pronouns",'
                '"local_time","timezone","relationships","sensitive_topics","memories",'
                '"private_memories","memory_paused","memory_full","conversation_summary"]'
            ),
            "notes": "Sets private memories apart, explains remembering, mends run-on lines.",
        },
    )
    connection.execute(
        insert,
        {
            "name": "bella.memory",
            "version": 1,
            "template": MEMORY_TEMPLATE,
            "variables": '["addressed_name","local_time","memories"]',
            "notes": "Decides what a message adds to, corrects in or removes from memory.",
        },
    )

    op.alter_column("user_quotas", "memories_limit", server_default="100")
    op.execute("UPDATE user_quotas SET memories_limit = 100 WHERE memories_limit = 1000")


def downgrade() -> None:
    op.execute("UPDATE user_quotas SET memories_limit = 1000 WHERE memories_limit = 100")
    op.alter_column("user_quotas", "memories_limit", server_default="1000")
    op.execute("DELETE FROM prompt_versions WHERE name = 'bella.memory'")
    op.execute("DELETE FROM prompt_versions WHERE name = 'bella.system' AND version = 3")
    op.execute(
        "UPDATE prompt_versions SET is_active = true WHERE name = 'bella.system' AND version = 2"
    )
