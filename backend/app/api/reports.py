"""
API для формирования PDF-отчётов по работе ученика.

Эндпоинты:
- GET  /api/reports/me/pdf?from=&to=           — отчёт текущего ученика о себе
- GET  /api/reports/student/{user_id}/pdf...   — отчёт преподавателя об ученике (только своих)
- GET  /api/reports/student/{user_id}/comment  — получить итоговый комментарий преподавателя
- PUT  /api/reports/student/{user_id}/comment  — сохранить итоговый комментарий преподавателя
"""
from typing import Optional
from datetime import datetime, timezone, timedelta, date

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession

import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..'))

from ..db.database import get_db
from ..models.models import (
    User, Attempt, Variant, Submission, Task, VariantTask,
    HomeworkAssignment, Homework, HomeworkSubmission, AccessCode,
)
from ..core.auth import get_current_teacher
from shared.models import UserRole
from shared.utils import convert_primary_to_secondary, is_deadline_overdue

MOSCOW_TZ = timezone(timedelta(hours=3))

router = APIRouter()


class CommentRequest(BaseModel):
    text: str = ""


# ---------------------------------------------------------------------------
# Период
# ---------------------------------------------------------------------------

def _parse_period(from_str: Optional[str], to_str: Optional[str]):
    """Парсит from/to (YYYY-MM-DD) в границы периода (aware, UTC).

    from → начало дня по МСК; to → конец дня по МСК.
    Отсутствующая граница → None.
    """
    period_from = period_to = None
    if from_str:
        try:
            d = date.fromisoformat(from_str.strip())
            period_from = datetime(d.year, d.month, d.day, tzinfo=MOSCOW_TZ).astimezone(timezone.utc)
        except ValueError:
            raise HTTPException(status_code=400, detail="Некорректная дата начала периода")
    if to_str:
        try:
            d = date.fromisoformat(to_str.strip())
            period_to = datetime(d.year, d.month, d.day, 23, 59, 59, 999999, tzinfo=MOSCOW_TZ).astimezone(timezone.utc)
        except ValueError:
            raise HTTPException(status_code=400, detail="Некорректная дата конца периода")
    if period_from and period_to and period_from > period_to:
        raise HTTPException(status_code=400, detail="Дата начала позже даты конца")
    return period_from, period_to


def _fmt_date(dt) -> str:
    """Дата в формате ДД.ММ.ГГГГ (по МСК)."""
    if not dt:
        return "—"
    if dt.tzinfo is not None:
        dt = dt.astimezone(MOSCOW_TZ)
    return dt.strftime('%d.%m.%Y')


def _fmt_date_time(dt) -> str:
    if not dt:
        return "—"
    if dt.tzinfo is not None:
        dt = dt.astimezone(MOSCOW_TZ)
    return dt.strftime('%d.%m.%Y %H:%M')


def _fmt_period_label(period_from, period_to) -> str:
    if period_from and period_to:
        return f"с {_fmt_date(period_from)} по {_fmt_date(period_to)}"
    if period_from:
        return f"с {_fmt_date(period_from)}"
    if period_to:
        return f"до {_fmt_date(period_to)}"
    return "за всё время"


def _fmt_minutes(seconds: Optional[int]) -> str:
    if not seconds:
        return "—"
    minutes = int(seconds) // 60
    if minutes < 60:
        return f"{minutes} мин"
    h, m = divmod(minutes, 60)
    return f"{h} ч {m} мин"


# ---------------------------------------------------------------------------
# Доступ
# ---------------------------------------------------------------------------

async def _get_teacher_student(db: AsyncSession, teacher: User, student_id: int) -> User:
    """Проверить, что ученик принадлежит преподавателю (через коды доступа)."""
    if teacher.id == student_id:
        raise HTTPException(status_code=400, detail="Это преподаватель, а не ученик")
    result = await db.execute(
        select(User).where(
            and_(
                User.id == student_id,
                User.role == UserRole.STUDENT,
                User.id.in_(
                    select(AccessCode.user_id).where(
                        and_(
                            AccessCode.created_by == teacher.id,
                            AccessCode.user_id.isnot(None),
                        )
                    )
                ),
            )
        )
    )
    student = result.scalar_one_or_none()
    if not student:
        raise HTTPException(status_code=404, detail="Ученик не найден")
    return student


