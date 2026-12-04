from app.api.admin import router as admin_router
from app.api.auth import router as auth_router
from app.api.medicines import router as medicines_router
from app.api.prescriptions import router as prescriptions_router
from app.api.savings import router as savings_router

__all__ = ["admin_router", "auth_router", "medicines_router", "prescriptions_router", "savings_router"]
