from datetime import datetime, timedelta, timezone
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..models.domain import (
    AuditLog,
    Inventory,
    Notification,
    PurchaseOrder,
    SalesOrder,
    Supplier,
    User,
    UserRole,
)
from .predictive_analytics import delay_predictor, price_forecaster, risk_scorer
from .recommendation_engine import recommendation_engine


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _next_po_number(db: Session) -> str:
    max_id = db.query(func.max(PurchaseOrder.id)).scalar() or 0
    next_num = max_id + 1001
    year = datetime.now(timezone.utc).year
    po_number = f"PO-{year}-{next_num:05d}"
    while db.query(PurchaseOrder).filter(PurchaseOrder.po_number == po_number).first():
        next_num += 1
        po_number = f"PO-{year}-{next_num:05d}"
    return po_number


def retrain_ml_from_db(db: Session) -> int:
    """Fit RandomForest DeliveryDelayPredictor on calibrated baseline + live PO history."""
    orders = db.query(PurchaseOrder).all()
    now = datetime.now(timezone.utc)
    records: list[list[float]] = []
    labels: list[int] = []

    for o in orders:
        sup = o.supplier
        lead = float(sup.lead_time_days if sup and sup.lead_time_days else 14)
        vol = min(1.0, float(o.quantity or 50) / 250.0)
        order_month = (o.order_date.month if o.order_date else now.month)
        season = round(0.3 + 0.5 * abs((order_month - 6) / 6.0), 2)
        cap = 0.65
        risk = float(sup.risk_assessment.overall_risk_score) if (sup and sup.risk_assessment) else 25.0

        exp = _as_utc(o.expected_delivery_date)
        act = _as_utc(o.actual_delivery_date)
        is_delayed = 1 if (
            o.status == "delayed"
            or (exp and act and act > exp)
            or (exp and exp <= now and o.status not in ("delivered", "cancelled"))
        ) else 0
        records.append([lead, vol, season, cap, risk])
        labels.append(is_delayed)

    delay_predictor.train_from_records(records, labels)
    return delay_predictor.training_samples


def rank_suppliers_ml(db: Session, exclude_supplier_id: int | None = None) -> list[dict]:
    """Combine KMeans risk tier, TOPSIS recommendation weights, and RandomForest delay prediction."""
    suppliers = db.query(Supplier).all()
    active = [s for s in suppliers if (s.status or "Active") == "Active"] or suppliers
    if not active:
        return []

    kmeans_input = []
    rec_input = []
    month = datetime.now(timezone.utc).month
    season_risk = round(0.3 + 0.5 * abs((month - 6) / 6.0), 2)

    for s in active:
        perf = s.performance
        risk = s.risk_assessment
        quality = float(perf.quality_score if perf else 86.0)
        delivery = float(perf.delivery_score if perf else 86.0)
        cost_score = float(perf.cost_score if perf else 82.0)
        overall_risk = float(risk.overall_risk_score if risk else 24.0)
        fin_health = max(5.0, 100.0 - float(risk.financial_risk_score if risk else 22.0))
        geo_health = max(5.0, 100.0 - float(risk.geopolitical_risk_score if risk else 20.0))

        kmeans_input.append({
            "supplier_id": s.id,
            "financial": fin_health,
            "delivery": delivery,
            "quality": quality,
            "geopolitical": geo_health,
        })
        rec_input.append({
            "supplier_id": s.id,
            "name": s.name,
            "quality": quality,
            "delivery": delivery,
            "sustainability": max(10.0, 100.0 - overall_risk),
            "cost": max(5.0, 100.0 - cost_score),
            "lead_time_days": int(s.lead_time_days or 14),
            "risk_score": round(overall_risk, 1),
        })

    segmented = {r["supplier_id"]: r["risk_tier"] for r in risk_scorer.segment_suppliers(kmeans_input)}
    ranked = recommendation_engine.recommend_suppliers(
        rec_input,
        weights={"quality": 0.35, "delivery": 0.35, "sustainability": 0.2, "cost": 0.1},
    )

    results = []
    for r in ranked:
        sid = r["supplier_id"]
        if exclude_supplier_id and sid == exclude_supplier_id and len(ranked) > 1:
            continue
        delay_pred = delay_predictor.predict_delay(
            historical_times=float(r["lead_time_days"]),
            volume=0.5,
            season_code=season_risk,
            capacity=0.6,
            risk_score=float(r["risk_score"]),
        )
        results.append({
            **r,
            "ml_risk_tier": segmented.get(sid, "Medium Risk"),
            "delay_probability": delay_pred["delay_probability"],
            "expected_delay_days": delay_pred["expected_delay_days"],
        })
    return results


