"""
API для загрузки файлов
"""
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File
from sqlalchemy.ext.asyncio import AsyncSession
from datetime import datetime
import uuid
from pathlib import Path

from ..db.database import get_db
from ..models.models import User
from ..core.auth import get_current_user, get_current_teacher
from ..core.config import settings

router = APIRouter()

# Разрешённые типы файлов
ALLOWED_IMAGE_TYPES = {'image/jpeg', 'image/png', 'image/gif', 'image/webp'}
ALLOWED_DOCUMENT_TYPES = {
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel.sheet.macroEnabled.12',
    'application/vnd.ms-excel.sheet.binary.macroEnabled.12',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.oasis.opendocument.text',
    'application/vnd.oasis.opendocument.spreadsheet',
    'application/vnd.oasis.opendocument.presentation',
    'application/vnd.oasis.opendocument.graphics',
    'text/csv',
    'application/csv',
    'text/plain',
    'application/rtf',
    'text/rtf',
    'application/zip',
    'application/x-rar-compressed',
    'application/x-7z-compressed',
    'application/octet-stream',
}
ALLOWED_FILE_TYPES = ALLOWED_IMAGE_TYPES | ALLOWED_DOCUMENT_TYPES

# Разрешённые расширения файлов (дополнительная проверка к content_type)
ALLOWED_IMAGE_EXTS = {'.png', '.jpg', '.jpeg', '.gif', '.webp'}
ALLOWED_DOCUMENT_EXTS = {
    '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.xlsm', '.xlsb',
    '.ppt', '.pptx', '.odt', '.ods', '.odp', '.odg',
    '.csv', '.txt', '.rtf', '.zip', '.rar', '.7z'
}

# Сигнатуры файлов (magic bytes) — защита от подмены content_type (например, SVG под видом PNG)
_PNG_MAGIC = b'\x89PNG\r\n\x1a\n'
_JPEG_MAGIC = b'\xff\xd8\xff'
_GIF_MAGIC = (b'GIF87a', b'GIF89a')

# Маппинг расширения документа → обязательная сигнатура (None = не проверяем)
_DOC_MAGIC = {
    '.pdf': (b'%PDF-',),
    '.doc': (b'\xd0\xcf\x11\xe0',),
    '.docx': (b'PK\x03\x04', b'PK\x05\x06'),
    '.xls': (b'PK\x03\x04', b'PK\x05\x06', b'\xd0\xcf\x11\xe0'),
    '.xlsx': (b'PK\x03\x04', b'PK\x05\x06'),
    '.xlsm': (b'PK\x03\x04', b'PK\x05\x06'),
    '.xlsb': (b'PK\x03\x04', b'PK\x05\x06'),
    '.ppt': (b'\xd0\xcf\x11\xe0',),
    '.pptx': (b'PK\x03\x04', b'PK\x05\x06'),
    '.odt': (b'PK\x03\x04', b'PK\x05\x06'),
    '.ods': (b'PK\x03\x04', b'PK\x05\x06'),
    '.odp': (b'PK\x03\x04', b'PK\x05\x06'),
    '.odg': (b'PK\x03\x04', b'PK\x05\x06'),
    '.zip': (b'PK\x03\x04', b'PK\x05\x06'),
    '.rar': (b'Rar!\x1a\x07',),
    '.7z': (b'7z\xbc\xaf\x27\x1c',),
    '.rtf': (b'{\\rtf',),
    '.csv': None,
    '.txt': None,
}


def _is_image_content(content: bytes) -> bool:
    """Проверить, что содержимое — реальное изображение (по сигнатуре)."""
    return (
        content.startswith(_PNG_MAGIC)
        or content.startswith(_JPEG_MAGIC)
        or content.startswith(_GIF_MAGIC)
        or (content.startswith(b'RIFF') and content[8:12] == b'WEBP')
    )


def _check_image_upload(file: UploadFile, content: bytes) -> None:
    """Проверка изображения: расширение + сигнатура."""
    ext = Path(file.filename or '').suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Недопустимое расширение файла. Разрешены: {', '.join(sorted(ALLOWED_IMAGE_EXTS))}"
        )
    if not _is_image_content(content):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Файл повреждён или не является изображением (проверка сигнатуры)"
        )


def _check_document_upload(file: UploadFile, content: bytes) -> None:
    """Проверка документа: расширение + сигнатура."""
    ext = Path(file.filename or '').suffix.lower()
    if ext not in ALLOWED_DOCUMENT_EXTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Недопустимое расширение файла. Разрешены: {', '.join(sorted(ALLOWED_DOCUMENT_EXTS))}"
        )
    magic = _DOC_MAGIC.get(ext)
    if magic and not any(content.startswith(m) for m in magic):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Файл повреждён или не соответствует заявленному типу"
        )


def _check_submission_upload(file: UploadFile, content: bytes) -> None:
    """Проверка файла решения: изображение или документ."""
    ext = Path(file.filename or '').suffix.lower()
    if ext in ALLOWED_IMAGE_EXTS:
        _check_image_upload(file, content)
    elif ext in ALLOWED_DOCUMENT_EXTS:
        _check_document_upload(file, content)
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Недопустимое расширение файла. Разрешены: {', '.join(sorted(ALLOWED_IMAGE_EXTS | ALLOWED_DOCUMENT_EXTS))}"
        )

