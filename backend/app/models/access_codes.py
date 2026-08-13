"""
Модель для кодов доступа
"""
from sqlalchemy import Column, Integer, String, Boolean, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from ..db.database import Base


class AccessCode(Base):
    """Модель одноразового кода доступа"""
    __tablename__ = "access_codes"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(8), unique=True, nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True)

    # Статус
    is_used = Column(Boolean, default=False, index=True)
    is_active = Column(Boolean, default=True, index=True)

    # Информация о создании
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Использование
    used_at = Column(DateTime(timezone=True), nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=True)

    # Связи
    user = relationship("User", foreign_keys=[user_id], back_populates="access_codes")
    creator = relationship("User", foreign_keys=[created_by])
