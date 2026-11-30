import { NextResponse } from 'next/server';

/**
 * @fileOverview API avanzada para pre-llenado dinámico de Google Forms.
 * Implementa normalización de selecciones, formateo de fecha/hora y lógica específica para pasajeros.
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

    const normalize = (str: string) => 
      str.toLowerCase()
         .normalize("NFD")
         .replace(/[\u0300-\u036f]/g, "")
         .replace(/[\s-]/g, "")
         .trim();

    const normalizeDisplay = (str: string) => 
      str.toLowerCase()
         .normalize("NFD")
         .replace(/[\u0300-\u036f]/g, "")
         .trim();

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
      const type = item[3]; 
      const optionsData = item[4]?.[0]?.[1]; 

      if (!entryId) continue;

      let matchedKey = "";
      let customValue = null;

      // REGLA: Búsqueda de Número/Cantidad de Pasajeros (Cálculo por conteo de nombres)
      const isNumPasajeros = (
        (title.includes("numero") || title.includes("número") || title.includes("cantidad") || title.includes("total") || title.startsWith("n.") || title.startsWith("no.") || title.includes("n pasajeros")) && 
        (title.includes("pasajero") || title.includes("usuario"))
      ) && !title.includes("nombre") && !title.includes("id") && !title.includes("identificacion") && !title.includes("identificación");
      
      // REGLA: Búsqueda de ID de Pasajeros (Solo números)
      const isIdPasajeros = (title.includes("id") || title.includes("identificacion") || title.includes("identificación") || title.includes("cedula") || title.includes("cédula") || title.includes("documento")) && 
                            (title.includes("pasajero") || title.includes("usuario")) && 
                            !title.includes("nombre") && !title.includes("cantidad") && !title.includes("numero");
      
      // REGLA: Búsqueda de Nombres de Pasajeros (Solo texto de nombres) - Exclusión estricta de N. Pasajeros
      const isNombrePasajeros = (title.includes("nombre") || title.includes("usuario") || title.includes("pasajero")) && 
                                (title.includes("pasajero") || title.includes("servicio") || title.includes("usuario")) && 
                                !isNumPasajeros && !isIdPasajeros &&
                                !title.startsWith("n.") && !title.startsWith("no.") &&
                                !title.includes("cantidad") && !title.includes("numero") && !title.includes("número") &&
                                !title.includes("id") && !title.includes("identificacion") && !title.includes("identificación");
      
      // REGLA: Hora de Salida Únicamente (Título "Hora" o descriptivos)
      const isHoraSalida = title === "hora" || (title.includes("hora") && (title.includes("salida") || title.includes("inicio") || title.includes("recogida")));

      if (isNumPasajeros) {
        const namesStr = voucherData.usuarioNombre || "";
        const names = namesStr.split(/[,/]| y /).filter((n: string) => n.trim().length > 2);
        customValue = (names.length || 1).toString();
      } else if (isIdPasajeros) {
        const ids = (voucherData.usuarioIdentificacion || "").match(/\d{5,}/g);
        customValue = ids ? ids.join(", ") : "";
      } else if (isNombrePasajeros) {
        const namesOnly = (voucherData.usuarioNombre || "").replace(/\d{6,}/g, "").replace(/[,]\s*$/, "").trim();
        customValue = namesOnly;
      } else if (isHoraSalida) {
        matchedKey = "horaInicio";
      } else {
        for (const [label, key] of Object.entries(mappingTable)) {
          if (normalizeDisplay(title).includes(normalizeDisplay(label))) {
            matchedKey = key;
            break;
          }
        }
      }

      const rawVal = customValue !== null ? customValue : (matchedKey ? voucherData[matchedKey] : null);

      if (rawVal !== null && rawVal !== undefined) {
        let val = rawVal.toString().trim();

        if (matchedKey === "placa") {
          val = val.replace(/[\s-]/g, "").toUpperCase();
        }

        if (title.includes("fecha")) {
          const dateMatch = val.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
          if (dateMatch) {
            const [_, d, m, y] = dateMatch;
            val = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
          }
        } 
        else if (isHoraSalida) {
          // Normalizar separadores punto o espacio antes de procesar
          const normalizedTime = val.replace('.', ':').replace(/\s+/g, ' ');
          const timeMatch = normalizedTime.match(/(\d{1,2}):(\d{2})\s*(AM|PM|am|pm)?/i);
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
            
            // Si es campo nativo de Hora (Tipo 10), pre-llenar sub-campos de Google Forms
            if (type === 10) {
              params.set(`entry.${entryId}_hour`, hStr);
              params.set(`entry.${entryId}_minute`, mStr);
            }
          }
        }

        if (optionsData && optionsData.length > 0) {
          const normalizedVal = normalize(val);
          const isMarcopoloInput = normalizedVal.includes("marcopolo") || normalizedVal.includes("superpolo");

          const exactOption = optionsData.find((opt: any) => {
            const optText = opt[0];
            const optNorm = normalize(optText);
            if (isMarcopoloInput && (optNorm.includes("marcopolo") || optNorm.includes("superpolo"))) {
              return true;
            }
            return optNorm === normalizedVal;
          });
          
          if (exactOption) {
            params.set(`entry.${entryId}`, exactOption[0]);
          } else {
            const partialMatch = optionsData.find((opt: any) => 
              normalizeDisplay(val).includes(normalizeDisplay(opt[0])) || 
              normalizeDisplay(opt[0]).includes(normalizeDisplay(val))
            );
            params.set(`entry.${entryId}`, partialMatch ? partialMatch[0] : val);
          }
        } else {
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