async def _get_teacher_of_student(db: AsyncSession, student: User) -> Optional[User]:
    """Найти преподавателя, выдавшего код доступа ученику."""
    result = await db.execute(
        select(User).join(AccessCode, AccessCode.created_by == User.id).where(
            and_(AccessCode.user_id == student.id, AccessCode.created_by.isnot(None))
        ).limit(1)
    )
    return result.scalar_one_or_none()


# ---------------------------------------------------------------------------
# Сбор данных
# ---------------------------------------------------------------------------

async def _collect_report_data(db: AsyncSession, student: User, period_from, period_to) -> dict:
    # --- Пробные варианты за период ---
    conditions = [
        Attempt.user_id == student.id,
        Attempt.is_completed == True,  # noqa: E712
    ]
    if period_from:
        conditions.append(Attempt.completed_at >= period_from)
    if period_to:
        conditions.append(Attempt.completed_at <= period_to)

    attempts = (
        await db.execute(
            select(Attempt).where(and_(*conditions)).order_by(Attempt.completed_at.asc())
        )
    ).scalars().all()

    # Названия вариантов
    variant_ids = {a.variant_id for a in attempts if a.variant_id}
    variant_titles = {}
    if variant_ids:
        variants = (
            await db.execute(select(Variant).where(Variant.id.in_(variant_ids)))
        ).scalars().all()
        variant_titles = {v.id: v.title for v in variants}

    attempt_rows = []
    for a in attempts:
        primary = a.total_score or 0
        secondary = a.secondary_score if a.secondary_score is not None else convert_primary_to_secondary(primary)
        attempt_rows.append({
            "attempt_id": a.id,
            "variant_id": a.variant_id,
            "variant_title": variant_titles.get(a.variant_id, "Вариант"),
            "primary": primary,
            "secondary": secondary,
            "completed_at": a.completed_at,
            "time_spent": a.total_time_seconds,
        })

    # --- Подробно по последним 3 пробникам: какие задания выполнены ---
    last_three = list(reversed(attempt_rows[-3:]))
    detailed_attempts = []
    for row in last_three:
        tasks = []
        if row["variant_id"]:
            vt_rows = (
                await db.execute(
                    select(VariantTask, Task)
                    .join(Task, Task.id == VariantTask.task_id)
                    .where(VariantTask.variant_id == row["variant_id"])
                    .order_by(VariantTask.order.asc())
                )
            ).all()
            subs = (
                await db.execute(
                    select(Submission).where(
                        and_(
                            Submission.attempt_id == row["attempt_id"],
                            Submission.user_id == student.id,
                        )
                    )
                )
            ).scalars().all()
            sub_map = {s.task_id: s for s in subs}
            for vt, task in vt_rows:
                sub = sub_map.get(task.id)
                if sub and sub.status:
                    status = sub.status
                    label = {
                        "correct": "верно",
                        "partial": "частично",
                        "incorrect": "неверно",
                    }.get(status, "неверно")
                else:
                    status = None
                    label = "не решено"
                tasks.append({
                    "number": task.number,
                    "title": task.title,
                    "status": status,
                    "label": label,
                    "score": sub.score if sub else 0,
                    "max": task.max_score,
                })
        detailed_attempts.append({**row, "tasks": tasks})

    # --- Домашние задания за период (по дате выдачи) ---
    hw_rows = (
        await db.execute(
            select(HomeworkAssignment, Homework)
            .join(Homework, HomeworkAssignment.homework_id == Homework.id)
            .where(HomeworkAssignment.student_id == student.id)
        )
    ).all()

    homeworks = []
    task_ids_all = set()
    for assignment, hw in hw_rows:
        assigned_at = assignment.assigned_at
        if period_from and (not assigned_at or assigned_at < period_from):
            continue
        if period_to and (not assigned_at or assigned_at > period_to):
            continue
        task_ids = assignment.custom_task_ids or hw.task_ids or []
        task_ids_all.update(task_ids)
        homeworks.append({
            "assignment_id": assignment.id,
            "title": hw.title,
            "assigned_at": assigned_at,
            "deadline": assignment.custom_deadline or hw.deadline,
            "status": assignment.status,
            "completed_at": assignment.completed_at,
            "task_ids": task_ids,
        })

    # max_score по задачам домашек
    task_max = {}
    if task_ids_all:
        tasks = (
            await db.execute(select(Task).where(Task.id.in_(task_ids_all)))
        ).scalars().all()
        task_max = {t.id: t.max_score for t in tasks}

    # Решения по домашкам
    assignment_ids = [h["assignment_id"] for h in homeworks]
    hw_subs = []
    if assignment_ids:
        hw_subs = (
            await db.execute(
                select(HomeworkSubmission).where(HomeworkSubmission.assignment_id.in_(assignment_ids))
            )
        ).scalars().all()

    hw_stats = {}
    for s in hw_subs:
        entry = hw_stats.setdefault(s.assignment_id, {"count": 0, "score": 0})
        entry["count"] += 1
        entry["score"] += s.score or 0

    homework_rows = []
    for h in homeworks:
        stats = hw_stats.get(h["assignment_id"], {"count": 0, "score": 0})
        task_count = len(h["task_ids"])
        max_score = sum(task_max.get(tid, 1) for tid in h["task_ids"])
        status = h["status"]
        deadline = h["deadline"]
        completed_at = h["completed_at"]
        if status == "completed":
            if deadline and completed_at and completed_at > deadline:
                status_label = "выполнено с опозданием"
                status_class = "late"
            else:
                status_label = "выполнено"
                status_class = "done"
        else:
            if deadline and is_deadline_overdue(deadline):
                status_label = "просрочено"
                status_class = "overdue"
            else:
                status_label = "не выполнено"
                status_class = "not_done"
        homework_rows.append({
            "title": h["title"],
            "assigned_at": h["assigned_at"],
            "deadline": deadline,
            "status_label": status_label,
            "status_class": status_class,
            "submitted": stats["count"],
            "task_count": task_count,
            "score": stats["score"],
            "max_score": max_score,
        })

    # --- Сводка ---
    total_attempts = len(attempt_rows)
    if total_attempts:
        avg_secondary = sum(r["secondary"] for r in attempt_rows) / total_attempts
        avg_time = sum(r["time_spent"] or 0 for r in attempt_rows) // total_attempts
    else:
        avg_secondary = 0.0
        avg_time = 0

    return {
        "attempts": attempt_rows,
        "detailed_attempts": detailed_attempts,
        "homeworks": homework_rows,
        "summary": {
            "total_attempts": total_attempts,
            "avg_secondary": round(avg_secondary, 1),
            "avg_time": avg_time,
        },
    }


