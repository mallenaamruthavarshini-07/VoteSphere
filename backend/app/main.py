import email
import os
import urllib.request
import urllib.error
import smtplib
from email.message import EmailMessage
import secrets
import hashlib
import hmac
import json
from pathlib import Path
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import FastAPI, Depends, HTTPException, Header, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from jose import jwt, JWTError
from pydantic import BaseModel, EmailStr, Field
from pydantic_settings import BaseSettings
from sqlalchemy import (
    create_engine, String, Integer, Boolean, DateTime, ForeignKey, Text, Index
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker, Session


# ---------------------------------------------------------------------------
# SETTINGS
# ---------------------------------------------------------------------------

class Settings(BaseSettings):
    APP_ENV: str = "development"
    DATABASE_URL: str = "sqlite:///./votesphere.db"
    JWT_SECRET: str = "dev-only-change-me"
    PLATFORM_ADMIN_KEY: str = "local-platform-key-change-me"
    ACCESS_TOKEN_MINUTES: int = 14400
    CORS_ORIGINS: str = "http://localhost:5173"
    SMTP_EMAIL: str = ""
    SMTP_APP_PASSWORD: str = ""
    class Config:
        env_file = ".env"


settings = Settings()
database_url = settings.DATABASE_URL
if database_url.startswith("postgres://"):
    database_url = "postgresql+psycopg://" + database_url[len("postgres://"):]
elif database_url.startswith("postgresql://"):
    database_url = "postgresql+psycopg://" + database_url[len("postgresql://"):]

if settings.APP_ENV.lower() == "production":
    if database_url.startswith("sqlite"):
        raise RuntimeError("Production requires a managed PostgreSQL DATABASE_URL.")
    if settings.JWT_SECRET == "dev-only-change-me" or len(settings.JWT_SECRET) < 32:
        raise RuntimeError("Set JWT_SECRET to a random value of at least 32 characters.")
    if settings.PLATFORM_ADMIN_KEY == "local-platform-key-change-me" or len(settings.PLATFORM_ADMIN_KEY) < 32:
        raise RuntimeError("Set PLATFORM_ADMIN_KEY to a random value of at least 32 characters.")
    if not settings.SMTP_EMAIL or not settings.SMTP_APP_PASSWORD:
        raise RuntimeError("Set SMTP_EMAIL and SMTP_APP_PASSWORD for production OTP delivery.")

connect_args = {"check_same_thread": False} if database_url.startswith("sqlite") else {}
engine = create_engine(database_url, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
def send_otp_email(to_email: str, code: str):
    api_key = os.getenv("RESEND_API_KEY")

    if not api_key:
        raise Exception("RESEND_API_KEY is missing")

    payload = {
        "from": "VOTESPHERE <onboarding@resend.dev>",
        "to": [to_email],
        "subject": "VOTESPHERE Login OTP",
        "text": f"""
Hello,

Your VOTESPHERE login OTP is: {code}

This OTP expires in 10 minutes.
Please do not share it with anyone.

If you did not request this OTP, ignore this email.

Regards,
VOTESPHERE Team
"""
    }

    request = urllib.request.Request(
        "https://api.resend.com/emails",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json"
        },
        method="POST"
    )

    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            result = response.read().decode("utf-8")
            print("Resend email response:", result)

    except urllib.error.HTTPError as error:
        details = error.read().decode("utf-8")
        print("Resend API error:", details)
        raise Exception(f"OTP email failed: {details}")

    except urllib.error.URLError as error:
        raise Exception(f"Email connection failed: {error.reason}")

# ---------------------------------------------------------------------------
# DATABASE MODELS
# ---------------------------------------------------------------------------

class Base(DeclarativeBase):
    pass


class Organization(Base):
    __tablename__ = "organizations"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(180))
    slug: Mapped[str] = mapped_column(String(100), unique=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    status: Mapped[str] = mapped_column(String(30), default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[Optional[int]] = mapped_column(ForeignKey("organizations.id"), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(160))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    role: Mapped[str] = mapped_column(String(30))
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class RegistrationProfile(Base):
    __tablename__ = "registration_profiles"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), unique=True, index=True)
    phone: Mapped[str] = mapped_column(String(20))
    id_last4: Mapped[Optional[str]] = mapped_column(String(4), nullable=True)
    party_name: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    duty_id_last4: Mapped[Optional[str]] = mapped_column(String(4), nullable=True)
    duty_card_filename: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)


class Election(Base):
    __tablename__ = "elections"
    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), index=True)
    title: Mapped[str] = mapped_column(String(180))
    description: Mapped[str] = mapped_column(Text, default="")
    starts_at: Mapped[datetime] = mapped_column(DateTime)
    ends_at: Mapped[datetime] = mapped_column(DateTime)
    status: Mapped[str] = mapped_column(String(30), default="draft")
    finalized: Mapped[bool] = mapped_column(Boolean, default=False)


