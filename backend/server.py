from fastapi import FastAPI, APIRouter, HTTPException, UploadFile, File, Form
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
from PIL import Image
import io
import requests
from rembg import remove

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create uploads directory structure
UPLOADS_DIR = ROOT_DIR / "uploads"
RINGS_DIR = UPLOADS_DIR / "rings"
SESSIONS_DIR = UPLOADS_DIR / "sessions"
TRYON_DIR = UPLOADS_DIR / "tryon"
RINGS_DIR.mkdir(parents=True, exist_ok=True)
SESSIONS_DIR.mkdir(parents=True, exist_ok=True)
TRYON_DIR.mkdir(parents=True, exist_ok=True)

# Remove.bg API key (optional, will fallback to rembg)
REMOVE_BG_API_KEY = os.environ.get('REMOVE_BG_API_KEY')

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

class RingImage(BaseModel):
    original_url: str
    ar_png_url: str
    order: int
    is_primary: bool = False


class Ring(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    description: str
    base_price: float
    currency: Literal["USD", "CAD"]
    status: Literal["draft", "active", "archived"] = "draft"
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    images: List[RingImage] = Field(default_factory=list)
    
    # AR Try-On Defaults
    default_hand: Optional[str] = "right"
    default_finger: Optional[str] = "ring"
    default_ring_size_us: Optional[float] = 10.0
    default_finetune_pct: Optional[float] = 0.0


class RingCreate(BaseModel):
    name: str
    description: str
    base_price: float
    currency: Literal["USD", "CAD"] = "USD"
    
    # AR Try-On Defaults
    default_hand: Optional[str] = "right"
    default_finger: Optional[str] = "ring"
    default_ring_size_us: Optional[float] = 10.0
    default_finetune_pct: Optional[float] = 0.0


class RingUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    base_price: Optional[float] = None
    currency: Optional[Literal["USD", "CAD"]] = None
    status: Optional[Literal["draft", "active", "archived"]] = None
    
    # AR Try-On Defaults
    default_hand: Optional[str] = None
    default_finger: Optional[str] = None
    default_ring_size_us: Optional[float] = None
    default_finetune_pct: Optional[float] = None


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


def remove_background_removebg(input_bytes: bytes) -> Optional[bytes]:
    """Remove background using remove.bg API (if API key available)"""
    if not REMOVE_BG_API_KEY:
        return None
    
    try:
        logger.info("Attempting background removal with remove.bg API")
        response = requests.post(
            'https://api.remove.bg/v1.0/removebg',
            files={'image_file': input_bytes},
            data={'size': 'auto'},
            headers={'X-Api-Key': REMOVE_BG_API_KEY},
            timeout=30
        )
        
        if response.status_code == 200:
            logger.info("✅ Background removed successfully with remove.bg")
            return response.content
        else:
            logger.warning(f"remove.bg failed: {response.status_code} - {response.text}")
            return None
    except Exception as e:
        logger.error(f"remove.bg error: {e}")
        return None


def remove_background_rembg(input_bytes: bytes) -> bytes:
    """Remove background using local rembg (fallback)"""
    logger.info("Using local rembg for background removal")
    output_bytes = remove(input_bytes)
    logger.info("✅ Background removed successfully with rembg")
    return output_bytes


async def process_ring_image(ring_id: str, uploaded_file: UploadFile, order: int) -> dict:
    """
    Process uploaded ring image:
    1. Save original
    2. Convert to PNG
    3. Remove background
    4. Save AR PNG
    Returns dict with original_url and ar_png_url
    """
    file_id = str(uuid.uuid4())
    original_ext = Path(uploaded_file.filename).suffix or '.jpg'
    
    # Create directories
    ring_dir = RINGS_DIR / ring_id
    original_dir = ring_dir / "original"
    tmp_dir = ring_dir / "tmp"
    ar_dir = ring_dir / "ar"
    
    original_dir.mkdir(parents=True, exist_ok=True)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    ar_dir.mkdir(parents=True, exist_ok=True)
    
    # Step A: Save original file
    original_filename = f"{file_id}{original_ext}"
    original_path = original_dir / original_filename
    
    content = await uploaded_file.read()
    with open(original_path, "wb") as f:
        f.write(content)
    
    logger.info(f"Saved original: {original_path}")
    
    # Step B: Convert to PNG (temp)
    tmp_filename = f"{file_id}.png"
    tmp_path = tmp_dir / tmp_filename
    
    try:
        img = Image.open(io.BytesIO(content))
        
        # Convert to RGB if necessary (for RGBA, CMYK, etc.)
        if img.mode in ('RGBA', 'LA', 'P'):
            # Keep alpha channel for now
            img = img.convert('RGBA')
        elif img.mode != 'RGB':
            img = img.convert('RGB')
        
        img.save(tmp_path, 'PNG')
        logger.info(f"Converted to PNG: {tmp_path}")
    except Exception as e:
        logger.error(f"Error converting image: {e}")
        raise HTTPException(status_code=400, detail=f"Invalid image file: {e}")
    
    # Step C: Remove background
    with open(tmp_path, 'rb') as f:
        png_bytes = f.read()
    
    # Try remove.bg first, fallback to rembg
    transparent_bytes = remove_background_removebg(png_bytes)
    if transparent_bytes is None:
        transparent_bytes = remove_background_rembg(png_bytes)
    
    # Step D: Save AR PNG
    ar_filename = f"{file_id}.png"
    ar_path = ar_dir / ar_filename
    
    with open(ar_path, 'wb') as f:
        f.write(transparent_bytes)
    
    logger.info(f"Saved AR PNG: {ar_path}")
    
    # Generate URLs
    original_url = get_asset_url(f"rings/{ring_id}/original/{original_filename}")
    ar_png_url = get_asset_url(f"rings/{ring_id}/ar/{ar_filename}")
    
    return {
        "original_url": original_url,
        "ar_png_url": ar_png_url,
        "order": order,
        "is_primary": False
    }


# ============= RING ENDPOINTS =============

@api_router.post("/rings", response_model=Ring)
async def create_ring(ring_data: RingCreate):
    """Create a new ring (starts in draft status)"""
    ring_dict = ring_data.model_dump()
    ring = Ring(**ring_dict)
    
    # Convert to dict and serialize datetime
    doc = ring.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    doc['images'] = []  # Start with empty images
    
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
        # Ensure images field exists
        if 'images' not in ring:
            ring['images'] = []
    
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
    
    # Ensure images field exists
    if 'images' not in ring:
        ring['images'] = []
    
    return ring


@api_router.put("/rings/{ring_id}", response_model=Ring)
async def update_ring(ring_id: str, ring_data: RingUpdate):
    """Update a ring"""
    # Check if ring exists
    existing_ring = await db.rings.find_one({"id": ring_id}, {"_id": 0})
    if not existing_ring:
        raise HTTPException(status_code=404, detail="Ring not found")
    
    # Validate: Cannot publish ring without images that have ar_png_url
    if ring_data.status == "active":
        current_images = existing_ring.get('images', [])
        if not current_images or len(current_images) == 0:
            raise HTTPException(
                status_code=400,
                detail="Cannot publish ring without images. Please upload at least one image first."
            )
        
        # Check if all images have ar_png_url
        missing_ar = [img for img in current_images if not img.get('ar_png_url')]
        if missing_ar:
            raise HTTPException(
                status_code=400,
                detail="Cannot publish ring. Some images are still processing. Please wait for processing to complete."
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
    
    if 'images' not in updated_ring:
        updated_ring['images'] = []
    
    logger.info(f"Updated ring: {ring_id}")
    return updated_ring


@api_router.delete("/rings/{ring_id}")
async def delete_ring(ring_id: str):
    """Delete a ring"""
    result = await db.rings.delete_one({"id": ring_id})
    
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Ring not found")
    
    # Delete associated files
    ring_dir = RINGS_DIR / ring_id
    if ring_dir.exists():
        shutil.rmtree(ring_dir)
    
    logger.info(f"Deleted ring: {ring_id}")
    return {"message": "Ring deleted successfully"}


# ============= IMAGE UPLOAD ENDPOINTS =============

@api_router.post("/rings/{ring_id}/images")
async def upload_ring_images(ring_id: str, files: List[UploadFile] = File(...)):
    """Upload and process images for a ring (automatic background removal)"""
    # Check if ring exists
    ring = await db.rings.find_one({"id": ring_id}, {"_id": 0})
    if not ring:
        raise HTTPException(status_code=404, detail="Ring not found")
    
    current_images = ring.get('images', [])
    next_order = len(current_images)
    
    processed_images = []
    
    for i, file in enumerate(files):
        try:
            # Process image (save original, remove background, save AR PNG)
            image_data = await process_ring_image(ring_id, file, next_order + i)
            
            # Set first image as primary if no primary exists
            if not current_images and i == 0:
                image_data['is_primary'] = True
            
            processed_images.append(image_data)
            logger.info(f"Processed image {i+1}/{len(files)} for ring {ring_id}")
        except Exception as e:
            logger.error(f"Error processing image {file.filename}: {e}")
            # Continue with other files
            continue
    
    if not processed_images:
        raise HTTPException(status_code=500, detail="Failed to process any images")
    
    # Update ring with new images
    updated_images = current_images + processed_images
    
    await db.rings.update_one(
        {"id": ring_id},
        {"$set": {"images": updated_images}}
    )
    
    return {
        "message": f"Uploaded and processed {len(processed_images)} image(s)",
        "images": processed_images
    }


@api_router.delete("/rings/{ring_id}/images/{image_order}")
async def delete_ring_image(ring_id: str, image_order: int):
    """Delete a specific image from a ring"""
    ring = await db.rings.find_one({"id": ring_id}, {"_id": 0})
    if not ring:
        raise HTTPException(status_code=404, detail="Ring not found")
    
    current_images = ring.get('images', [])
    
    # Find image by order
    image_to_delete = None
    for img in current_images:
        if img['order'] == image_order:
            image_to_delete = img
            break
    
    if not image_to_delete:
        raise HTTPException(status_code=404, detail="Image not found")
    
    # Delete files
    # Extract filename from URLs and delete
    for url_key in ['original_url', 'ar_png_url']:
        url = image_to_delete.get(url_key, '')
        if url:
            # URL format: /api/assets/rings/{ring_id}/{type}/{filename}
            parts = url.split('/')
            if len(parts) >= 2:
                filename = parts[-1]
                img_type = parts[-2]  # 'original' or 'ar'
                file_path = RINGS_DIR / ring_id / img_type / filename
                if file_path.exists():
                    file_path.unlink()
    
    # Remove from images array
    updated_images = [img for img in current_images if img['order'] != image_order]
    
    # Reorder remaining images
    for i, img in enumerate(updated_images):
        img['order'] = i
    
    await db.rings.update_one(
        {"id": ring_id},
        {"$set": {"images": updated_images}}
    )
    
    logger.info(f"Deleted image (order {image_order}) from ring {ring_id}")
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


@api_router.post("/tryon-capture")
async def tryon_capture(ring_id: str = Form(...), file: UploadFile = File(...)):
    """Upload AR try-on capture (JPEG/PNG) - avoids sessionStorage quota"""
    try:
        # Validate file extension
        ext = os.path.splitext(file.filename or "")[1].lower()
        if ext not in [".jpg", ".jpeg", ".png"]:
            ext = ".jpg"
        
        # Generate unique ID and filename
        cap_id = str(uuid.uuid4())
        fname = f"{ring_id}_{cap_id}{ext}"
        out_path = TRYON_DIR / fname
        
        # Save file
        data = await file.read()
        with open(out_path, "wb") as f:
            f.write(data)
        
        # Return URL for frontend to display
        url = f"/uploads/tryon/{fname}"
        
        logger.info(f"Try-on capture saved: {fname} ({len(data)} bytes)")
        
        return {
            "ok": True,
            "captureId": cap_id,
            "url": url,
            "ringId": ring_id,
            "size": len(data)
        }
        
    except Exception as e:
        logger.error(f"Error saving try-on capture: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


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
    return {"message": "Phileon API - Ring Try-On System with Auto Background Removal"}


@api_router.get("/health")
async def health_check():
    return {"status": "healthy", "background_removal": "rembg + remove.bg"}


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