def compute_smart_po_recommendations(db: Session) -> dict:
    """Evaluate all SKUs using stock threshold + Prophet price forecast + ML supplier risk."""
    training_samples = retrain_ml_from_db(db)
    ranked_suppliers = rank_suppliers_ml(db)
    if not ranked_suppliers:
        return {"recommendations": [], "ml_training_samples": training_samples}

    now = datetime.now(timezone.utc)
    items = db.query(Inventory).order_by(Inventory.id.asc()).all()
    open_pos = (
        db.query(PurchaseOrder)
        .filter(PurchaseOrder.status.in_(["pending", "approved", "in-transit", "delayed"]))
        .all()
    )

    recommendations = []
    for item in items:
        sku_open_pos = [po for po in open_pos if po.inventory_item_id == item.id]
        overdue_pos = [
            po for po in sku_open_pos
            if _as_utc(po.expected_delivery_date) and _as_utc(po.expected_delivery_date) <= now
        ]
        fresh_open_pos = [po for po in sku_open_pos if po not in overdue_pos]

        signal = price_forecaster.quick_signal(item.item_code, float(item.unit_cost), periods=90, use_prophet=False)
        change_pct = float(signal["change_pct"])

        is_critical = item.current_stock <= item.reorder_level * 0.5
        is_low = item.current_stock <= item.reorder_level * 1.15
        is_price_spike = change_pct >= 2.0
        has_overdue_po = len(overdue_pos) > 0

        if not (is_low or is_price_spike or has_overdue_po):
            continue

        # Prefer item's linked supplier if healthy & not currently overdue, else pick top ranked supplier
        overdue_sup_ids = {po.supplier_id for po in overdue_pos}
        candidate = None
        if item.supplier_id and item.supplier_id not in overdue_sup_ids:
            candidate = next((s for s in ranked_suppliers if s["supplier_id"] == item.supplier_id), None)
        if not candidate:
            candidate = next((s for s in ranked_suppliers if s["supplier_id"] not in overdue_sup_ids), ranked_suppliers[0])

        reasons = []
        if is_critical:
            reasons.append("Critical stockout risk")
        elif is_low:
            reasons.append("At/near reorder threshold")
        if is_price_spike:
            reasons.append(f"Prophet predicts +{change_pct:.1f}% price rise")
        if has_overdue_po:
            reasons.append(f"Incoming {overdue_pos[0].po_number} overdue")

        order_qty = round(max(25.0, float(item.max_capacity) - float(item.current_stock)), 2)
        if order_qty < 25:
            order_qty = 50.0
        est_cost = round(order_qty * float(item.unit_cost), 2)
        days_of_supply = round((float(item.current_stock) / max(1.0, float(item.turnover_rate or 6.0) * 3.0)), 1)

        priority = (
            "Critical"
            if (is_critical or has_overdue_po)
            else "High"
            if is_low
            else "Opportunity"
        )

        recommendations.append({
            "inventory_item_id": item.id,
            "sku": item.item_code,
            "name": item.name,
            "category": item.category,
            "unit": item.unit or "MT",
            "current_stock": round(float(item.current_stock), 2),
            "reorder_level": round(float(item.reorder_level), 2),
            "max_capacity": round(float(item.max_capacity), 2),
            "days_of_supply": days_of_supply,
            "recommended_qty": order_qty,
            "unit_cost": round(float(item.unit_cost), 2),
            "estimated_total": est_cost,
            "prophet_predicted_price": signal["predicted_price"],
            "prophet_change_pct": change_pct,
            "prophet_action": signal["recommendation"],
            "recommended_supplier_id": candidate["supplier_id"],
            "recommended_supplier_name": candidate["name"],
            "supplier_score": candidate["recommendation_score"],
            "supplier_risk_tier": candidate["ml_risk_tier"],
            "ml_delay_probability": candidate["delay_probability"],
            "ml_expected_delay_days": candidate["expected_delay_days"],
            "priority": priority,
            "reason": " + ".join(reasons),
            "existing_open_po": fresh_open_pos[0].po_number if fresh_open_pos else None,
            "existing_open_po_id": fresh_open_pos[0].id if fresh_open_pos else None,
            "existing_open_po_status": fresh_open_pos[0].status if fresh_open_pos else None,
        })

    priority_rank = {"Critical": 0, "High": 1, "Opportunity": 2}
    recommendations.sort(key=lambda r: (priority_rank.get(r["priority"], 3), r["days_of_supply"]))
    return {
        "recommendations": recommendations,
        "ml_training_samples": training_samples,
    }


