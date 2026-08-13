"""add parent_id and sub_index to tasks (group tasks 19-21)

Revision ID: e4d5c6b7a891
Revises: fb7c859e6722
Create Date: 2026-07-30 23:02:04.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'e4d5c6b7a891'
down_revision = 'fb7c859e6722'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('tasks', sa.Column('parent_id', sa.Integer(), sa.ForeignKey('tasks.id', ondelete='SET NULL'), nullable=True, index=True))
    op.add_column('tasks', sa.Column('sub_index', sa.Integer(), nullable=True))


def downgrade():
    op.drop_column('tasks', 'sub_index')
    op.drop_column('tasks', 'parent_id')
