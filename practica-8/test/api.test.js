const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { crearApp } = require("../src/app");
const { crearAgenda } = require("../src/reservas");

describe("API de CanchaYa HN", () => {
  let servidor;
  let url;
  const logs = [];

  before(async () => {
    const app = crearApp({ agenda: crearAgenda(), log: (nivel, datos) => logs.push({ nivel, ...datos }), version: "test" });
    servidor = http.createServer(app);
    await new Promise((listo) => servidor.listen(0, listo));
    url = `http://localhost:${servidor.address().port}`;
  });

  after(() => servidor.close());

  const reservar = (cuerpo) =>
    fetch(`${url}/api/reservas`, { method: "POST", body: JSON.stringify(cuerpo) });

  test("GET /health responde ok con la versión", async () => {
    const res = await fetch(`${url}/health`);
    const cuerpo = await res.json();
    assert.equal(res.status, 200);
    assert.equal(cuerpo.estado, "ok");
    assert.equal(cuerpo.version, "test");
  });

  test("GET / muestra la página de inicio", async () => {
    const res = await fetch(url);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /CanchaYa HN/);
  });

  test("POST /api/reservas crea la reserva (201) y luego la lista", async () => {
    const res = await reservar({ cancha: "Cancha 1", fecha: "2026-12-12", horaInicio: 19, horas: 1 });
    assert.equal(res.status, 201);
    assert.equal((await res.json()).precio, 800);

    const lista = await (await fetch(`${url}/api/reservas?fecha=2026-12-12`)).json();
    assert.equal(lista.length, 1);
  });

  test("un horario ocupado devuelve 409 y uno inválido 400", async () => {
    const ocupado = await reservar({ cancha: "Cancha 1", fecha: "2026-12-12", horaInicio: 19, horas: 1 });
    assert.equal(ocupado.status, 409);

    const invalido = await fetch(`${url}/api/reservas`, { method: "POST", body: "esto no es json" });
    assert.equal(invalido.status, 400);
  });

  test("ruta inexistente devuelve 404", async () => {
    assert.equal((await fetch(`${url}/no-existe`)).status, 404);
  });

  test("observabilidad: cada petición deja un log con requestId y las métricas cuentan", async () => {
    const res = await fetch(`${url}/health`, { headers: { "X-Request-Id": "prueba-123" } });
    assert.equal(res.headers.get("x-request-id"), "prueba-123");
    assert.ok(logs.some((l) => l.requestId === "prueba-123" && l.status === 200));

    const metricas = await (await fetch(`${url}/metrics`)).json();
    assert.equal(metricas.reservasCreadas, 1);
    assert.equal(metricas.reservasRechazadas, 2);
    assert.ok(metricas.peticiones >= 8);
  });
});
