"""add report_comment to users (итоговый комментарий преподавателя для PDF-отчёта)

Revision ID: f0e1d2c3b4a5
Revises: f7g8h9i0j1k2
Create Date: 2026-08-01 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'f0e1d2c3b4a5'
down_revision = 'f7g8h9i0j1k2'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('users', sa.Column('report_comment', sa.Text(), nullable=True))


def downgrade():
    op.drop_column('users', 'report_comment')
