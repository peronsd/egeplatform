"""
Утилиты для работы с данными
"""
import re
from typing import List, Dict, Any
from .constants import SCORE_CONVERSION_TABLE


def convert_primary_to_secondary(primary_score: int) -> int:
    """
    Конвертация первичного балла во вторичный

    Args:
        primary_score: Первичный балл (0-29)

    Returns:
        Вторичный балл (0-100)
    """
    if primary_score < 0:
        return 0
    if primary_score > 29:
        return 100
    return SCORE_CONVERSION_TABLE.get(primary_score, 0)


def calculate_total_score(submissions: List[Dict[str, Any]]) -> tuple[int, int]:
    """
    Подсчёт общего балла по всем решениям

    Args:
        submissions: Список решений с полями score, task_id

    Returns:
        (первичный_балл, вторичный_балл)
    """
    primary = sum(sub.get('score', 0) for sub in submissions)
    secondary = convert_primary_to_secondary(primary)
    return primary, secondary


def normalize_answer(answer: str, case_sensitive: bool = False) -> str:
    """
    Нормализация ответа для сравнения

    Args:
        answer: Исходный ответ
        case_sensitive: Учитывать регистр

    Returns:
        Нормализованный ответ
    """
    if not case_sensitive:
        answer = answer.lower()

    # Убираем лишние пробелы
    answer = answer.strip()
    answer = re.sub(r'\s+', ' ', answer)

    return answer


SCORING_ALL_OR_NOTHING = "all_or_nothing"
SCORING_TABLE_ROWS = "table_rows"
SCORING_TASK_26 = "task_26"
SCORING_TASK_27 = "task_27"


def get_task_scoring_rule(task_number: int, table_rows: int = 0, max_score: int = 1) -> str:
    """
    Определяет правило оценивания задания по правилам ЕГЭ по информатике.

    - 26: 2 балла максимум; по 1 баллу за каждое число на своей позиции
      (одна строка из двух чисел, строго позиционная проверка)
    - 27: 2 балла максимум; по 1 баллу за каждую полностью верную строку
      (две строки по два числа, строго позиционная проверка)
    - Склеенный блок (19-21): таблица ответов, где max_score равен числу
      строк — 1 балл за каждую полностью верную строку
    - Остальные (1-25, включая таблицу задания 25 до 10 строк): всё или ничего
    """
    if task_number == 26:
        return SCORING_TASK_26
    if task_number == 27:
        return SCORING_TASK_27
    if (table_rows or 0) > 0 and (task_number in (19, 20, 21) or max_score == table_rows):
        return SCORING_TABLE_ROWS
    return SCORING_ALL_OR_NOTHING


def evaluate_answers(
    student_answers: List[str],
    correct_answers: List[str],
    case_sensitive: bool = False,
    order_important: bool = True,
    table_rows: int = 0,
    scoring_rule: str = SCORING_ALL_OR_NOTHING,
) -> tuple[bool, float, int, int]:
    """
    Оценка ответов по правилам ЕГЭ с поддержкой частичных баллов.

    Args:
        student_answers: Ответы ученика
        correct_answers: Правильные ответы
        case_sensitive: Учитывать регистр
        order_important: Важен ли порядок (для обычных многозначных ответов)
        table_rows: Количество строк таблицы ответов (2 колонки)
        scoring_rule: Правило оценивания (см. get_task_scoring_rule)

    Returns:
        (полностью_правильно, процент_правильных, правильных_единиц, всего_единиц)
        Единица = строка таблицы (table_rows), ячейка пары (26/27) или
        единый ответ (всё-или-ничего).
    """
    if not student_answers or not correct_answers:
        total = {
            SCORING_TABLE_ROWS: table_rows or 1,
            SCORING_TASK_26: 2,
            SCORING_TASK_27: 2,
        }.get(scoring_rule, 1)
        return False, 0.0, 0, total

    student_norm = [normalize_answer(a, case_sensitive) for a in student_answers]
    correct_norm = [normalize_answer(a, case_sensitive) for a in correct_answers]

    if scoring_rule == SCORING_TABLE_ROWS:
        # Таблица ответов: сравниваем по строкам (2 колонки)
        cols = max(1, len(correct_norm) // table_rows)
        correct_units = 0
        for r in range(table_rows):
            row_ok = True
            for c in range(cols):
                i = r * cols + c
                if i >= len(correct_norm):
                    break
                s = student_norm[i] if i < len(student_norm) else ''
                if s != correct_norm[i]:
                    row_ok = False
                    break
            if row_ok:
                correct_units += 1
        total_units = table_rows
        percentage = (correct_units / total_units * 100) if total_units > 0 else 0.0
        return correct_units == total_units, percentage, correct_units, total_units

    elif scoring_rule == SCORING_TASK_26:
        # 2 ячейки: [a, b]. По 1 баллу за каждое число на своей позиции (максимум 2).
        if len(correct_norm) != 2:
            return (True, 100.0, 1, 1) if student_norm == correct_norm else (False, 0.0, 0, 1)
        s1 = student_norm[0] if len(student_norm) > 0 else ''
        s2 = student_norm[1] if len(student_norm) > 1 else ''
        correct_units = int(s1 == correct_norm[0]) + int(s2 == correct_norm[1])
        if correct_units == 2:
            return True, 100.0, 2, 2
        return False, (correct_units / 2 * 100), correct_units, 2

    elif scoring_rule == SCORING_TASK_27:
        # 2 пары: [a1, a2, b1, b2]. По 1 баллу за каждую полностью верную строку (максимум 2).
        if len(correct_norm) != 4:
            return (True, 100.0, 1, 1) if student_norm == correct_norm else (False, 0.0, 0, 1)
        s1 = student_norm[0] if len(student_norm) > 0 else ''
        s2 = student_norm[1] if len(student_norm) > 1 else ''
        s3 = student_norm[2] if len(student_norm) > 2 else ''
        s4 = student_norm[3] if len(student_norm) > 3 else ''
        pair1_ok = s1 == correct_norm[0] and s2 == correct_norm[1]
        pair2_ok = s3 == correct_norm[2] and s4 == correct_norm[3]
        correct_units = int(pair1_ok) + int(pair2_ok)
        if correct_units == 2:
            return True, 100.0, 2, 2
        return False, (correct_units / 2 * 100), correct_units, 2

    else:  # SCORING_ALL_OR_NOTHING
        if order_important:
            max_len = max(len(student_norm), len(correct_norm))
            student_norm.extend([''] * (max_len - len(student_norm)))
            correct_norm.extend([''] * (max_len - len(correct_norm)))
            fully = all(s == c for s, c in zip(student_norm, correct_norm))
        else:
            fully = set(student_norm) == set(correct_norm)
        return (True, 100.0, 1, 1) if fully else (False, 0.0, 0, 1)


def is_deadline_overdue(deadline) -> bool:
    """
    Проверяет, просрочен ли дедлайн.
    
    Args:
        deadline: datetime объект или строка ISO (с таймзоной или без)
    
    Returns:
        True если дедлайн просрочен
    """
    if deadline is None:
        return False
    
    from datetime import datetime, timezone, timedelta
    
    moscow_tz = timezone(timedelta(hours=3))
    now = datetime.now(moscow_tz)
    
    if isinstance(deadline, str):
        deadline = datetime.fromisoformat(deadline)
    
    if deadline.tzinfo is None:
        deadline = deadline.replace(tzinfo=moscow_tz)
    
    return now > deadline