# ---------------------------------------------------------------------------
# SVG-график (как на странице ученика: линия с градиентом, сетка 0-100)
# ---------------------------------------------------------------------------

def _render_graph_svg(points: list) -> str:
    """points: список dict {date, primary, secondary} — по возрастанию дат."""
    n = len(points)
    if n == 0:
        return ""
    width = max(n * 80, 400)
    height = 220

    def x(i):
        return 60 + i * 80

    def y(sec):
        return 200 - sec * 1.8

    # Сетка
    grid = ""
    for gv in (0, 25, 50, 75, 100):
        grid += (
            f'<line x1="40" y1="{y(gv)}" x2="{width - 20}" y2="{y(gv)}" '
            f'stroke="#e2e8f0" stroke-width="1" stroke-dasharray="4 4"/>'
            f'<text x="35" y="{y(gv) + 4}" text-anchor="end" font-size="10" fill="#64748b">{gv}</text>'
        )

    line_points = " ".join(f"{x(i)},{y(p['secondary'])}" for i, p in enumerate(points))
    area_points = (
        f"60,200 {line_points} {x(n - 1)},200"
    )

    dots = ""
    for i, p in enumerate(points):
        dots += (
            f'<circle cx="{x(i)}" cy="{y(p["secondary"])}" r="6" fill="#ffffff" stroke="#0ea5e9" stroke-width="2"/>'
            f'<circle cx="{x(i)}" cy="{y(p["secondary"])}" r="3" fill="#0ea5e9"/>'
            f'<text x="{x(i)}" y="{y(p["secondary"]) - 12}" text-anchor="middle" font-size="11" font-weight="bold" fill="#0f172a">{p["secondary"]}</text>'
            f'<text x="{x(i)}" y="{y(p["secondary"]) - 25}" text-anchor="middle" font-size="8" fill="#94a3b8">{p["primary"]} п.</text>'
            f'<text x="{x(i)}" y="218" text-anchor="middle" font-size="9" fill="#64748b">{p["date"]}</text>'
        )

    return f'''<svg viewBox="0 0 {width} {height}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;">
  <defs>
    <linearGradient id="lineGradient" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#0ea5e9"/>
      <stop offset="100%" stop-color="#22c55e"/>
    </linearGradient>
    <linearGradient id="areaGradient" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.25"/>
      <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0"/>
    </linearGradient>
  </defs>
  {grid}
  <polygon fill="url(#areaGradient)" points="{area_points}"/>
  <polyline fill="none" stroke="url(#lineGradient)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="{line_points}"/>
  {dots}
</svg>'''