# Максимальные размеры
MAX_IMAGE_SIZE = 5 * 1024 * 1024  # 5MB
MAX_DOCUMENT_SIZE = 20 * 1024 * 1024  # 20MB
MAX_SUBMISSION_SIZE = 50 * 1024 * 1024  # 50MB


def get_upload_path(file_type: str) -> Path:
    """Получить путь для загрузки файла"""
    base_path = Path(settings.UPLOAD_DIR)

    if file_type.startswith('image/'):
        return base_path / 'images'
    else:
        return base_path / 'documents'


def generate_filename(original_filename: str) -> str:
    """Генерация уникального имени файла"""
    ext = Path(original_filename).suffix
    unique_id = uuid.uuid4().hex[:12]
    timestamp = datetime.utcnow().strftime('%Y%m%d_%H%M%S')
    return f"{timestamp}_{unique_id}{ext}"


@router.post("/upload/image")
async def upload_image(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Загрузить изображение (только для преподавателя)"""

    # Проверка типа файла
    if file.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid file type. Allowed: {', '.join(ALLOWED_IMAGE_TYPES)}"
        )

    # Проверка размера
    content = await file.read()
    if len(content) > MAX_IMAGE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File too large. Max size: {MAX_IMAGE_SIZE / 1024 / 1024}MB"
        )

    # Жёсткая проверка: расширение + сигнатура (защита от SVG/HTML под видом PNG)
    _check_image_upload(file, content)

    # Сохранение файла
    upload_path = get_upload_path(file.content_type)
    upload_path.mkdir(parents=True, exist_ok=True)

    filename = generate_filename(file.filename)
    file_path = upload_path / filename

    with open(file_path, 'wb') as f:
        f.write(content)

    # Относительный путь для БД
    relative_path = f"/uploads/images/{filename}"

    return {
        "filename": file.filename,
        "path": relative_path,
        "url": f"{settings.HOST}:{settings.PORT}{relative_path}",
        "size": len(content),
        "content_type": file.content_type
    }


@router.post("/upload/document")
async def upload_document(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Загрузить документ (только для преподавателя)"""

    # Проверка типа файла
    if file.content_type not in ALLOWED_DOCUMENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid file type. Allowed: PDF, Excel, CSV, TXT, ZIP"
        )

    # Проверка размера
    content = await file.read()
    if len(content) > MAX_DOCUMENT_SIZE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File too large. Max size: {MAX_DOCUMENT_SIZE / 1024 / 1024}MB"
        )

    # Жёсткая проверка: расширение + сигнатура (защита от SVG/HTML под видом PDF/ZIP)
    _check_document_upload(file, content)

    # Сохранение файла
    upload_path = get_upload_path(file.content_type)
    upload_path.mkdir(parents=True, exist_ok=True)

    filename = generate_filename(file.filename)
    file_path = upload_path / filename

    with open(file_path, 'wb') as f:
        f.write(content)

    # Относительный путь для БД
    relative_path = f"/uploads/documents/{filename}"

    return {
        "filename": file.filename,
        "path": relative_path,
        "url": f"{settings.HOST}:{settings.PORT}{relative_path}",
        "size": len(content),
        "content_type": file.content_type
    }


@router.post("/upload/multiple")
async def upload_multiple_files(
    files: List[UploadFile] = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Загрузить несколько файлов"""

    if len(files) > 10:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Maximum 10 files per request"
        )

    results = []

    for file in files:
        # Определяем тип
        if file.content_type in ALLOWED_IMAGE_TYPES:
            result = await upload_image(file, db, current_user)
        elif file.content_type in ALLOWED_DOCUMENT_TYPES:
            result = await upload_document(file, db, current_user)
        else:
            results.append({
                "filename": file.filename,
                "error": "Invalid file type"
            })
            continue

        results.append(result)

    return {"files": results}


@router.delete("/delete/{file_path:path}")
async def delete_file(
    file_path: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_teacher)
):
    """Удалить файл (только для преподавателя)"""

    # Проверяем что путь безопасный
    if '..' in file_path or file_path.startswith('/'):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid file path"
        )

    full_path = Path(settings.UPLOAD_DIR) / file_path

    if not full_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="File not found"
        )

    try:
        full_path.unlink()
        return {"message": "File deleted successfully"}
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to delete file: {str(e)}"
        )


@router.post("/upload/submission")
async def upload_submission_file(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Загрузить файл для решения (ученик, только для домашек)"""

    # Проверка типа файла
    if file.content_type not in ALLOWED_FILE_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Недопустимый тип файла. Разрешены: изображения, PDF, Excel, CSV, TXT, ZIP"
        )

    # Проверка размера
    content = await file.read()
    if len(content) > MAX_SUBMISSION_SIZE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Файл слишком большой. Максимум: {MAX_SUBMISSION_SIZE // 1024 // 1024}MB"
        )

    # Жёсткая проверка: расширение + сигнатура (защита от SVG/HTML)
    _check_submission_upload(file, content)

    # Сохранение файла в папку submissions
    base_path = Path(settings.UPLOAD_DIR) / 'submissions'
    base_path.mkdir(parents=True, exist_ok=True)

    filename = generate_filename(file.filename)
    file_path = base_path / filename

    with open(file_path, 'wb') as f:
        f.write(content)

    # Относительный путь для БД
    relative_path = f"/uploads/submissions/{filename}"

    return {
        "filename": file.filename,
        "path": relative_path,
        "url": f"{settings.HOST}:{settings.PORT}{relative_path}",
        "size": len(content),
        "content_type": file.content_type
    }
