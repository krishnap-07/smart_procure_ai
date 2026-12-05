from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session
from typing import List, Optional

from ..core.database import get_db
from ..core.security import get_current_user, require_roles
from ..models.domain import (
    AuditLog,
    Inventory,
    InventoryMovement,
    Notification,
    PurchaseOrder,
    Supplier,
    User,
    UserRole,
)
from ..services.smart_automation import auto_draft_smart_pos, compute_smart_po_recommendations

router = APIRouter()


class CreatePORequest(BaseModel):
    supplier_id: int
    inventory_item_id: Optional[int] = None
    commodity: str = "Raw Material"
    item_description: str
    quantity: float
    unit: str = "MT"
    unit_price: float
    payment_terms: str = "Net 30"


class UpdatePORequest(BaseModel):
    supplier_id: Optional[int] = None
    inventory_item_id: Optional[int] = None
    item_description: Optional[str] = None
    quantity: Optional[float] = None
    unit_price: Optional[float] = None
    payment_terms: Optional[str] = None
    expected_delivery_date: Optional[str] = None


def _serialize_po(po: PurchaseOrder) -> dict:
    return {
        "id": po.id,
        "po_number": po.po_number,
        "supplier_id": po.supplier_id,
        "supplier_name": po.supplier.name if po.supplier else f"Supplier #{po.supplier_id}",
        "inventory_item_id": po.inventory_item_id,
        "sku": po.inventory_item.item_code if po.inventory_item else None,
        "commodity": po.commodity or (po.supplier.commodity if po.supplier else "Raw Material"),
        "item_description": po.item_description or "Standard Supply Lot",
        "quantity": po.quantity or 0,
        "unit": po.unit or "MT",
        "unit_price": po.unit_price or 0,
        "total_amount": round(po.total_amount or 0, 2),
        "currency": po.currency or "USD",
        "status": po.status,
        "payment_terms": po.payment_terms or "Net 30",
        "order_date": po.order_date.strftime("%Y-%m-%d") if po.order_date else None,
        "expected_delivery_date": po.expected_delivery_date.strftime("%Y-%m-%d") if po.expected_delivery_date else None,
        "actual_delivery_date": po.actual_delivery_date.strftime("%Y-%m-%d") if po.actual_delivery_date else None,
        "created_by": po.created_by,
        "approved_by": po.approved_by,
        "received_by": po.received_by,
    }


def _log_audit(db: Session, user: User, action: str, entity_id: str, details: str):
    role_val = user.role.value if isinstance(user.role, UserRole) else str(user.role)
    db.add(
        AuditLog(
            user_email=user.email,
            user_name=user.full_name or user.email,
            user_role=role_val,
            action=action,
            entity_type="purchase_order",
            entity_id=entity_id,
            details=details,
        )
    )


class AutoDraftSmartRequest(BaseModel):
    skus: Optional[List[str]] = None


@router.get("/smart-recommendations")
def get_smart_po_recommendations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return compute_smart_po_recommendations(db)


@router.post("/auto-draft-smart", status_code=201)
def create_smart_po_drafts(
    req: Optional[AutoDraftSmartRequest] = None,
    current_user: User = Depends(
        require_roles(UserRole.admin, UserRole.procurement_manager, UserRole.warehouse_staff)
    ),
    db: Session = Depends(get_db),
):
    created = auto_draft_smart_pos(db, current_user, sku_filter=req.skus if req else None)
    return {
        "created_count": len(created),
        "orders": [_serialize_po(po) for po in created],
    }