# ---------------------------------------------------------------------------
# HTML-шаблон
# ---------------------------------------------------------------------------

CSS = """
@page {
  size: A4;
  margin: 16mm 15mm 18mm 15mm;
  @bottom-right { content: counter(page); font-size: 9pt; color: #94a3b8; }
  @bottom-left { content: "__GEN_DATE__"; font-size: 9pt; color: #94a3b8; }
}
* { box-sizing: border-box; }
body { font-family: 'DejaVu Sans', sans-serif; color: #0f172a; font-size: 10pt; line-height: 1.45; margin: 0; }
h1, h2, h3, p { margin: 0; }
.section-title { font-size: 8.5pt; text-transform: uppercase; letter-spacing: 0.08em; color: #0ea5e9; font-weight: bold; margin: 18px 0 8px; padding-bottom: 4px; border-bottom: 2px solid #e2e8f0; }
.report-title { font-size: 9pt; text-transform: uppercase; letter-spacing: 0.12em; color: #64748b; font-weight: bold; margin-bottom: 4px; }
.student-name { font-size: 21pt; font-weight: bold; color: #0f172a; margin-bottom: 6px; }
.meta { color: #475569; font-size: 9.5pt; }
.meta .row { margin-top: 1px; }
.meta b { color: #0f172a; font-weight: 600; }

.summary-row { display: table; width: 100%; border-spacing: 8px 0; margin: 14px -8px 4px; }
.summary-cell { display: table-cell; width: 33.33%; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; text-align: center; }
.summary-value { font-size: 16pt; font-weight: bold; color: #0ea5e9; }
.summary-label { font-size: 8pt; color: #64748b; margin-top: 2px; }

.graph-card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; margin-top: 8px; }
.empty-note { color: #64748b; font-style: italic; padding: 8px 2px; }

.probnik-block { border: 1px solid #e2e8f0; border-radius: 12px; margin-top: 10px; page-break-inside: avoid; }
.probnik-head { padding: 10px 14px; background: #f8fafc; border-radius: 12px 12px 0 0; border-bottom: 1px solid #e2e8f0; }
.probnik-title { font-weight: bold; font-size: 10.5pt; }
.probnik-sub { color: #64748b; font-size: 8.5pt; margin-top: 1px; }
.probnik-table { width: 100%; border-collapse: collapse; font-size: 9pt; }
.probnik-table th { text-align: left; color: #94a3b8; font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.06em; padding: 6px 14px; border-bottom: 1px solid #e2e8f0; }
.probnik-table td { padding: 5px 14px; border-bottom: 1px solid #f1f5f9; }
.probnik-table tr:last-child td { border-bottom: none; }
.probnik-table .num { width: 34px; color: #94a3b8; }

.status { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 8pt; font-weight: 600; }
.status.correct { background: #dcfce7; color: #15803d; }
.status.partial { background: #fef3c7; color: #b45309; }
.status.incorrect { background: #fee2e2; color: #b91c1c; }
.status.not-solved { background: #f1f5f9; color: #64748b; }

.hw-table { width: 100%; border-collapse: collapse; font-size: 9pt; margin-top: 8px; }
.hw-table th { text-align: left; color: #94a3b8; font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.06em; padding: 7px 10px; border-bottom: 2px solid #e2e8f0; }
.hw-table td { padding: 7px 10px; border-bottom: 1px solid #f1f5f9; }
.hw-table tr:last-child td { border-bottom: none; }
.hw-table .done { background: #dcfce7; color: #15803d; }
.hw-table .late { background: #fef3c7; color: #b45309; }
.hw-table .overdue { background: #fee2e2; color: #b91c1c; }
.hw-table .not_done { background: #f1f5f9; color: #64748b; }
.hw-score { font-weight: 600; }

.comment-block { border: 1px solid #e2e8f0; border-left: 4px solid #0ea5e9; border-radius: 8px; padding: 12px 14px; margin-top: 8px; white-space: pre-wrap; page-break-inside: avoid; }
"""


