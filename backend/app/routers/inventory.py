import csv
import io
from pathlib import Path
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session
from typing import Literal, Optional

from ..core.database import get_db
from ..core.security import get_current_user, require_roles
from ..models.domain import (
    AuditLog,
    Inventory,
    InventoryMovement,
    Notification,
    User,
    UserRole,
)

router = APIRouter()


class InventoryCreateRequest(BaseModel):
    item_code: str
    name: str
    category: str
    unit: str = "MT"
    current_stock: float = 0.0
    reserved_stock: float = 0.0
    reorder_level: float = 50.0
    max_capacity: float = 500.0
    unit_cost: float = 100.0
    warehouse_location: str = "Zone A - Bay 1"
    shelf_position: list[float] = [-3, 0, -2]
    turnover_rate: float = 6.0
    supplier_id: Optional[int] = None


class InventoryUpdateRequest(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    reorder_level: Optional[float] = None
    max_capacity: Optional[float] = None
    unit_cost: Optional[float] = None
    warehouse_location: Optional[str] = None
    supplier_id: Optional[int] = None


class StockMoveRequest(BaseModel):
    movement_type: Literal["INBOUND", "OUTBOUND", "ADJUSTMENT", "TRANSFER", "RETURN", "SCRAP"]
    quantity: float
    to_location: Optional[str] = None
    reference_id: str = ""
    notes: str = ""


def compute_stock_status(current: float, reorder: float, max_cap: float) -> str:
    if current <= 0 or current <= reorder * 0.5:
        return "Critical"
    if current <= reorder:
        return "Low Stock"
    if max_cap > 0 and current >= max_cap * 0.9:
        return "Overstock"
    return "Healthy"


def serialize_inventory(item: Inventory) -> dict:
    status = compute_stock_status(item.current_stock, item.reorder_level, item.max_capacity)
    available = max(0.0, round(item.current_stock - (item.reserved_stock or 0.0), 2))
    return {
        "id": item.id,
        "sku": item.item_code,
        "item_code": item.item_code,
        "name": item.name,
        "category": item.category,
        "unit": item.unit or "MT",
        "current_stock": round(item.current_stock, 2),
        "reserved_stock": round(item.reserved_stock or 0.0, 2),
        "available_stock": available,
        "reorder_level": round(item.reorder_level, 2),
        "max_capacity": round(item.max_capacity, 2),
        "unit_cost": round(item.unit_cost, 2),
        "total_value": round(item.current_stock * item.unit_cost, 2),
        "warehouse_location": item.warehouse_location,
        "shelf_position": item.shelf_position or [0, 0, 0],
        "turnover_rate": item.turnover_rate or 6.0,
        "supplier_id": item.supplier_id,
        "supplier_name": item.supplier.name if item.supplier else None,
        "status": status,
        "last_updated": item.last_updated.isoformat() if item.last_updated else None,
    }


def _record_audit(db: Session, user: User, action: str, entity_type: str, entity_id: str, details: str):
    role_val = user.role.value if isinstance(user.role, UserRole) else str(user.role)
    db.add(
        AuditLog(
            user_email=user.email,
            user_name=user.full_name or user.email,
            user_role=role_val,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details=details,
        )
    )


@router.get("/")
def list_inventory(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items = db.query(Inventory).order_by(Inventory.id.asc()).all()
    serialized = [serialize_inventory(i) for i in items]
    total_value = round(sum(i["total_value"] for i in serialized), 2)
    total_cap = sum(i["max_capacity"] for i in serialized) or 1.0
    total_stock = sum(i["current_stock"] for i in serialized)
    low_stock_count = sum(1 for i in serialized if i["status"] in ("Low Stock", "Critical"))
    critical_count = sum(1 for i in serialized if i["status"] == "Critical")
    avg_turnover = round(
        sum(i["turnover_rate"] for i in serialized) / len(serialized), 1
    ) if serialized else 0.0

    return {
        "items": serialized,
        "summary": {
            "total_skus": len(serialized),
            "total_value": total_value,
            "capacity_utilization_pct": round((total_stock / total_cap) * 100, 1),
            "low_stock_count": low_stock_count,
            "critical_count": critical_count,
            "avg_turnover": avg_turnover,
        },
    }


@router.get("/movements")
def list_movements(
    item_id: Optional[int] = None,
    limit: int = 100,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(InventoryMovement)
    if item_id is not None:
        query = query.filter(InventoryMovement.inventory_id == item_id)
    rows = query.order_by(InventoryMovement.id.desc()).limit(limit).all()
    return [
        {
            "id": m.id,
            "inventory_id": m.inventory_id,
            "sku": m.sku,
            "item_name": m.item_name,
            "movement_type": m.movement_type,
            "quantity": m.quantity,
            "balance_before": m.balance_before,
            "balance_after": m.balance_after,
            "reference_type": m.reference_type,
            "reference_id": m.reference_id,
            "from_location": m.from_location,
            "to_location": m.to_location,
            "notes": m.notes,
            "performed_by": m.performed_by,
            "user_role": m.user_role,
            "created_at": m.created_at.isoformat() if m.created_at else None,
        }
        for m in rows
    ]


@router.get("/audit-logs")
def list_audit_logs(
    limit: int = 100,
    current_user: User = Depends(
        require_roles(UserRole.admin, UserRole.procurement_manager, UserRole.analyst)
    ),
    db: Session = Depends(get_db),
):
    logs = db.query(AuditLog).order_by(AuditLog.id.desc()).limit(limit).all()
    return [
        {
            "id": l.id,
            "user_email": l.user_email,
            "user_name": l.user_name,
            "user_role": l.user_role,
            "action": l.action,
            "entity_type": l.entity_type,
            "entity_id": l.entity_id,
            "details": l.details,
            "created_at": l.created_at.isoformat() if l.created_at else None,
        }
        for l in logs
    ]


@router.post("/", status_code=201)
def create_inventory_item(
    req: InventoryCreateRequest,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.warehouse_staff)),
    db: Session = Depends(get_db),
):
    sku = req.item_code.strip().upper()
    if db.query(Inventory).filter(Inventory.item_code == sku).first():
        raise HTTPException(status_code=400, detail=f"SKU '{sku}' already exists")
    if req.max_capacity <= 0 or req.current_stock < 0 or req.reorder_level < 0:
        raise HTTPException(status_code=400, detail="Invalid capacity or stock thresholds")

    item = Inventory(
        item_code=sku,
        name=req.name.strip(),
        category=req.category.strip(),
        unit=req.unit.strip() or "MT",
        current_stock=req.current_stock,
        reserved_stock=req.reserved_stock,
        reorder_level=req.reorder_level,
        max_capacity=req.max_capacity,
        unit_cost=req.unit_cost,
        warehouse_location=req.warehouse_location.strip(),
        shelf_position=req.shelf_position,
        turnover_rate=req.turnover_rate,
        supplier_id=req.supplier_id,
    )
    db.add(item)
    db.flush()

    role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)
    if req.current_stock > 0:
        db.add(
            InventoryMovement(
                inventory_id=item.id,
                sku=item.item_code,
                item_name=item.name,
                movement_type="INBOUND",
                quantity=req.current_stock,
                balance_before=0.0,
                balance_after=req.current_stock,
                reference_type="initial_stock",
                reference_id=item.item_code,
                to_location=item.warehouse_location,
                notes="Initial SKU registration",
                performed_by=current_user.full_name or current_user.email,
                user_role=role_val,
            )
        )

    _record_audit(db, current_user, "SKU_CREATE", "inventory", item.item_code, f"Created {item.name} ({item.current_stock} {item.unit})")
    db.commit()
    db.refresh(item)
    return serialize_inventory(item)


