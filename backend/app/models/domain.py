from sqlalchemy import Column, Integer, String, Float, Boolean, ForeignKey, DateTime, JSON, Enum
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
import enum
from ..core.database import Base


class UserRole(str, enum.Enum):
    admin = "admin"
    procurement_manager = "procurement_manager"
    warehouse_staff = "warehouse_staff"
    analyst = "analyst"
    viewer = "viewer"
    customer = "customer"
    delivery_partner = "delivery_partner"


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=False)
    full_name = Column(String)
    role = Column(Enum(UserRole), default=UserRole.viewer, nullable=False)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class Supplier(Base):
    __tablename__ = "suppliers"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, index=True, nullable=False)
    country = Column(String)
    city = Column(String, default="Industrial Hub")
    industry = Column(String)
    commodity = Column(String, default="General Materials")
    tier = Column(String, default="Gold")
    status = Column(String, default="Active")
    contact_person = Column(String, default="Account Desk")
    contact_email = Column(String)
    phone = Column(String, default="+1 800 555 0199")
    lead_time_days = Column(Integer, default=14)
    annual_spend = Column(Float, default=0.0)
    certifications = Column(JSON)
    financial_rating = Column(String)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    performance = relationship("SupplierPerformance", back_populates="supplier", uselist=False)
    purchase_orders = relationship("PurchaseOrder", back_populates="supplier")
    risk_assessment = relationship("RiskAssessment", back_populates="supplier", uselist=False)
    inventory_items = relationship("Inventory", back_populates="supplier")


class Inventory(Base):
    __tablename__ = "inventory"
    id = Column(Integer, primary_key=True, index=True)
    item_code = Column(String, unique=True, index=True, nullable=False)
    name = Column(String, nullable=False)
    category = Column(String, nullable=False)
    unit = Column(String, default="MT")
    current_stock = Column(Float, default=0.0, nullable=False)
    reserved_stock = Column(Float, default=0.0, nullable=False)
    reorder_level = Column(Float, default=50.0, nullable=False)
    max_capacity = Column(Float, default=500.0, nullable=False)
    unit_cost = Column(Float, default=100.0, nullable=False)
    warehouse_location = Column(String, default="Zone A - Bay 1")
    shelf_position = Column(JSON, default=[-3, 0, -2])
    turnover_rate = Column(Float, default=6.0)
    supplier_id = Column(Integer, ForeignKey("suppliers.id"), nullable=True)
    last_updated = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    supplier = relationship("Supplier", back_populates="inventory_items")
    movements = relationship("InventoryMovement", back_populates="inventory_item", cascade="all, delete-orphan")


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"
    id = Column(Integer, primary_key=True, index=True)
    po_number = Column(String, unique=True, index=True, nullable=False)
    supplier_id = Column(Integer, ForeignKey("suppliers.id"), nullable=False)
    inventory_item_id = Column(Integer, ForeignKey("inventory.id"), nullable=True)
    commodity = Column(String, default="Raw Material")
    item_description = Column(String, default="Standard Supply Lot")
    quantity = Column(Float, default=100.0)
    unit = Column(String, default="MT")
    unit_price = Column(Float, default=500.0)
    total_amount = Column(Float, nullable=False)
    currency = Column(String, default="USD")
    status = Column(String, default="pending")  # pending, approved, in-transit, delivered, delayed, cancelled
    payment_terms = Column(String, default="Net 30")
    order_date = Column(DateTime(timezone=True), server_default=func.now())
    expected_delivery_date = Column(DateTime(timezone=True))
    actual_delivery_date = Column(DateTime(timezone=True), nullable=True)
    items = Column(JSON)
    created_by = Column(String, default="system")
    approved_by = Column(String, nullable=True)
    received_by = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    supplier = relationship("Supplier", back_populates="purchase_orders")
    inventory_item = relationship("Inventory")