class Position(Base):
    __tablename__ = "positions"
    id: Mapped[int] = mapped_column(primary_key=True)
    election_id: Mapped[int] = mapped_column(ForeignKey("elections.id"), index=True)
    title: Mapped[str] = mapped_column(String(160))
    seats: Mapped[int] = mapped_column(Integer, default=1)


class Voter(Base):
    __tablename__ = "voters"
    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), index=True)
    election_id: Mapped[int] = mapped_column(ForeignKey("elections.id"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    email: Mapped[str] = mapped_column(String(255), index=True)
    eligible: Mapped[bool] = mapped_column(Boolean, default=True)


class Candidate(Base):
    __tablename__ = "candidates"
    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), index=True)
    election_id: Mapped[int] = mapped_column(ForeignKey("elections.id"), index=True)
    position_id: Mapped[int] = mapped_column(ForeignKey("positions.id"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    statement: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(30), default="approved")


class Nomination(Base):
    __tablename__ = "nominations"
    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), index=True)
    election_id: Mapped[int] = mapped_column(ForeignKey("elections.id"), index=True)
    position_id: Mapped[int] = mapped_column(ForeignKey("positions.id"), index=True)
    nominator_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    candidate_name: Mapped[str] = mapped_column(String(160))
    statement: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(30), default="pending")


class Participation(Base):
    __tablename__ = "participation"
    id: Mapped[int] = mapped_column(primary_key=True)
    election_id: Mapped[int] = mapped_column(ForeignKey("elections.id"), index=True)
    voter_id: Mapped[int] = mapped_column(ForeignKey("voters.id"), index=True)
    submitted_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


participation_vote_index = Index(
    "uq_participation_election_voter",
    Participation.election_id,
    Participation.voter_id,
    unique=True
)


class AnonymousBallot(Base):
    __tablename__ = "anonymous_ballots"
    id: Mapped[int] = mapped_column(primary_key=True)
    election_id: Mapped[int] = mapped_column(ForeignKey("elections.id"), index=True)
    choices_json: Mapped[str] = mapped_column(Text)
    submitted_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class OTP(Base):
    __tablename__ = "otp_challenges"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), index=True)
    code_hash: Mapped[str] = mapped_column(String(128))
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    attempts: Mapped[int] = mapped_column(Integer, default=0)


class LoginRecord(Base):
    __tablename__ = "login_records"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    logged_in_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, index=True)


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    actor_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    action: Mapped[str] = mapped_column(String(180))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


Base.metadata.create_all(bind=engine)
participation_vote_index.create(bind=engine, checkfirst=True)


# ---------------------------------------------------------------------------
# APP + HELPERS
# ---------------------------------------------------------------------------

app = FastAPI(
    title="VOTESPHERE API",
    version="1.1.0",
    description="College demonstration API. Not certified for real elections."
)

origins = [x.strip() for x in settings.CORS_ORIGINS.split(",") if x.strip()]
local_origins = [
    f"http://{host}:{port}"
    for host in ("localhost", "127.0.0.1")
    for port in (5173, 5174, 5175, 5177)
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(dict.fromkeys(origins + local_origins)),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
bearer = HTTPBearer(auto_error=False)


def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


def pw_hash(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 240000).hex()
    return f"{salt}${digest}"


def pw_ok(password: str, stored: str) -> bool:
    try:
        salt, digest = stored.split("$", 1)
        check = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 240000).hex()
        return hmac.compare_digest(check, digest)
    except Exception:
        return False


def token_for(user: User):
    payload = {
        "sub": str(user.id),
        "role": user.role,
        "org": user.organization_id,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_MINUTES)
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm="HS256")


def current_user(
    creds: HTTPAuthorizationCredentials = Depends(bearer),
    s: Session = Depends(db)
):
    if not creds:
        raise HTTPException(401, "Login required")
    try:
        data = jwt.decode(creds.credentials, settings.JWT_SECRET, algorithms=["HS256"])
        user = s.get(User, int(data["sub"]))
        if not user or not user.active:
            raise ValueError()
        return user
    except (JWTError, ValueError, KeyError):
        raise HTTPException(401, "Invalid or expired session")


def require_admin(user: User = Depends(current_user)):
    if user.role != "admin":
        raise HTTPException(403, "Admin access required")
    return user


def tenant_admin(user: User, org_id: int):
    if user.role != "admin" or user.organization_id != org_id:
        raise HTTPException(403, "Organization access denied")


def log(s: Session, org, actor, action):
    s.add(AuditLog(organization_id=org, actor_id=actor, action=action))
    s.commit()


