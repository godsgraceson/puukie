import path from "path";
import multer from "multer";

const allowedImageTypes = ["image/jpeg", "image/png", "image/webp"];

function storage(folder) {
  return multer.diskStorage({
    destination: `uploads/${folder}`,
    filename: (_req, file, cb) => {
      const safeBase = path
        .basename(file.originalname, path.extname(file.originalname))
        .replace(/[^a-z0-9-_]/gi, "-")
        .toLowerCase();
      cb(null, `${Date.now()}-${safeBase}${path.extname(file.originalname).toLowerCase()}`);
    }
  });
}

function imageUpload(folder) {
  return multer({
    storage: storage(folder),
    limits: { fileSize: 2 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (!allowedImageTypes.includes(file.mimetype)) {
        cb(new Error("Only JPG, PNG, and WebP images are allowed."));
        return;
      }
      cb(null, true);
    }
  });
}

export const menuImageUpload = imageUpload("menu-items");
export const restaurantImageUpload = imageUpload("restaurants");
