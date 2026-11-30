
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
         .replace(/[\s-]/g, "") // También quita espacios y guiones para comparaciones técnicas
         .trim();

    const normalizeDisplay = (str: string) => 
      str.toLowerCase()
         .normalize("NFD")
         .replace(/[\u0300-\u036f]/g, "")
         .trim();

    // Mapeo de términos para identificar campos (Búsqueda por palabras clave en títulos)
    const mappingTable: Record<string, string> = {
      "numero": "numeroVale", "nº": "numeroVale", "vale": "numeroVale",
      "cliente": "cliente", "empresa": "cliente",
      "fecha": "fecha",
      "solicitante": "solicitante", "solicita": "solicitante", "encargado": "solicitante",
      "centro de costos": "centroCostos", "centro costos": "centroCostos",
      "area": "area", "departamento": "area",
      "origen": "origen", "recogida": "origen",
      "destino": "destino", "llegada": "destino",
      "tipo de vehiculo": "tipoVehiculo", "tipo vehiculo": "tipoVehiculo",
      "placa": "placa", "vehiculo": "placa",
      "cargo": "usuarioCargo",
      "conductor": "conductor",
      "valor": "valor", "tarifa": "valor",
      "calificacion": "calificacion",
      "descripcion": "descripcionServicio", "ruta": "descripcionServicio",
      "observaciones": "observaciones"
    };

    for (const item of items) {
      const title = (item[1] || "").toLowerCase().trim();
      const entryId = item[4]?.[0]?.[0];
      const type = item[3]; // Tipo de campo (10 para hora)
      const options = item[4]?.[0]?.[1]; // Lista de opciones si es selección

      if (!entryId) continue;

      let matchedKey = "";

      // REGLA 3: Búsqueda amplia para pasajeros (Número e ID)
      const isNumPasajeros = (title.includes("numero") || title.includes("cantidad") || title.includes("total")) && (title.includes("pasajero") || title.includes("usuario"));
      const isIdPasajeros = (title.includes("id") || title.includes("identificacion") || title.includes("cedula") || title.includes("documento")) && (title.includes("pasajero") || title.includes("usuario"));
      
      if (isNumPasajeros) {
        matchedKey = "usuarioNombre"; // Usamos usuarioNombre como base pero solo enviaremos el número
      } else if (isIdPasajeros) {
        matchedKey = "usuarioIdentificacion";
      } else if (title.includes("hora") && (title.includes("inicio") || title.includes("inicial") || title.includes("recogida"))) {
        matchedKey = "horaInicio";
      } else if (title.includes("hora") && (title.includes("final") || title.includes("fin") || title.includes("destino") || title.includes("termina"))) {
        matchedKey = "horaFinal";
      } else {
        // Mapeo estándar por palabras clave
        for (const [label, key] of Object.entries(mappingTable)) {
          if (normalizeDisplay(title).includes(normalizeDisplay(label))) {
            matchedKey = key;
            break;
          }
        }
      }

      if (matchedKey && voucherData[matchedKey]) {
        let val = voucherData[matchedKey].toString().trim();

        // REGLA 3: Número de pasajeros (solo entero)
        if (isNumPasajeros) {
          const numbers = val.match(/\d+/g);
          val = numbers ? numbers[0] : "1";
        } 
        // REGLA 3: ID de pasajeros (solo números separados por coma)
        else if (isIdPasajeros) {
          const ids = val.match(/\d{5,}/g);
          val = ids ? ids.join(", ") : val;
        }

        // REGLA 1: Placas (Normalización técnica)
        if (matchedKey === "placa") {
          val = val.replace(/[\s-]/g, "").toUpperCase();
        }

        // REGLA 2: Fecha nativa
        if (title.includes("fecha")) {
          const dateMatch = val.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
          if (dateMatch) {
            const [_, d, m, y] = dateMatch;
            val = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
          }
        } 
        // REGLA 2: Hora nativa y texto
        else if (matchedKey === "horaInicio" || matchedKey === "horaFinal") {
          const timeMatch = val.match(/(\d{1,2}):(\d{2})\s*(AM|PM|am|pm)?/);
          if (timeMatch) {
            let [_, h, min, meridiem] = timeMatch;
            let hour = parseInt(h);
            if (meridiem) {
              if (meridiem.toLowerCase() === 'pm' && hour < 12) hour += 12;
              if (meridiem.toLowerCase() === 'am' && hour === 12) hour = 0;
            }
            const hStr = hour.toString().padStart(2, '0');
            const mStr = min.padStart(2, '0');
            val = `${hStr}:${mStr}`;
            
            // Si es tipo 10 (Hora nativa), enviamos componentes individuales
            if (type === 10) {
              params.set(`entry.${entryId}_hour`, hStr);
              params.set(`entry.${entryId}_minute`, mStr);
            }
          }
        }

        // REGLA 1: Opciones de Selección con sinónimos (Marcopolo/Superpolo) y normalización
        if (options && options.length > 0) {
          const normalizedVal = normalize(val);
          
          // Caso especial Marcopolo / Superpolo
          const isMarcopolo = normalizedVal.includes("marcopolo") || normalizedVal.includes("superpolo");

          const exactOption = options.find((opt: any) => {
            const optNorm = normalize(opt[0]);
            if (isMarcopolo && (optNorm.includes("marcopolo") || optNorm.includes("superpolo"))) return true;
            if (matchedKey === "placa" && normalize(opt[0]) === normalizedVal) return true;
            return optNorm === normalizedVal;
          });
          
          if (exactOption) {
            params.set(`entry.${entryId}`, exactOption[0]);
          } else {
            // Coincidencia parcial para solicitantes o nombres
            const partialMatch = options.find((opt: any) => 
              normalizeDisplay(val).includes(normalizeDisplay(opt[0])) || 
              normalizeDisplay(opt[0]).includes(normalizeDisplay(val))
            );
            if (partialMatch) {
              params.set(`entry.${entryId}`, partialMatch[0]);
            } else {
              params.set(`entry.${entryId}`, val); // Fallback a texto si no hay coincidencia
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