def last_four(value: Optional[str]) -> Optional[str]:
    digits = "".join(ch for ch in (value or "") if ch.isdigit())
    if len(digits) < 4:
        raise HTTPException(400, "Enter at least 4 digits for the ID field")
    return digits[-4:]
def get_or_create_election_voter(s, election, user):
    if user.role != "voter" or not user.active:
        raise HTTPException(403, "Voter access required")

    if user.organization_id != election.organization_id:
        raise HTTPException(403, "Organization access denied")

    voter = s.query(Voter).filter_by(
        election_id=election.id,
        email=user.email
    ).first()

    if not voter:
        voter = Voter(
            organization_id=election.organization_id,
            election_id=election.id,
            name=user.name,
            email=user.email,
            eligible=True
        )
        s.add(voter)
        s.flush()

    return voter


# ---------------------------------------------------------------------------
# REQUEST SCHEMAS
# ---------------------------------------------------------------------------

class OrgIn(BaseModel):
    name: str = Field(min_length=2, max_length=180)
    slug: str = Field(min_length=3, max_length=100, pattern=r"^[a-z0-9-]+$")
    email: EmailStr
    admin_name: str = Field(min_length=2)
    password: str = Field(min_length=10)


class RoleRegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    email: EmailStr
    password: str = Field(min_length=10)
    role: str
    organization_code: str = Field(min_length=3, max_length=100)
    phone: str = Field(min_length=10, max_length=20)
    voter_id_number: Optional[str] = None
    aadhaar_number: Optional[str] = None
    party_name: Optional[str] = None


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class OTPIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6)


class ElectionIn(BaseModel):
    title: str
    description: str = ""
    starts_at: datetime
    ends_at: datetime


class PositionIn(BaseModel):
    title: str
    seats: int = Field(default=1, ge=1, le=20)


class VoterIn(BaseModel):
    name: str
    email: EmailStr


class CandidateIn(BaseModel):
    position_id: int
    name: str
    statement: str = ""


class NominationIn(BaseModel):
    election_id: int
    position_id: int
    candidate_name: str
    statement: str = ""


class ReviewIn(BaseModel):
    decision: str


class BallotIn(BaseModel):
    election_id: int
    choices: dict[str, list[int]]


# ---------------------------------------------------------------------------
# HEALTH + REGISTRATION
# ---------------------------------------------------------------------------

@app.get("/")
def home():
    return {
        "message": "Welcome to VOTESPHERE API",
        "status": "running",
        "docs": "/docs",
        "mode": "DEMO ONLY"
    }


@app.get("/api/health")
def health():
    return {"status": "healthy", "database": "connected", "environment": settings.APP_ENV}


@app.post("/api/organizations/register")
def register_org(data: OrgIn, s: Session = Depends(db)):
    if s.query(Organization).filter(
        (Organization.email == str(data.email)) | (Organization.slug == data.slug)
    ).first():
        raise HTTPException(409, "Organization email or URL slug already exists")

    if s.query(User).filter(User.email == str(data.email)).first():
        raise HTTPException(409, "Admin email is already registered")

    org = Organization(name=data.name, slug=data.slug, email=str(data.email))
    s.add(org)
    s.flush()

    admin = User(
        organization_id=org.id,
        name=data.admin_name,
        email=str(data.email),
        password_hash=pw_hash(data.password),
        role="admin"
    )
    s.add(admin)
    s.commit()
    return {
        "message": "Organization submitted for verification",
        "organization_id": org.id,
        "status": "pending",
        "admin_email": admin.email
    }


@app.post("/api/organizations/{org_id}/admin-profile")
async def save_admin_profile(
    org_id: int,
    phone: str = Form(...),
    duty_id_number: str = Form(...),
    admin_email: EmailStr = Form(...),
    admin_password: str = Form(...),
    duty_card: UploadFile = File(...),
    s: Session = Depends(db)
):
    org = s.get(Organization, org_id)
    if not org:
        raise HTTPException(404, "Organization not found")

    admin = s.query(User).filter(
        User.organization_id == org_id,
        User.email == str(admin_email),
        User.role == "admin"
    ).first()

    if not admin or not admin.password_hash or not pw_ok(admin_password, admin.password_hash):
        raise HTTPException(401, "Admin email or password does not match")

    if len(phone.strip()) < 10:
        raise HTTPException(400, "Enter a valid phone number")

    extension = Path(duty_card.filename or "").suffix.lower()
    if extension not in {".jpg", ".jpeg", ".png", ".pdf"}:
        raise HTTPException(400, "Duty ID card must be JPG, JPEG, PNG or PDF")

    content = await duty_card.read()
    if not content:
        raise HTTPException(400, "Uploaded duty card is empty")
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(413, "Duty ID card must be 5 MB or smaller")

    upload_dir = Path(__file__).resolve().parent.parent / "uploads" / "duty_cards"
    upload_dir.mkdir(parents=True, exist_ok=True)
    safe_name = f"{secrets.token_hex(16)}{extension}"
    destination = upload_dir / safe_name
    destination.write_bytes(content)

    profile = s.query(RegistrationProfile).filter_by(user_id=admin.id).first()
    if not profile:
        profile = RegistrationProfile(user_id=admin.id, phone=phone.strip())
        s.add(profile)

    profile.phone = phone.strip()
    profile.duty_id_last4 = last_four(duty_id_number)
    profile.duty_card_filename = safe_name
    s.commit()

    return {"message": "Admin profile saved", "organization_id": org_id}


