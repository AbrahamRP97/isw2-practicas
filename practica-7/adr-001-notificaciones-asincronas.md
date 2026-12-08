# ADR 001: Notificaciones asíncronas en CanchaYa HN

## Contexto

En la práctica 6, cuando un cliente reserva una cancha, la API guarda la reserva, envía el WhatsApp y actualiza el reporte del día, todo en la misma petición. Además las reservas se guardan en la memoria del servidor.

Esto trae varios problemas. El cliente tiene que esperar a que WhatsApp responda, si WhatsApp falla el cliente recibe un error aunque la reserva sí se guardó, y si se levantan dos servidores cada uno tiene sus propias reservas, por lo que se puede vender la misma hora dos veces.

## Decisión

Mantener la API como un monolito, pero sin guardar estado en memoria, para poder levantar más de una instancia. La base de datos es la que valida que no se crucen los horarios.

El envío de WhatsApp y el reporte del día se sacan de la petición. Al confirmar una reserva, la API publica un evento en una cola y responde de inmediato. Dos funciones aparte (serverless) leen ese evento y hacen el trabajo. Si algo falla se reintenta hasta 3 veces.

También se agrega una caché para la consulta de disponibilidad, que es la que más se usa.

Consideré pasar a microservicios, pero para un sistema de este tamaño agregaba más complejidad de la que resolvía.

## Consecuencias

La reserva responde más rápido y ya no depende de que WhatsApp esté funcionando. Se pueden agregar servidores sin vender horarios dobles.

A cambio, el WhatsApp y el reporte se actualizan unos segundos después, y hay una cola más que mantener.