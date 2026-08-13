"""create teacher_invites table

Revision ID: f5g6h7i8j9k0
Revises: f0a1b2c3d4e5
Create Date: 2026-08-10 12:00:00.000000
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'f5g6h7i8j9k0'
down_revision = 'f0a1b2c3d4e5'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'teacher_invites',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('code', sa.String(32), nullable=False),
        sa.Column('created_by', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('is_used', sa.Boolean(), nullable=False, server_default=sa.text('false')),
        sa.Column('used_by', sa.Integer(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('used_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index('ix_teacher_invites_code', 'teacher_invites', ['code'], unique=True)
    op.create_index('ix_teacher_invites_id', 'teacher_invites', ['id'])


def downgrade() -> None:
    op.drop_index('ix_teacher_invites_id', table_name='teacher_invites')
    op.drop_index('ix_teacher_invites_code', table_name='teacher_invites')
    op.drop_table('teacher_invites')
