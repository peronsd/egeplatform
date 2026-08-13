"""add task_checklist_items (чек-лист заданий по ученикам)

Revision ID: d8e7f6a5b4c3
Revises: f0e1d2c3b4a5
Create Date: 2026-08-09 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'd8e7f6a5b4c3'
down_revision = 'f0e1d2c3b4a5'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'task_checklist_items',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('student_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('teacher_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('task_number', sa.String(16), nullable=False),
        sa.Column('status', sa.String(16), nullable=True),
        sa.Column('comment', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()')),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('updated_by', sa.Integer(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.UniqueConstraint('student_id', 'teacher_id', 'task_number', name='uq_task_checklist_item'),
    )
    op.create_index('ix_task_checklist_items_id', 'task_checklist_items', ['id'])
    op.create_index('ix_task_checklist_items_teacher_id', 'task_checklist_items', ['teacher_id'])


def downgrade():
    op.drop_index('ix_task_checklist_items_teacher_id', table_name='task_checklist_items')
    op.drop_index('ix_task_checklist_items_id', table_name='task_checklist_items')
    op.drop_table('task_checklist_items')