def auto_draft_smart_pos(db: Session, current_user: User, sku_filter: list[str] | None = None) -> list[PurchaseOrder]:
    """Automatically create pending Draft POs for triggered Smart Reorder recommendations."""
    plan = compute_smart_po_recommendations(db)
    now = datetime.now(timezone.utc)
    created_pos: list[PurchaseOrder] = []
    role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)

    for rec in plan["recommendations"]:
        if sku_filter and rec["sku"] not in sku_filter:
            continue
        # Avoid duplicate drafts unless explicitly requested via sku_filter when only non-overdue draft doesn't exist
        if rec["existing_open_po"]:
            continue

        sup = db.query(Supplier).filter(Supplier.id == rec["recommended_supplier_id"]).first()
        if not sup:
            continue
        po_number = _next_po_number(db)
        lead_days = sup.lead_time_days or 14
        po = PurchaseOrder(
            po_number=po_number,
            supplier_id=sup.id,
            inventory_item_id=rec["inventory_item_id"],
            commodity=rec["category"],
            item_description=f"[Smart Auto-Reorder] {rec['name']} ({rec['sku']})",
            quantity=rec["recommended_qty"],
            unit=rec["unit"],
            unit_price=rec["unit_cost"],
            total_amount=rec["estimated_total"],
            status="pending",
            payment_terms="Net 30",
            order_date=now,
            expected_delivery_date=now + timedelta(days=lead_days),
            items=[{
                "item": rec["name"],
                "sku": rec["sku"],
                "qty": rec["recommended_qty"],
                "unit_price": rec["unit_cost"],
                "reason": rec["reason"],
            }],
            created_by=f"SmartReorder ML ({current_user.full_name or current_user.email})",
        )
        db.add(po)
        db.flush()
        db.add(
            AuditLog(
                user_email=current_user.email,
                user_name=current_user.full_name or current_user.email,
                user_role=role_val,
                action="SMART_PO_DRAFT",
                entity_type="purchase_order",
                entity_id=po_number,
                details=f"Auto-drafted {po_number} for {rec['sku']} ({rec['reason']}) via {sup.name}",
            )
        )
        db.add(
            Notification(
                title=f"Smart PO Draft Ready: {po_number}",
                content=f"Auto-drafted {rec['recommended_qty']} {rec['unit']} of {rec['name']} from {sup.name} ({rec['reason']}). Ready for 1-click approval.",
                severity="warning" if rec["priority"] in ("Critical", "High") else "info",
            )
        )
        created_pos.append(po)

    db.commit()
    for po in created_pos:
        db.refresh(po)
    return created_pos


