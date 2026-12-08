// CanchaYa HN — versión "funciona en mi máquina"
// Así se publicaba: copiar este archivo al servidor por FTP y correr `node servidor.js`.
const http = require("http");

const BD = [];

http
  .createServer((req, res) => {
    if (req.url === "/reservas" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const r = JSON.parse(body);
        if (r.h < 6 || r.h + r.n > 22) return res.end("error horario");
        for (const x of BD) {
          if (x.c === r.c && x.f === r.f && r.h < x.h + x.n && x.h < r.h + r.n) return res.end("error ocupada");
        }
        let total = 0;
        for (let i = r.h; i < r.h + r.n; i++) total += i >= 18 ? 800 : 600;
        BD.push({ ...r, total });
        console.log("reserva ok", total);
        res.end(String(total));
      });
    } else {
      res.end(JSON.stringify(BD));
    }
  })
  .listen(3000);

console.log("listo");
