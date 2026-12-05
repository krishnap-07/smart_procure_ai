from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, or_
from sqlalchemy.orm import Session
from typing import Literal, Optional

from ..core.database import get_db
from ..core.security import get_current_user, require_roles
from ..models.domain import (
    AuditLog,
    Inventory,
    InventoryMovement,
    Notification,
    SalesOrder,
    User,
    UserRole,
)

router = APIRouter()


class CreateSalesOrderRequest(BaseModel):
    customer_name: str
    customer_email: str = ""
    inventory_item_id: int
    quantity: float


class AssignDeliveryRequest(BaseModel):
    delivery_partner_name: str


class DeliveryStatusRequest(BaseModel):
    delivery_status: Literal["assigned", "picked_up", "in_transit", "out_for_delivery", "delivered"]


class UpdateSOExpectedDateRequest(BaseModel):
    expected_delivery_date: str


def _serialize_so(so: SalesOrder) -> dict:
    inv = so.inventory_item
    now = datetime.now(timezone.utc)
    exp = so.expected_delivery_date
    if exp and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    elif not exp and so.order_date:
        base_dt = so.order_date.replace(tzinfo=timezone.utc) if so.order_date.tzinfo is None else so.order_date
        exp = base_dt + timedelta(days=5)
    is_overdue = bool(
        exp
        and exp <= now
        and so.status != "cancelled"
        and (so.delivery_status or "unassigned") != "delivered"
    )
    return {
        "id": so.id,
        "so_number": so.so_number,
        "customer_name": so.customer_name,
        "customer_email": so.customer_email or "",
        "inventory_item_id": so.inventory_item_id,
        "sku": inv.item_code if inv else "",
        "item_name": inv.name if inv else "Material",
        "quantity": so.quantity,
        "unit": so.unit or "MT",
        "unit_price": so.unit_price,
        "total_amount": round(so.total_amount or 0, 2),
        "status": so.status,
        "delivery_partner_name": so.delivery_partner_name or "",
        "delivery_status": so.delivery_status or "unassigned",
        "order_date": so.order_date.strftime("%Y-%m-%d") if so.order_date else None,
        "expected_delivery_date": exp.strftime("%Y-%m-%d") if exp else None,
        "is_overdue": is_overdue,
        "dispatched_at": so.dispatched_at.strftime("%Y-%m-%d") if so.dispatched_at else None,
        "created_by": so.created_by,
        "approved_by": so.approved_by,
        "dispatched_by": so.dispatched_by,
    }


def _log_audit(db: Session, user: User, action: str, entity_id: str, details: str):
    role_val = user.role.value if isinstance(user.role, UserRole) else str(user.role)
    db.add(
        AuditLog(
            user_email=user.email,
            user_name=user.full_name or user.email,
            user_role=role_val,
            action=action,
            entity_type="sales_order",
            entity_id=entity_id,
            details=details,
        )
    )


@router.get("/")
def list_sales_orders(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)
    query = db.query(SalesOrder)
    if role_val == UserRole.customer.value:
        query = query.filter(
            or_(
                SalesOrder.customer_email == current_user.email,
                SalesOrder.customer_name == (current_user.full_name or ""),
                SalesOrder.created_by == (current_user.full_name or current_user.email),
            )
        )
    elif role_val == UserRole.delivery_partner.value:
        query = query.filter(SalesOrder.status.in_(["approved", "dispatched"]))
    rows = query.order_by(SalesOrder.id.desc()).all()
    return [_serialize_so(r) for r in rows]


@router.post("/", status_code=201)
def create_sales_order(
    req: CreateSalesOrderRequest,
    current_user: User = Depends(
        require_roles(
            UserRole.admin,
            UserRole.procurement_manager,
            UserRole.warehouse_staff,
            UserRole.customer,
        )
    ),
    db: Session = Depends(get_db),
):
    inv = db.query(Inventory).filter(Inventory.id == req.inventory_item_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Inventory item not found")
    if req.quantity <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be greater than zero")

    available = float(inv.current_stock) - float(inv.reserved_stock or 0)
    if req.quantity > available:
        raise HTTPException(
            status_code=400,
            detail=f"Not enough stock for {inv.name}. Available: {available} {inv.unit}",
        )

    role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)
    cust_name = req.customer_name.strip() or current_user.full_name or current_user.email
    cust_email = req.customer_email.strip() or (current_user.email if role_val == UserRole.customer.value else "")

    max_id = db.query(func.max(SalesOrder.id)).scalar() or 0
    next_num = max_id + 2001
    year = datetime.now(timezone.utc).year
    so_number = f"SO-{year}-{next_num:05d}"
    while db.query(SalesOrder).filter(SalesOrder.so_number == so_number).first():
        next_num += 1
        so_number = f"SO-{year}-{next_num:05d}"

    unit_price = round(float(inv.unit_cost) * 1.15, 2)
    total_amount = round(req.quantity * unit_price, 2)

    now = datetime.now(timezone.utc)
    so = SalesOrder(
        so_number=so_number,
        customer_name=cust_name,
        customer_email=cust_email,
        inventory_item_id=inv.id,
        quantity=req.quantity,
        unit=inv.unit,
        unit_price=unit_price,
        total_amount=total_amount,
        status="pending",
        delivery_partner_name="",
        delivery_status="unassigned",
        order_date=now,
        expected_delivery_date=now + timedelta(days=5),
        created_by=current_user.full_name or current_user.email,
    )
    db.add(so)
    _log_audit(
        db,
        current_user,
        "SO_CREATE",
        so_number,
        f"Placed customer order {so_number} for {cust_name} ({req.quantity} {inv.unit} {inv.name})",
    )
    db.add(
        Notification(
            title=f"New Customer Order: {so_number}",
            content=f"{cust_name} ordered {req.quantity} {inv.unit} of {inv.name} (${total_amount:,.0f}).",
            severity="info",
        )
    )
    db.commit()
    db.refresh(so)
    return _serialize_so(so)


