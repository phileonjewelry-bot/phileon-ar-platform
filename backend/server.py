from fastapi import FastAPI, APIRouter, HTTPException, UploadFile, File, Form, Header
from fastapi.responses import FileResponse
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional, Literal
from datetime import datetime, timezone
import os
import logging
import uuid
import shutil
import mimetypes

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create uploads directory
UPLOADS_DIR = ROOT_DIR / "uploads"
RINGS_DIR = UPLOADS_DIR / "rings"
SESSIONS_DIR = UPLOADS_DIR / "sessions"
RINGS_DIR.mkdir(parents=True, exist_ok=True)
SESSIONS_DIR.mkdir(parents=True, exist_ok=True)

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)


# ============= MODELS =============

class Ring(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    description: str
    base_price: float
    currency: Literal["USD", "CAD"]
    status: Literal["draft", "active", "archived"] = "draft"
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    image_urls: List[str] = Field(default_factory=list)


class RingCreate(BaseModel):
    name: str
    description: str
    base_price: float
    currency: Literal["USD", "CAD"] = "USD"


class RingUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    base_price: Optional[float] = None
    currency: Optional[Literal["USD", "CAD"]] = None
    status: Optional[Literal["draft", "active", "archived"]] = None


class Session(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    ring_id: Optional[str] = None
    screenshot_url: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class QuoteRequest(BaseModel):
    ring_id: str
    session_id: str
    email: str
    notes: Optional[str] = None


class SaveRequest(BaseModel):
    ring_id: str
    session_id: str


class ShareRequest(BaseModel):
    ring_id: str
    session_id: str
    share_method: Literal["email", "link", "social"]


# ============= HELPER FUNCTIONS =============

def get_asset_url(path: str) -> str:
    """Generate asset URL from path"""
    return f"/api/assets/{path}"


async def validate_session(session_id: str) -> bool:
    """Validate that session exists"""
    session = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    return session is not None


# ============= RING ENDPOINTS =============

@api_router.post("/rings", response_model=Ring)
async def create_ring(ring_data: RingCreate):
    """Create a new ring (starts in draft status)"""
    ring_dict = ring_data.model_dump()
    ring = Ring(**ring_dict)
    
    # Convert to dict and serialize datetime
    doc = ring.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    
    await db.rings.insert_one(doc)
    logger.info(f"Created ring: {ring.id}")
    return ring


@api_router.get("/rings", response_model=List[Ring])
async def get_rings(status: Optional[str] = None):
    """Get all rings, optionally filtered by status"""
    query = {}
    if status:
        query["status"] = status
    
    rings = await db.rings.find(query, {"_id": 0}).to_list(1000)
    
    # Convert ISO string timestamps back to datetime
    for ring in rings:
        if isinstance(ring['created_at'], str):
            ring['created_at'] = datetime.fromisoformat(ring['created_at'])
    
    return rings


@api_router.get("/rings/{ring_id}", response_model=Ring)
async def get_ring(ring_id: str):
    """Get a specific ring by ID"""
    ring = await db.rings.find_one({"id": ring_id}, {"_id": 0})
    
    if not ring:
        raise HTTPException(status_code=404, detail="Ring not found")
    
    # Convert ISO string timestamp back to datetime
    if isinstance(ring['created_at'], str):
        ring['created_at'] = datetime.fromisoformat(ring['created_at'])
    
    return ring


@api_router.put("/rings/{ring_id}", response_model=Ring)
async def update_ring(ring_id: str, ring_data: RingUpdate):
    """Update a ring"""
    # Check if ring exists
    existing_ring = await db.rings.find_one({"id": ring_id}, {"_id": 0})
    if not existing_ring:
        raise HTTPException(status_code=404, detail="Ring not found")
    
    # Validate: Cannot publish ring without images
    if ring_data.status == "active":
        current_images = existing_ring.get('image_urls', [])
        if not current_images or len(current_images) == 0:
            raise HTTPException(
                status_code=400,
                detail="Cannot publish ring without images. Please upload at least one image first."
            )
    
    # Only update provided fields
    update_data = {k: v for k, v in ring_data.model_dump().items() if v is not None}
    
    if update_data:
        await db.rings.update_one(
            {"id": ring_id},
            {"$set": update_data}
        )
    
    # Fetch and return updated ring
    updated_ring = await db.rings.find_one({"id": ring_id}, {"_id": 0})
    if isinstance(updated_ring['created_at'], str):
        updated_ring['created_at'] = datetime.fromisoformat(updated_ring['created_at'])
    
    logger.info(f"Updated ring: {ring_id}")
    return updated_ring


@api_router.delete("/rings/{ring_id}")
async def delete_ring(ring_id: str):
    """Delete a ring"""
    result = await db.rings.delete_one({"id": ring_id})
    
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Ring not found")
    
    # Delete associated images
    ring_dir = RINGS_DIR / ring_id
    if ring_dir.exists():
        shutil.rmtree(ring_dir)
    
    logger.info(f"Deleted ring: {ring_id}")
    return {"message": "Ring deleted successfully"}


# ============= IMAGE UPLOAD ENDPOINTS =============

@api_router.post("/rings/{ring_id}/images")
async def upload_ring_images(ring_id: str, files: List[UploadFile] = File(...)):
    """Upload images for a ring"""
    # Check if ring exists
    ring = await db.rings.find_one({"id": ring_id}, {"_id": 0})
    if not ring:
        raise HTTPException(status_code=404, detail="Ring not found")
    
    # Create ring directory
    ring_dir = RINGS_DIR / ring_id
    ring_dir.mkdir(parents=True, exist_ok=True)
    
    uploaded_urls = []
    
    for file in files:
        # Generate unique filename
        file_ext = Path(file.filename).suffix
        file_id = str(uuid.uuid4())
        filename = f"{file_id}{file_ext}"
        file_path = ring_dir / filename
        
        # Save file
        with open(file_path, "wb") as buffer:
            content = await file.read()
            buffer.write(content)
        
        # Generate URL
        asset_path = f"rings/{ring_id}/{filename}"
        asset_url = get_asset_url(asset_path)
        uploaded_urls.append(asset_url)
        
        logger.info(f"Uploaded image for ring {ring_id}: {filename}")
    
    # Update ring with new image URLs
    current_images = ring.get('image_urls', [])
    updated_images = current_images + uploaded_urls
    
    await db.rings.update_one(
        {"id": ring_id},
        {"$set": {"image_urls": updated_images}}
    )
    
    return {
        "message": f"Uploaded {len(files)} image(s)",
        "image_urls": uploaded_urls
    }


@api_router.delete("/rings/{ring_id}/images")
async def delete_ring_image(ring_id: str, image_url: str):
    """Delete a specific image from a ring"""
    ring = await db.rings.find_one({"id": ring_id}, {"_id": 0})
    if not ring:
        raise HTTPException(status_code=404, detail="Ring not found")
    
    current_images = ring.get('image_urls', [])
    if image_url not in current_images:
        raise HTTPException(status_code=404, detail="Image not found")
    
    # Extract filename from URL
    filename = image_url.split('/')[-1]
    file_path = RINGS_DIR / ring_id / filename
    
    # Delete file if it exists
    if file_path.exists():
        file_path.unlink()
    
    # Update ring
    updated_images = [url for url in current_images if url != image_url]
    await db.rings.update_one(
        {"id": ring_id},
        {"$set": {"image_urls": updated_images}}
    )
    
    logger.info(f"Deleted image from ring {ring_id}: {filename}")
    return {"message": "Image deleted successfully"}


# ============= ASSET SERVING =============

@api_router.get("/assets/{path:path}")
async def get_asset(path: str):
    """Serve uploaded assets"""
    file_path = UPLOADS_DIR / path
    
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(status_code=404, detail="Asset not found")
    
    # Get MIME type
    mime_type, _ = mimetypes.guess_type(str(file_path))
    
    return FileResponse(
        path=file_path,
        media_type=mime_type or "application/octet-stream"
    )


# ============= SESSION ENDPOINTS =============

@api_router.post("/sessions", response_model=Session)
async def create_session(
    screenshot: UploadFile = File(...),
    ring_id: Optional[str] = Form(None)
):
    """Create a session with try-on screenshot"""
    # Generate session ID first
    session_id = str(uuid.uuid4())
    
    # Save screenshot
    file_ext = Path(screenshot.filename).suffix or ".jpg"
    filename = f"{session_id}{file_ext}"
    file_path = SESSIONS_DIR / filename
    
    with open(file_path, "wb") as buffer:
        content = await screenshot.read()
        buffer.write(content)
    
    # Generate URL
    asset_path = f"sessions/{filename}"
    screenshot_url = get_asset_url(asset_path)
    
    # Create session object with all required fields
    session = Session(
        id=session_id,
        ring_id=ring_id,
        screenshot_url=screenshot_url
    )
    
    # Save to database
    doc = session.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    await db.sessions.insert_one(doc)
    
    logger.info(f"Created session: {session.id}")
    return session


@api_router.get("/sessions/{session_id}", response_model=Session)
async def get_session(session_id: str):
    """Get a session by ID"""
    session = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    
    if isinstance(session['created_at'], str):
        session['created_at'] = datetime.fromisoformat(session['created_at'])
    
    return session


# ============= GATED ACTIONS =============

@api_router.post("/quotes")
async def request_quote(quote: QuoteRequest):
    """Request a quote (requires valid session)"""
    # Validate session
    if not await validate_session(quote.session_id):
        raise HTTPException(
            status_code=403,
            detail="Valid session required. Please complete try-on first."
        )
    
    # Validate ring exists
    ring = await db.rings.find_one({"id": quote.ring_id}, {"_id": 0})
    if not ring:
        raise HTTPException(status_code=404, detail="Ring not found")
    
    # Store quote request
    quote_doc = quote.model_dump()
    quote_doc['id'] = str(uuid.uuid4())
    quote_doc['created_at'] = datetime.now(timezone.utc).isoformat()
    await db.quotes.insert_one(quote_doc)
    
    logger.info(f"Quote requested for ring {quote.ring_id} by {quote.email}")
    return {"message": "Quote request submitted successfully", "quote_id": quote_doc['id']}


@api_router.post("/save")
async def save_ring(save_data: SaveRequest):
    """Save a ring to favorites (requires valid session)"""
    # Validate session
    if not await validate_session(save_data.session_id):
        raise HTTPException(
            status_code=403,
            detail="Valid session required. Please complete try-on first."
        )
    
    # Validate ring exists
    ring = await db.rings.find_one({"id": save_data.ring_id}, {"_id": 0})
    if not ring:
        raise HTTPException(status_code=404, detail="Ring not found")
    
    # Store saved ring
    save_doc = save_data.model_dump()
    save_doc['id'] = str(uuid.uuid4())
    save_doc['created_at'] = datetime.now(timezone.utc).isoformat()
    await db.saved_rings.insert_one(save_doc)
    
    logger.info(f"Ring {save_data.ring_id} saved")
    return {"message": "Ring saved successfully"}


@api_router.post("/share")
async def share_ring(share_data: ShareRequest):
    """Share a ring (requires valid session)"""
    # Validate session
    if not await validate_session(share_data.session_id):
        raise HTTPException(
            status_code=403,
            detail="Valid session required. Please complete try-on first."
        )
    
    # Validate ring exists
    ring = await db.rings.find_one({"id": share_data.ring_id}, {"_id": 0})
    if not ring:
        raise HTTPException(status_code=404, detail="Ring not found")
    
    # Store share action
    share_doc = share_data.model_dump()
    share_doc['id'] = str(uuid.uuid4())
    share_doc['created_at'] = datetime.now(timezone.utc).isoformat()
    await db.shares.insert_one(share_doc)
    
    logger.info(f"Ring {share_data.ring_id} shared via {share_data.share_method}")
    return {"message": "Ring shared successfully"}


# ============= HEALTH CHECK =============

@api_router.get("/")
async def root():
    return {"message": "Phileon API - Ring Try-On System"}


@api_router.get("/health")
async def health_check():
    return {"status": "healthy"}


# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
