const { test, describe } = require("node:test");
const assert = require("node:assert/strict");

const HORA_APERTURA = 6;
const HORA_CIERRE = 22;
const HORA_INICIO_NOCTURNA = 18;
const PRECIO_HORA_DIURNA = 600;
const PRECIO_HORA_NOCTURNA = 800;
const LATENCIA_WHATSAPP_MS = 300;

const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

class ErrorDeReserva extends Error {}

function seCruzan(a, b) {
  return a.horaInicio < b.horaInicio + b.horas && b.horaInicio < a.horaInicio + a.horas;
}

function calcularPrecio(horaInicio, horas) {
  let precio = 0;
  for (let hora = horaInicio; hora < horaInicio + horas; hora++) {
    precio += hora >= HORA_INICIO_NOCTURNA ? PRECIO_HORA_NOCTURNA : PRECIO_HORA_DIURNA;
  }
  return precio;
}

function crearReserva(solicitud, reservasDelDia) {
  const { horaInicio, horas } = solicitud;
  if (horas < 1 || horaInicio < HORA_APERTURA || horaInicio + horas > HORA_CIERRE) {
    throw new ErrorDeReserva("La cancha abre de 6:00 a 22:00");
  }
  if (reservasDelDia.some((reserva) => seCruzan(solicitud, reserva))) {
    throw new ErrorDeReserva("Ese horario ya está ocupado");
  }
  return { ...solicitud, total: calcularPrecio(horaInicio, horas) };
}

const mensajeDe = (r) => `Cancha ${r.cancha} reservada el ${r.fecha} a las ${r.horaInicio}:00. Total L ${r.total}`;

function crearWhatsAppSimulado() {
  const enviados = [];
  return {
    enviados,
    caido: false,
    async enviar(telefono, texto) {
      await esperar(LATENCIA_WHATSAPP_MS);
      if (this.caido) throw new Error("WhatsApp no responde");
      enviados.push({ telefono, texto });
    },
  };
}

// ============================ ANTES ============================

function crearApiAntes({ whatsapp }) {
  const reservas = [];
  const reporteDelDia = { reservas: 0, ingresos: 0 };
  return {
    reporteDelDia,
    async reservar(solicitud) {
      const delDia = reservas.filter((r) => r.cancha === solicitud.cancha && r.fecha === solicitud.fecha);
      const reserva = crearReserva(solicitud, delDia);
      reservas.push(reserva);
      await whatsapp.enviar(reserva.telefono, mensajeDe(reserva));
      reporteDelDia.reservas++;
      reporteDelDia.ingresos += reserva.total;
      return reserva;
    },
  };
}

// ============================ DESPUÉS ============================

function crearBaseDeDatos() {
  const reservas = [];
  const reporte = { reservas: 0, ingresos: 0 };
  const eventosAplicados = new Set();
  let consultas = 0;
  let siguienteId = 1;
  return {
    reporte,
    get consultas() { return consultas; },
    async reservasDe(cancha, fecha) {
      consultas++;
      return reservas.filter((r) => r.cancha === cancha && r.fecha === fecha);
    },
    async insertarSiLibre(solicitud) {
      const delDia = reservas.filter((r) => r.cancha === solicitud.cancha && r.fecha === solicitud.fecha);
      const reserva = { id: siguienteId++, ...crearReserva(solicitud, delDia) };
      reservas.push(reserva);
      return reserva;
    },
    async sumarAlReporte(idEvento, reserva) {
      if (eventosAplicados.has(idEvento)) return;
      eventosAplicados.add(idEvento);
      reporte.reservas++;
      reporte.ingresos += reserva.total;
    },
  };
}

function crearCola({ maxIntentos = 3 } = {}) {
  const pendientes = [];
  const muertos = [];
  let siguienteId = 1;
  return {
    pendientes,
    muertos,
    publicar(tipo, datos) {
      pendientes.push({ id: `evt-${siguienteId++}`, tipo, datos, intentos: 0 });
    },
    async procesar(consumidores) {
      const lote = pendientes.splice(0);
      for (const mensaje of lote) {
        try {
          for (const consumidor of consumidores[mensaje.tipo] ?? []) await consumidor(mensaje);
        } catch (error) {
          mensaje.intentos++;
          mensaje.ultimoError = error.message;
          (mensaje.intentos >= maxIntentos ? muertos : pendientes).push(mensaje);
        }
      }
    },
  };
}

