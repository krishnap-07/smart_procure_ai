from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session
import datetime
import re

from ..core.database import get_db
from ..core.security import get_current_user, require_roles
from ..models.domain import (
    Inventory,
    Notification,
    PurchaseOrder,
    RiskAssessment,
    Supplier,
    User,
    UserRole,
)
from ..services.anomaly_detection import anomaly_detector
from ..services.predictive_analytics import price_forecaster
from ..services.smart_automation import run_overdue_watchdog

router = APIRouter()


class CreateNotificationRequest(BaseModel):
    title: str
    message: str
    severity: str = "warning"


@router.get("/dashboard")
def get_dashboard_metrics(db: Session = Depends(get_db)):
    suppliers = db.query(Supplier).all()
    orders = db.query(PurchaseOrder).all()
    inventory_items = db.query(Inventory).all()
    high_risks = db.query(RiskAssessment).filter(RiskAssessment.risk_tier == "High").count()

    total_spend = round(sum((o.total_amount or 0.0) for o in orders if o.status != "cancelled"), 2)
    active_suppliers = sum(1 for s in suppliers if (s.status or "Active") == "Active") or len(suppliers)
    delivered = sum(1 for o in orders if o.status in ("delivered", "completed"))
    delayed = sum(1 for o in orders if o.status == "delayed")
    completed_or_delayed = delivered + delayed
    on_time_delivery = round((delivered / completed_or_delayed) * 100, 1) if completed_or_delayed > 0 else 94.2

    inventory_value = round(sum((i.current_stock * i.unit_cost) for i in inventory_items), 2)
    low_stock_alerts = sum(1 for i in inventory_items if i.current_stock <= i.reorder_level)

    status_counts = {}
    for o in orders:
        key = o.status or "pending"
        status_counts[key] = status_counts.get(key, 0) + 1

    return {
        "total_spend": total_spend,
        "active_suppliers": active_suppliers,
        "total_orders": len(orders),
        "high_risk_alerts": high_risks,
        "on_time_delivery": on_time_delivery,
        "inventory_value": inventory_value,
        "total_skus": len(inventory_items),
        "low_stock_alerts": low_stock_alerts,
        "po_status_breakdown": status_counts,
    }


def _resolve_notification_url(title: str, content: str, target_customer: str = "") -> str:
    text = f"{title} {content}"
    if target_customer or re.search(r"(SO-\d{4}-\d+)", text):
        return "/customer-portal" if "dear " in content.lower() else "/deliveries"
    po_match = re.search(r"(PO-\d{4}-\d+)", text)
    if po_match and ("goods received" in text.lower() or "shipment" in text.lower() or "order" in text.lower() or "draft" in text.lower() or "refill" in text.lower() or title.lower().startswith("po")):
        return f"/orders?po={po_match.group(1)}"

    sku_match = re.search(r"\b([A-Z]{2,5}-[A-Z0-9]{2,6}(?:-[A-Z0-9]{1,6})?)\b", text)
    if sku_match and not sku_match.group(1).startswith("PO-"):
        return f"/inventory?sku={sku_match.group(1)}"

    if po_match:
        return f"/orders?po={po_match.group(1)}"
    if "supplier" in text.lower() or "risk" in text.lower():
        return "/suppliers"
    return "/inventory"


@router.get("/notifications")
def get_notifications(
    limit: int = 30,
    customer_name: str | None = None,
    db: Session = Depends(get_db),
):
    query = db.query(Notification)
    if customer_name:
        clean = customer_name.strip().lower()
        all_items = query.order_by(Notification.id.desc()).limit(limit * 3).all()
        items = [
            n
            for n in all_items
            if (n.target_customer and n.target_customer.strip().lower() == clean)
            or (clean and clean in (n.title or "").lower())
            or (clean and clean in (n.content or "").lower())
        ][:limit]
    else:
        items = query.order_by(Notification.id.desc()).limit(limit).all()
    return [
        {
            "id": str(n.id),
            "title": n.title,
            "message": n.content,
            "type": n.severity or "warning",
            "read": bool(n.is_read),
            "targetCustomer": n.target_customer or "",
            "targetUrl": _resolve_notification_url(n.title or "", n.content or "", n.target_customer or ""),
            "createdAt": n.created_at.isoformat() if n.created_at else datetime.datetime.utcnow().isoformat(),
        }
        for n in items
    ]