def run_overdue_watchdog(db: Session, current_user: User | None = None, execute_actions: bool = False) -> dict:
    """
    Scan POs & Sales Orders whose expected delivery date has arrived/passed without delivery,
    run ML delay predictions, and optionally:
    1) Mark overdue POs delayed & auto-draft refill PO from backup supplier
    2) Notify affected customers & warehouse/procurement teams
    """
    training_samples = retrain_ml_from_db(db)
    ranked_suppliers = rank_suppliers_ml(db)
    now = datetime.now(timezone.utc)
    month = now.month
    season_risk = round(0.3 + 0.5 * abs((month - 6) / 6.0), 2)

    active_pos = (
        db.query(PurchaseOrder)
        .filter(PurchaseOrder.status.in_(["pending", "approved", "in-transit", "delayed"]))
        .order_by(PurchaseOrder.id.desc())
        .all()
    )
    active_sos = (
        db.query(SalesOrder)
        .filter(SalesOrder.status != "cancelled", SalesOrder.delivery_status != "delivered")
        .order_by(SalesOrder.id.desc())
        .all()
    )

    overdue_pos = []
    ml_po_risks = []
    for po in active_pos:
        exp = _as_utc(po.expected_delivery_date)
        sup = po.supplier
        lead = float(sup.lead_time_days if sup and sup.lead_time_days else 14)
        risk_score = float(sup.risk_assessment.overall_risk_score) if (sup and sup.risk_assessment) else 25.0
        vol = min(1.0, float(po.quantity or 50) / 250.0)
        pred = delay_predictor.predict_delay(lead, vol, season_risk, 0.7 if po.status == "in-transit" else 0.55, risk_score)

        days_overdue = round((now - exp).total_seconds() / 86400.0, 1) if exp and exp <= now else 0.0
        backup = next(
            (s for s in ranked_suppliers if s["supplier_id"] != po.supplier_id),
            ranked_suppliers[0] if ranked_suppliers else None,
        )
        inv = po.inventory_item
        row = {
            "id": po.id,
            "po_number": po.po_number,
            "supplier_id": po.supplier_id,
            "supplier_name": sup.name if sup else f"Supplier #{po.supplier_id}",
            "inventory_item_id": po.inventory_item_id,
            "sku": inv.item_code if inv else None,
            "item_name": inv.name if inv else po.item_description,
            "current_stock": round(float(inv.current_stock), 2) if inv else None,
            "reorder_level": round(float(inv.reorder_level), 2) if inv else None,
            "quantity": po.quantity,
            "unit": po.unit,
            "status": po.status,
            "expected_delivery_date": exp.strftime("%Y-%m-%d") if exp else None,
            "days_overdue": days_overdue,
            "ml_delay_probability": pred["delay_probability"],
            "ml_expected_delay_days": pred["expected_delay_days"],
            "ml_risk_level": pred["risk_level"],
            "backup_supplier_name": backup["name"] if backup else None,
            "backup_supplier_id": backup["supplier_id"] if backup else None,
        }
        ml_po_risks.append(row)
        if exp and exp <= now:
            overdue_pos.append(row)

    overdue_sos = []
    ml_so_risks = []
    for so in active_sos:
        exp = _as_utc(so.expected_delivery_date) or (_as_utc(so.order_date) + timedelta(days=5) if so.order_date else now)
        inv = so.inventory_item
        stock_shortage = 1.0 if (inv and float(inv.current_stock) < float(so.quantity)) else 0.35
        partner_risk = 55.0 if so.delivery_status == "unassigned" else 28.0
        pred = delay_predictor.predict_delay(5.0, min(1.0, float(so.quantity) / 100.0), season_risk, stock_shortage, partner_risk)
        days_overdue = round((now - exp).total_seconds() / 86400.0, 1) if exp <= now else 0.0

        row = {
            "id": so.id,
            "so_number": so.so_number,
            "customer_name": so.customer_name,
            "customer_email": so.customer_email,
            "inventory_item_id": so.inventory_item_id,
            "sku": inv.item_code if inv else "",
            "item_name": inv.name if inv else "Material",
            "quantity": so.quantity,
            "unit": so.unit,
            "status": so.status,
            "delivery_status": so.delivery_status,
            "delivery_partner_name": so.delivery_partner_name or "Unassigned",
            "expected_delivery_date": exp.strftime("%Y-%m-%d"),
            "days_overdue": days_overdue,
            "ml_delay_probability": pred["delay_probability"],
            "ml_expected_delay_days": pred["expected_delay_days"],
            "ml_risk_level": pred["risk_level"],
            "stock_available": round(float(inv.current_stock), 2) if inv else 0.0,
        }
        ml_so_risks.append(row)
        if exp <= now:
            overdue_sos.append(row)

    actions_taken = {
        "pos_marked_delayed": [],
        "refill_pos_created": [],
        "customers_notified": [],
        "staff_alerts_created": 0,
    }

    if execute_actions and current_user:
        role_val = current_user.role.value if isinstance(current_user.role, UserRole) else str(current_user.role)
        # 1. Mark overdue POs delayed & draft backup refill POs if stock is low or impacted
        for po_info in overdue_pos:
            po = db.query(PurchaseOrder).filter(PurchaseOrder.id == po_info["id"]).first()
            if not po:
                continue
            if po.status != "delayed":
                po.status = "delayed"
                actions_taken["pos_marked_delayed"].append(po.po_number)

            inv = po.inventory_item
            # Create backup refill PO if linked SKU exists and doesn't have a non-overdue active refill PO
            if inv:
                existing_backup = (
                    db.query(PurchaseOrder)
                    .filter(
                        PurchaseOrder.inventory_item_id == inv.id,
                        PurchaseOrder.id != po.id,
                        PurchaseOrder.status.in_(["pending", "approved", "in-transit"]),
                    )
                    .all()
                )
                has_fresh_backup = any(
                    (_as_utc(b.expected_delivery_date) is None or _as_utc(b.expected_delivery_date) > now)
                    for b in existing_backup
                )
                if not has_fresh_backup and po_info["backup_supplier_id"]:
                    sup = db.query(Supplier).filter(Supplier.id == po_info["backup_supplier_id"]).first()
                    if sup:
                        refill_qty = round(max(float(po.quantity or 50), float(inv.max_capacity) - float(inv.current_stock)), 2)
                        new_po_num = _next_po_number(db)
                        refill_po = PurchaseOrder(
                            po_number=new_po_num,
                            supplier_id=sup.id,
                            inventory_item_id=inv.id,
                            commodity=inv.category,
                            item_description=f"[Overdue Refill] {inv.name} (Replacing {po.po_number})",
                            quantity=refill_qty,
                            unit=inv.unit,
                            unit_price=inv.unit_cost,
                            total_amount=round(refill_qty * float(inv.unit_cost), 2),
                            status="pending",
                            payment_terms="Net 15 Priority",
                            order_date=now,
                            expected_delivery_date=now + timedelta(days=sup.lead_time_days or 10),
                            created_by=f"Overdue Watchdog ({current_user.full_name or current_user.email})",
                        )
                        db.add(refill_po)
                        db.flush()
                        actions_taken["refill_pos_created"].append(new_po_num)
                        db.add(
                            Notification(
                                title=f"Stock Refill Drafted: {new_po_num}",
                                content=f"Inbound {po.po_number} passed delivery date ({po_info['expected_delivery_date']}). Drafted backup refill PO {new_po_num} with {sup.name} for {refill_qty} {inv.unit} of {inv.name}.",
                                severity="critical",
                            )
                        )
                        actions_taken["staff_alerts_created"] += 1

                # Also notify customers who have open orders for this delayed SKU
                impacted_sos = [s for s in overdue_so_candidates(active_sos, inv.id)]
                for iso in impacted_sos:
                    title = f"Delivery Delay & Refill Update: {iso.so_number}"
                    already = db.query(Notification).filter(Notification.title == title, Notification.is_read == False).first()
                    if not already:
                        est_extra = max(2, int(round(po_info["ml_expected_delay_days"] or 3)))
                        new_eta = (now + timedelta(days=est_extra)).strftime("%Y-%m-%d")
                        db.add(
                            Notification(
                                target_customer=iso.customer_name,
                                title=title,
                                content=f"Dear {iso.customer_name}, incoming stock for {inv.name} ({po.po_number}) is overdue. Emergency refill has been triggered; ML predicts revised delivery ETA around {new_eta}.",
                                severity="warning",
                            )
                        )
                        actions_taken["customers_notified"].append(f"{iso.customer_name} ({iso.so_number})")

        # 2. Notify customers for directly overdue customer Sales Orders
        for so_info in overdue_sos:
            title = f"Delivery Update for {so_info['customer_name']}: {so_info['so_number']}"
            already = db.query(Notification).filter(Notification.title == title, Notification.is_read == False).first()
            if not already:
                est_extra = max(1, int(round(so_info["ml_expected_delay_days"] or 2)))
                revised_eta = (now + timedelta(days=est_extra)).strftime("%Y-%m-%d")
                db.add(
                    Notification(
                        target_customer=so_info["customer_name"],
                        title=title,
                        content=f"Dear {so_info['customer_name']}, order {so_info['so_number']} ({so_info['quantity']} {so_info['unit']} {so_info['item_name']}) reached its expected date ({so_info['expected_delivery_date']}) without delivery. Partner: {so_info['delivery_partner_name']}. ML revised ETA: {revised_eta}.",
                        severity="warning",
                    )
                )
                actions_taken["customers_notified"].append(f"{so_info['customer_name']} ({so_info['so_number']})")

        # 3. Also ensure low stock SKUs below reorder level get Smart PO refills during watchdog execution
        if not overdue_pos:
            # Even if no PO overdue, refill low-stock items triggered by watchdog
            created_smart = auto_draft_smart_pos(db, current_user)
            for cpo in created_smart:
                if cpo.po_number not in actions_taken["refill_pos_created"]:
                    actions_taken["refill_pos_created"].append(cpo.po_number)

        if actions_taken["pos_marked_delayed"] or actions_taken["refill_pos_created"] or actions_taken["customers_notified"]:
            db.add(
                AuditLog(
                    user_email=current_user.email,
                    user_name=current_user.full_name or current_user.email,
                    user_role=role_val,
                    action="OVERDUE_WATCHDOG_RUN",
                    entity_type="system",
                    entity_id="watchdog",
                    details=(
                        f"Delayed POs: {len(actions_taken['pos_marked_delayed'])}, "
                        f"Refill POs: {len(actions_taken['refill_pos_created'])}, "
                        f"Customer alerts: {len(actions_taken['customers_notified'])}"
                    ),
                )
            )
            db.commit()

    return {
        "checked_at": now.isoformat(),
        "ml_training_samples": training_samples,
        "overdue_purchase_orders": overdue_pos,
        "overdue_sales_orders": overdue_sos,
        "ml_po_predictions": ml_po_risks[:10],
        "ml_so_predictions": ml_so_risks[:10],
        "actions_taken": actions_taken,
    }


def overdue_so_candidates(active_sos: list[SalesOrder], inventory_item_id: int) -> list[SalesOrder]:
    return [s for s in active_sos if s.inventory_item_id == inventory_item_id]
