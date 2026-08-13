"""
Проверки принадлежности данных (IDOR-защита).

Единая схема: «ученик принадлежит преподавателю», если у преподавателя есть
код доступа (AccessCode), созданный им и привязанный к этому ученику.
"""
from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.models import AccessCode


async def is_student_of_teacher(
    db: AsyncSession, teacher_id: int, student_id: int
) -> bool:
    """Вернуть True, если ученик привязан к преподавателю кодом доступа."""
    result = await db.execute(
        select(AccessCode.id).where(
            and_(
                AccessCode.created_by == teacher_id,
                AccessCode.user_id == student_id,
            )
        ).limit(1)
    )
    return result.scalar_one_or_none() is not None
