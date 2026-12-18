from typing import NamedTuple

from sqlalchemy.orm import Session

from app.models import Category, Department


class ComplaintCategory(NamedTuple):
    name: str
    icon: str
    description: str


IT_COMPLAINT_CATEGORIES = {
    "it_laptop_desktop": ComplaintCategory("Laptop/Desktop", "monitor", "Computers, monitors, and accessories."),
    "it_laser_printer": ComplaintCategory("Laser Printer", "printer", "Office printers, toner, and paper jams."),
    "it_network": ComplaintCategory("Network", "network", "Wi-Fi, LAN, VPN, and internet access."),
    "it_barcode_printer": ComplaintCategory("Barcode Printer", "barcode", "Barcode labels, thermal printing, and ribbons."),
    "it_sap_erp": ComplaintCategory("SAP (ERP System)", "panels", "SAP access, transactions, and ERP errors."),
    "it_server": ComplaintCategory("Server", "server", "Server outages, virtual machines, and hosted services."),
    "it_software": ComplaintCategory("Software", "app-window", "Application errors, installation, updates, and licensing."),
    "it_cisco_phone": ComplaintCategory("Cisco IP Phone", "phone", "Desk phones, extensions, and call quality."),
    "it_other": ComplaintCategory("Other IT Issue", "help-circle", "Use this for an IT issue that does not fit the other categories."),
}


def ensure_it_complaint_categories(db: Session) -> None:
    department = db.query(Department).filter_by(code="IT").first()
    if department is None:
        department = Department(code="IT", name="Information Technology")
        db.add(department)
        db.flush()

    existing = {category.slug: category for category in db.query(Category).filter(
        Category.slug.in_(IT_COMPLAINT_CATEGORIES)
    )}
    for order, (slug, definition) in enumerate(IT_COMPLAINT_CATEGORIES.items()):
        category = existing.get(slug)
        if category is not None:
            if category.description is None:
                category.description = definition.description
                if category.icon == "wrench":
                    category.icon = definition.icon
            continue

        db.add(Category(
            slug=slug,
            name=definition.name,
            description=definition.description,
            default_department_id=department.id,
            default_team_name="IT Support",
            icon=definition.icon,
            sort_order=order,
        ))
    db.commit()
