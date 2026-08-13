"""drop telegram artifacts

Revision ID: f0a1b2c3d4e5
Revises: e3f4a5b6c7d8
Create Date: 2026-08-10 10:00:00.000000
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'f0a1b2c3d4e5'
down_revision = 'e3f4a5b6c7d8'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Удаляем таблицу одноразовых токенов привязки Telegram
    op.execute("DROP TABLE IF EXISTS telegram_link_tokens")
    # Удаляем колонку telegram_id из users (IF EXISTS на случай свежей БД)
    op.execute("ALTER TABLE users DROP COLUMN IF EXISTS telegram_id")


def downgrade() -> None:
    # Восстанавливаем (насколько возможно) для отката миграции
    op.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_id INTEGER")
    op.execute(
        "CREATE TABLE IF NOT EXISTS telegram_link_tokens ("
        "id SERIAL PRIMARY KEY, "
        "user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, "
        "token_hash VARCHAR(64) NOT NULL, "
        "expires_at TIMESTAMP WITH TIME ZONE NOT NULL, "
        "is_used BOOLEAN DEFAULT false, "
        "created_at TIMESTAMP WITH TIME ZONE DEFAULT now()"
        ")"
    )
