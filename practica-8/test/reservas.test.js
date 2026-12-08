const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { crearAgenda, calcularPrecio, ErrorDeReserva } = require("../src/reservas");

const base = { cancha: "Cancha 1", fecha: "2026-12-12", horaInicio: 16, horas: 2 };

describe("calcularPrecio", () => {
  test("cobra L 600 la hora diurna y L 800 la nocturna", () => {
    assert.equal(calcularPrecio(10, 2), 1200);
    assert.equal(calcularPrecio(17, 2), 1400);
    assert.equal(calcularPrecio(19, 3), 2400);
  });
});

describe("agenda de reservas", () => {
  test("crea una reserva con su precio", () => {
    const reserva = crearAgenda().reservar(base);
    assert.deepEqual(reserva, { id: 1, ...base, precio: 1200 });
  });

  test("rechaza horarios fuera de 6:00 a 22:00", () => {
    const agenda = crearAgenda();
    assert.throws(() => agenda.reservar({ ...base, horaInicio: 5 }), { codigo: "FUERA_DE_HORARIO" });
    assert.throws(() => agenda.reservar({ ...base, horaInicio: 21, horas: 2 }), { codigo: "FUERA_DE_HORARIO" });
  });

  test("rechaza datos incompletos", () => {
    assert.throws(() => crearAgenda().reservar({ ...base, cancha: "" }), ErrorDeReserva);
  });

  test("no permite dos reservas que se cruzan en la misma cancha", () => {
    const agenda = crearAgenda();
    agenda.reservar(base);
    assert.throws(() => agenda.reservar({ ...base, horaInicio: 17 }), { codigo: "HORARIO_OCUPADO" });
  });

  test("sí permite el mismo horario en otra cancha o en otra fecha", () => {
    const agenda = crearAgenda();
    agenda.reservar(base);
    agenda.reservar({ ...base, cancha: "Cancha 2" });
    agenda.reservar({ ...base, fecha: "2026-12-13" });
    assert.equal(agenda.listar().length, 3);
    assert.equal(agenda.listar("2026-12-12").length, 2);
  });
});
