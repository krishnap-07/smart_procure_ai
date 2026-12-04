from datetime import datetime, timedelta, timezone
from typing import Iterable, List
import bcrypt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db
from ..models.domain import User, UserRole

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")

ROLE_PERMISSIONS: dict[str, List[str]] = {
    UserRole.admin.value: [
        "dashboard:view",
        "inventory:view",
        "inventory:write",
        "inventory:move",
        "inventory:delete",
        "orders:view",
        "orders:create",
        "orders:approve",
        "orders:receive",
        "orders:cancel",
        "deliveries:manage",
        "suppliers:view",
        "suppliers:write",
        "analytics:view",
        "audit:view",
        "users:manage",
    ],
    UserRole.procurement_manager.value: [
        "dashboard:view",
        "inventory:view",
        "orders:view",
        "orders:create",
        "orders:approve",
        "orders:cancel",
        "deliveries:manage",
        "suppliers:view",
        "suppliers:write",
        "analytics:view",
        "audit:view",
    ],
    UserRole.warehouse_staff.value: [
        "dashboard:view",
        "inventory:view",
        "inventory:write",
        "inventory:move",
        "orders:view",
        "orders:create",
        "orders:receive",
        "deliveries:update",
        "suppliers:view",
    ],
    UserRole.analyst.value: [
        "dashboard:view",
        "inventory:view",
        "orders:view",
        "suppliers:view",
        "analytics:view",
        "audit:view",
    ],
    UserRole.viewer.value: [
        "dashboard:view",
        "inventory:view",
        "orders:view",
        "deliveries:view",
        "suppliers:view",
    ],
    UserRole.customer.value: [
        "customer_portal:view",
        "sales_orders:place",
    ],
    UserRole.delivery_partner.value: [
        "deliveries:view",
        "deliveries:update",
    ],
}


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except Exception:
        return False


def create_access_token(data: dict, expires_delta: timedelta | None = None) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (
        expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 8)
    )
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def get_permissions_for_role(role: str | UserRole) -> List[str]:
    role_key = role.value if isinstance(role, UserRole) else str(role)
    return ROLE_PERMISSIONS.get(role_key, [])


def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate authentication credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        email: str | None = payload.get("sub")
        if email is None:
            raise credentials_exception
    except JWTError:
        raise credentials_exception

    user = db.query(User).filter(User.email == email).first()
    if user is None:
        raise credentials_exception
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is deactivated",
        )
    return user


def require_roles(*allowed_roles: UserRole | str):
    allowed_values = {r.value if isinstance(r, UserRole) else str(r) for r in allowed_roles}

    def _role_checker(current_user: User = Depends(get_current_user)) -> User:
        user_role = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)
        if user_role not in allowed_values:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied: role '{user_role}' cannot perform this action. Required: {sorted(allowed_values)}",
            )
        return current_user

    return _role_checker
