"""add updated_by to variants

Revision ID: e3f4a5b6c7d8
Revises: d2e3f4a5b6c7
Create Date: 2026-08-08 13:00:00.000000
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'e3f4a5b6c7d8'
down_revision = 'd2e3f4a5b6c7'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Кто последним редактировал пресет варианта
    op.add_column('variants', sa.Column('updated_by', sa.Integer(), nullable=True))
    op.create_foreign_key('fk_variants_updated_by_users', 'variants', 'users', ['updated_by'], ['id'], ondelete='SET NULL')


def downgrade() -> None:
    op.drop_constraint('fk_variants_updated_by_users', 'variants', type_='foreignkey')
    op.drop_column('variants', 'updated_by')
