
import { NextResponse } from 'next/server';

/**
 * @fileOverview API avanzada para pre-llenado dinámico de Google Forms.
 * Implementa normalización de selecciones, formateo de fecha/hora y limpieza de datos de pasajeros.
 */

export async function POST(request: Request) {
  try {
    const { voucherData, formUrl } = await request.json();

    if (!formUrl) {
      return NextResponse.json({ error: 'URL del formulario no proporcionada' }, { status: 400 });
    }

    const response = await fetch(formUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      }
    });

    if (!response.ok) {
      throw new Error(`No se pudo acceder al formulario: ${response.statusText}`);
    }

    const html = await response.text();
    const match = html.match(/var FB_PUBLIC_LOAD_DATA_ = (.*?);/);
    if (!match) {
      throw new Error('No se pudo encontrar la estructura de datos del formulario');
    }

    const formData = JSON.parse(match[1]);
    const items = formData[1][1]; 

    const params = new URLSearchParams();
    params.set('usp', 'pp_url');

    // Función para normalizar texto (quitar tildes y a minúsculas)
    const normalize = (str: string) => 
      str.toLowerCase()
         .normalize("NFD")
         .replace(/[\u0300-\u036f]/g, "")
         .trim();

    // Mapeo de términos para identificar campos
    const mappingTable: Record<string, string> = {
      "número": "numeroVale", "vale": "numeroVale", "nº": "numeroVale",
      "cliente": "cliente", "empresa": "cliente",
      "fecha": "fecha",
      "hora inicio": "horaInicio", "hora recogida": "horaInicio",
      "hora fin": "horaFinal", "hora final": "horaFinal", "hora destino": "horaFinal",
      "solicitante": "solicitante", "quién solicita": "solicitante",
      "centro de costos": "centroCostos", "centro costos": "centroCostos",
      "área": "area", "area": "area", "departamento": "area",
      "origen": "origen", "recogida": "origen",
      "destino": "destino", "llegada": "destino",
      "tipo de vehículo": "tipoVehiculo", "tipo vehiculo": "tipoVehiculo",
      "placa": "placa", "vehículo": "placa",
      "pasajero": "usuarioNombre", "nombre del pasajero": "usuarioNombre",
      "identificación": "usuarioIdentificacion", "id de los pasajeros": "usuarioIdentificacion", "documento": "usuarioIdentificacion",
      "número de pasajeros": "usuarioNombre", "cantidad de pasajeros": "usuarioNombre",
      "cargo": "usuarioCargo",
      "conductor": "conductor",
      "valor": "valor", "tarifa": "valor",
      "calificación": "calificacion",
      "descripción": "descripcionServicio", "ruta": "descripcionServicio",
      "observaciones": "observaciones"
    };

    for (const item of items) {
      const title = (item[1] || "").toLowerCase().trim();
      const entryId = item[4]?.[0]?.[0];
      const options = item[4]?.[0]?.[1]; // Lista de opciones si es selección

      if (!entryId) continue;

      let matchedKey = "";
      for (const [label, key] of Object.entries(mappingTable)) {
        if (title.includes(label)) {
          matchedKey = key;
          break;
        }
      }

      if (matchedKey && voucherData[matchedKey]) {
        let val = voucherData[matchedKey].toString().trim();

        // REGLA 3: Pasajeros (Sin nombres)
        if (title.includes("número") && title.includes("pasajero")) {
          const numbers = val.match(/\d+/g);
          val = numbers ? numbers[0] : "1";
        } else if (title.includes("identificación") || title.includes("id")) {
          const ids = val.match(/\d{5,}/g); // Busca secuencias de números de identificación
          val = ids ? ids.join(", ") : val;
        }

        // REGLA 2: Fecha y Hora nativos
        if (title.includes("fecha")) {
          // Intenta convertir DD/MM/AAAA a AAAA-MM-DD
          const dateMatch = val.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
          if (dateMatch) {
            const [_, d, m, y] = dateMatch;
            val = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
          }
        } else if (title.includes("hora")) {
          // Convierte a HH:MM 24h
          const timeMatch = val.match(/(\d{1,2}):(\d{2})\s*(AM|PM|am|pm)?/);
          if (timeMatch) {
            let [_, h, min, meridiem] = timeMatch;
            let hour = parseInt(h);
            if (meridiem) {
              if (meridiem.toLowerCase() === 'pm' && hour < 12) hour += 12;
              if (meridiem.toLowerCase() === 'am' && hour === 12) hour = 0;
            }
            val = `${hour.toString().padStart(2, '0')}:${min}`;
          }
        }

        // REGLA 1: Opciones de Selección
        if (options && options.length > 0) {
          const normalizedVal = normalize(val);
          const exactOption = options.find((opt: any) => normalize(opt[0]) === normalizedVal);
          
          if (exactOption) {
            params.set(`entry.${entryId}`, exactOption[0]);
          } else {
            // Si es un checkbox, podríamos buscar múltiples, pero aquí buscamos al menos la mejor coincidencia
            const partialMatch = options.find((opt: any) => normalizedVal.includes(normalize(opt[0])) || normalize(opt[0]).includes(normalizedVal));
            if (partialMatch) {
              params.set(`entry.${entryId}`, partialMatch[0]);
            }
          }
        } else {
          // Campo de texto normal
          params.set(`entry.${entryId}`, val);
        }
      }
    }

    const [baseUrl] = formUrl.split(/[?#]/);
    const finalUrl = `${baseUrl}?${params.toString()}`;

    return NextResponse.json({ url: finalUrl });

  } catch (error: any) {
    console.error('PREFILL_ERROR:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
