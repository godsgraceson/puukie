import multer from "multer";

const formats = {
  "image/jpeg": (bytes) => bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  "image/png": (bytes) => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  "image/webp": (bytes) => bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP"
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 16, fieldSize: 8 * 1024 }
}).single("image");

export function catalogImageUpload(req, res, next) {
  upload(req, res, (error) => {
    if (error) return next(error);
    if (!req.file) return next();
    const { mimetype, buffer } = req.file;
    if (!Object.hasOwn(formats, mimetype) || !formats[mimetype](buffer)) {
      return res.status(400).json({ message: "Choose a JPG, PNG, or WebP image." });
    }
    req.catalogImage = { mimeType: mimetype, data: buffer };
    next();
  });
}
