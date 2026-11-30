
'use server';
/**
 * @fileOverview Agente de IA especializado en la extracción EXHAUSTIVA de datos de vales de transporte.
 * Optimizado para formularios estructurados de Transnova Plus.
 */

import { ai } from '@/ai/genkit';
import { z } from 'genkit';

const ExtractVoucherInputSchema = z.object({
  photoDataUri: z.string().describe("Imagen del vale en formato data URI Base64."),
});

const ExtractVoucherOutputSchema = z.object({
  numeroVale: z.string().describe('Número preimpreso del vale (color rojo o parte superior).'),
  cliente: z.string().describe('Nombre de la empresa o cliente.'),
  fecha: z.string().describe('Fecha del servicio (DD/MM/AAAA).'),
  horaInicio: z.string().describe('Hora de recogida o inicio.'),
  horaFinal: z.string().describe('Hora de llegada o fin.'),
  solicitante: z.string().describe('Persona que autoriza o solicita el servicio.'),
  centroCostos: z.string().describe('Código o nombre del centro de costos.'),
  area: z.string().describe('Departamento o área administrativa.'),
  origen: z.string().describe('Dirección o lugar de recogida.'),
  destino: z.string().describe('Dirección o lugar de destino.'),
  placa: z.string().describe('Placa del vehículo.'),
  usuarioNombre: z.string().describe('Nombre del pasajero.'),
  usuarioIdentificacion: z.string().describe('Documento de identidad del pasajero.'),
  usuarioCargo: z.string().describe('Cargo del pasajero en la empresa.'),
  conductor: z.string().describe('Nombre del conductor.'),
  descripcionServicio: z.string().describe('Detalle breve de la ruta realizada.'),
  observaciones: z.string().describe('Notas adicionales, novedades o extras.'),
});

export type ExtractVoucherOutput = z.infer<typeof ExtractVoucherOutputSchema>;

const voucherPrompt = ai.definePrompt({
  name: 'extractVoucherPrompt',
  input: { schema: ExtractVoucherInputSchema },
  output: { schema: ExtractVoucherOutputSchema },
  prompt: `Eres un experto en OCR Multimodal para vales de transporte. 
Tu misión es extraer TODOS los campos del vale sin omitir ninguno. 

REGLAS DE ORO:
1. Extrae CADA campo solicitado. Si está escrito a mano, analízalo con cuidado.
2. Si un campo no existe o es ilegible, devuelve "".
3. Identifica el número del vale (generalmente en rojo arriba a la derecha).
4. El centro de costos y el área suelen estar en la parte superior o media del formulario.
5. El nombre del pasajero y su cargo son vitales para la facturación.
6. NO INVENTES DATOS. Solo extrae lo que ves en la imagen.

Imagen del Vale: {{media url=photoDataUri}}`,
});

export async function extractVoucher(photoDataUri: string): Promise<ExtractVoucherOutput> {
  try {
    const { output } = await voucherPrompt({ photoDataUri });
    if (!output) throw new Error('No se pudo extraer la información del vale.');
    return output;
  } catch (error: any) {
    console.error('GENKIT_EXTRACT_ERROR:', error);
    throw new Error(error.message || 'Error al procesar el vale con IA.');
  }
}