@router.patch("/{item_id}")
def update_inventory_item(
    item_id: int,
    req: InventoryUpdateRequest,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.warehouse_staff)),
    db: Session = Depends(get_db),
):
    item = db.query(Inventory).filter(Inventory.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Inventory SKU not found")

    if req.name is not None:
        item.name = req.name.strip()
    if req.category is not None:
        item.category = req.category.strip()
    if req.reorder_level is not None:
        item.reorder_level = req.reorder_level
    if req.max_capacity is not None:
        item.max_capacity = req.max_capacity
    if req.unit_cost is not None:
        item.unit_cost = req.unit_cost
    if req.warehouse_location is not None:
        item.warehouse_location = req.warehouse_location.strip()
    if req.supplier_id is not None:
        item.supplier_id = req.supplier_id

    _record_audit(db, current_user, "SKU_UPDATE", "inventory", item.item_code, f"Updated specifications for {item.item_code}")
    db.commit()
    db.refresh(item)
    return serialize_inventory(item)


@router.post("/{item_id}/move")
def record_stock_movement(
    item_id: int,
    req: StockMoveRequest,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.warehouse_staff)),
    db: Session = Depends(get_db),
):
    item = db.query(Inventory).filter(Inventory.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Inventory SKU not found")

    if req.quantity < 0 or (req.movement_type != "ADJUSTMENT" and req.quantity == 0):
        raise HTTPException(status_code=400, detail="Quantity must be greater than zero")

    before = float(item.current_stock)
    from_loc = item.warehouse_location
    to_loc = req.to_location.strip() if req.to_location else item.warehouse_location

    if req.movement_type in ("INBOUND", "RETURN"):
        after = before + req.quantity
    elif req.movement_type in ("OUTBOUND", "SCRAP"):
        available = before - (item.reserved_stock or 0.0)
        if req.quantity > available:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient available stock for {item.item_code}. Available: {available} {item.unit}",
            )
        after = before - req.quantity
    elif req.movement_type == "ADJUSTMENT":
        after = req.quantity
    elif req.movement_type == "TRANSFER":
        if not req.to_location or not req.to_location.strip():
            raise HTTPException(status_code=400, detail="Destination bay location is required for transfer")
        after = before
        item.warehouse_location = to_loc
    else:
        raise HTTPException(status_code=400, detail="Unsupported movement type")

    item.current_stock = round(after, 2)
    role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)

    movement = InventoryMovement(
        inventory_id=item.id,
        sku=item.item_code,
        item_name=item.name,
        movement_type=req.movement_type,
        quantity=round(req.quantity, 2),
        balance_before=round(before, 2),
        balance_after=round(after, 2),
        reference_type="transfer" if req.movement_type == "TRANSFER" else "manual",
        reference_id=req.reference_id.strip() or f"MOV-{item.item_code}",
        from_location=from_loc,
        to_location=to_loc,
        notes=req.notes.strip(),
        performed_by=current_user.full_name or current_user.email,
        user_role=role_val,
    )
    db.add(movement)

    _record_audit(
        db,
        current_user,
        f"STOCK_{req.movement_type}",
        "inventory",
        item.item_code,
        f"{req.movement_type}: {before} -> {after} {item.unit} ({req.notes or 'warehouse op'})",
    )

    if after <= item.reorder_level:
        severity = "critical" if after <= item.reorder_level * 0.5 else "warning"
        db.add(
            Notification(
                title=f"Low Stock Alert: {item.item_code}",
                content=f"{item.name} is at {after} {item.unit} (reorder point: {item.reorder_level} {item.unit}).",
                severity=severity,
            )
        )

    db.commit()
    db.refresh(item)
    return serialize_inventory(item)


