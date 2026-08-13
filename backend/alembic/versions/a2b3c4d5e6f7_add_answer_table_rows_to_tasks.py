"""add answer_table_rows to tasks (multi-row answer table)

Revision ID: a2b3c4d5e6f7
Revises: e4d5c6b7a891
Create Date: 2026-07-31 00:30:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'a2b3c4d5e6f7'
down_revision = 'e4d5c6b7a891'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('tasks', sa.Column('answer_table_rows', sa.Integer(), nullable=True))


def downgrade():
    op.drop_column('tasks', 'answer_table_rows')
