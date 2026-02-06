# Ring Image Preparation Guide

## For Best AR Try-On Results

### Image Requirements

**Format**: PNG with transparent background  
**Recommended Size**: 512x512 to 1024x1024 pixels  
**Aspect Ratio**: 1:1 (square)  
**Background**: Transparent (alpha channel)

---

## How to Remove Background from Ring Images

### Option 1: Using Online Tools (Easiest)

1. **Remove.bg** (https://www.remove.bg)
   - Upload your ring image
   - AI automatically removes background
   - Download PNG with transparency
   - Free for low resolution, paid for HD

2. **Photopea** (https://www.photopea.com) - Free Photoshop alternative
   - Open your ring image
   - Use Magic Wand tool to select background
   - Press Delete to remove
   - File → Export As → PNG (ensure transparency is checked)
   - Download

### Option 2: Using Photoshop

1. Open ring image
2. Select "Magic Wand Tool" (W)
3. Click on background areas to select
4. Press Delete
5. Use "Eraser Tool" for fine details
6. File → Export → Export As → PNG
7. Check "Transparency" option
8. Save

### Option 3: Using GIMP (Free)

1. Open ring image
2. Right-click layer → Add Alpha Channel
3. Select → By Color
4. Click background to select
5. Press Delete
6. Use Eraser tool for cleanup
7. File → Export As → PNG
8. Save with default PNG options (includes alpha)

---

## Image Best Practices

### Lighting
- ✅ Even, diffused lighting
- ✅ No harsh shadows
- ✅ Well-lit subject
- ❌ Avoid extreme contrasts

### Angle
- ✅ Straight-on view of ring
- ✅ Slightly angled for 3D effect
- ❌ Avoid extreme side angles

### Quality
- ✅ High resolution (at least 512x512)
- ✅ Sharp focus on ring
- ✅ Clean edges after background removal
- ❌ Avoid blurry or pixelated images

### Ring Position
- ✅ Ring centered in image
- ✅ Some padding around edges (10-20%)
- ✅ Ring band visible
- ❌ Don't crop too tight

---

## Testing Your Image

### Quick Check
1. Open PNG in image viewer
2. Look for checkered pattern (indicates transparency)
3. No white/colored background should be visible

### Upload and Test
1. Upload PNG to Phileon-App
2. Go to AR Try-On
3. Position hand in front of camera
4. Ring should overlay cleanly without background box

---

## Example Good vs Bad

### ✅ Good Image
```
- PNG format
- Transparent background (checkered pattern visible)
- 1024x1024 resolution
- Ring centered
- Clean edges
- No artifacts
```

### ❌ Bad Image
```
- JPEG format (no transparency support)
- White or colored background
- Low resolution (< 256x256)
- Ring off-center
- Blurry edges
- Compression artifacts
```

---

## Troubleshooting

**Problem**: White box appears around ring in AR  
**Solution**: Background not fully transparent. Re-export as PNG with alpha channel.

**Problem**: Ring looks pixelated  
**Solution**: Upload higher resolution image (1024x1024 recommended).

**Problem**: Ring doesn't align well  
**Solution**: Ensure ring is centered in image with proper padding.

**Problem**: Ring edges look rough  
**Solution**: Clean up edges with eraser tool before exporting.

---

## Quick Tips

1. **Always use PNG format** - JPEG doesn't support transparency
2. **Check the checkerboard** - Transparent areas show as checkerboard in editors
3. **Higher resolution is better** - But keep file size under 2MB
4. **Test after upload** - Use AR try-on to verify quality
5. **Multiple angles** - Upload 2-3 views if needed

---

## Free Tools Summary

- **Remove.bg** - Fastest, AI-powered
- **Photopea** - Browser-based Photoshop clone
- **GIMP** - Desktop app, full featured
- **Paint.NET** - Windows only, beginner-friendly

---

**Need Help?**  
Upload your best attempt and test in AR try-on. The app will display the ring with whatever background exists, so transparent is crucial for professional results.