@app.post("/api/auth/register")
def register_role(data: RoleRegisterIn, s: Session = Depends(db)):
    role = data.role.strip().lower()
    if role not in {"voter", "nominator"}:
        raise HTTPException(400, "Role must be voter or nominator")

    org = s.query(Organization).filter(
        Organization.slug == data.organization_code.strip().lower()
    ).first()
    if not org:
        raise HTTPException(404, "Organization code not found")
    if org.status != "approved":
        raise HTTPException(403, "Organization is not approved yet")

    if s.query(User).filter(User.email == str(data.email)).first():
        raise HTTPException(409, "This email is already registered")

    if len(data.phone.strip()) < 10:
        raise HTTPException(400, "Enter a valid phone number")

    id_value = data.voter_id_number if role == "voter" else data.aadhaar_number
    id_last4 = last_four(id_value)

    party_name = None
    if role == "nominator":
        if not data.party_name or len(data.party_name.strip()) < 2:
            raise HTTPException(400, "Party name is required for Nominator registration")
        party_name = data.party_name.strip()

    user = User(
        organization_id=org.id,
        name=data.name.strip(),
        email=str(data.email),
        password_hash=pw_hash(data.password),
        role=role
    )
    s.add(user)
    s.flush()

    profile = RegistrationProfile(
        user_id=user.id,
        phone=data.phone.strip(),
        id_last4=id_last4,
        party_name=party_name
    )
    s.add(profile)
    s.commit()

    return {
        "message": f"{role.title()} registration successful",
        "user_id": user.id,
        "organization": org.name,
        "role": role
    }


# ---------------------------------------------------------------------------
# PLATFORM ORGANIZATION APPROVAL
# ---------------------------------------------------------------------------

@app.get("/api/platform/organizations")
def platform_orgs(x_platform_key: str = Header(default=""), s: Session = Depends(db)):
    if not hmac.compare_digest(x_platform_key, settings.PLATFORM_ADMIN_KEY):
        raise HTTPException(403, "Platform key required")
    return [
        {"id": o.id, "name": o.name, "email": o.email, "status": o.status}
        for o in s.query(Organization).order_by(Organization.id.desc()).all()
    ]

class OrganizationReviewIn(BaseModel):
    decision: str


@app.post("/api/platform/organizations/{org_id}/review")
def review_organization(
    org_id: int,
    data: OrganizationReviewIn,
    x_platform_key: str = Header(default=""),
    s: Session = Depends(db)
):
    if not hmac.compare_digest(
        x_platform_key,
        settings.PLATFORM_ADMIN_KEY
    ):
        raise HTTPException(403, "Platform key required")

    org = s.get(Organization, org_id)

    if not org:
        raise HTTPException(404, "Organization not found")

    if data.decision not in ("approve", "reject", "suspend"):
        raise HTTPException(
            400,
            "Decision must be approve, reject, or suspend"
        )

    status_map = {
        "approve": "approved",
        "reject": "rejected",
        "suspend": "suspended"
    }

    org.status = status_map[data.decision]
    s.commit()

    return {
        "message": "Organization review completed",
        "organization_id": org.id,
        "status": org.status
    }


