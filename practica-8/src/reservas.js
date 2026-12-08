const HORA_APERTURA = 6;
const HORA_CIERRE = 22;
const HORA_INICIO_NOCTURNA = 18;
const PRECIO_HORA_DIURNA = 600;
const PRECIO_HORA_NOCTURNA = 800;

class ErrorDeReserva extends Error {
  constructor(mensaje, codigo) {
    super(mensaje);
    this.codigo = codigo;
  }
}

function estaDentroDelHorario(horaInicio, horas) {
  return (
    Number.isInteger(horaInicio) &&
    Number.isInteger(horas) &&
    horas >= 1 &&
    horaInicio >= HORA_APERTURA &&
    horaInicio + horas <= HORA_CIERRE
  );
}

function seCruzan(a, b) {
  return (
    a.cancha === b.cancha &&
    a.fecha === b.fecha &&
    a.horaInicio < b.horaInicio + b.horas &&
    b.horaInicio < a.horaInicio + a.horas
  );
}

function calcularPrecio(horaInicio, horas) {
  let precio = 0;
  for (let hora = horaInicio; hora < horaInicio + horas; hora++) {
    precio += hora >= HORA_INICIO_NOCTURNA ? PRECIO_HORA_NOCTURNA : PRECIO_HORA_DIURNA;
  }
  return precio;
}

function crearAgenda() {
  const reservas = [];

  return {
    listar(fecha) {
      return fecha ? reservas.filter((r) => r.fecha === fecha) : [...reservas];
    },

    reservar({ cancha, fecha, horaInicio, horas }) {
      if (!cancha || !fecha) {
        throw new ErrorDeReserva("Faltan la cancha o la fecha", "DATOS_INCOMPLETOS");
      }
      const solicitud = { cancha, fecha, horaInicio, horas };
      if (!estaDentroDelHorario(horaInicio, horas)) {
        throw new ErrorDeReserva("La cancha abre de 6:00 a 22:00", "FUERA_DE_HORARIO");
      }
      if (reservas.some((r) => seCruzan(solicitud, r))) {
        throw new ErrorDeReserva("Ese horario ya está ocupado", "HORARIO_OCUPADO");
      }
      const reserva = { id: reservas.length + 1, ...solicitud, precio: calcularPrecio(horaInicio, horas) };
      reservas.push(reserva);
      return reserva;
    },
  };
}

module.exports = { crearAgenda, calcularPrecio, ErrorDeReserva };
