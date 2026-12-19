import path from "path";

// Folders inside /uploads that must never be served publicly
const PRIVATE_FOLDERS = ["cccd"];

// Mount on "/uploads", before express.static
export const blockPrivateUploads = (req, res, next) => {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(req.path);
  } catch {
    return res.sendStatus(400);
  }

  // Normalize first, so "/%63ccd", "//cccd" or "/x/../cccd" cannot bypass the check
  const [folder] = path.posix
    .normalize(decodedPath.replace(/\\/g, "/"))
    .split("/")
    .filter(Boolean);

  if (PRIVATE_FOLDERS.includes(folder?.toLowerCase())) {
    return res.sendStatus(404);
  }
  next();
};