function crearCache({ ttlMs }) {
  const guardado = new Map();
  return {
    obtener(clave) {
      const entrada = guardado.get(clave);
      if (!entrada || Date.now() > entrada.venceEn) return undefined;
      return entrada.valor;
    },
    guardar(clave, valor) { guardado.set(clave, { valor, venceEn: Date.now() + ttlMs }); },
    invalidar(clave) { guardado.delete(clave); },
  };
}

function crearApi({ bd, cola, cache }) {
  const claveDe = (cancha, fecha) => `disponibilidad:${cancha}:${fecha}`;
  return {
    async reservar(solicitud) {
      const reserva = await bd.insertarSiLibre(solicitud);
      cache.invalidar(claveDe(reserva.cancha, reserva.fecha));
      cola.publicar("ReservaConfirmada", reserva);
      return reserva;
    },
    async horasOcupadas(cancha, fecha) {
      const enCache = cache.obtener(claveDe(cancha, fecha));
      if (enCache) return enCache;
      const reservas = await bd.reservasDe(cancha, fecha);
      const ocupadas = reservas.map((r) => ({ desde: r.horaInicio, hasta: r.horaInicio + r.horas }));
      cache.guardar(claveDe(cancha, fecha), ocupadas);
      return ocupadas;
    },
  };
}

const funcionNotificarReserva = (whatsapp) => async (evento) =>
  whatsapp.enviar(evento.datos.telefono, mensajeDe(evento.datos));

const funcionActualizarReporte = (bd) => async (evento) =>
  bd.sumarAlReporte(evento.id, evento.datos);

function armarSistema({ whatsapp, instancias = 1 }) {
  const bd = crearBaseDeDatos();
  const cola = crearCola({ maxIntentos: 3 });
  const cache = crearCache({ ttlMs: 30_000 });
  const apis = Array.from({ length: instancias }, () => crearApi({ bd, cola, cache }));
  const consumidores = {
    ReservaConfirmada: [funcionActualizarReporte(bd), funcionNotificarReserva(whatsapp)],
  };
  return { apis, bd, cola, procesarCola: () => cola.procesar(consumidores) };
}

// ============================ DEMO ============================

const solicitud = (cambios = {}) => ({
  cancha: 1, fecha: "2026-12-05", horaInicio: 19, horas: 2, telefono: "99887766", ...cambios,
});

async function medir(etiqueta, accion) {
  const inicio = performance.now();
  try {
    await accion();
    console.log(`   ${etiqueta}: OK en ${Math.round(performance.now() - inicio)} ms`);
  } catch (error) {
    console.log(`   ${etiqueta}: ERROR "${error.message}" en ${Math.round(performance.now() - inicio)} ms`);
  }
}

async function demo() {
  console.log("\n=== ANTES: todo síncrono y en memoria ===");
  const whatsappAntes = crearWhatsAppSimulado();
  const instanciaA = crearApiAntes({ whatsapp: whatsappAntes });
  const instanciaB = crearApiAntes({ whatsapp: whatsappAntes });
  await medir("Reserva con WhatsApp funcionando", () => instanciaA.reservar(solicitud()));
  whatsappAntes.caido = true;
  await medir("Reserva con WhatsApp caído", () => instanciaA.reservar(solicitud({ horaInicio: 8 })));
  whatsappAntes.caido = false;
  await medir("Misma hora en OTRA instancia", () => instanciaB.reservar(solicitud()));
  console.log("   Reporte instancia A:", instanciaA.reporteDelDia, "| instancia B:", instanciaB.reporteDelDia);

  console.log("\n=== DESPUÉS: API sin estado + cola + caché ===");
  const whatsapp = crearWhatsAppSimulado();
  const { apis: [api1, api2], bd, cola, procesarCola } = armarSistema({ whatsapp, instancias: 2 });
  await medir("Reserva en instancia 1", () => api1.reservar(solicitud()));
  whatsapp.caido = true;
  await medir("Reserva con WhatsApp caído", () => api1.reservar(solicitud({ horaInicio: 8 })));
  await medir("Misma hora en instancia 2", () => api2.reservar(solicitud()));

  await procesarCola();
  console.log(`   Worker con WhatsApp caído -> pendientes: ${cola.pendientes.length}, intentos: ${cola.pendientes.map((m) => m.intentos)}`);
  whatsapp.caido = false;
  await procesarCola();
  console.log(`   WhatsApp volvió -> pendientes: ${cola.pendientes.length}, enviados: ${whatsapp.enviados.length}`);
  console.log("   Reporte compartido:", bd.reporte);

  for (let i = 0; i < 100; i++) await (i % 2 ? api1 : api2).horasOcupadas(1, "2026-12-05");
  console.log(`   100 consultas de disponibilidad -> ${bd.consultas} consulta(s) a la base de datos`);
}

