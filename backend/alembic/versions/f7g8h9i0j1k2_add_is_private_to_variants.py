"""add is_private to variants

Revision ID: f7g8h9i0j1k2
Revises: f6g7h8i9j0k1
Create Date: 2026-08-08 15:00:00.000000
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'f7g8h9i0j1k2'
down_revision = 'f6g7h8i9j0k1'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('variants', sa.Column('is_private', sa.Boolean(), nullable=False, server_default=sa.false()))
    # существующие пресеты вариантов становятся публичными (по умолчанию)


def downgrade() -> None:
    op.drop_column('variants', 'is_private')
