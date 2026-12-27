const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const multer = require("multer");
const sharp = require("sharp");

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_FILES = 3;
const uploadDirectory = path.resolve(
    process.env.UPLOAD_DIR || path.join(__dirname, "..", "uploads")
);
const allowedInputTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

class ImageValidationError extends Error {
    constructor(message) {
        super(message);
        this.name = "ImageValidationError";
    }
}

const parseDonationImages = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_IMAGE_BYTES,
        files: MAX_IMAGE_FILES,
        fields: 12,
        parts: 16
    },
    fileFilter(_req, file, callback) {
        if (!allowedInputTypes.has(file.mimetype)) {
            callback(new ImageValidationError("Only JPEG, PNG, and WebP images are allowed."));
            return;
        }
        callback(null, true);
    }
}).array("images", MAX_IMAGE_FILES);

async function normalizeImage(file) {
    let normalized;
    let metadata;
    try {
        const source = sharp(file.buffer, {
            failOn: "error",
            limitInputPixels: 20_000_000
        });
        metadata = await source.metadata();
        const expectedTypes = {
            jpeg: "image/jpeg",
            png: "image/png",
            webp: "image/webp"
        };
        if (expectedTypes[metadata.format] !== file.mimetype) {
            throw new ImageValidationError("The uploaded file is not a supported image.");
        }
        normalized = await source
            .rotate()
            .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
            .webp({ quality: 82 })
            .toBuffer({ resolveWithObject: true });
    } catch (error) {
        if (error instanceof ImageValidationError) {
            throw error;
        }
        throw new ImageValidationError("The uploaded file is not a valid image.");
    }

    if (normalized.data.length > MAX_IMAGE_BYTES) {
        throw new ImageValidationError("The processed image exceeds the 5 MB limit.");
    }

    return {
        storageKey: `${crypto.randomUUID()}.webp`,
        mimeType: "image/webp",
        data: normalized.data,
        sizeBytes: normalized.data.length,
        width: normalized.info.width,
        height: normalized.info.height
    };
}

async function writeImages(files) {
    const images = [];

    try {
        for (const file of files || []) {
            const image = await normalizeImage(file);
            await fs.mkdir(uploadDirectory, { recursive: true });
            const imagePath = path.join(uploadDirectory, image.storageKey);
            await fs.writeFile(imagePath, image.data, { flag: "wx" });
            images.push({ ...image, imagePath });
        }
        return images;
    } catch (error) {
        await deleteImages(images);
        throw error;
    }
}

async function deleteImages(images) {
    await Promise.all((images || []).map(image =>
        fs.rm(image.imagePath, { force: true })
    ));
}

function resolveImagePath(storageKey) {
    if (typeof storageKey !== "string" || !/^[0-9a-f-]{36}\.webp$/i.test(storageKey)) {
        throw new Error("Invalid stored image key.");
    }
    return path.join(uploadDirectory, storageKey);
}

module.exports = {
    MAX_IMAGE_BYTES,
    MAX_IMAGE_FILES,
    ImageValidationError,
    deleteImages,
    parseDonationImages,
    resolveImagePath,
    writeImages
};
