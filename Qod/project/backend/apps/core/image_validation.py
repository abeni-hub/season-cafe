from io import BytesIO
from pathlib import Path
from uuid import uuid4

from django.conf import settings
from django.core.files.uploadedfile import UploadedFile
from PIL import Image, UnidentifiedImageError
from rest_framework.exceptions import ValidationError

ALLOWED_IMAGE_EXTENSIONS = frozenset({".jpg", ".jpeg", ".png", ".webp"})
ALLOWED_IMAGE_MIME_TYPES = frozenset({"image/jpeg", "image/png", "image/webp"})
ALLOWED_IMAGE_FORMATS = frozenset({"JPEG", "PNG", "WEBP"})
MAX_IMAGE_DIMENSION = 4096

FORMAT_TO_EXT = {
    "JPEG": ".jpg",
    "PNG": ".png",
    "WEBP": ".webp",
}


def validate_uploaded_image(uploaded_file: UploadedFile, *, field_name: str = "image") -> str:
    """
    Validate an uploaded image strictly by size, extension, MIME type, and Pillow decode.

    Returns a normalized safe file extension (e.g. '.jpg', '.png', '.webp') matching the
    actual decoded image format.
    """
    if uploaded_file is None:
        raise ValidationError({field_name: "Please select an image file to upload."})

    max_bytes = int(getattr(settings, "WEBSITE_MAX_IMAGE_BYTES", 5 * 1024 * 1024))
    max_mb = max(1, round(max_bytes / (1024 * 1024)))
    if uploaded_file.size is None or uploaded_file.size <= 0:
        raise ValidationError({field_name: "The uploaded file is empty."})
    if uploaded_file.size > max_bytes:
        raise ValidationError({field_name: f"Image must be {max_mb} MB or smaller."})

    ext = Path(uploaded_file.name or "").suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        raise ValidationError(
            {field_name: "Unsupported file type. Upload a JPG, PNG, or WEBP image."}
        )

    content_type = (getattr(uploaded_file, "content_type", "") or "").lower().split(";")[0].strip()
    if content_type and content_type not in ALLOWED_IMAGE_MIME_TYPES:
        raise ValidationError(
            {field_name: "Unsupported image format. Upload a JPG, PNG, or WEBP image."}
        )

    try:
        uploaded_file.seek(0)
        raw_bytes = uploaded_file.read()
        uploaded_file.seek(0)
        with Image.open(BytesIO(raw_bytes)) as img:
            img_format = (img.format or "").upper()
            width, height = img.size
            img.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValidationError(
            {field_name: "The file is not a valid image. Upload a JPG, PNG, or WEBP file."}
        ) from exc

    if img_format not in ALLOWED_IMAGE_FORMATS:
        raise ValidationError(
            {field_name: "Unsupported image format. Upload a JPG, PNG, or WEBP image."}
        )
    if width <= 0 or height <= 0 or width > MAX_IMAGE_DIMENSION or height > MAX_IMAGE_DIMENSION:
        raise ValidationError(
            {field_name: f"Image dimensions must be between 1×1 and {MAX_IMAGE_DIMENSION}×{MAX_IMAGE_DIMENSION} pixels."}
        )

    return FORMAT_TO_EXT[img_format]


def build_unique_image_name(prefix: str, ext: str) -> str:
    """Return a non-guessable, safe filename with normalized extension."""
    clean_ext = ext if ext.startswith(".") else f".{ext}"
    return f"{prefix}-{uuid4().hex}{clean_ext}"


def safe_delete_field_file(field_file) -> None:
    """Delete an existing FileField/ImageField object from storage without failing if missing."""
    if not field_file:
        return
    name = getattr(field_file, "name", "")
    if not name:
        return
    try:
        field_file.storage.delete(name)
    except OSError:
        pass