@router.get("/")
def get_purchase_orders(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    orders = db.query(PurchaseOrder).order_by(PurchaseOrder.id.desc()).all()
    return [_serialize_po(o) for o in orders]


@router.post("/", status_code=201)
def create_purchase_order(
    req: CreatePORequest,
    current_user: User = Depends(
        require_roles(UserRole.admin, UserRole.procurement_manager, UserRole.warehouse_staff)
    ),
    db: Session = Depends(get_db),
):
    supplier = db.query(Supplier).filter(Supplier.id == req.supplier_id).first()
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")
    if req.quantity <= 0 or req.unit_price <= 0:
        raise HTTPException(status_code=400, detail="Quantity and unit price must be positive")

    inv_item = None
    if req.inventory_item_id is not None:
        inv_item = db.query(Inventory).filter(Inventory.id == req.inventory_item_id).first()
        if not inv_item:
            raise HTTPException(status_code=404, detail="Linked inventory SKU not found")

    max_id = db.query(func.max(PurchaseOrder.id)).scalar() or 0
    next_num = max_id + 1001
    year = datetime.now(timezone.utc).year
    po_number = f"PO-{year}-{next_num:05d}"
    while db.query(PurchaseOrder).filter(PurchaseOrder.po_number == po_number).first():
        next_num += 1
        po_number = f"PO-{year}-{next_num:05d}"
    total_amount = round(req.quantity * req.unit_price, 2)
    now = datetime.now(timezone.utc)
    lead_days = supplier.lead_time_days or 14

    po = PurchaseOrder(
        po_number=po_number,
        supplier_id=supplier.id,
        inventory_item_id=inv_item.id if inv_item else None,
        commodity=req.commodity or supplier.commodity,
        item_description=req.item_description.strip(),
        quantity=req.quantity,
        unit=req.unit,
        unit_price=req.unit_price,
        total_amount=total_amount,
        status="pending",
        payment_terms=req.payment_terms,
        order_date=now,
        expected_delivery_date=now + timedelta(days=lead_days),
        items=[{"item": req.item_description, "qty": req.quantity, "unit_price": req.unit_price}],
        created_by=current_user.full_name or current_user.email,
    )
    db.add(po)
    _log_audit(
        db,
        current_user,
        "PO_CREATE",
        po_number,
        f"Drafted {po_number} for {req.quantity} {req.unit} from {supplier.name} (${total_amount:,.2f})",
    )
    db.commit()
    db.refresh(po)
    return _serialize_po(po)


@router.post("/{po_id}/approve")
def approve_purchase_order(
    po_id: int,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.procurement_manager)),
    db: Session = Depends(get_db),
):
    po = db.query(PurchaseOrder).filter(PurchaseOrder.id == po_id).first()
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")
    if po.status != "pending":
        raise HTTPException(status_code=400, detail=f"Only pending POs can be approved (current: {po.status})")

    po.status = "approved"
    po.approved_by = current_user.full_name or current_user.email
    if po.inventory_item_id:
        inv = db.query(Inventory).filter(Inventory.id == po.inventory_item_id).first()
        if inv:
            role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)
            cur_stock = float(inv.current_stock)
            db.add(
                InventoryMovement(
                    inventory_id=inv.id,
                    sku=inv.item_code,
                    item_name=inv.name,
                    movement_type="ADJUSTMENT",
                    quantity=float(po.quantity or 0),
                    balance_before=cur_stock,
                    balance_after=cur_stock,
                    reference_type="purchase_order",
                    reference_id=po.po_number,
                    to_location=inv.warehouse_location,
                    notes=f"PO {po.po_number} approved for {po.quantity} {po.unit} (awaiting delivery)",
                    performed_by=current_user.full_name or current_user.email,
                    user_role=role_val,
                )
            )
    _log_audit(db, current_user, "PO_APPROVE", po.po_number, f"Approved {po.po_number} (${po.total_amount:,.2f})")
    db.commit()
    db.refresh(po)
    return _serialize_po(po)


@router.post("/{po_id}/dispatch")
def dispatch_purchase_order(
    po_id: int,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.procurement_manager)),
    db: Session = Depends(get_db),
):
    po = db.query(PurchaseOrder).filter(PurchaseOrder.id == po_id).first()
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")
    if po.status != "approved":
        raise HTTPException(status_code=400, detail=f"Only approved POs can be dispatched (current: {po.status})")

    po.status = "in-transit"
    _log_audit(db, current_user, "PO_DISPATCH", po.po_number, f"Marked {po.po_number} as in-transit")
    db.commit()
    db.refresh(po)
    return _serialize_po(po)


