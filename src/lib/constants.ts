/**
 * @fileOverview Definición centralizada de campos para ValeScan.
 * Este archivo es la fuente de verdad para la IA, el formulario y el historial.
 */

export const VOUCHER_FIELDS = [
  { id: "numeroVale", label: "Nº Vale", placeholder: "Ej: 12345" },
  { id: "cliente", label: "Cliente/Empresa", placeholder: "Ej: Transnova" },
  { id: "fecha", label: "Fecha", placeholder: "DD/MM/AAAA" },
  { id: "horaInicio", label: "Hora Inicio", placeholder: "00:00" },
  { id: "horaFinal", label: "Hora Fin", placeholder: "00:00" },
  { id: "solicitante", label: "Solicitante", placeholder: "Quién pide el servicio" },
  { id: "centroCostos", label: "Centro de Costos", placeholder: "Ej: Operaciones" },
  { id: "area", label: "Área/Depto", placeholder: "Ej: Logística" },
  { id: "origen", label: "Origen", placeholder: "Lugar de recogida" },
  { id: "destino", label: "Destino", placeholder: "Lugar de destino" },
  { id: "tipoVehiculo", label: "Tipo Vehículo", placeholder: "Ej: Camioneta, Van" },
  { id: "placa", label: "Placa", placeholder: "Ej: XYZ-123" },
  { id: "usuarioNombre", label: "Pasajero", placeholder: "Nombre completo" },
  { id: "usuarioIdentificacion", label: "ID Pasajero", placeholder: "Documento" },
  { id: "usuarioCargo", label: "Cargo", placeholder: "Ej: Gerente" },
  { id: "conductor", label: "Conductor", placeholder: "Nombre conductor" },
  { id: "valor", label: "Valor Servicio", placeholder: "Monto del servicio" },
  { id: "peajes", label: "Peajes", placeholder: "Monto peajes" },
  { id: "tiempoEspera", label: "T. Espera", placeholder: "Tiempo espera" },
  { id: "calificacion", label: "Calificación", placeholder: "1-5 o comentarios" },
  { id: "descripcionServicio", label: "Ruta/Servicio", placeholder: "Detalle de la ruta" },
  { id: "observaciones", label: "Observaciones", placeholder: "Notas adicionales" }
] as const;

export type VoucherFieldId = typeof VOUCHER_FIELDS[number]["id"];

export const DEFAULT_SURVEY_URL = "https://forms.gle/zFs9UPsMoMXndHjK7";
