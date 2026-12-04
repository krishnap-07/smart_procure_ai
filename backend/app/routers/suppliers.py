from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from typing import Optional

from ..core.database import get_db
from ..core.security import get_current_user, require_roles
from ..models.domain import (
    AuditLog,
    RiskAssessment,
    Supplier,
    SupplierPerformance,
    User,
    UserRole,
)

router = APIRouter()


class SupplierCreateRequest(BaseModel):
    name: str
    country: str
    city: str = "Industrial Hub"
    industry: str
    commodity: str = "General Materials"
    tier: str = "Silver"
    contact_person: str = "Account Desk"
    contact_email: str = ""
    phone: str = "+1 800 555 0199"
    lead_time_days: int = 14
    financial_rating: str = "A"


class SupplierUpdateRequest(BaseModel):
    status: Optional[str] = None
    tier: Optional[str] = None
    lead_time_days: Optional[int] = None
    contact_person: Optional[str] = None
    contact_email: Optional[str] = None


def _serialize_supplier(s: Supplier) -> dict:
    perf = s.performance
    risk = s.risk_assessment
    return {
        "id": s.id,
        "name": s.name,
        "country": s.country,
        "city": s.city or "Industrial Hub",
        "industry": s.industry,
        "commodity": s.commodity or s.industry,
        "tier": s.tier or "Gold",
        "status": s.status or "Active",
        "contact_person": s.contact_person or "Account Desk",
        "contact_email": s.contact_email or "",
        "phone": s.phone or "",
        "lead_time_days": s.lead_time_days or 14,
        "annual_spend": s.annual_spend or 0.0,
        "certifications": s.certifications or ["ISO 9001"],
        "financial_rating": s.financial_rating or "A",
        "quality_score": round(perf.quality_score, 1) if perf else 88.0,
        "delivery_score": round(perf.delivery_score, 1) if perf else 88.0,
        "cost_score": round(perf.cost_score, 1) if perf else 85.0,
        "overall_score": round(perf.overall_score, 1) if perf else 87.0,
        "risk_score": round(risk.overall_risk_score, 1) if risk else 22.0,
        "risk_tier": risk.risk_tier if risk else "Low",
        "financial_risk_score": round(risk.financial_risk_score, 1) if risk else 20.0,
        "geopolitical_risk_score": round(risk.geopolitical_risk_score, 1) if risk else 20.0,
        "compliance_risk_score": round(risk.compliance_risk_score, 1) if risk else 15.0,
    }


@router.get("/")
def read_suppliers(
    skip: int = 0,
    limit: int = 100,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    suppliers = db.query(Supplier).order_by(Supplier.id.asc()).offset(skip).limit(limit).all()
    return [_serialize_supplier(s) for s in suppliers]


@router.get("/{supplier_id}")
def read_supplier(
    supplier_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    supplier = db.query(Supplier).filter(Supplier.id == supplier_id).first()
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")
    return _serialize_supplier(supplier)


@router.post("/", status_code=201)
def create_supplier(
    req: SupplierCreateRequest,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.procurement_manager)),
    db: Session = Depends(get_db),
):
    supplier = Supplier(
        name=req.name.strip(),
        country=req.country.strip(),
        city=req.city.strip(),
        industry=req.industry.strip(),
        commodity=req.commodity.strip(),
        tier=req.tier,
        status="Active",
        contact_person=req.contact_person.strip(),
        contact_email=req.contact_email.strip(),
        phone=req.phone.strip(),
        lead_time_days=req.lead_time_days,
        certifications=["ISO 9001"],
        financial_rating=req.financial_rating,
    )
    db.add(supplier)
    db.flush()

    db.add(
        SupplierPerformance(
            supplier_id=supplier.id,
            quality_score=90.0,
            delivery_score=90.0,
            cost_score=85.0,
            overall_score=88.3,
        )
    )
    db.add(
        RiskAssessment(
            supplier_id=supplier.id,
            financial_risk_score=18.0,
            geopolitical_risk_score=20.0,
            compliance_risk_score=12.0,
            overall_risk_score=16.7,
            risk_tier="Low",
        )
    )
    role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)
    db.add(
        AuditLog(
            user_email=current_user.email,
            user_name=current_user.full_name or current_user.email,
            user_role=role_val,
            action="SUPPLIER_CREATE",
            entity_type="supplier",
            entity_id=str(supplier.id),
            details=f"Onboarded supplier {supplier.name} ({supplier.country})",
        )
    )
    db.commit()
    db.refresh(supplier)
    return _serialize_supplier(supplier)


@router.patch("/{supplier_id}")
def update_supplier(
    supplier_id: int,
    req: SupplierUpdateRequest,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.procurement_manager)),
    db: Session = Depends(get_db),
):
    supplier = db.query(Supplier).filter(Supplier.id == supplier_id).first()
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    if req.status is not None:
        supplier.status = req.status
    if req.tier is not None:
        supplier.tier = req.tier
    if req.lead_time_days is not None:
        supplier.lead_time_days = req.lead_time_days
    if req.contact_person is not None:
        supplier.contact_person = req.contact_person
    if req.contact_email is not None:
        supplier.contact_email = req.contact_email

    role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)
    db.add(
        AuditLog(
            user_email=current_user.email,
            user_name=current_user.full_name or current_user.email,
            user_role=role_val,
            action="SUPPLIER_UPDATE",
            entity_type="supplier",
            entity_id=str(supplier.id),
            details=f"Updated supplier {supplier.name}",
        )
    )
    db.commit()
    db.refresh(supplier)
    return _serialize_supplier(supplier)
