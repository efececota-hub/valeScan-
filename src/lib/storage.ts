
"use client";

import { Firestore, doc, collection, getDoc, setDoc, addDoc, serverTimestamp } from "firebase/firestore";

export interface SystemConfig {
  costo_por_vale: number;
  url_encuesta: string;
  form_mapping: Record<string, string>;
}

export interface MovimientoSaldo {
  conductorDoc: string;
  tipo: "recarga" | "descuento";
  monto: number;
  fecha: any;
  detalle: string;
}

export const getGlobalConfig = async (db: Firestore): Promise<SystemConfig> => {
  try {
    const configRef = doc(db, "configuracion", "general");
    const snap = await getDoc(configRef);
    if (snap.exists()) {
      const data = snap.data();
      return {
        costo_por_vale: data.costo_por_vale || 500,
        url_encuesta: data.url_encuesta || 'https://forms.gle/zFs9UPsMoMXndHjK7',
        form_mapping: data.form_mapping || {}
      };
    }
    const defaultConfig = { 
      costo_por_vale: 500,
      url_encuesta: 'https://forms.gle/zFs9UPsMoMXndHjK7',
      form_mapping: {}
    };
    await setDoc(configRef, defaultConfig);
    return defaultConfig;
  } catch (err) {
    console.error("Error fetching config:", err);
    return { 
      costo_por_vale: 500, 
      url_encuesta: 'https://forms.gle/zFs9UPsMoMXndHjK7',
      form_mapping: {}
    };
  }
};

export const registrarMovimiento = async (db: Firestore, movimiento: Omit<MovimientoSaldo, "fecha">) => {
  try {
    await addDoc(collection(db, "movimientos_saldo"), {
      ...movimiento,
      fecha: serverTimestamp()
    });
  } catch (err) {
    console.error("Error logging movement:", err);
  }
};