def _build_html(data: dict, student: User, teacher_name: str, period_label: str, gen_date: str) -> str:
    summary = data["summary"]
    attempts = data["attempts"]
    detailed = data["detailed_attempts"]
    homeworks = data["homeworks"]
    comment = (student.report_comment or "").strip()

    # График
    points = [
        {
            "date": _fmt_date(a["completed_at"]),
            "primary": a["primary"],
            "secondary": a["secondary"],
        }
        for a in attempts
    ]
    graph_svg = _render_graph_svg(points) if points else ""

    # Сводка
    summary_html = f"""
    <div class="summary-row">
      <div class="summary-cell"><div class="summary-value">{summary['total_attempts']}</div><div class="summary-label">пробников завершено</div></div>
      <div class="summary-cell"><div class="summary-value">{summary['avg_secondary']}</div><div class="summary-label">средний балл (вторичный)</div></div>
      <div class="summary-cell"><div class="summary-value">{_fmt_minutes(summary['avg_time'])}</div><div class="summary-label">среднее время</div></div>
    </div>
    """

    # График-секция
    graph_html = f"""
    <div class="section-title">Пробные варианты</div>
    {summary_html}
    <div class="graph-card">
      {graph_svg if graph_svg else '<div class="empty-note">За выбранный период пробники не выполнялись.</div>'}
    </div>
    """

    # Подробно по последним 3
    detailed_html = ""
    if detailed:
        blocks = []
        for d in detailed:
            rows = ""
            for t in d["tasks"]:
                cls = {
                    "correct": "correct",
                    "partial": "partial",
                    "incorrect": "incorrect",
                    None: "not-solved",
                }.get(t["status"], "not-solved")
                score_str = f"{t['score']}/{t['max']}" if t["status"] else "—"
                rows += (
                    f'<tr><td class="num">№{t["number"]}</td>'
                    f'<td>{t["title"]}</td>'
                    f'<td style="width:110px"><span class="status {cls}">{t["label"]}</span></td>'
                    f'<td style="width:70px;text-align:right">{score_str}</td></tr>'
                )
            blocks.append(f"""
            <div class="probnik-block">
              <div class="probnik-head">
                <div class="probnik-title">{d['variant_title']}</div>
                <div class="probnik-sub">{_fmt_date_time(d['completed_at'])} · {d['primary']} первичных · {d['secondary']} вторичных · время {_fmt_minutes(d['time_spent'])}</div>
              </div>
              <table class="probnik-table">
                <tr><th>Задание</th><th>Название</th><th>Результат</th><th style="text-align:right">Балл</th></tr>
                {rows}
              </table>
            </div>
            """)
        detailed_html = f"""
        <div class="section-title">Подробно по последним {len(detailed)} пробникам</div>
        {''.join(blocks)}
        """

    # Домашки
    hw_html = ""
    if homeworks:
        rows = ""
        for h in homeworks:
            rows += (
                f'<tr>'
                f'<td><b>{h["title"]}</b></td>'
                f'<td>{_fmt_date(h["assigned_at"])}</td>'
                f'<td>{_fmt_date(h["deadline"])}</td>'
                f'<td><span class="status {h["status_class"]}">{h["status_label"]}</span></td>'
                f'<td style="text-align:right">{h["submitted"]}/{h["task_count"]}</td>'
                f'<td style="text-align:right" class="hw-score">{h["score"]}/{h["max_score"]}</td>'
                f'</tr>'
            )
        hw_html = f"""
        <div class="section-title">Домашние задания</div>
        <table class="hw-table">
          <tr>
            <th style="width:30%">Название</th>
            <th>Выдано</th>
            <th>Дедлайн</th>
            <th>Статус</th>
            <th style="text-align:right">Задач</th>
            <th style="text-align:right">Баллы</th>
          </tr>
          {rows}
        </table>
        """

    # Комментарий преподавателя
    comment_html = ""
    if comment:
        comment_html = f"""
        <div class="section-title">Комментарий преподавателя</div>
        <div class="comment-block">{comment}</div>
        """

    css = CSS.replace("__GEN_DATE__", gen_date)

    return f"""<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<style>{css}</style>
</head>
<body>
  <div class="report-title">Отчёт по работе ученика</div>
  <div class="student-name">{student.full_name}</div>
  <div class="meta">
    <div class="row">Преподаватель: <b>{teacher_name}</b></div>
    <div class="row">Период: <b>{period_label}</b></div>
    <div class="row">Сформирован: {gen_date}</div>
  </div>

  {graph_html}
  {detailed_html}
  {hw_html}
  {comment_html}
</body>
</html>"""