@app.post("/api/organizations/register")
def register_org(data: OrgIn, s: Session = Depends(db)):

    # Fixed demo admin credentials
    ADMIN_NAME = "Mallena Harsha Vardhan"
    ADMIN_EMAIL = "mhvardhan26@gmail.com"
    ADMIN_PASSWORD = "harsha@26"
    ORG_NAME = "AP Model School Jr College Sompeta"
    ORG_SLUG = "ap-model-school-jr-college-sompeta"

    # Validate exact admin and organization details
    if (
        data.admin_name.strip() != ADMIN_NAME
        or str(data.email).strip().lower() != ADMIN_EMAIL
        or data.password != ADMIN_PASSWORD
        or data.name.strip() != ORG_NAME
        or data.slug.strip().lower() != ORG_SLUG
    ):
        raise HTTPException(
            status_code=403,
            detail="Invalid admin registration details"
        )

    if s.query(Organization).filter(
        (Organization.email == str(data.email)) |
        (Organization.slug == data.slug)
    ).first():
        raise HTTPException(
            409,
            "Organization email or URL slug already exists"
        )

    email = str(data.email).strip().lower()

    if s.query(User).filter(User.email == email).first():
        raise HTTPException(409, "This email is already registered")

    org = Organization(
        name=data.name,
        slug=data.slug,
        email=email,
    )

    s.add(org)
    s.flush()

    admin = User(
        organization_id=org.id,
        name=data.admin_name,
        email=str(data.email),
        password_hash=pw_hash(data.password),
        role="admin"
    )

    s.add(admin)
    s.commit()

    return {
        "message": "Organization submitted for verification",
        "organization_id": org.id,
        "status": "pending",
        "admin_email": admin.email,
        "organization_code": org.slug
    }



# ---------------------------------------------------------------------------
# LOGIN + OTP: ADMIN UNLIMITED, VOTER/NOMINATOR 3 SUCCESSFUL LOGINS PER UTC DAY
# ---------------------------------------------------------------------------

def daily_login_window():
    now = datetime.utcnow()
    start = datetime(now.year, now.month, now.day)
    return start, start + timedelta(days=1)


def successful_logins_today(s: Session, user_id: int) -> int:
    start, end = daily_login_window()
    return s.query(LoginRecord).filter(
        LoginRecord.user_id == user_id,
        LoginRecord.logged_in_at >= start,
        LoginRecord.logged_in_at < end
    ).count()


def daily_limit_message(role: str) -> str:
    if role == "voter":
        return "Your vote is restricted. Daily login limit reached."
    return "Your nomination is restricted. Daily login limit reached."



@app.post("/api/auth/login")
def login(data: LoginIn, s: Session = Depends(db)):
    user = s.query(User).filter(
        User.email == str(data.email).strip().lower()
    ).first()

    if not user or not user.password_hash or not pw_ok(data.password, user.password_hash):
        raise HTTPException(401, "Invalid email or password")

    if user.role == "admin":
        org = s.get(Organization, user.organization_id)
        if (
            not org
            or org.status != "approved"
        ):
            raise HTTPException(403, "Organization must be approved before Admin login")

    elif user.role in ("voter", "nominator"):
        if (
            settings.APP_ENV.lower() != "production"
            and successful_logins_today(s, user.id) >= 3
        ):
            raise HTTPException(429, daily_limit_message(user.role))

    else:
        raise HTTPException(403, "Invalid user role")

    # Generate a new OTP for every login request
    code = f"{secrets.randbelow(1000000):06d}"

    otp = OTP(
        email=user.email,
        code_hash=hashlib.sha256(code.encode()).hexdigest(),
        expires_at=datetime.utcnow() + timedelta(minutes=10)
    )

    s.add(otp)

    # Public demo mode: return a short-lived OTP for testing only.
    # Production must use the configured email delivery provider.
    if settings.APP_ENV.lower() == "development":
        s.commit()
        return {
            "message": "Development demo OTP generated. Do not use real accounts.",
            "dev_otp": code,
            "otp_expires_in_minutes": 10
        }

    try:
        s.flush()
        send_otp_email(user.email, code)
        s.commit()
    except Exception as exc:
        s.rollback()

        print(f"OTP EMAIL ERROR: {exc!r}")

        raise HTTPException(
            status_code=502,
            detail="OTP email could not be sent. Check Render logs."
        ) from exc

    return {
        "message": "OTP sent to your registered email.",
        "otp_expires_in_minutes": 10
    }



@app.post("/api/auth/verify-otp")
def verify_otp(data: OTPIn, s: Session = Depends(db)):
    email = str(data.email).strip().lower()

    otp = s.query(OTP).filter(
        OTP.email == email
    ).order_by(OTP.id.desc()).first()

    if not otp or otp.expires_at < datetime.utcnow() or otp.attempts >= 5:
        raise HTTPException(400, "OTP expired or attempts exceeded")

    otp.attempts += 1

    if not hmac.compare_digest(
        otp.code_hash,
        hashlib.sha256(data.code.encode()).hexdigest()
    ):
        s.commit()
        raise HTTPException(400, "Incorrect OTP")

    user = s.query(User).filter(
        User.email == email
    ).first()

    if not user or not user.active:
        s.commit()
        raise HTTPException(401, "Account is inactive")

    if user.role == "admin":
        org = s.get(Organization, user.organization_id)

        if not org or org.status != "approved":
            s.commit()
            raise HTTPException(403, "Admin organization is not approved")

    elif user.role in ("voter", "nominator"):
        if (
            settings.APP_ENV.lower() != "production"
            and successful_logins_today(s, user.id) >= 3
        ):
            s.commit()
            raise HTTPException(429, daily_limit_message(user.role))
    else:
        s.commit()
        raise HTTPException(403, "Invalid user role")

    s.add(LoginRecord(
        user_id=user.id,
        logged_in_at=datetime.utcnow()
    ))
    s.commit()

    count = None if user.role == "admin" else successful_logins_today(s, user.id)

    return {
        "access_token": token_for(user),
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
            "organization_id": user.organization_id
        },
        "daily_successful_logins": count,
        "daily_login_limit": (
            None
            if user.role == "admin" or settings.APP_ENV.lower() == "production"
            else 3
        )
    }