@router.post("/{so_id}/approve")
def approve_sales_order(
    so_id: int,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.procurement_manager)),
    db: Session = Depends(get_db),
):
    so = db.query(SalesOrder).filter(SalesOrder.id == so_id).first()
    if not so:
        raise HTTPException(status_code=404, detail="Sales order not found")
    if so.status != "pending":
        raise HTTPException(status_code=400, detail=f"Only pending orders can be approved (current: {so.status})")

    so.status = "approved"
    so.approved_by = current_user.full_name or current_user.email
    if so.inventory_item_id:
        inv = db.query(Inventory).filter(Inventory.id == so.inventory_item_id).first()
        if inv:
            role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)
            cur_stock = float(inv.current_stock)
            db.add(
                InventoryMovement(
                    inventory_id=inv.id,
                    sku=inv.item_code,
                    item_name=inv.name,
                    movement_type="ADJUSTMENT",
                    quantity=float(so.quantity or 0),
                    balance_before=cur_stock,
                    balance_after=cur_stock,
                    reference_type="sales_order",
                    reference_id=so.so_number,
                    from_location=inv.warehouse_location,
                    to_location=so.customer_name,
                    notes=f"Sales Order {so.so_number} approved for {so.customer_name} ({so.quantity} {so.unit})",
                    performed_by=current_user.full_name or current_user.email,
                    user_role=role_val,
                )
            )
    _log_audit(db, current_user, "SO_APPROVE", so.so_number, f"Approved customer order {so.so_number}")
    db.commit()
    db.refresh(so)
    return _serialize_so(so)


@router.post("/{so_id}/dispatch")
def dispatch_sales_order(
    so_id: int,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.warehouse_staff)),
    db: Session = Depends(get_db),
):
    so = db.query(SalesOrder).filter(SalesOrder.id == so_id).first()
    if not so:
        raise HTTPException(status_code=404, detail="Sales order not found")
    if so.status != "approved":
        raise HTTPException(status_code=400, detail=f"Order must be approved before dispatch (current: {so.status})")

    inv = db.query(Inventory).filter(Inventory.id == so.inventory_item_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Linked inventory item not found")

    if so.quantity > inv.current_stock:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient warehouse stock for {inv.item_code}. Available: {inv.current_stock} {inv.unit}",
        )

    before = float(inv.current_stock)
    after = round(before - float(so.quantity), 2)
    inv.current_stock = after

    so.status = "dispatched"
    so.dispatched_at = datetime.now(timezone.utc)
    so.dispatched_by = current_user.full_name or current_user.email
    if not so.delivery_status or so.delivery_status == "unassigned":
        so.delivery_status = "assigned" if so.delivery_partner_name else "unassigned"

    role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)
    db.add(
        InventoryMovement(
            inventory_id=inv.id,
            sku=inv.item_code,
            item_name=inv.name,
            movement_type="OUTBOUND",
            quantity=so.quantity,
            balance_before=before,
            balance_after=after,
            reference_type="sales_order",
            reference_id=so.so_number,
            from_location=inv.warehouse_location,
            notes=f"Shipped to {so.customer_name}",
            performed_by=current_user.full_name or current_user.email,
            user_role=role_val,
        )
    )

    if after <= inv.reorder_level:
        db.add(
            Notification(
                title=f"Low Stock Alert: {inv.item_code}",
                content=f"{inv.name} dropped to {after} {inv.unit} after shipping {so.so_number}.",
                severity="critical" if after <= inv.reorder_level * 0.5 else "warning",
            )
        )

    _log_audit(
        db,
        current_user,
        "SO_DISPATCH",
        so.so_number,
        f"Dispatched {so.so_number} to {so.customer_name} & deducted {so.quantity} {inv.unit} from {inv.item_code}",
    )
    db.commit()
    db.refresh(so)
    return _serialize_so(so)


