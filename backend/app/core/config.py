"""
Конфигурация приложения
"""
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import List, Optional


class Settings(BaseSettings):
    """Настройки приложения"""

    # Database
    DATABASE_URL: str

    # Redis
    REDIS_URL: str

    # JWT
    JWT_SECRET: str
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15  # 15 минут
    REFRESH_TOKEN_EXPIRE_DAYS: int = 365  # 1 год

    # Server
    HOST: str = "0.0.0.0"
    PORT: int = 8000
    DEBUG: bool = False
    # Окружение: development | production. В проде закрываем Swagger/OpenAPI
    # (раскрытие карты API — информация для атакующего) и не показываем /docs.
    APP_ENV: str = "development"

    # CORS
    CORS_ORIGINS: str = "http://localhost:5173"

    # Регистрация преподавателей
    # Мастер-ключ для первого преподавателя (bootstrap). Далее — только по кодам приглашений.
    # Если не задан — регистрация преподавателей отключена.
    TEACHER_REGISTRATION_KEY: Optional[str] = None

    @property
    def is_production(self) -> bool:
        return self.APP_ENV.strip().lower() == "production"

    @property
    def cors_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",")]

    # File uploads
    MAX_UPLOAD_SIZE: int = 5242880  # 5MB
    UPLOAD_DIR: str = "./uploads"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore"
    )


settings = Settings()
