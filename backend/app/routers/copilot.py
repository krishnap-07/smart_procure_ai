from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.security import get_current_user
from ..models.domain import Inventory, PurchaseOrder, RiskAssessment, Supplier, User
from ..services.llm_service import copilot

router = APIRouter()


class ChatMessage(BaseModel):
    message: str
    context: dict = {}


def _build_project_snapshot(db: Session) -> dict:
    items = db.query(Inventory).order_by(Inventory.id.asc()).all()
    orders = db.query(PurchaseOrder).order_by(PurchaseOrder.id.desc()).all()
    suppliers = db.query(Supplier).order_by(Supplier.id.asc()).all()
    risks = db.query(RiskAssessment).all()

    low_items = [i for i in items if i.current_stock <= i.reorder_level]
    pending_pos = [o for o in orders if o.status in ("pending", "approved", "in-transit", "delayed")]
    high_risk = [r for r in risks if r.risk_tier == "High"]

    total_val = round(sum(i.current_stock * i.unit_cost for i in items), 2)
    total_spend = round(sum((o.total_amount or 0) for o in orders if o.status != "cancelled"), 2)

    lines = [
        f"Total SKUs: {len(items)}, Total Stock Value: ${total_val:,.0f}, Low/Critical SKUs: {len(low_items)}",
        f"Total POs: {len(orders)}, Active/Open POs: {len(pending_pos)}, Active Spend: ${total_spend:,.0f}",
        f"Suppliers: {len(suppliers)}, High Risk Suppliers: {len(high_risk)}",
        "Inventory Items: " + "; ".join(f"{i.item_code} ({i.name}): {i.current_stock}/{i.reorder_level} {i.unit} @ ${i.unit_cost}" for i in items[:15]),
        "Recent POs: " + "; ".join(f"{o.po_number} [{o.status}] {o.item_description} (${o.total_amount:,.0f})" for o in orders[:10]),
        "Suppliers: " + "; ".join(f"{s.name} ({s.country}, {s.status})" for s in suppliers[:12]),
    ]
    return {
        "items": items,
        "orders": orders,
        "suppliers": suppliers,
        "low_items": low_items,
        "pending_pos": pending_pos,
        "high_risk": high_risk,
        "total_val": total_val,
        "total_spend": total_spend,
        "text": "\n".join(lines),
    }


def _live_db_fallback(query: str, snap: dict) -> dict:
    q = query.lower().strip()
    items = snap["items"]
    orders = snap["orders"]
    suppliers = snap["suppliers"]
    low_items = snap["low_items"]
    pending_pos = snap["pending_pos"]
    high_risk = snap["high_risk"]

    project_keywords = (
        "stock", "inventory", "sku", "low", "critical", "reorder", "order", "po",
        "purchase", "supplier", "vendor", "risk", "price", "forecast", "spend",
        "warehouse", "bay", "email", "negotiate", "compare", "summary", "status",
        "copper", "steel", "aluminum", "nickel", "lithium", "silicon", "plastic",
        "deliver", "pending", "approved", "alert", "help", "hi", "hello",
    )
    if not any(k in q for k in project_keywords):
        return {
            "reply": "I can only answer questions about this project's inventory, purchase orders, suppliers, and forecasts.",
            "table": None,
            "action": None,
        }

    if any(k in q for k in ("low", "critical", "reorder", "shortage", "alert", "stock")):
        if not low_items:
            return {
                "reply": f"All {len(items)} warehouse items are above their reorder levels. Total stock value is ${snap['total_val']:,.0f}.",
                "table": None,
                "action": {"label": "Open Inventory", "path": "/inventory"},
            }
        rows = [
            [i.item_code, i.name, f"{i.current_stock} {i.unit}", f"{i.reorder_level} {i.unit}", i.warehouse_location]
            for i in low_items
        ]
        return {
            "reply": f"{len(low_items)} item(s) are at or below reorder level right now and need restocking:",
            "table": {"headers": ["SKU", "Item", "In Stock", "Reorder At", "Bay"], "rows": rows},
            "action": {"label": "Go to Inventory", "path": "/inventory"},
        }

    if any(k in q for k in ("order", "po", "pending", "approved", "deliver", "transit")):
        target = pending_pos if pending_pos else orders[:6]
        rows = [
            [o.po_number, o.supplier.name if o.supplier else "-", o.item_description, f"${o.total_amount:,.0f}", o.status]
            for o in target[:8]
        ]
        return {
            "reply": f"You have {len(orders)} total purchase orders ({len(pending_pos)} active/open right now):",
            "table": {"headers": ["PO Number", "Supplier", "Item", "Amount", "Status"], "rows": rows},
            "action": {"label": "Open Orders", "path": "/orders"},
        }

    if any(k in q for k in ("risk", "supplier", "vendor", "compare")):
        rows = [
            [
                s.name,
                s.country,
                s.commodity or s.industry,
                f"{round(s.risk_assessment.overall_risk_score, 1)}/100" if s.risk_assessment else "20/100",
                s.risk_assessment.risk_tier if s.risk_assessment else "Low",
            ]
            for s in suppliers[:8]
        ]
        return {
            "reply": f"Tracking {len(suppliers)} suppliers ({len(high_risk)} marked High Risk):",
            "table": {"headers": ["Supplier", "Country", "Material", "Risk Score", "Risk Level"], "rows": rows},
            "action": {"label": "View Risk Matrix", "path": "/risk"},
        }

    if any(k in q for k in ("email", "negotiate", "letter")):
        target_sup = suppliers[0] if suppliers else None
        sup_name = target_sup.name if target_sup else "Supplier"
        return {
            "reply": (
                f"Here is a simple email draft for {sup_name}:\n\n"
                f"Subject: Delivery & Pricing Review\n\n"
                f"Hello {target_sup.contact_person if target_sup else 'Team'},\n"
                f"We are reviewing our upcoming orders for {target_sup.commodity if target_sup else 'materials'}. "
                f"Please confirm current lead times ({target_sup.lead_time_days if target_sup else 14} days) and best unit pricing for our next purchase order.\n\n"
                f"Thank you,\nSmartProcure Team"
            ),
            "table": None,
            "action": {"label": "Open Suppliers", "path": "/suppliers"},
        }

    if any(k in q for k in ("forecast", "price")):
        rows = [[i.item_code, i.name, f"${i.unit_cost:,.0f}/{i.unit}", f"{i.current_stock} {i.unit}"] for i in items[:6]]
        return {
            "reply": "Here are the current unit prices for your tracked materials. Open Forecasting to see the 30/60/90-day price chart:",
            "table": {"headers": ["SKU", "Item", "Current Price", "In Stock"], "rows": rows},
            "action": {"label": "Open Forecasting", "path": "/forecasting"},
        }

    return {
        "reply": (
            f"Project Summary: {len(items)} warehouse items (${snap['total_val']:,.0f} total value), "
            f"{len(low_items)} low-stock alerts, {len(pending_pos)} open purchase orders, and {len(suppliers)} suppliers."
        ),
        "table": None,
        "action": {"label": "Open Dashboard", "path": "/dashboard"},
    }


@router.post("/chat")
def chat_with_copilot(
    req: ChatMessage,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    snap = _build_project_snapshot(db)
    llm_reply = copilot.answer_project_query(req.message, snap["text"])
    if llm_reply:
        return {"reply": llm_reply, "table": None, "action": None, "mode": "llm"}

    res = _live_db_fallback(req.message, snap)
    res["mode"] = "database"
    return res
