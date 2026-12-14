from typing import Any, Mapping

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.user import User


def get_or_create_user(db: Session, user_payload: Mapping[str, Any]) -> User:
    """Return the backend user for an authenticated token payload.

    Clerk authentication proves identity but does not itself create the
    local ``users`` row. Creating that row lazily keeps first-time users
    from failing on endpoints that need a local user id (for example,
    assessment generation) merely because they have not submitted work yet.
    """

    clerk_id = user_payload.get("sub")
    if not clerk_id:
        raise ValueError("Authenticated user payload is missing 'sub'")

    clerk_id = str(clerk_id)
    user = db.query(User).filter(User.clerk_id == clerk_id).first()
    if user:
        return user

    user = User(clerk_id=clerk_id, email=user_payload.get("email"))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        user = db.query(User).filter(User.clerk_id == clerk_id).first()
        if user:
            return user
        raise
    db.refresh(user)
    return user