@router.delete("/{item_id}")
def delete_inventory_item(
    item_id: int,
    current_user: User = Depends(require_roles(UserRole.admin)),
    db: Session = Depends(get_db),
):
    item = db.query(Inventory).filter(Inventory.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Inventory SKU not found")

    sku = item.item_code
    db.delete(item)
    _record_audit(db, current_user, "SKU_DELETE", "inventory", sku, f"Deleted SKU {sku}")
    db.commit()
    return {"message": f"SKU {sku} deleted"}


def _ingest_csv_rows(rows: list[dict], db: Session, current_user: User, source_label: str) -> dict:
    created_count = 0
    updated_count = 0
    existing_count = db.query(Inventory).count()
    role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)

    for raw in rows:
        row = {str(k).strip().lower(): (v.strip() if isinstance(v, str) else v) for k, v in raw.items() if k}
        sku = str(row.get("sku") or row.get("item_code") or row.get("item_id") or "").strip().upper()
        name = str(row.get("name") or row.get("item_name") or row.get("material") or "").strip()
        if not sku or not name:
            continue

        category = str(row.get("category") or "General Materials").strip()
        unit = str(row.get("unit") or "MT").strip()
        try:
            current_stock = max(0.0, float(row.get("current_stock") or row.get("on_hand") or row.get("quantity") or 0))
            reorder_level = max(1.0, float(row.get("reorder_level") or row.get("reorder_point") or 50))
            max_cap_raw = row.get("max_capacity")
            max_capacity = float(max_cap_raw) if max_cap_raw else max(reorder_level * 3, current_stock * 1.25, 250.0)
            unit_cost = max(1.0, float(row.get("unit_cost") or row.get("price") or 100))
        except (TypeError, ValueError):
            continue

        location = str(row.get("warehouse_location") or row.get("location") or "Zone D - Bay 1").strip()
        existing = db.query(Inventory).filter(Inventory.item_code == sku).first()
        if existing:
            before = float(existing.current_stock)
            existing.current_stock = round(current_stock, 2)
            existing.reorder_level = round(reorder_level, 2)
            existing.max_capacity = round(max_capacity, 2)
            existing.unit_cost = round(unit_cost, 2)
            existing.warehouse_location = location
            updated_count += 1
            if before != current_stock:
                db.add(
                    InventoryMovement(
                        inventory_id=existing.id,
                        sku=sku,
                        item_name=existing.name,
                        movement_type="ADJUSTMENT",
                        quantity=round(current_stock, 2),
                        balance_before=round(before, 2),
                        balance_after=round(current_stock, 2),
                        reference_type="csv_import",
                        reference_id=source_label,
                        to_location=location,
                        notes=f"Bulk dataset sync ({source_label})",
                        performed_by=current_user.full_name or current_user.email,
                        user_role=role_val,
                    )
                )
        else:
            idx = existing_count + created_count
            col = (idx % 4) * 2.8 - 4.2
            z_row = (idx // 4) * 2.6 - 3.5
            item = Inventory(
                item_code=sku,
                name=name,
                category=category,
                unit=unit,
                current_stock=round(current_stock, 2),
                reserved_stock=0.0,
                reorder_level=round(reorder_level, 2),
                max_capacity=round(max_capacity, 2),
                unit_cost=round(unit_cost, 2),
                warehouse_location=location,
                shelf_position=[round(col, 2), 0, round(z_row, 2)],
                turnover_rate=7.5,
            )
            db.add(item)
            db.flush()
            created_count += 1
            if current_stock > 0:
                db.add(
                    InventoryMovement(
                        inventory_id=item.id,
                        sku=sku,
                        item_name=name,
                        movement_type="INBOUND",
                        quantity=round(current_stock, 2),
                        balance_before=0.0,
                        balance_after=round(current_stock, 2),
                        reference_type="csv_import",
                        reference_id=source_label,
                        to_location=location,
                        notes=f"Imported from {source_label}",
                        performed_by=current_user.full_name or current_user.email,
                        user_role=role_val,
                    )
                )

    _record_audit(
        db,
        current_user,
        "DATASET_IMPORT",
        "inventory",
        source_label,
        f"Imported {created_count} new SKUs, updated {updated_count} SKUs from {source_label}",
    )
    db.commit()
    return {"created": created_count, "updated": updated_count, "source": source_label}


@router.post("/import-csv")
async def import_inventory_csv(
    file: UploadFile = File(...),
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.warehouse_staff)),
    db: Session = Depends(get_db),
):
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Please upload a valid .csv file")
    content = await file.read()
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = content.decode("latin-1")

    reader = csv.DictReader(io.StringIO(text))
    rows = list(reader)
    if not rows:
        raise HTTPException(status_code=400, detail="CSV file is empty or missing headers")
    return _ingest_csv_rows(rows[:200], db, current_user, file.filename)


@router.post("/load-dataset")
def load_builtin_dataset(
    limit: int = 12,
    current_user: User = Depends(require_roles(UserRole.admin, UserRole.warehouse_staff)),
    db: Session = Depends(get_db),
):
    data_path = Path(__file__).resolve().parent.parent.parent / "data" / "inventory_levels.csv"
    if not data_path.exists():
        raise HTTPException(status_code=404, detail="Dataset file inventory_levels.csv not found")
    with data_path.open("r", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))[: max(1, min(limit, 50))]
    return _ingest_csv_rows(rows, db, current_user, "inventory_levels.csv")
