"""add updated_by to homeworks and lesson_presets

Revision ID: d2e3f4a5b6c7
Revises: c1d2e3f4a5b6
Create Date: 2026-08-08 12:00:00.000000
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'd2e3f4a5b6c7'
down_revision = 'c1d2e3f4a5b6'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Кто последним редактировал пресет (домашки и занятия)
    op.add_column('homeworks', sa.Column('updated_by', sa.Integer(), nullable=True))
    op.create_foreign_key('fk_homeworks_updated_by_users', 'homeworks', 'users', ['updated_by'], ['id'], ondelete='SET NULL')
    op.add_column('lesson_presets', sa.Column('updated_by', sa.Integer(), nullable=True))
    op.create_foreign_key('fk_lesson_presets_updated_by_users', 'lesson_presets', 'users', ['updated_by'], ['id'], ondelete='SET NULL')


def downgrade() -> None:
    op.drop_constraint('fk_lesson_presets_updated_by_users', 'lesson_presets', type_='foreignkey')
    op.drop_column('lesson_presets', 'updated_by')
    op.drop_constraint('fk_homeworks_updated_by_users', 'homeworks', type_='foreignkey')
    op.drop_column('homeworks', 'updated_by')
