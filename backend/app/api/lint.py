"""
API для проверки кода на PEP8
"""
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status, Request
from pydantic import BaseModel
import pycodestyle
import tempfile
import os

from ..models.models import User
from ..core.auth import get_current_user
from ..core.rate_limit import rate_limiter, client_ip

router = APIRouter()

# Лимит размера кода (защита от DoS: гигантский файл на диск + парсинг)
MAX_CODE_SIZE = 200 * 1024  # 200 КБ


class LintRequest(BaseModel):
    code: str


class LintError(BaseModel):
    line: int
    col: int
    code: str
    message: str
    severity: str


class LintResponse(BaseModel):
    errors: List[LintError]
    error_count: int
    warning_count: int


class ErrorCollector(pycodestyle.BaseReport):
    def __init__(self, options):
        super().__init__(options)
        self.errors = []

    def error(self, line_number, offset, text, check):
        code = text[:4]
        message = text[5:]
        severity = "warning" if code[0] == 'W' else "error"
        self.errors.append(LintError(
            line=line_number,
            col=offset + 1,
            code=code,
            message=message,
            severity=severity
        ))
        return super().error(line_number, offset, text, check)


def reporter_factory(options):
    return ErrorCollector(options)


@router.post("/check", response_model=LintResponse)
async def check_pep8(
    request: LintRequest,
    http_request: Request,
    current_user: User = Depends(get_current_user)
):
    """Проверить код на соответствие PEP8"""

    # Rate limit: не более 60 проверок в минуту с одного IP
    rate_limiter.check(f"lint:{client_ip(http_request)}", max_hits=60, window_seconds=60)

    # Лимит размера кода
    if len(request.code.encode('utf-8')) > MAX_CODE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Код слишком большой. Максимум: {MAX_CODE_SIZE // 1024} КБ"
        )

    with tempfile.NamedTemporaryFile(mode='w', suffix='.py', delete=False, encoding='utf-8') as f:
        f.write(request.code)
        temp_path = f.name

    try:
        guide = pycodestyle.StyleGuide(quiet=True, reporter=reporter_factory)
        guide.check_files([temp_path])
        errors = guide.options.report.errors

        error_count = sum(1 for e in errors if e.severity == "error")
        warning_count = sum(1 for e in errors if e.severity == "warning")

        return LintResponse(
            errors=errors,
            error_count=error_count,
            warning_count=warning_count
        )
    except Exception:
        return LintResponse(errors=[], error_count=0, warning_count=0)
    finally:
        try:
            os.unlink(temp_path)
        except:
            pass