@app.get("/api/me")
def me(user: User = Depends(current_user)):
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "role": user.role,
        "organization_id": user.organization_id
    }


# ---------------------------------------------------------------------------
# ELECTION MANAGEMENT
# ---------------------------------------------------------------------------

@app.post("/api/elections")
def create_election(
    data: ElectionIn,
    user: User = Depends(require_admin),
    s: Session = Depends(db)
):
    org = s.get(Organization, user.organization_id)
    if not org or org.status != "approved":
        raise HTTPException(403, "Organization not approved")
    if data.ends_at <= data.starts_at:
        raise HTTPException(400, "End time must be after start time")

    election = Election(
        organization_id=org.id,
        title=data.title,
        description=data.description,
        starts_at=data.starts_at.replace(tzinfo=None),
        ends_at=data.ends_at.replace(tzinfo=None)
    )
    s.add(election)
    s.commit()
    log(s, org.id, user.id, "Created election")
    return {"id": election.id, "title": election.title, "status": election.status}


@app.get("/api/elections")
def list_elections(user: User = Depends(current_user), s: Session = Depends(db)):
    return [
        {
            "id": e.id,
            "title": e.title,
            "description": e.description,
            "starts_at": e.starts_at.isoformat(),
            "ends_at": e.ends_at.isoformat(),
            "status": e.status,
            "finalized": e.finalized
        }
        for e in s.query(Election).filter(
            Election.organization_id == user.organization_id
        ).order_by(Election.id.desc()).all()
    ]


@app.post("/api/elections/{election_id}/positions")
def add_position(
    election_id: int,
    data: PositionIn,
    user: User = Depends(require_admin),
    s: Session = Depends(db)
):
    election = s.get(Election, election_id)
    if not election:
        raise HTTPException(404, "Election not found")
    tenant_admin(user, election.organization_id)
    position = Position(election_id=election.id, title=data.title, seats=data.seats)
    s.add(position)
    s.commit()
    return {"id": position.id, "title": position.title, "seats": position.seats}


@app.get("/api/elections/{election_id}/positions")
def positions(
    election_id: int,
    user: User = Depends(current_user),
    s: Session = Depends(db)
):
    election = s.get(Election, election_id)
    if not election or election.organization_id != user.organization_id:
        raise HTTPException(404, "Election not found")
    return [
        {"id": p.id, "title": p.title, "seats": p.seats}
        for p in s.query(Position).filter_by(election_id=election_id).all()
    ]


@app.post("/api/elections/{election_id}/voters")
def add_voter(
    election_id: int,
    data: VoterIn,
    user: User = Depends(require_admin),
    s: Session = Depends(db)
):
    election = s.get(Election, election_id)
    if not election:
        raise HTTPException(404, "Election not found")
    tenant_admin(user, election.organization_id)
    if s.query(Voter).filter_by(election_id=election_id, email=str(data.email)).first():
        raise HTTPException(409, "Voter already added")
    voter = Voter(
        organization_id=election.organization_id,
        election_id=election_id,
        name=data.name,
        email=str(data.email)
    )
    s.add(voter)
    s.commit()
    log(s, election.organization_id, user.id, "Added eligible voter")
    return {"id": voter.id, "name": voter.name, "email": voter.email, "eligible": voter.eligible}


@app.post("/api/elections/{election_id}/candidates")
def add_candidate(
    election_id: int,
    data: CandidateIn,
    user: User = Depends(require_admin),
    s: Session = Depends(db)
):
    election = s.get(Election, election_id)
    if not election:
        raise HTTPException(404, "Election not found")
    tenant_admin(user, election.organization_id)
    position = s.get(Position, data.position_id)
    if not position or position.election_id != election.id:
        raise HTTPException(400, "Position does not belong to this election")
    candidate = Candidate(
        organization_id=election.organization_id,
        election_id=election.id,
        position_id=position.id,
        name=data.name,
        statement=data.statement
    )
    s.add(candidate)
    s.commit()
    return {"id": candidate.id, "name": candidate.name, "status": candidate.status}


