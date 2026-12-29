const http = require("http");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname);

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2"
};

http.createServer((req, res) => {
  if (!["GET", "HEAD"].includes(req.method)) {
    res.writeHead(405);
    return res.end("Method not allowed");
  }

  let pathname;

  try {
    pathname = decodeURIComponent(
      new URL(req.url, "http://127.0.0.1").pathname
    );
  } catch {
    res.writeHead(400);
    return res.end("Bad request");
  }

  if (pathname === "/") pathname = "/index.html";

  const relativePath = pathname.replace(/^\/+/, "");
  const file = path.resolve(root, relativePath);

  if (file !== root && !file.startsWith(root + path.sep)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404);
      return res.end("File not found");
    }

    res.writeHead(200, {
      "Content-Type":
        mime[path.extname(file).toLowerCase()] ||
        "application/octet-stream",
      "Cache-Control": "no-cache"
    });

    if (req.method === "HEAD") return res.end();

    fs.createReadStream(file).pipe(res);
  });

}).listen(5500, "127.0.0.1", () => {
  console.log("Kemenag OSPAI local server aktif!");
  console.log("Alamat: http://127.0.0.1:5500");
});
