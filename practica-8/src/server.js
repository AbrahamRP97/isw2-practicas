const http = require("node:http");
const { crearApp, crearLogger } = require("./app");
const { crearAgenda } = require("./reservas");

const PUERTO = Number(process.env.PORT) || 3000;
const VERSION = process.env.RENDER_GIT_COMMIT || process.env.GIT_SHA || "local";
const log = crearLogger();

const servidor = http.createServer(crearApp({ agenda: crearAgenda(), log, version: VERSION }));

servidor.listen(PUERTO, () => log("info", { mensaje: "CanchaYa HN escuchando", puerto: PUERTO, version: VERSION }));

process.on("SIGTERM", () => {
  log("info", { mensaje: "SIGTERM recibido, cerrando con gracia" });
  servidor.close(() => process.exit(0));
});