@router.post("/{so_id}/assign-delivery")
def assign_delivery_partner(
    so_id: int,
    req: AssignDeliveryRequest,
    current_user: User = Depends(
        require_roles(UserRole.admin, UserRole.procurement_manager, UserRole.warehouse_staff)
    ),
    db: Session = Depends(get_db),
):
    so = db.query(SalesOrder).filter(SalesOrder.id == so_id).first()
    if not so:
        raise HTTPException(status_code=404, detail="Sales order not found")
    if so.status in ("pending", "cancelled"):
        raise HTTPException(status_code=400, detail="Approve the order before assigning a delivery partner")

    so.delivery_partner_name = req.delivery_partner_name.strip()
    so.delivery_status = "assigned"
    _log_audit(
        db,
        current_user,
        "DELIVERY_ASSIGN",
        so.so_number,
        f"Approved delivery for {so.so_number} via {so.delivery_partner_name}",
    )
    item_label = so.inventory_item.name if so.inventory_item else "Material"
    db.add(
        Notification(
            title=f"Delivery Assigned: {so.so_number}",
            content=f"{so.delivery_partner_name} assigned to deliver {item_label} to {so.customer_name}.",
            severity="info",
        )
    )
    db.commit()
    db.refresh(so)
    return _serialize_so(so)


@router.post("/{so_id}/delivery-status")
def update_delivery_status(
    so_id: int,
    req: DeliveryStatusRequest,
    current_user: User = Depends(
        require_roles(
            UserRole.admin,
            UserRole.procurement_manager,
            UserRole.warehouse_staff,
            UserRole.delivery_partner,
        )
    ),
    db: Session = Depends(get_db),
):
    so = db.query(SalesOrder).filter(SalesOrder.id == so_id).first()
    if not so:
        raise HTTPException(status_code=404, detail="Sales order not found")
    if so.status in ("pending", "cancelled"):
        raise HTTPException(status_code=400, detail="Order must be approved before updating delivery status")

    if not so.delivery_partner_name:
        so.delivery_partner_name = current_user.full_name or "Swift Logistics"
    so.delivery_status = req.delivery_status

    _log_audit(
        db,
        current_user,
        "DELIVERY_STATUS",
        so.so_number,
        f"Delivery status for {so.so_number} updated to {req.delivery_status}",
    )
    if req.delivery_status == "delivered":
        item_label = so.inventory_item.name if so.inventory_item else "Material"
        db.add(
            Notification(
                title=f"Delivered to Customer: {so.so_number}",
                content=f"{so.customer_name} received {so.quantity} {so.unit} of {item_label} via {so.delivery_partner_name}.",
                severity="info",
            )
        )
    db.commit()
    db.refresh(so)
    return _serialize_so(so)


@router.patch("/{so_id}/expected-date")
def update_expected_delivery_date(
    so_id: int,
    req: UpdateSOExpectedDateRequest,
    current_user: User = Depends(
        require_roles(UserRole.admin, UserRole.procurement_manager, UserRole.warehouse_staff)
    ),
    db: Session = Depends(get_db),
):
    so = db.query(SalesOrder).filter(SalesOrder.id == so_id).first()
    if not so:
        raise HTTPException(status_code=404, detail="Sales order not found")
    try:
        parsed = datetime.fromisoformat(req.expected_delivery_date)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format, expected YYYY-MM-DD")
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    so.expected_delivery_date = parsed
    _log_audit(db, current_user, "SO_ETA_UPDATE", so.so_number, f"Set expected delivery date to {parsed.strftime('%Y-%m-%d')}")
    db.commit()
    db.refresh(so)
    return _serialize_so(so)


@router.post("/{so_id}/cancel")
def cancel_sales_order(
    so_id: int,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.procurement_manager)),
    db: Session = Depends(get_db),
):
    so = db.query(SalesOrder).filter(SalesOrder.id == so_id).first()
    if not so:
        raise HTTPException(status_code=404, detail="Sales order not found")
    if so.status in ("dispatched", "cancelled"):
        raise HTTPException(status_code=400, detail=f"Cannot cancel order in status '{so.status}'")
    so.status = "cancelled"
    _log_audit(db, current_user, "SO_CANCEL", so.so_number, f"Cancelled {so.so_number}")
    db.commit()
    db.refresh(so)
    return _serialize_so(so)


@router.delete("/{so_id}")
def delete_sales_order(
    so_id: int,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.procurement_manager)),
    db: Session = Depends(get_db),
):
    so = db.query(SalesOrder).filter(SalesOrder.id == so_id).first()
    if not so:
        raise HTTPException(status_code=404, detail="Sales order not found")
    so_num = so.so_number
    db.delete(so)
    _log_audit(db, current_user, "SO_DELETE", so_num, f"Deleted {so_num}")
    db.commit()
    return {"message": f"Sales order {so_num} deleted"}
