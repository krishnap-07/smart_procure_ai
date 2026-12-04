from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy.orm import Session
from typing import Optional

from ..core.database import get_db
from ..core.security import (
    create_access_token,
    get_current_user,
    get_permissions_for_role,
    hash_password,
    require_roles,
    verify_password,
)
from ..models.domain import AuditLog, User, UserRole

router = APIRouter()


class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    role: str
    is_active: bool
    permissions: list[str]


class TokenResponse(BaseModel):
    access_token: str
    token_type: str
    user: UserOut


class RegisterRequest(BaseModel):
    email: str
    password: str
    full_name: str
    account_type: str = "customer"


class AdminCreateUserRequest(BaseModel):
    email: str
    password: str
    full_name: str
    role: UserRole = UserRole.viewer


class UpdateUserRoleRequest(BaseModel):
    role: Optional[UserRole] = None
    is_active: Optional[bool] = None


def _serialize_user(user: User) -> dict:
    role_val = user.role.value if isinstance(user.role, UserRole) else str(user.role)
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name or user.email.split("@")[0],
        "role": role_val,
        "is_active": bool(user.is_active),
        "permissions": get_permissions_for_role(role_val),
    }


def _log_audit(db: Session, actor: User, action: str, entity_type: str, entity_id: str, details: str):
    role_val = actor.role.value if isinstance(actor.role, UserRole) else str(actor.role)
    db.add(
        AuditLog(
            user_email=actor.email,
            user_name=actor.full_name or actor.email,
            user_role=role_val,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details=details,
        )
    )


@router.post("/login", response_model=TokenResponse)
def login_for_access_token(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    identifier = form_data.username.strip().lower()
    # Support short username like "admin" -> "admin@smartprocure.ai" or exact email
    user = db.query(User).filter(User.email == identifier).first()
    if not user and "@" not in identifier:
        user = db.query(User).filter(User.email == f"{identifier}@smartprocure.ai").first()

    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated. Contact an administrator.",
        )

    role_val = user.role.value if isinstance(user.role, UserRole) else str(user.role)
    access_token = create_access_token(data={"sub": user.email, "role": role_val})
    _log_audit(db, user, "LOGIN", "user", str(user.id), f"Signed in as {role_val}")
    db.commit()

    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": _serialize_user(user),
    }


@router.post("/register", response_model=UserOut)
def register_user(req: RegisterRequest, db: Session = Depends(get_db)):
    email = req.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="Email is already registered")

    assigned_role = UserRole.customer if req.account_type == "customer" else UserRole.viewer
    new_user = User(
        email=email,
        hashed_password=hash_password(req.password),
        full_name=req.full_name.strip() or email.split("@")[0],
        role=assigned_role,
        is_active=True,
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    return _serialize_user(new_user)


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return _serialize_user(current_user)


@router.get("/users", response_model=list[UserOut])
def list_users(
    current_user: User = Depends(require_roles(UserRole.admin)),
    db: Session = Depends(get_db),
):
    users = db.query(User).order_by(User.id.asc()).all()
    return [_serialize_user(u) for u in users]


@router.post("/users", response_model=UserOut, status_code=201)
def admin_create_user(
    req: AdminCreateUserRequest,
    current_user: User = Depends(require_roles(UserRole.admin)),
    db: Session = Depends(get_db),
):
    email = req.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="Email already exists")

    user = User(
        email=email,
        hashed_password=hash_password(req.password),
        full_name=req.full_name.strip(),
        role=req.role,
        is_active=True,
    )
    db.add(user)
    db.flush()
    _log_audit(
        db,
        current_user,
        "USER_CREATE",
        "user",
        str(user.id),
        f"Created user {user.email} with role {req.role.value}",
    )
    db.commit()
    db.refresh(user)
    return _serialize_user(user)


@router.patch("/users/{user_id}/role", response_model=UserOut)
def update_user_role(
    user_id: int,
    req: UpdateUserRoleRequest,
    current_user: User = Depends(require_roles(UserRole.admin)),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")

    if target.id == current_user.id and req.is_active is False:
        raise HTTPException(status_code=400, detail="Cannot deactivate your own admin account")

    changes = []
    if req.role is not None:
        old_role = target.role.value if isinstance(target.role, UserRole) else str(target.role)
        target.role = req.role
        changes.append(f"role: {old_role} -> {req.role.value}")
    if req.is_active is not None:
        target.is_active = req.is_active
        changes.append(f"active: {req.is_active}")

    _log_audit(
        db,
        current_user,
        "ROLE_UPDATE",
        "user",
        str(target.id),
        f"Updated {target.email} ({', '.join(changes)})",
    )
    db.commit()
    db.refresh(target)
    return _serialize_user(target)
