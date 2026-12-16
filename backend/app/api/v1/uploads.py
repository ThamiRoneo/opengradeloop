import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict

from app.core.security import get_current_user
from app.core.errors import BadRequestError
from app.services.storage import storage_service

router = APIRouter()

ALLOWED_CONTENT_TYPES = {
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
}


class PresignReq(BaseModel):
    model_config = ConfigDict()
    filename: str
    content_type: str = "application/octet-stream"


class PresignResp(BaseModel):
    model_config = ConfigDict()
    upload_url: str
    key: str


class AccessResp(BaseModel):
    model_config = ConfigDict()
    url: str
    key: str


def _safe_filename(filename: str) -> str:
    base = filename.replace("\\", "/").rsplit("/", 1)[-1]
    safe = re.sub(r"[^A-Za-z0-9._-]", "_", base).strip("._")
    return safe or "upload"


@router.post("/presigned", response_model=PresignResp)
def presign(req: PresignReq, user=Depends(get_current_user)):
    if req.content_type not in ALLOWED_CONTENT_TYPES:
        raise BadRequestError("Unsupported content type")
    if not storage_service.is_configured:
        raise HTTPException(
            status_code=503,
            detail="Upload storage is not configured on the server",
        )
    # Namespace keys by owner so submissions can verify ownership.
    owner = str(user.get("sub") or "unknown")
    key = f"uploads/{owner}/{uuid.uuid4()}-{_safe_filename(req.filename)}"
    url = storage_service.generate_presigned_put(key, req.content_type)
    if not url:
        raise HTTPException(
            status_code=503,
            detail="Could not create an upload URL; please try again",
        )
    return PresignResp(upload_url=url, key=key)


@router.get("/access", response_model=AccessResp)
def access(key: str = Query(...), user=Depends(get_current_user)):
    owner = str(user.get("sub") or "unknown")
    if not key.startswith(f"uploads/{owner}/"):
        raise BadRequestError("Image key does not belong to this user")
    if not storage_service.is_configured:
        raise HTTPException(
            status_code=503,
            detail="Upload storage is not configured on the server",
        )
    url = storage_service.generate_presigned_get(key)
    if not url:
        raise HTTPException(
            status_code=503,
            detail="Could not create an access URL; please try again",
        )
    return AccessResp(url=url, key=key)
