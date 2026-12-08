const { randomUUID } = require("node:crypto");
const { ErrorDeReserva } = require("./reservas");

const STATUS_POR_ERROR = {
  DATOS_INCOMPLETOS: 400,
  FUERA_DE_HORARIO: 400,
  HORARIO_OCUPADO: 409,
};

function crearLogger(salida = process.stdout) {
  return (nivel, datos) =>
    salida.write(JSON.stringify({ hora: new Date().toISOString(), nivel, ...datos }) + "\n");
}

function enviarJson(res, status, cuerpo) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(cuerpo));
}

function leerJson(req) {
  return new Promise((resolve, reject) => {
    let cuerpo = "";
    req.on("data", (parte) => (cuerpo += parte));
    req.on("end", () => {
      try {
        resolve(JSON.parse(cuerpo || "{}"));
      } catch {
        reject(new ErrorDeReserva("El cuerpo no es JSON válido", "DATOS_INCOMPLETOS"));
      }
    });
    req.on("error", reject);
  });
}

function paginaInicio(version) {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>CanchaYa HN</title>
<style>body{font-family:system-ui;max-width:640px;margin:3rem auto;padding:0 1rem}code{background:#eee;padding:2px 6px;border-radius:4px}</style>
</head><body>
<h1>⚽ CanchaYa HN</h1>
<p>Reservas de canchas sintéticas. Desplegado automáticamente por GitHub Actions.</p>
<p>Versión: <code>${version}</code></p>
<ul>
<li><a href="/health">/health</a> — estado del servicio</li>
<li><a href="/metrics">/metrics</a> — métricas</li>
<li><a href="/api/reservas">/api/reservas</a> — reservas registradas</li>
</ul>
</body></html>`;
}

function crearApp({ agenda, log = crearLogger(), version = "local" }) {
  const inicio = Date.now();
  const metricas = { peticiones: 0, errores: 0, reservasCreadas: 0, reservasRechazadas: 0 };

  async function atender(req, res) {
    const url = new URL(req.url, "http://localhost");
    const ruta = `${req.method} ${url.pathname}`;

    if (ruta === "GET /") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(paginaInicio(version));
    }
    if (ruta === "GET /health") {
      return enviarJson(res, 200, {
        estado: "ok",
        version,
        segundosActivo: Math.round((Date.now() - inicio) / 1000),
      });
    }
    if (ruta === "GET /metrics") {
      return enviarJson(res, 200, metricas);
    }
    if (ruta === "GET /api/reservas") {
      return enviarJson(res, 200, agenda.listar(url.searchParams.get("fecha")));
    }
    if (ruta === "POST /api/reservas") {
      try {
        const reserva = agenda.reservar(await leerJson(req));
        metricas.reservasCreadas++;
        return enviarJson(res, 201, reserva);
      } catch (error) {
        if (!(error instanceof ErrorDeReserva)) throw error;
        metricas.reservasRechazadas++;
        return enviarJson(res, STATUS_POR_ERROR[error.codigo], { error: error.message, codigo: error.codigo });
      }
    }
    return enviarJson(res, 404, { error: "Ruta no encontrada" });
  }

  return async (req, res) => {
    const requestId = req.headers["x-request-id"] || randomUUID();
    const empezo = process.hrtime.bigint();
    metricas.peticiones++;
    res.setHeader("X-Request-Id", requestId);

    res.on("finish", () => {
      const ms = Number(process.hrtime.bigint() - empezo) / 1e6;
      log(res.statusCode >= 500 ? "error" : "info", {
        requestId,
        metodo: req.method,
        ruta: req.url,
        status: res.statusCode,
        ms: Math.round(ms * 100) / 100,
      });
    });

    try {
      await atender(req, res);
    } catch (error) {
      metricas.errores++;
      log("error", { requestId, mensaje: error.message, stack: error.stack });
      enviarJson(res, 500, { error: "Error interno", requestId });
    }
  };
}

module.exports = { crearApp, crearLogger };
