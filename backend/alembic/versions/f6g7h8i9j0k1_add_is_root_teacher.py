"""add is_root_teacher to users

Revision ID: f6g7h8i9j0k1
Revises: f5g6h7i8j9k0
Create Date: 2026-08-08 14:00:00.000000
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'f6g7h8i9j0k1'
down_revision = 'f5g6h7i8j9k0'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('users', sa.Column(
        'is_root_teacher', sa.Boolean(), nullable=False, server_default=sa.text('false')
    ))
    # Первый зарегистрированный преподаватель (минимальный id) становится root
    op.execute("""
        UPDATE users SET is_root_teacher = true
        WHERE id = (SELECT MIN(id) FROM users WHERE role = 'TEACHER')
    """)


def downgrade() -> None:
    op.drop_column('users', 'is_root_teacher')