@router.post("/{po_id}/receive")
def receive_purchase_order(
    po_id: int,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.warehouse_staff)),
    db: Session = Depends(get_db),
):
    po = db.query(PurchaseOrder).filter(PurchaseOrder.id == po_id).first()
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")
    if po.status not in ("approved", "in-transit", "delayed"):
        raise HTTPException(
            status_code=400,
            detail=f"PO must be approved, in-transit, or delayed before receiving goods (current: {po.status})",
        )

    po.status = "delivered"
    po.actual_delivery_date = datetime.now(timezone.utc)
    po.received_by = current_user.full_name or current_user.email

    role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)
    stock_updated = False
    if po.inventory_item_id:
        inv = db.query(Inventory).filter(Inventory.id == po.inventory_item_id).first()
        if inv:
            before = float(inv.current_stock)
            after = round(before + float(po.quantity or 0), 2)
            inv.current_stock = after
            db.add(
                InventoryMovement(
                    inventory_id=inv.id,
                    sku=inv.item_code,
                    item_name=inv.name,
                    movement_type="INBOUND",
                    quantity=float(po.quantity or 0),
                    balance_before=before,
                    balance_after=after,
                    reference_type="purchase_order",
                    reference_id=po.po_number,
                    to_location=inv.warehouse_location,
                    notes=f"Goods Receipt (GRN) from {po.supplier.name if po.supplier else 'Supplier'}",
                    performed_by=current_user.full_name or current_user.email,
                    user_role=role_val,
                )
            )
            stock_updated = True

    _log_audit(
        db,
        current_user,
        "PO_RECEIVE",
        po.po_number,
        f"Received GRN for {po.po_number}" + (" & updated warehouse stock" if stock_updated else ""),
    )
    db.add(
        Notification(
            title=f"Goods Received: {po.po_number}",
            content=f"{po.quantity} {po.unit} of {po.item_description} received into warehouse.",
            severity="info",
        )
    )
    db.commit()
    db.refresh(po)
    return _serialize_po(po)


@router.post("/{po_id}/cancel")
def cancel_purchase_order(
    po_id: int,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.procurement_manager)),
    db: Session = Depends(get_db),
):
    po = db.query(PurchaseOrder).filter(PurchaseOrder.id == po_id).first()
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")
    if po.status in ("delivered", "cancelled"):
        raise HTTPException(status_code=400, detail=f"Cannot cancel PO in status '{po.status}'")

    po.status = "cancelled"
    _log_audit(db, current_user, "PO_CANCEL", po.po_number, f"Cancelled {po.po_number}")
    db.commit()
    db.refresh(po)
    return _serialize_po(po)


@router.patch("/{po_id}")
def update_purchase_order(
    po_id: int,
    req: UpdatePORequest,
    current_user: User = Depends(
        require_roles(UserRole.admin, UserRole.procurement_manager, UserRole.warehouse_staff)
    ),
    db: Session = Depends(get_db),
):
    po = db.query(PurchaseOrder).filter(PurchaseOrder.id == po_id).first()
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")
    if po.status == "delivered":
        raise HTTPException(status_code=400, detail="Delivered purchase orders cannot be edited")

    role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)
    if role_val == UserRole.warehouse_staff.value and po.status != "pending":
        raise HTTPException(status_code=403, detail="Warehouse Staff can only edit pending draft POs")

    if req.supplier_id is not None:
        sup = db.query(Supplier).filter(Supplier.id == req.supplier_id).first()
        if not sup:
            raise HTTPException(status_code=404, detail="Supplier not found")
        po.supplier_id = sup.id
    if req.inventory_item_id is not None:
        inv = db.query(Inventory).filter(Inventory.id == req.inventory_item_id).first()
        if not inv:
            raise HTTPException(status_code=404, detail="Inventory SKU not found")
        po.inventory_item_id = inv.id
    if req.item_description is not None:
        po.item_description = req.item_description.strip()
    if req.quantity is not None:
        if req.quantity <= 0:
            raise HTTPException(status_code=400, detail="Quantity must be positive")
        po.quantity = req.quantity
    if req.unit_price is not None:
        if req.unit_price <= 0:
            raise HTTPException(status_code=400, detail="Unit price must be positive")
        po.unit_price = req.unit_price
    if req.payment_terms is not None:
        po.payment_terms = req.payment_terms.strip()
    if req.expected_delivery_date:
        try:
            po.expected_delivery_date = datetime.fromisoformat(req.expected_delivery_date)
        except ValueError:
            pass

    po.total_amount = round(float(po.quantity or 0) * float(po.unit_price or 0), 2)
    _log_audit(db, current_user, "PO_UPDATE", po.po_number, f"Updated {po.po_number} (${po.total_amount:,.2f})")
    db.commit()
    db.refresh(po)
    return _serialize_po(po)


@router.delete("/{po_id}")
def delete_purchase_order(
    po_id: int,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.procurement_manager)),
    db: Session = Depends(get_db),
):
    po = db.query(PurchaseOrder).filter(PurchaseOrder.id == po_id).first()
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")

    role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)
    if po.status == "delivered" and role_val != UserRole.admin.value:
        raise HTTPException(status_code=403, detail="Only System Admin can delete delivered POs")

    po_num = po.po_number
    db.delete(po)
    _log_audit(db, current_user, "PO_DELETE", po_num, f"Deleted purchase order {po_num}")
    db.commit()
    return {"message": f"Purchase order {po_num} deleted"}
