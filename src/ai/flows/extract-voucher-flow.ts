'use server';
/**
 * @fileOverview Agente de IA optimizado para extracción de alta velocidad de vales de transporte.
 */

import { ai } from '@/ai/genkit';
import { z } from 'genkit';

const ExtractVoucherInputSchema = z.object({
  photoDataUri: z.string().describe("Imagen del vale en formato data URI Base64."),
});

const ExtractVoucherOutputSchema = z.object({
  numeroVale: z.string().describe('Número del vale.'),
  cliente: z.string().describe('Empresa cliente.'),
  fecha: z.string().describe('Fecha (DD/MM/AAAA).'),
  horaInicio: z.string().describe('Hora inicio.'),
  horaFinal: z.string().describe('Hora fin.'),
  solicitante: z.string().describe('Quién solicita.'),
  centroCostos: z.string().describe('Centro de costos.'),
  area: z.string().describe('Área/Depto.'),
  origen: z.string().describe('Lugar recogida.'),
  destino: z.string().describe('Lugar destino. Si hay múltiples paradas o direcciones de pasajeros, únelas con " / ".'),
  tipoVehiculo: z.string().describe('Tipo de vehículo.'),
  placa: z.string().describe('Placa vehículo.'),
  usuarioNombre: z.string().describe('Nombre pasajero.'),
  usuarioIdentificacion: z.string().describe('ID pasajero.'),
  usuarioCargo: z.string().describe('Cargo pasajero.'),
  conductor: z.string().describe('Nombre conductor.'),
  valor: z.string().describe('Valor del servicio.'),
  peajes: z.string().describe('Monto de peajes si está marcado.'),
  tiempoEspera: z.string().describe('Tiempo de espera si está marcado.'),
  calificacion: z.string().describe('Calificación si existe.'),
  descripcionServicio: z.string().describe('Ruta o servicio.'),
  observaciones: z.string().describe('Notas.'),
});

export type ExtractVoucherOutput = z.infer<typeof ExtractVoucherOutputSchema>;

const voucherPrompt = ai.definePrompt({
  name: 'extractVoucherPrompt',
  input: { schema: ExtractVoucherInputSchema },
  output: { schema: ExtractVoucherOutputSchema },
  prompt: `Eres un asistente de extracción de datos para vales de transporte de alta precisión.
Extrae la información de la imagen de forma estructurada. Sé lo más preciso posible con nombres y números.

IMPORTANTE: 
1. Si una dirección (origen/destino) o cualquier campo está dividido en dos líneas o renglones en el papel, únelos en un solo texto continuo y coherente. No descartes la información del segundo renglón.
2. En el campo "destino", incluye TODAS las direcciones de destino escritas para los pasajeros (hasta 3), separadas por " / ". No inventes direcciones.
3. Extrae específicamente "Peajes" y "Tiempo de espera" si aparecen marcados con valores numéricos o marcas de tiempo.

Si un campo no es visible o está vacío, usa "".

Imagen: {{media url=photoDataUri}}`,
});

export async function extractVoucher(photoDataUri: string): Promise<ExtractVoucherOutput> {
  try {
    const { output } = await voucherPrompt({ photoDataUri });
    if (!output) throw new Error('Error al leer la imagen.');
    return output;
  } catch (error: any) {
    console.error('GENKIT_EXTRACT_ERROR:', error);
    throw new Error(error.message || 'Error al procesar el vale.');
  }
}