class SalesOrder(Base):
    __tablename__ = "sales_orders"
    id = Column(Integer, primary_key=True, index=True)
    so_number = Column(String, unique=True, index=True, nullable=False)
    customer_name = Column(String, nullable=False)
    customer_email = Column(String, default="")
    inventory_item_id = Column(Integer, ForeignKey("inventory.id"), nullable=False)
    quantity = Column(Float, nullable=False)
    unit = Column(String, default="MT")
    unit_price = Column(Float, nullable=False)
    total_amount = Column(Float, nullable=False)
    status = Column(String, default="pending")  # pending, approved, dispatched, cancelled
    delivery_partner_name = Column(String, default="")
    delivery_status = Column(String, default="unassigned")  # unassigned, assigned, picked_up, in_transit, out_for_delivery, delivered
    order_date = Column(DateTime(timezone=True), server_default=func.now())
    expected_delivery_date = Column(DateTime(timezone=True), nullable=True)
    dispatched_at = Column(DateTime(timezone=True), nullable=True)
    created_by = Column(String, default="system")
    approved_by = Column(String, nullable=True)
    dispatched_by = Column(String, nullable=True)

    inventory_item = relationship("Inventory")


class InventoryMovement(Base):
    __tablename__ = "inventory_movements"
    id = Column(Integer, primary_key=True, index=True)
    inventory_id = Column(Integer, ForeignKey("inventory.id"), nullable=False)
    sku = Column(String, index=True, nullable=False)
    item_name = Column(String, nullable=False)
    movement_type = Column(String, nullable=False)  # INBOUND, OUTBOUND, ADJUSTMENT, TRANSFER, RETURN, SCRAP
    quantity = Column(Float, nullable=False)
    balance_before = Column(Float, nullable=False)
    balance_after = Column(Float, nullable=False)
    reference_type = Column(String, default="manual")
    reference_id = Column(String, default="")
    from_location = Column(String, default="")
    to_location = Column(String, default="")
    notes = Column(String, default="")
    performed_by = Column(String, nullable=False)
    user_role = Column(String, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    inventory_item = relationship("Inventory", back_populates="movements")


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id = Column(Integer, primary_key=True, index=True)
    user_email = Column(String, nullable=False)
    user_name = Column(String, nullable=False)
    user_role = Column(String, nullable=False)
    action = Column(String, nullable=False)
    entity_type = Column(String, nullable=False)
    entity_id = Column(String, nullable=False)
    details = Column(String, default="")
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class SupplierPerformance(Base):
    __tablename__ = "supplier_performance"
    id = Column(Integer, primary_key=True, index=True)
    supplier_id = Column(Integer, ForeignKey("suppliers.id"), unique=True)
    quality_score = Column(Float)
    delivery_score = Column(Float)
    cost_score = Column(Float)
    overall_score = Column(Float)
    last_evaluated = Column(DateTime(timezone=True), server_default=func.now())

    supplier = relationship("Supplier", back_populates="performance")


class MarketPrices(Base):
    __tablename__ = "market_prices"
    id = Column(Integer, primary_key=True, index=True)
    commodity_name = Column(String, index=True)
    price = Column(Float)
    currency = Column(String, default="USD")
    unit = Column(String)
    date_recorded = Column(DateTime(timezone=True))


class RiskAssessment(Base):
    __tablename__ = "risk_assessments"
    id = Column(Integer, primary_key=True, index=True)
    supplier_id = Column(Integer, ForeignKey("suppliers.id"), unique=True)
    financial_risk_score = Column(Float)
    geopolitical_risk_score = Column(Float)
    compliance_risk_score = Column(Float)
    overall_risk_score = Column(Float)
    risk_tier = Column(String)
    last_updated = Column(DateTime(timezone=True), server_default=func.now())

    supplier = relationship("Supplier", back_populates="risk_assessment")


class ChatHistory(Base):
    __tablename__ = "chat_history"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    session_id = Column(String, index=True)
    message_role = Column(String)
    content = Column(String)
    timestamp = Column(DateTime(timezone=True), server_default=func.now())


class Notification(Base):
    __tablename__ = "notifications"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    target_customer = Column(String, default="")
    title = Column(String)
    content = Column(String)
    severity = Column(String, default="warning")
    is_read = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