@router.post("/notifications/{notif_id}/read")
def mark_notification_read(notif_id: int, db: Session = Depends(get_db)):
    n = db.query(Notification).filter(Notification.id == notif_id).first()
    if n:
        n.is_read = True
        db.commit()
    return {"ok": True}


@router.post("/notifications", status_code=201)
def create_notification(
    req: CreateNotificationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    n = Notification(
        user_id=current_user.id,
        title=req.title.strip(),
        content=req.message.strip(),
        severity=req.severity,
        is_read=False,
    )
    db.add(n)
    db.commit()
    db.refresh(n)
    return {
        "id": str(n.id),
        "title": n.title,
        "message": n.content,
        "type": n.severity,
        "read": False,
        "targetUrl": _resolve_notification_url(n.title or "", n.content or ""),
        "createdAt": n.created_at.isoformat() if n.created_at else datetime.datetime.utcnow().isoformat(),
    }


@router.get("/forecasts/prices")
def get_price_forecasts(
    sku: str = "STL-HR-001",
    periods: int = 90,
    db: Session = Depends(get_db),
):
    item = db.query(Inventory).filter(Inventory.item_code == sku).first()
    if not item:
        item = db.query(Inventory).first()

    base_price = float(item.unit_cost) if item else 845.0
    name = item.name if item else "Steel Coil"
    unit = item.unit if item else "MT"
    sku_code = item.item_code if item else "STL-HR-001"

    sig = price_forecaster.quick_signal(sku_code, base_price, periods=periods, use_prophet=False)
    today = datetime.date.today().replace(day=1)

    series = [
        {"date": d.strftime("%Y-%m"), "price": p, "forecast": None, "lowerBound": None, "upperBound": None}
        for d, p in zip(sig["hist_dates"], sig["hist_prices"])
    ]
    for m_idx in range(len(sig["predicted_vals"])):
        f_date = today + datetime.timedelta(days=(m_idx + 1) * 30)
        series.append(
            {
                "date": f_date.strftime("%Y-%m"),
                "price": None,
                "forecast": sig["predicted_vals"][m_idx],
                "lowerBound": sig["lower_vals"][m_idx],
                "upperBound": sig["upper_vals"][m_idx],
            }
        )

    return {
        "sku": sku_code,
        "name": name,
        "unit": unit,
        "current_price": round(base_price, 2),
        "predicted_price": sig["predicted_price"],
        "change_pct": sig["change_pct"],
        "recommendation": sig["recommendation"],
        "model_used": sig["model_used"],
        "series": series,
        "dates": [s["date"] for s in series if s["forecast"] is not None],
        "predicted_prices": sig["predicted_vals"],
    }


@router.get("/forecasts/summary")
def get_forecast_summary(db: Session = Depends(get_db)):
    items = db.query(Inventory).order_by(Inventory.id.asc()).all()
    rows = []
    for item in items:
        sig = price_forecaster.quick_signal(item.item_code, float(item.unit_cost), periods=90, use_prophet=False)
        rows.append(
            {
                "sku": item.item_code,
                "name": item.name,
                "category": item.category,
                "unit": item.unit,
                "current_price": round(float(item.unit_cost), 2),
                "predicted_price": sig["predicted_price"],
                "change_pct": sig["change_pct"],
                "action": sig["recommendation"],
            }
        )
    return rows


@router.get("/anomalies")
def get_po_anomalies(db: Session = Depends(get_db)):
    orders = db.query(PurchaseOrder).order_by(PurchaseOrder.id.asc()).all()
    amounts = [float(o.total_amount or 0) for o in orders]
    detected = anomaly_detector.detect_anomalies(amounts)
    return [
        {
            "po_number": orders[a["index"]].po_number,
            "supplier_id": orders[a["index"]].supplier_id,
            "amount": a["value"],
            "status": a["status"],
        }
        for a in detected
    ]


@router.get("/overdue-watchdog")
def preview_overdue_watchdog(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return run_overdue_watchdog(db, current_user=current_user, execute_actions=False)


@router.post("/overdue-watchdog/execute")
def execute_overdue_watchdog(
    current_user: User = Depends(
        require_roles(UserRole.admin, UserRole.procurement_manager, UserRole.warehouse_staff)
    ),
    db: Session = Depends(get_db),
):
    return run_overdue_watchdog(db, current_user=current_user, execute_actions=True)
