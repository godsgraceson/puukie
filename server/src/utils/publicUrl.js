export function fileUrl(req, path) {
  if (!path) return null;
  return `${req.protocol}://${req.get("host")}/${path.replace(/^\/+/, "")}`;
}