// ============================ PRUEBAS ============================

function registrarPruebas() {
  describe("ANTES: los problemas que tenía la práctica 6", () => {
    test("el cliente espera a WhatsApp en cada reserva", async () => {
      const api = crearApiAntes({ whatsapp: crearWhatsAppSimulado() });
      const inicio = performance.now();
      await api.reservar(solicitud());
      assert.ok(performance.now() - inicio >= LATENCIA_WHATSAPP_MS - 5);
    });
    test("si WhatsApp cae, el cliente ve error aunque la reserva sí se guardó", async () => {
      const whatsapp = crearWhatsAppSimulado();
      whatsapp.caido = true;
      const api = crearApiAntes({ whatsapp });
      await assert.rejects(api.reservar(solicitud()), /WhatsApp/);
      await assert.rejects(api.reservar(solicitud()), /ocupado/);
      assert.deepEqual(api.reporteDelDia, { reservas: 0, ingresos: 0 });
    });
    test("con dos instancias se vende dos veces la misma hora", async () => {
      const whatsapp = crearWhatsAppSimulado();
      await crearApiAntes({ whatsapp }).reservar(solicitud());
      await assert.doesNotReject(crearApiAntes({ whatsapp }).reservar(solicitud()));
    });
  });

  describe("Event-driven: desacoplar en el tiempo", () => {
    test("la API responde sin esperar a WhatsApp", async () => {
      const { apis: [api] } = armarSistema({ whatsapp: crearWhatsAppSimulado() });
      const inicio = performance.now();
      await api.reservar(solicitud());
      assert.ok(performance.now() - inicio < 50);
    });
    test("WhatsApp caído no rompe la reserva y el mensaje se entrega al volver", async () => {
      const whatsapp = crearWhatsAppSimulado();
      whatsapp.caido = true;
      const { apis: [api], cola, procesarCola } = armarSistema({ whatsapp });
      await api.reservar(solicitud());
      await procesarCola();
      assert.equal(cola.pendientes.length, 1);
      whatsapp.caido = false;
      await procesarCola();
      assert.equal(whatsapp.enviados.length, 1);
    });
    test("después de 3 intentos el mensaje pasa a la cola de muertos", async () => {
      const whatsapp = crearWhatsAppSimulado();
      whatsapp.caido = true;
      const { apis: [api], cola, procesarCola } = armarSistema({ whatsapp });
      await api.reservar(solicitud());
      for (let i = 0; i < 3; i++) await procesarCola();
      assert.equal(cola.muertos.length, 1);
      assert.equal(cola.pendientes.length, 0);
    });
    test("el consumidor del reporte es idempotente ante reintentos", async () => {
      const whatsapp = crearWhatsAppSimulado();
      whatsapp.caido = true;
      const { apis: [api], bd, procesarCola } = armarSistema({ whatsapp });
      await api.reservar(solicitud());
      await procesarCola();
      whatsapp.caido = false;
      await procesarCola();
      assert.deepEqual(bd.reporte, { reservas: 1, ingresos: 1600 });
    });
  });

  describe("Escalabilidad: las palancas clásicas", () => {
    test("escalado horizontal: dos instancias sin estado no venden la misma hora", async () => {
      const { apis: [api1, api2] } = armarSistema({ whatsapp: crearWhatsAppSimulado(), instancias: 2 });
      await api1.reservar(solicitud());
      await assert.rejects(api2.reservar(solicitud()), /ocupado/);
    });
    test("caché: 100 consultas de disponibilidad hacen 1 sola consulta a la base de datos", async () => {
      const { apis: [api], bd } = armarSistema({ whatsapp: crearWhatsAppSimulado() });
      for (let i = 0; i < 100; i++) await api.horasOcupadas(1, "2026-12-05");
      assert.equal(bd.consultas, 1);
    });
    test("caché: una reserva nueva invalida la disponibilidad guardada", async () => {
      const { apis: [api] } = armarSistema({ whatsapp: crearWhatsAppSimulado() });
      assert.deepEqual(await api.horasOcupadas(1, "2026-12-05"), []);
      await api.reservar(solicitud());
      assert.deepEqual(await api.horasOcupadas(1, "2026-12-05"), [{ desde: 19, hasta: 21 }]);
    });
  });
}

if (process.argv[2] === "demo") demo();
else registrarPruebas();