@app.get("/api/elections/{election_id}/candidates")
def candidates(
    election_id: int,
    user: User = Depends(current_user),
    s: Session = Depends(db)
):
    election = s.get(Election, election_id)
    if not election or election.organization_id != user.organization_id:
        raise HTTPException(404, "Election not found")
    return [
        {
            "id": c.id,
            "position_id": c.position_id,
            "name": c.name,
            "statement": c.statement
        }
        for c in s.query(Candidate).filter_by(
            election_id=election_id, status="approved"
        ).all()
    ]


# ---------------------------------------------------------------------------
# NOMINATIONS
# ---------------------------------------------------------------------------

@app.post("/api/nominations")
def nominate(
    data: NominationIn,
    user: User = Depends(current_user),
    s: Session = Depends(db)
):
    if user.role not in ["nominator", "admin"]:
        raise HTTPException(403, "Nominator access required")
    election = s.get(Election, data.election_id)
    position = s.get(Position, data.position_id)
    if (
        not election
        or election.organization_id != user.organization_id
        or not position
        or position.election_id != election.id
    ):
        raise HTTPException(404, "Election or position not found")

    nomination = Nomination(
        organization_id=election.organization_id,
        election_id=election.id,
        position_id=position.id,
        nominator_id=user.id,
        candidate_name=data.candidate_name,
        statement=data.statement
    )
    s.add(nomination)
    s.commit()
    return {"id": nomination.id, "status": nomination.status}

@app.get("/api/my-nominations")
def my_nominations(
    user: User = Depends(current_user),
    s: Session = Depends(db)
):
    if user.role != "nominator":
        raise HTTPException(403, "Nominator access required")

    items = s.query(Nomination).filter(
        Nomination.nominator_id == user.id,
        Nomination.organization_id == user.organization_id
    ).order_by(Nomination.id.desc()).all()

    return [
        {
            "id": item.id,
            "candidate_name": item.candidate_name,
            "statement": item.statement,
            "status": item.status,
            "election_id": item.election_id,
            "position_id": item.position_id
        }
        for item in items
    ]


@app.get("/api/admin/nominations")
def list_nominations(user: User = Depends(require_admin), s: Session = Depends(db)):
    items = s.query(
        Nomination,
        User.name,
        User.email,
        Election.title,
        Position.title
    ).join(
        User, Nomination.nominator_id == User.id
    ).join(
        Election, Nomination.election_id == Election.id
    ).join(
        Position, Nomination.position_id == Position.id
    ).filter(
        Nomination.organization_id == user.organization_id
    ).order_by(Nomination.id.desc()).all()

    return [
        {
            "id": nomination.id,
            "election_id": nomination.election_id,
            "election_title": election_title,
            "position_id": nomination.position_id,
            "position_title": position_title,
            "nominator_name": nominator_name,
            "nominator_email": nominator_email,
            "candidate_name": nomination.candidate_name,
            "statement": nomination.statement,
            "status": nomination.status
        }
        for nomination, nominator_name, nominator_email, election_title, position_title in items
    ]


@app.patch("/api/admin/nominations/{nomination_id}")
def review_nomination(
    nomination_id: int,
    data: ReviewIn,
    user: User = Depends(require_admin),
    s: Session = Depends(db)
):
    nomination = s.get(Nomination, nomination_id)
    if not nomination:
        raise HTTPException(404, "Nomination not found")
    tenant_admin(user, nomination.organization_id)
    if data.decision not in ["approve", "reject", "correction"]:
        raise HTTPException(400, "Use approve, reject or correction")

    nomination.status = {
        "approve": "approved",
        "reject": "rejected",
        "correction": "correction_required"
    }[data.decision]

    if data.decision == "approve":
        already_created = s.query(Candidate).filter_by(
            election_id=nomination.election_id,
            position_id=nomination.position_id,
            name=nomination.candidate_name
        ).first()
        if not already_created:
            s.add(Candidate(
                organization_id=nomination.organization_id,
                election_id=nomination.election_id,
                position_id=nomination.position_id,
                name=nomination.candidate_name,
                statement=nomination.statement
            ))
    s.commit()
    return {"id": nomination.id, "status": nomination.status}


# ---------------------------------------------------------------------------
# VOTING + PRIVATE RESULTS
# ---------------------------------------------------------------------------

@app.post("/api/voting/submit")

