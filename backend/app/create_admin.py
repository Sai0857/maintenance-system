from argparse import ArgumentParser
from getpass import getpass

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError

from app.config import settings
from app.database import SessionLocal
from app.models import Department, Employee, UserRole
from app.schemas import RegistrationRequest
from app.security import hash_password


def main() -> None:
    parser = ArgumentParser(description="Create the first administrator on the hosted server.")
    parser.add_argument("employee_id")
    parser.add_argument("full_name")
    parser.add_argument("email")
    args = parser.parse_args()
    settings.validate_production_secret()

    with SessionLocal() as db:
        if db.query(Employee.id).filter_by(role=UserRole.ADMIN.value).first():
            parser.exit(1, "An administrator already exists. Use the Admin Console to manage accounts.\n")
        department = db.query(Department).filter_by(code="IT", is_active=True).one_or_none()
        if department is None:
            parser.exit(1, "Start the server and ensure the IT department is active.\n")

        password = getpass("Administrator password (at least 14 characters): ")
        if len(password) < 14 or password != getpass("Confirm password: "):
            parser.exit(1, "Passwords must match and contain at least 14 characters.\n")
        try:
            account = RegistrationRequest(**vars(args), department_id=department.id, password=password)
        except ValidationError as error:
            fields = ", ".join(str(item["loc"][0]) for item in error.errors(include_input=False))
            parser.exit(1, f"Check these account fields: {fields}.\n")

        db.add(Employee(
            employee_id=account.employee_id.upper(),
            full_name=account.full_name,
            email=account.email.lower(),
            department_id=department.id,
            designation="System Administrator",
            role=UserRole.ADMIN.value,
            password_hash=hash_password(account.password),
            is_active=True,
        ))
        try:
            db.commit()
        except IntegrityError:
            parser.exit(1, "The employee ID or email is already in use.\n")
        print(f"Administrator {account.employee_id.upper()} created.")


if __name__ == "__main__":
    main()
