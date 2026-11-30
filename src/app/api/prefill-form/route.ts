import { NextResponse } from 'next/server';

/**
 * @fileOverview API avanzada para pre-llenado dinámico de Google Forms.
 * Implementa normalización de selecciones, formateo de fecha/hora, lógica de pasajeros
 * y coincidencia difusa para el campo Solicitante con soporte de opción "Otros".
 */

// Función de similitud de texto basada en la distancia de Levenshtein
function getSimilarity(s1: string, s2: string): number {
  const longer = s1.length > s2.length ? s1 : s2;
  const shorter = s1.length > s2.length ? s2 : s1;
  if (longer.length === 0) return 1.0;
  
  const editDistance = (str1: string, str2: string): number => {
    str1 = str1.toLowerCase();
    str2 = str2.toLowerCase();
    const costs = new Array();
    for (let i = 0; i <= str1.length; i++) {
      let lastValue = i;
      for (let j = 0; j <= str2.length; j++) {
        if (i === 0) costs[j] = j;
        else {
          if (j > 0) {
            let newValue = costs[j - 1];
            if (str1.charAt(i - 1) !== str2.charAt(j - 1))
              newValue = Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
            costs[j - 1] = lastValue;
            lastValue = newValue;
          }
        }
      }
      if (i > 0) costs[str2.length] = lastValue;
    }
    return costs[str2.length];
  };

  return (longer.length - editDistance(longer, shorter)) / longer.length;
}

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
      
      // REGLA: Búsqueda de Nombres de Pasajeros (Solo texto de nombres)
      const isNombrePasajeros = (title.includes("nombre") || title.includes("usuario") || title.includes("pasajero")) && 
                                (title.includes("pasajero") || title.includes("servicio") || title.includes("usuario")) && 
                                !isNumPasajeros && !isIdPasajeros &&
                                !title.startsWith("n.") && !title.startsWith("no.") &&
                                !title.includes("cantidad") && !title.includes("numero") && !title.includes("número") &&
                                !title.includes("id") && !title.includes("identificacion") && !title.includes("identificación");
      
      // REGLA: Hora de Salida Únicamente
      const isHoraSalida = title === "hora" || (title.includes("hora") && (title.includes("salida") || title.includes("inicio") || title.includes("recogida")));

      // REGLA: Solicitante (Regla específica para fuzzy matching y Otros)
      const isSolicitante = title.includes("solicitante") || title.includes("solicita") || title.includes("encargado");

      // REGLA: Peajes (Siempre 0)
      const isPeaje = title.includes("peaje") || title.includes("peajes");

      // REGLA: Sugerencia del servicio (0 si vacío, o texto del vale)
      const isSugerencia = title.includes("sugerencia") || title.includes("sugerencias");

      // REGLA: Descripción del Servicio (Consolidada con formato narrativo)
      const isDescripcion = (title.includes("descripcion") || title.includes("descripción") || title.includes("servicio")) && 
                            !title.includes("tipo") && !title.includes("calificacion") && !title.includes("precio") && !title.includes("valor") &&
                            !title.includes("peaje") && !title.includes("sugerencia");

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
      } else if (isSolicitante) {
        matchedKey = "solicitante";
      } else if (isPeaje) {
        customValue = "0";
      } else if (isSugerencia) {
        const sugg = (voucherData.observaciones || "").trim();
        customValue = sugg.length > 0 ? sugg : "0";
      } else if (isDescripcion) {
        const parts = [];
        if (voucherData.fecha) parts.push(`El ${voucherData.fecha}`);
        if (voucherData.horaInicio) parts.push(`a las ${voucherData.horaInicio}`);
        parts.push(`se realizó el servicio de transporte`);
        if (voucherData.numeroVale) parts.push(`(vale ${voucherData.numeroVale})`);
        
        if (voucherData.cliente) {
          let clientPart = `para el cliente ${voucherData.cliente}`;
          if (voucherData.centroCostos) clientPart += ` (centro de costos ${voucherData.centroCostos})`;
          parts.push(clientPart);
        }

        if (voucherData.solicitante) {
          let solPart = `solicitado por ${voucherData.solicitante}`;
          if (voucherData.area) solPart += ` del área de ${voucherData.area}`;
          parts.push(solPart);
        }

        if (voucherData.placa) parts.push(`con vehículo de placa ${voucherData.placa}`);
        if (voucherData.conductor) parts.push(`conducido por ${voucherData.conductor}`);
        if (voucherData.origen) parts.push(`desde ${voucherData.origen}`);
        if (voucherData.destino) parts.push(`hasta ${voucherData.destino}`);

        const names = (voucherData.usuarioNombre || "").split(/[,/]| y /).filter((n: string) => n.trim().length > 0);
        const ids = (voucherData.usuarioIdentificacion || "").split(/[,/]| y /).filter((n: string) => n.trim().length > 0);
        const cargos = (voucherData.usuarioCargo || "").split(/[,/]| y /).filter((n: string) => n.trim().length > 0);

        if (names.length > 0) {
          let passText = `transportando a ${names.length} pasajeros: `;
          const passParts = names.map((name: string, i: number) => {
            let p = name.trim();
            const id = ids[i]?.trim();
            const cargo = cargos[i]?.trim();
            if (id || cargo) {
              p += ` (`;
              if (id) p += `ID ${id}`;
              if (id && cargo) p += `, `;
              if (cargo) p += cargo;
              p += `)`;
            }
            return p;
          });
          passText += passParts.join(" y ");
          parts.push(passText);
        }

        if (voucherData.horaFinal) parts.push(`con hora final ${voucherData.horaFinal}.`);
        customValue = parts.join(" ").replace(/\s+/g, " ").trim();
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
        let val = rawVal.toString().replace(/\r?\n|\r/g, " ").replace(/\s+/g, " ").trim();

        if (isSolicitante && optionsData && optionsData.length > 0) {
          const valNorm = normalizeDisplay(val);
          let bestMatch = null;
          let bestScore = 0;

          const validOptions = optionsData.filter((opt: any) => opt[0] && opt[0].trim() !== "");

          for (const opt of validOptions) {
            const optText = opt[0];
            const score = getSimilarity(valNorm, normalizeDisplay(optText));
            if (score > bestScore) {
              bestScore = score;
              bestMatch = optText;
            }
          }

          if (bestScore >= 0.75 && bestMatch) {
            params.set(`entry.${entryId}`, bestMatch);
          } else {
            params.set(`entry.${entryId}`, "__other_option__");
            params.set(`entry.${entryId}.other_option_response`, val);
          }
          continue; 
        }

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
            if (!optText) return false;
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
              opt[0] && (normalizeDisplay(val).includes(normalizeDisplay(opt[0])) || 
              normalizeDisplay(opt[0]).includes(normalizeDisplay(val)))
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