def submit_ballot(
    data: BallotIn,
    user: User = Depends(current_user),
    s: Session = Depends(db)
):
    if user.role != "voter":
        raise HTTPException(403, "Voter access required")

    election = s.get(Election, data.election_id)

    if not election or election.organization_id != user.organization_id:
        raise HTTPException(404, "Election not found")

    voter = get_or_create_election_voter(s, election, user)

    if not voter.eligible:
        raise HTTPException(403, "You are not eligible for this election")

    already_voted = s.query(Participation).filter_by(
        election_id=election.id,
        voter_id=voter.id
    ).first()

    if already_voted:
        raise HTTPException(409, "You have already voted. Another submission is restricted.")

    now = datetime.utcnow()

    if now < election.starts_at or now > election.ends_at or election.finalized:
        raise HTTPException(400, "Voting is not currently open")

    valid_positions = {
        p.id: p for p in s.query(Position).filter_by(
            election_id=election.id
        ).all()
    }

    if not valid_positions:
        raise HTTPException(400, "No positions available")

    normalized = {}

    for position_id, candidate_ids in data.choices.items():
        try:
            pid = int(position_id)
        except (ValueError, TypeError):
            raise HTTPException(400, "Invalid position ID")

        if pid not in valid_positions:
            raise HTTPException(400, "Invalid position")

        if len(candidate_ids) > valid_positions[pid].seats:
            raise HTTPException(400, "Invalid number of selections")

        if len(candidate_ids) != len(set(candidate_ids)):
            raise HTTPException(400, "Duplicate candidate selection")

        for candidate_id in candidate_ids:
            candidate = s.get(Candidate, candidate_id)

            if (
                not candidate
                or candidate.election_id != election.id
                or candidate.position_id != pid
                or candidate.status != "approved"
            ):
                raise HTTPException(400, "Invalid candidate selection")

        if candidate_ids:
            normalized[str(pid)] = candidate_ids

    if not normalized:
        raise HTTPException(400, "Please select at least one candidate")

    s.add(AnonymousBallot(
        election_id=election.id,
        choices_json=json.dumps(normalized, separators=(",", ":"))
    ))

    s.add(Participation(
        election_id=election.id,
        voter_id=voter.id
    ))

    try:
        s.commit()
    except IntegrityError:
        s.rollback()
        if s.query(Participation).filter_by(
            election_id=election.id,
            voter_id=voter.id
        ).first():
            raise HTTPException(
                409,
                "You have already voted. Another submission is restricted."
            )
        raise

    return {
        "message": "Your vote has been submitted successfully.",
        "already_voted": True
    }

@app.get("/api/voting/eligibility/{election_id}")
def eligibility(
    election_id: int,
    user: User = Depends(current_user),
    s: Session = Depends(db)
):
    if user.role != "voter":
        raise HTTPException(403, "Voter access required")
    voter = s.query(Voter).filter_by(
        election_id=election_id, email=user.email, eligible=True
    ).first()
    if not voter:
        return {"eligible": False, "already_voted": False}
    voted = bool(s.query(Participation).filter_by(
        election_id=election_id, voter_id=voter.id
    ).first())
    return {"eligible": True, "already_voted": voted}


@app.get("/api/admin/elections/{election_id}/results")
def results(
    election_id: int,
    user: User = Depends(require_admin),
    s: Session = Depends(db)
):
    election = s.get(Election, election_id)
    if not election:
        raise HTTPException(404, "Election not found")
    tenant_admin(user, election.organization_id)

    ballots = s.query(AnonymousBallot).filter_by(election_id=election.id).all()
    counts = {}
    for ballot in ballots:
        for position_id, candidate_ids in json.loads(ballot.choices_json).items():
            for candidate_id in candidate_ids:
                key = str(candidate_id)
                counts[key] = counts.get(key, 0) + 1

    all_candidates = s.query(Candidate).filter_by(election_id=election.id).all()
    return {
        "election_id": election.id,
        "title": election.title,
        "ballots_counted": len(ballots),
        "results": [
            {
                "candidate_id": c.id,
                "candidate": c.name,
                "position_id": c.position_id,
                "votes": counts.get(str(c.id), 0)
            }
            for c in all_candidates
        ]
    }
@app.get("/api/elections")
def list_elections(
    user: User = Depends(current_user),
    s: Session = Depends(db)
):
    elections = s.query(Election).filter(
        Election.organization_id == user.organization_id
    ).order_by(Election.id.desc()).all()

    if user.role == "voter":
        for election in elections:
            get_or_create_election_voter(s, election, user)
        s.commit()

    return [
        {
            "id": e.id,
            "title": e.title,
            "description": e.description,
            "starts_at": e.starts_at.isoformat(),
            "ends_at": e.ends_at.isoformat(),
            "status": e.status,
            "finalized": e.finalized
        }
        for e in elections
    ]




@app.get("/api/admin/audit-logs")
def audit_logs(user: User = Depends(require_admin), s: Session = Depends(db)):
    return [
        {"action": a.action, "created_at": a.created_at.isoformat()}
        for a in s.query(AuditLog).filter_by(
            organization_id=user.organization_id
        ).order_by(AuditLog.id.desc()).limit(200).all()
    ]
