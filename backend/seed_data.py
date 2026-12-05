import random
import sys
from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session

from app.core.database import SessionLocal, engine, Base
from app.core.security import hash_password
from app.models.domain import (
    AuditLog,
    Inventory,
    InventoryMovement,
    MarketPrices,
    Notification,
    PurchaseOrder,
    RiskAssessment,
    SalesOrder,
    Supplier,
    SupplierPerformance,
    User,
    UserRole,
)


def seed(reset: bool = False):
    if reset:
        Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)

    db: Session = SessionLocal()
    try:
        if db.query(User).first() and db.query(Inventory).first():
            print("Database already seeded.")
            return

        print("Seeding RBAC Users...")
        demo_users = [
            ("admin@smartprocure.ai", "Krishna", UserRole.admin, "admin123"),
            ("manager@smartprocure.ai", "Aditya", UserRole.procurement_manager, "manager123"),
            ("warehouse@smartprocure.ai", "Vedant", UserRole.warehouse_staff, "warehouse123"),
            ("analyst@smartprocure.ai", "Siddhant", UserRole.analyst, "analyst123"),
            ("viewer@smartprocure.ai", "Rahul", UserRole.viewer, "viewer123"),
            ("customer@smartprocure.ai", "Rohan Sharma", UserRole.customer, "customer123"),
            ("delivery@smartprocure.ai", "Arjun Verma", UserRole.delivery_partner, "delivery123"),
        ]
        for email, full_name, role, pwd in demo_users:
            if not db.query(User).filter(User.email == email).first():
                db.add(
                    User(
                        email=email,
                        full_name=full_name,
                        role=role,
                        hashed_password=hash_password(pwd),
                        is_active=True,
                    )
                )
        db.commit()

        print("Seeding Suppliers...")
        seed_suppliers_data = [
            ("Tata Steel Limited", "India", "Jamshedpur", "Steel & Metals", "Hot-Rolled Coil Steel", "Platinum", "Rajesh Mukherjee", "r.mukherjee@tatasteel.com", "AA", 14, 95.0, 96.2, 91.5, 18.4, "Low"),
            ("Baosteel Group", "China", "Shanghai", "Steel & Metals", "Cold-Rolled Steel", "Platinum", "Wei Chen", "chen.wei@baosteel.com", "AA", 21, 95.4, 93.1, 94.0, 28.5, "Low"),
            ("Nucor Corporation", "USA", "Charlotte, NC", "Steel & Metals", "Structural Steel Beams", "Gold", "David Miller", "d.miller@nucor.com", "AAA", 10, 92.1, 94.5, 86.4, 14.8, "Low"),
            ("Alcoa Corporation", "USA", "Pittsburgh, PA", "Aluminum", "Primary Aluminum Ingot", "Gold", "Sarah Jenkins", "s.jenkins@alcoa.com", "A", 12, 91.2, 89.4, 88.0, 24.0, "Low"),
            ("Aurubis AG", "Germany", "Hamburg", "Copper", "Copper Cathodes Grade A", "Platinum", "Klaus Weber", "k.weber@aurubis.com", "AA", 15, 96.8, 94.0, 84.5, 19.2, "Low"),
            ("Albemarle Corp", "USA", "Charlotte, NC", "Chemicals", "Battery Lithium Hydroxide", "Gold", "Lisa Brooks", "l.brooks@albemarle.com", "A", 18, 93.0, 87.5, 82.0, 35.4, "Medium"),
            ("Norilsk Nickel", "Finland", "Harjavalta", "Nickel", "Refined Class 1 Nickel", "Silver", "Mikko Virtanen", "m.virtanen@nornickel.fi", "BBB", 28, 86.0, 74.0, 79.0, 74.2, "High"),
            ("TSMC Foundry Supply", "Taiwan", "Hsinchu", "Semiconductors", "300mm Silicon Wafers", "Platinum", "Lin Wei-Ting", "wt.lin@tsmc.com", "AAA", 20, 98.5, 92.0, 80.5, 42.0, "Medium"),
            ("BASF SE", "Germany", "Ludwigshafen", "Chemicals", "HDPE Polymer Resins", "Platinum", "Hans Becker", "h.becker@basf.com", "AA", 14, 94.0, 93.5, 87.2, 16.5, "Low"),
            ("GlobalChem Industrial", "South Africa", "Durban", "Chemicals", "Industrial Solvents", "Bronze", "Sipho Ndlovu", "s.ndlovu@globalchem.co.za", "BB", 30, 81.5, 76.2, 90.0, 72.8, "High"),
        ]

        suppliers = []
        for idx, row in enumerate(seed_suppliers_data):
            (name, country, city, industry, commodity, tier, contact, email, rating, lead, q, d, c, r_score, r_tier) = row
            s = Supplier(
                name=name,
                country=country,
                city=city,
                industry=industry,
                commodity=commodity,
                tier=tier,
                status="Active" if r_tier != "High" else "Under Review",
                contact_person=contact,
                contact_email=email,
                lead_time_days=lead,
                annual_spend=round(random.uniform(450000, 4200000), 2),
                certifications=["ISO 9001", "ISO 14001"],
                financial_rating=rating,
            )
            db.add(s)
            db.flush()
            db.add(
                SupplierPerformance(
                    supplier_id=s.id,
                    quality_score=q,
                    delivery_score=d,
                    cost_score=c,
                    overall_score=round((q + d + c) / 3, 2),
                )
            )
            db.add(
                RiskAssessment(
                    supplier_id=s.id,
                    financial_risk_score=round(r_score * 0.8, 1),
                    geopolitical_risk_score=round(r_score * 1.1, 1),
                    compliance_risk_score=round(r_score * 0.7, 1),
                    overall_risk_score=r_score,
                    risk_tier=r_tier,
                )
            )
            suppliers.append(s)
        db.commit()

        print("Seeding Warehouse Inventory SKUs...")
        inventory_seed = [
            ("STL-HR-001", "Steel Coil", "Steel & Metals", "MT", 340, 20, 150, 500, 845, "Zone A - Bay 1", [-3, 0, -2.5], 8.4, suppliers[0].id),
            ("ALM-ING-042", "Aluminum Block", "Aluminum", "MT", 82, 10, 100, 300, 2420, "Zone A - Bay 2", [0, 0, -2.5], 6.2, suppliers[3].id),
            ("COP-CAT-109", "Copper Wire", "Copper", "MT", 22, 5, 40, 150, 9180, "Zone A - Bay 3", [3, 0, -2.5], 11.5, suppliers[4].id),
            ("LIT-HYD-550", "Lithium Powder", "Chemicals", "MT", 480, 0, 120, 500, 1950, "Zone B - Bay 1", [-3, 0, 0.5], 5.1, suppliers[5].id),
            ("NIC-REF-303", "Nickel Sheet", "Nickel", "MT", 190, 15, 80, 250, 1680, "Zone B - Bay 2", [0, 0, 0.5], 7.9, suppliers[6].id),
            ("WFR-300-880", "Silicon Chip", "Electronics", "Units", 280, 25, 90, 300, 142, "Zone B - Bay 3", [3, 0, 0.5], 14.2, suppliers[7].id),
            ("POL-HDP-404", "Plastic Pellets", "Chemicals", "MT", 145, 10, 80, 320, 1140, "Zone C - Bay 1", [-1.5, 0, 3.2], 7.1, suppliers[8].id),
            ("STL-STR-215", "Steel Beam", "Steel & Metals", "MT", 210, 0, 90, 400, 920, "Zone C - Bay 2", [1.5, 0, 3.2], 6.8, suppliers[2].id),
        ]

        inv_items = []
        for sku, name, cat, unit, stock, res, reorder, max_cap, cost, loc, pos, turn, sup_id in inventory_seed:
            item = Inventory(
                item_code=sku,
                name=name,
                category=cat,
                unit=unit,
                current_stock=stock,
                reserved_stock=res,
                reorder_level=reorder,
                max_capacity=max_cap,
                unit_cost=cost,
                warehouse_location=loc,
                shelf_position=pos,
                turnover_rate=turn,
                supplier_id=sup_id,
            )
            db.add(item)
            db.flush()
            db.add(
                InventoryMovement(
                    inventory_id=item.id,
                    sku=sku,
                    item_name=name,
                    movement_type="INBOUND",
                    quantity=stock,
                    balance_before=0,
                    balance_after=stock,
                    reference_type="initial_seed",
                    reference_id=f"INIT-{sku}",
                    to_location=loc,
                    notes="Opening warehouse balance",
                    performed_by="Aarav Kulkarni",
                    user_role=UserRole.warehouse_staff.value,
                )
            )
            inv_items.append(item)
        db.commit()

        print("Seeding Purchase Orders...")
        now = datetime.now(timezone.utc)
        po_templates = [
            ("PO-2026-01001", suppliers[4], inv_items[2], 60, 9180, "pending", 7, "Vedant", None, None),
            ("PO-2026-01002", suppliers[3], inv_items[1], 120, 2420, "approved", 10, "Vedant", "Aditya", None),
            ("PO-2026-01003", suppliers[0], inv_items[0], 100, 845, "in-transit", 5, "Aditya", "Aditya", None),
            ("PO-2026-01004", suppliers[6], inv_items[4], 40, 1680, "delayed", -2, "Aditya", "Krishna", None),
            ("PO-2026-01005", suppliers[7], inv_items[5], 150, 142, "delivered", -5, "Aditya", "Aditya", "Vedant"),
            ("PO-2026-01006", suppliers[8], inv_items[6], 80, 1140, "delivered", -12, "Aditya", "Krishna", "Vedant"),
            ("PO-2026-01007", suppliers[2], inv_items[7], 110, 920, "pending", 14, "Vedant", None, None),
        ]
        for po_num, sup, inv, qty, unit_p, status, due_offset, created_by, approved_by, received_by in po_templates:
            order_dt = now - timedelta(days=12)
            po = PurchaseOrder(
                po_number=po_num,
                supplier_id=sup.id,
                inventory_item_id=inv.id,
                commodity=sup.commodity,
                item_description=inv.name,
                quantity=qty,
                unit=inv.unit,
                unit_price=unit_p,
                total_amount=round(qty * unit_p, 2),
                status=status,
                order_date=order_dt,
                expected_delivery_date=now + timedelta(days=due_offset),
                actual_delivery_date=now - timedelta(days=1) if status == "delivered" else None,
                items=[{"sku": inv.item_code, "item": inv.name, "qty": qty, "unit_price": unit_p}],
                created_by=created_by,
                approved_by=approved_by,
                received_by=received_by,
            )
            db.add(po)
            if status == "approved":
                db.add(
                    InventoryMovement(
                        inventory_id=inv.id,
                        sku=inv.item_code,
                        item_name=inv.name,
                        movement_type="ADJUSTMENT",
                        quantity=float(qty),
                        balance_before=float(inv.current_stock),
                        balance_after=float(inv.current_stock),
                        reference_type="purchase_order",
                        reference_id=po_num,
                        to_location=inv.warehouse_location,
                        notes=f"PO {po_num} approved for {qty} {inv.unit} (awaiting delivery)",
                        performed_by=approved_by or "Aditya",
                        user_role=UserRole.procurement_manager.value,
                    )
                )
            elif status == "delivered":
                db.add(
                    InventoryMovement(
                        inventory_id=inv.id,
                        sku=inv.item_code,
                        item_name=inv.name,
                        movement_type="INBOUND",
                        quantity=float(qty),
                        balance_before=max(0.0, float(inv.current_stock) - float(qty)),
                        balance_after=float(inv.current_stock),
                        reference_type="purchase_order",
                        reference_id=po_num,
                        to_location=inv.warehouse_location,
                        notes=f"Received {po_num} ({qty} {inv.unit})",
                        performed_by=received_by or "Vedant",
                        user_role=UserRole.warehouse_staff.value,
                    )
                )
        db.commit()

        print("Seeding Sales Orders...")
        so_templates = [
            ("SO-2026-02001", "Rohan Sharma", "customer@smartprocure.ai", inv_items[0], 25, "pending", "", "unassigned", None, None),
            ("SO-2026-02002", "Tata Motors Ltd", "orders@tatamotors.com", inv_items[7], 30, "pending", "", "unassigned", None, None),
            ("SO-2026-02003", "Rohan Sharma", "customer@smartprocure.ai", inv_items[5], 40, "approved", "Arjun Verma", "assigned", "Aditya", None),
            ("SO-2026-02004", "L&T Heavy Eng", "supply@lnt.com", inv_items[3], 35, "approved", "Arjun Verma", "assigned", "Aditya", None),
            ("SO-2026-02005", "Bharat Forge", "procure@bharatforge.com", inv_items[6], 20, "dispatched", "Arjun Verma", "delivered", "Aditya", "Vedant"),
        ]
        for so_num, cust_name, cust_email, inv, qty, status, partner, del_status, approved_by, dispatched_by in so_templates:
            unit_p = round(float(inv.unit_cost) * 1.15, 2)
            so = SalesOrder(
                so_number=so_num,
                customer_name=cust_name,
                customer_email=cust_email,
                inventory_item_id=inv.id,
                quantity=qty,
                unit=inv.unit,
                unit_price=unit_p,
                total_amount=round(qty * unit_p, 2),
                status=status,
                delivery_partner_name=partner,
                delivery_status=del_status,
                order_date=now - timedelta(days=4),
                expected_delivery_date=now + timedelta(days=3),
                dispatched_at=now - timedelta(days=1) if status == "dispatched" else None,
                created_by=cust_name,
                approved_by=approved_by,
                dispatched_by=dispatched_by,
            )
            db.add(so)
            if status == "approved":
                db.add(
                    InventoryMovement(
                        inventory_id=inv.id,
                        sku=inv.item_code,
                        item_name=inv.name,
                        movement_type="ADJUSTMENT",
                        quantity=float(qty),
                        balance_before=float(inv.current_stock),
                        balance_after=float(inv.current_stock),
                        reference_type="sales_order",
                        reference_id=so_num,
                        from_location=inv.warehouse_location,
                        to_location=cust_name,
                        notes=f"Sales Order {so_num} approved for {cust_name} ({qty} {inv.unit})",
                        performed_by=approved_by or "Aditya",
                        user_role=UserRole.procurement_manager.value,
                    )
                )
            elif status == "dispatched":
                db.add(
                    InventoryMovement(
                        inventory_id=inv.id,
                        sku=inv.item_code,
                        item_name=inv.name,
                        movement_type="OUTBOUND",
                        quantity=float(qty),
                        balance_before=float(inv.current_stock) + float(qty),
                        balance_after=float(inv.current_stock),
                        reference_type="sales_order",
                        reference_id=so_num,
                        from_location=inv.warehouse_location,
                        to_location=cust_name,
                        notes=f"Dispatched {so_num} to {cust_name}",
                        performed_by=dispatched_by or "Vedant",
                        user_role=UserRole.warehouse_staff.value,
                    )
                )
        db.commit()

        print("Seeding Notifications & Audit Logs...")
        db.add_all([
            Notification(
                title="Critical Low Stock: COP-CAT-109",
                content="LME Copper Cathodes Grade A is at 22 MT (below reorder point 40 MT). Pending PO-2026-01001 awaiting approval.",
                severity="critical",
            ),
            Notification(
                title="Low Stock Warning: ALM-ING-042",
                content="Primary Aluminum Ingot 99.7% is at 82 MT (reorder threshold: 100 MT). PO-2026-01002 approved for receipt.",
                severity="warning",
            ),
            Notification(
                title="Shipment Delayed: PO-2026-01004",
                content="Norilsk Nickel shipment of 40 MT Class 1 Nickel is 2 days past ETA.",
                severity="warning",
            ),
        ])
        db.add(
            AuditLog(
                user_email="admin@smartprocure.ai",
                user_name="Elena Rostova",
                user_role=UserRole.admin.value,
                action="SYSTEM_INIT",
                entity_type="system",
                entity_id="SmartProcure",
                details="Initialized industry RBAC & inventory warehouse ledger",
            )
        )

        print("Seeding Market Prices...")
        for month in range(60):
            dt = datetime.now(timezone.utc) - timedelta(days=month * 30)
            db.add(
                MarketPrices(
                    commodity_name="Steel",
                    price=800 + random.uniform(-60, 120) + (month * 1.5),
                    unit="Ton",
                    date_recorded=dt,
                )
            )
        db.commit()
        print("Seeding Complete!")
    finally:
        db.close()


if __name__ == "__main__":
    reset_flag = "--reset" in sys.argv
    seed(reset=reset_flag)