# ---------------------------------------------------------------------------
# Генерация PDF
# ---------------------------------------------------------------------------

def _generate_pdf(html_str: str) -> bytes:
    try:
        from weasyprint import HTML
    except ImportError as e:
        raise HTTPException(
            status_code=500,
            detail="PDF-движок не установлен (weasyprint). Обратитесь к администратору.",
        ) from e
    try:
        return HTML(string=html_str).write_pdf()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Ошибка формирования PDF: {e}") from e


# ---------------------------------------------------------------------------
# Эндпоинты
# ---------------------------------------------------------------------------

@router.get("/student/{user_id}/pdf")
async def get_student_report_pdf(
    user_id: int,
    from_: Optional[str] = Query(None, alias="from"),
    to: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher),
):
    """PDF-отчёт преподавателя об ученике (только о своих)."""
    student = await _get_teacher_student(db, current_user, user_id)
    period_from, period_to = _parse_period(from_, to)
    data = await _collect_report_data(db, student, period_from, period_to)
    gen_date = datetime.now(MOSCOW_TZ).strftime('%d.%m.%Y')
    html_str = _build_html(
        data, student, current_user.full_name,
        _fmt_period_label(period_from, period_to), gen_date,
    )
    pdf = _generate_pdf(html_str)
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=report_{student.id}.pdf"},
    )


@router.get("/student/{user_id}/comment")
async def get_student_comment(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher),
):
    """Получить итоговый комментарий преподавателя для ученика."""
    student = await _get_teacher_student(db, current_user, user_id)
    return {"text": student.report_comment or ""}


@router.put("/student/{user_id}/comment")
async def set_student_comment(
    user_id: int,
    request: CommentRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher),
):
    """Сохранить итоговый комментарий преподавателя для ученика."""
    student = await _get_teacher_student(db, current_user, user_id)
    student.report_comment = (request.text or "").strip()
    await db.commit()
    return {"text": student.report_comment}
