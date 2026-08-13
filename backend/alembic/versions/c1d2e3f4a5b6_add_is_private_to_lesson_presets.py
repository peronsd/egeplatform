"""add is_private to lesson_presets

Revision ID: c1d2e3f4a5b6
Revises: b1c2d3e4f5a6
Create Date: 2026-08-07 20:30:00.000000
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'c1d2e3f4a5b6'
down_revision = 'b1c2d3e4f5a6'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('lesson_presets', sa.Column('is_private', sa.Boolean(), nullable=False, server_default=sa.true()))
    # существующие пресеты становятся приватными (видны только создателю)


def downgrade() -> None:
    op.drop_column('lesson_presets', 'is_private')
