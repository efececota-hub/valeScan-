
import { NextResponse } from 'next/server';

/**
 * @fileOverview API para extraer dinámicamente los entry.XXXX de un Google Form
 * y generar una URL pre-llenada basada en los datos del vale.
 */

export async function POST(request: Request) {
  try {
    const { voucherData, formUrl } = await request.json();

    if (!formUrl) {
      return NextResponse.json({ error: 'URL del formulario no proporcionada' }, { status: 400 });
    }

    // 1. Descargar el HTML del formulario desde el servidor
    const response = await fetch(formUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      }
    });

    if (!response.ok) {
      throw new Error(`No se pudo acceder al formulario: ${response.statusText}`);
    }

    const html = await response.text();

    // 2. Extraer el script FB_PUBLIC_LOAD_DATA_ que contiene la estructura del form
    const match = html.match(/var FB_PUBLIC_LOAD_DATA_ = (.*?);/);
    if (!match) {
      throw new Error('No se pudo encontrar la estructura de datos del formulario');
    }

    const formData = JSON.parse(match[1]);
    const items = formData[1][1]; // Lista de preguntas/items del formulario

    const params = new URLSearchParams();
    params.set('usp', 'pp_url');

    // Mapeo de términos comunes en el formulario a las claves de voucherData
    const mappingTable: Record<string, string> = {
      "número": "numeroVale",
      "vale": "numeroVale",
      "nº": "numeroVale",
      "cliente": "cliente",
      "empresa": "cliente",
      "fecha": "fecha",
      "hora inicio": "horaInicio",
      "hora fin": "horaFinal",
      "hora final": "horaFinal",
      "solicitante": "solicitante",
      "centro de costos": "centroCostos",
      "centro costos": "centroCostos",
      "área": "area",
      "area": "area",
      "departamento": "area",
      "origen": "origen",
      "recogida": "origen",
      "destino": "destino",
      "tipo de vehículo": "tipoVehiculo",
      "tipo vehiculo": "tipoVehiculo",
      "placa": "placa",
      "nombre del pasajero": "usuarioNombre",
      "pasajero": "usuarioNombre",
      "usuario": "usuarioNombre",
      "identificación": "usuarioIdentificacion",
      "id": "usuarioIdentificacion",
      "documento": "usuarioIdentificacion",
      "cargo": "usuarioCargo",
      "conductor": "conductor",
      "valor": "valor",
      "precio": "valor",
      "monto": "valor",
      "calificación": "calificacion",
      "calificacion": "calificacion",
      "descripción": "descripcionServicio",
      "ruta": "descripcionServicio",
      "servicio": "descripcionServicio",
      "observaciones": "observaciones",
      "notas": "observaciones"
    };

    // 3. Emparejar preguntas con datos
    for (const item of items) {
      const title = (item[1] || "").toLowerCase().trim();
      const entryId = item[4]?.[0]?.[0];

      if (!entryId) continue;

      let matchedKey = "";
      for (const [label, key] of Object.entries(mappingTable)) {
        if (title.includes(label)) {
          matchedKey = key;
          break;
        }
      }

      if (matchedKey && voucherData[matchedKey]) {
        const val = voucherData[matchedKey].toString().trim();
        if (val) {
          params.set(`entry.${entryId}`, val);
        }
      }
    }

    // Construir URL final
    const [baseUrl] = formUrl.split(/[?#]/);
    const finalUrl = `${baseUrl}?${params.toString()}`;

    return NextResponse.json({ url: finalUrl });

  } catch (error: any) {
    console.error('PREFILL_ERROR:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
