'use client';

import React, { useState, useEffect, useRef } from 'react';
import { 
  Camera, Smartphone, Loader2, CheckCircle2, 
  AlertCircle, History, Clock, 
  MapPin, User as UserIcon, Wallet,
  ImageIcon, Share2, 
  CheckSquare, Square, FileCheck, Eye,
  X
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogClose 
} from "@/components/ui/dialog";
import { extractVoucher, ExtractVoucherOutput } from '@/ai/flows/extract-voucher-flow';
import { cn } from '@/lib/utils';
import { useFirebase } from '@/firebase/provider';
import { 
  collection, query, where, getDocs, addDoc, serverTimestamp, 
  doc, onSnapshot, updateDoc, increment, Unsubscribe
} from 'firebase/firestore';
import { useRouter } from 'next/navigation';
import { registrarMovimiento, getGlobalConfig } from '@/lib/storage';
import { VOUCHER_FIELDS, DEFAULT_SURVEY_URL } from '@/lib/constants';

export default function ValeScanApp() {
  const router = useRouter();
  const { db, isReady } = useFirebase();
  const [mounted, setMounted] = useState(false);
  const [step, setStep] = useState<AppStep>('auth');
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const [logoTaps, setLogoTaps] = useState(0);
  const [driverDoc, setDriverDoc] = useState('');
  const [driverName, setDriverName] = useState('');
  const [currentDriver, setCurrentDriver] = useState<any>(null);
  const [config, setConfig] = useState<any>({
    costo_por_vale: 500,
    url_encuesta: "https://docs.google.com/forms/d/e/1FAIpQLSc4ag0R1orEVM7e0l-bP_pjQteL6X0jN7ORafj0sH1p9cW8rA/viewform",
    form_mapping: {}
  });

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [duplicateAlert, setDuplicateAlert] = useState<{ nombre: string; fecha: string } | null>(null);
  const [voucherData, setVoucherData] = useState<ExtractVoucherOutput>({
    numeroVale: '', cliente: '', horaInicio: '', horaFinal: '',
    solicitante: '', centroCostos: '', fecha: '', area: '',
    origen: '', destino: '', placa: '', usuarioNombre: '',
    usuarioIdentificacion: '', usuarioCargo: '', conductor: '', 
    descripcionServicio: '', observaciones: '',
    tipoVehiculo: '', valor: '', calificacion: '',
    peajes: '', tiempoEspera: ''
  });

  const [history, setHistory] = useState<any[]>([]);
  const [selectedVales, setSelectedVales] = useState<string[]>([]);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedVoucherDetail, setSelectedVoucherDetail] = useState<any | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileGalleryRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isReady || !db || !mounted) return;

    let unsubDriver: Unsubscribe | null = null;

    const init = async () => {
      try {
        const cfg = await getGlobalConfig(db);
        setConfig(cfg);

        const savedDriverStr = localStorage.getItem('valescan_current_driver');
        if (savedDriverStr) {
          const d = JSON.parse(savedDriverStr);
          unsubDriver = onSnapshot(doc(db, "conductores", d.id), (snap) => {
            if (snap.exists()) {
              const freshData = { id: snap.id, ...snap.data() };
              setCurrentDriver(freshData);
              if (freshData.status === 'aprobado') {
                if (step === 'auth') setStep('scan');
                loadHistory(freshData.documento);
              } else if (freshData.status === 'rechazado') {
                setError("Acceso denegado.");
                setStep('auth');
              } else {
                setStep('auth');
                setAuthMode('pending');
              }
            }
          });
        }
      } catch (err) {
        console.error("Initialization error:", err);
      }
    };

    init();
    return () => {
      if (unsubDriver) unsubDriver();
    };
  }, [isReady, db, mounted, step]);

  const loadHistory = async (docStr: string) => {
    if (!db) return;
    try {
      const q = query(collection(db, "vales"), where("conductorDoc", "==", docStr));
      const snapshot = await getDocs(q);
      const vales = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
      vales.sort((a: any, b: any) => {
        const timeA = a.fechaRegistro?.toMillis?.() || 0;
        const timeB = b.fechaRegistro?.toMillis?.() || 0;
        return timeB - timeA;
      });
      setHistory(vales);
    } catch (err) { 
      console.error("History load error:", err);
    }
  };

  const handleAuth = async () => {
    if (!db || !driverDoc) return;
    setLoading(true);
    setError(null);
    try {
      const q = query(collection(db, "conductores"), where("documento", "==", driverDoc));
      const snap = await getDocs(q);
      if (snap.empty) {
        setError("Conductor no encontrado. Regístrate primero.");
      } else {
        const d = { id: snap.docs[0].id, ...snap.docs[0].data() };
        localStorage.setItem('valescan_current_driver', JSON.stringify(d));
        setCurrentDriver(d);
      }
    } catch (err) {
      setError("Error al ingresar.");
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    if (!db || !driverDoc || !driverName) return;
    setLoading(true);
    setError(null);
    try {
      const q = query(collection(db, "conductores"), where("documento", "==", driverDoc));
      const snap = await getDocs(q);
      if (!snap.empty) {
        setError("Este documento ya está registrado.");
        return;
      }

      const docRef = await addDoc(collection(db, "conductores"), {
        nombre: driverName,
        documento: driverDoc,
        saldo: 0,
        status: 'pendiente',
        fechaRegistro: serverTimestamp()
      });

      const d = { id: docRef.id, nombre: driverName, documento: driverDoc, saldo: 0, status: 'pendiente' };
      localStorage.setItem('valescan_current_driver', JSON.stringify(d));
      setCurrentDriver(d);
      setAuthMode('pending');
    } catch (err) {
      setError("Error al registrarse.");
    } finally {
      setLoading(false);
    }
  };

  const compressImage = (file: File): Promise<string> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target?.result as string;
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 700;
          const scaleSize = MAX_WIDTH / img.width;
          canvas.width = MAX_WIDTH;
          canvas.height = img.height * scaleSize;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.7));
        };
      };
    });
  };

  const processFile = async (file: File) => {
    if (!currentDriver || (currentDriver.saldo || 0) < config.costo_por_vale) {
      alert(`Saldo insuficiente ($${currentDriver.saldo || 0}). Contacta con administración.`);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const compressedBase64 = await compressImage(file);
      setPreviewUrl(compressedBase64);
      
      const result = await extractVoucher(compressedBase64);
      setVoucherData({ ...result, conductor: currentDriver.nombre });
      
      if (db) {
        const qDup = query(collection(db, "vales"), where("numeroVale", "==", result.numeroVale));
        const snapDup = await getDocs(qDup);
        if (!snapDup.empty) {
          const d = snapDup.docs[0].data();
          setDuplicateAlert({ 
            nombre: d.conductorNombre || 'Otro conductor', 
            fecha: d.fechaRegistro?.toDate?.().toLocaleString() || 'Desconocida'
          });
        } else { 
          setDuplicateAlert(null); 
        }
      }
      setStep('review');
    } catch (err: any) { 
      setError("Error de lectura. Intenta una foto más clara.");
    } finally { 
      setLoading(false); 
    }
  };

  const getPreFilledUrl = () => {
    let baseUrl = config.url_encuesta?.trim() || "https://docs.google.com/forms/d/e/1FAIpQLSc4ag0R1orEVM7e0l-bP_pjQteL6X0jN7ORafj0sH1p9cW8rA/viewform";
    const queryParts: string[] = ['usp=pp_url'];
    const mapping = config.form_mapping || {};

    VOUCHER_FIELDS.forEach(field => {
      let entryId = mapping[field.id];
      if (entryId) {
        const val = (voucherData as any)[field.id];
        if (val) {
          queryParts.push(`${entryId.startsWith('entry.') ? entryId : 'entry.' + entryId}=${encodeURIComponent(val.toString())}`);
        }
      }
    });

    return `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}${queryParts.join('&')}`;
  };

  const handleOpenForm = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/prefill-form', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voucherData,
          formUrl: config.url_encuesta || "https://docs.google.com/forms/d/e/1FAIpQLSc4ag0R1orEVM7e0l-bP_pjQteL6X0jN7ORafj0sH1p9cW8rA/viewform"
        })
      });

      const data = await response.json();
      window.open(data.url || getPreFilledUrl(), '_blank');
      setStep('awaiting_form');
    } catch (err) {
      window.open(getPreFilledUrl(), '_blank');
      setStep('awaiting_form');
    } finally {
      setLoading(false);
    }
  };

  const handleFinalConfirm = async () => {
    if (!db || !currentDriver) return;
    setLoading(true);
    setError(null);
    try {
      await addDoc(collection(db, "vales"), {
        ...voucherData,
        fotoVoucher: previewUrl,
        textoRedactado: getNarrativeText(),
        conductorNombre: currentDriver.nombre,
        conductorDoc: currentDriver.documento,
        fechaRegistro: serverTimestamp()
      });

      const driverRef = doc(db, "conductores", currentDriver.id);
      await updateDoc(driverRef, {
        saldo: increment(-config.costo_por_vale)
      });

      await registrarMovimiento(db, {
        conductorDoc: currentDriver.documento,
        tipo: "descuento",
        monto: config.costo_por_vale,
        detalle: `Vale #${voucherData.numeroVale}`
      });

      await loadHistory(currentDriver.documento);
      setStep('success');
    } catch (err) {
      setError("Error al registrar el vale.");
    } finally {
      setLoading(false);
    }
  };

  const handleSharePlanilla = async () => {
    if (selectedVales.length === 0) {
      alert("Por favor, selecciona al menos un vale del historial.");
      return;
    }

    const selectedItems = history.filter(v => selectedVales.includes(v.id));
    setLoading(true);
    
    try {
      const { default: jsPDF } = await import('jspdf');
      const { default: autoTable } = await import('jspdf-autotable');

      const doc = new jsPDF('l', 'mm', 'a4');
      const generationDate = new Date().toLocaleString();
      
      doc.setFont("helvetica", "bold");
      doc.setFontSize(20);
      doc.text('PLANILLA DE SERVICIOS', 14, 22);
      
      doc.setFontSize(10);
      doc.setFont("helvetica", "normal");
      doc.text(`Conductor: ${currentDriver?.nombre || 'N/A'}`, 14, 32);
      doc.text(`Fecha de generación: ${generationDate}`, 14, 38);

      const tableData = selectedItems.map(v => {
        const fecha = v.fecha || '-';
        const origen = v.origen || '-';
        const destinoRaw = v.destino || '-';
        const destino = destinoRaw.toString().replace(/\s*\/\s*/g, '\n');
        const numeroVale = `#${v.numeroVale || '-'}`;
        const cliente = v.cliente || '-';
        const hora = v.horaInicio || '-';
        const peajes = v.peajes && v.peajes !== "0" && v.peajes !== "" ? `$${v.peajes}` : '-';
        const espera = v.tiempoEspera && v.tiempoEspera !== "0" && v.tiempoEspera !== "" ? v.tiempoEspera : '-';

        return [fecha, origen, destino, numeroVale, cliente, hora, peajes, espera];
      });

      autoTable(doc, {
        startY: 45,
        head: [['Fecha', 'Origen', 'Destino', 'N. Vale', 'Cliente', 'Hora', 'Peajes', 'T. Espera']],
        body: tableData,
        theme: 'grid',
        headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
        styles: { 
          fontSize: 8, 
          overflow: 'linebreak', 
          font: 'helvetica',
          cellPadding: 2,
          valign: 'middle' 
        },
        columnStyles: {
          0: { cellWidth: 22 },
          1: { cellWidth: 45 },
          2: { cellWidth: 80 },
          3: { cellWidth: 18 },
          4: { cellWidth: 30 },
          5: { cellWidth: 22 },
          6: { cellWidth: 20 },
          7: { cellWidth: 22 }
        }
      });

      const finalY = (doc as any).lastAutoTable?.finalY || 100;
      doc.setFont("helvetica", "bold");
      doc.text(`Total de servicios: ${selectedItems.length}`, 14, finalY + 10);

      const photos = selectedItems.filter(v => v.fotoVoucher);
      if (photos.length > 0) {
        doc.addPage('p', 'a4');
        doc.setFontSize(16);
        doc.text('Soporte fotográfico de vales', 14, 22);
        
        let yPos = 35;
        for (const v of photos) {
          if (yPos + 80 > 280) {
            doc.addPage('p', 'a4');
            yPos = 20;
          }
          
          doc.setFontSize(10);
          doc.text(`Vale #${v.numeroVale || 'S/N'}`, 14, yPos);
          try {
            if (v.fotoVoucher && v.fotoVoucher.startsWith('data:image')) {
              doc.addImage(v.fotoVoucher, 'JPEG', 14, yPos + 5, 80, 60);
              yPos += 75;
            }
          } catch (e) {
            console.error("Error al incluir imagen en PDF:", e);
            yPos += 15;
          }
        }
      }

      const pdfBlob = doc.output('blob');
      const pdfFileName = `Planilla_${(currentDriver?.nombre || 'Servicios').replace(/\s+/g, '_')}_${new Date().getTime()}.pdf`;
      const pdfFile = new File([pdfBlob], pdfFileName, { type: 'application/pdf' });

      // Acción de descarga directa garantizada como respaldo
      const triggerDownload = () => {
        const url = URL.createObjectURL(pdfBlob);
        const link = document.createElement('a');
        link.href = url;
        link.download = pdfFileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      };

      // Intentar compartir de forma nativa si está disponible
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
        try {
          await navigator.share({
            files: [pdfFile],
            title: 'Planilla de Servicios',
            text: `Planilla de servicios de ${currentDriver?.nombre || 'conductor'}`
          });
        } catch (shareErr: any) {
          if (shareErr.name !== 'AbortError') {
            triggerDownload();
          }
        }
      } else {
        triggerDownload();
      }

    } catch (err: any) {
      console.error("Error al generar planilla PDF:", err);
      alert("Error crítico al generar la planilla. Por favor, intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  };

  const toggleSelection = (id: string) => {
    setSelectedVales(prev => 
      prev.includes(id) ? prev.filter(v => v !== id) : [...prev, id]
    );
  };

  const getNarrativeText = () => {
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
    
    return parts.join(" ").replace(/\s+/g, " ").trim();
  };

  if (!mounted) return null;

  type AppStep = 'auth' | 'scan' | 'review' | 'awaiting_form' | 'success';
  type AuthMode = 'login' | 'register' | 'pending';

  return (
    <main className="min-h-screen bg-slate-950 text-slate-50 flex flex-col">
      <header className="h-16 px-4 flex items-center justify-between border-b border-slate-800 bg-slate-950/80 backdrop-blur-xl sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div onClick={() => setLogoTaps(prev => prev + 1 >= 3 ? (router.push('/admin'), 0) : prev + 1)} 
               className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center shadow-lg cursor-pointer">
            <Smartphone className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-black tracking-tight uppercase italic leading-none">ValeScan</h1>
            <span className="text-[9px] text-blue-500 font-bold uppercase">Lector de Vales</span>
          </div>
        </div>
        {step !== 'auth' && currentDriver && (
          <div className="flex items-center gap-3 bg-slate-900/50 px-3 py-1.5 rounded-full border border-slate-800">
            <div className="text-right">
              <p className="text-[8px] font-black uppercase text-slate-500">Saldo</p>
              <p className={cn("text-xs font-black", (currentDriver.saldo || 0) < config.costo_por_vale ? "text-red-500" : "text-green-500")}>
                ${currentDriver.saldo || 0}
              </p>
            </div>
            <Wallet className="w-4 h-4 text-blue-500" />
          </div>
        )}
      </header>

      <div className="flex-1 p-4 max-w-2xl mx-auto w-full">
        {error && <div className="mb-4 p-3 bg-red-500/10 border border-red-500/50 text-red-500 rounded-xl text-[10px] font-bold text-center">{error}</div>}

        {step === 'auth' && (
          <div className="py-12 flex flex-col items-center">
            <div className="w-20 h-20 bg-blue-600/10 rounded-full flex items-center justify-center mb-8"><Smartphone className="w-10 h-10 text-blue-500" /></div>
            {authMode === 'login' ? (
              <Card className="w-full bg-slate-900 border-slate-800">
                <CardHeader><CardTitle className="text-xl font-black text-center uppercase italic">Ingreso Conductor</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <Input type="number" placeholder="Documento" value={driverDoc} onChange={(e) => setDriverDoc(e.target.value)} className="h-14 text-xl text-center font-bold" />
                  <Button onClick={handleAuth} disabled={loading} className="w-full h-14 bg-blue-600 font-black italic uppercase">ENTRAR</Button>
                  <Button variant="link" onClick={() => setAuthMode('register')} className="w-full text-slate-500 text-xs uppercase font-bold">Registro</Button>
                </CardContent>
              </Card>
            ) : authMode === 'register' ? (
              <Card className="w-full bg-slate-900 border-slate-800">
                <CardHeader><CardTitle className="text-center font-black uppercase italic">REGISTRO</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <Input placeholder="Nombre Completo" value={driverName} onChange={(e) => setDriverName(e.target.value)} />
                  <Input type="number" placeholder="Documento" value={driverDoc} onChange={(e) => setDriverDoc(e.target.value)} />
                  <Button onClick={handleRegister} disabled={loading} className="w-full h-14 bg-green-600 font-black italic uppercase">SOLICITAR ACCESO</Button>
                  <Button variant="link" onClick={() => setAuthMode('login')} className="w-full text-slate-500 uppercase font-bold text-xs">Ya tengo cuenta</Button>
                </CardContent>
              </Card>
            ) : (
              <div className="text-center p-8 border-2 border-dashed border-slate-800 rounded-3xl">
                <Clock className="w-12 h-12 text-amber-500 mx-auto mb-4" />
                <h3 className="text-xl font-bold uppercase italic">Acceso Pendiente</h3>
                <p className="text-slate-500 text-xs uppercase font-bold mt-2 italic">Administración debe aprobar tu registro</p>
                <Button variant="ghost" onClick={() => { localStorage.removeItem('valescan_current_driver'); setStep('auth'); setAuthMode('login'); }} className="mt-4 text-xs">Cerrar Sesión</Button>
              </div>
            )}
          </div>
        )}

        {step === 'scan' && (
          <Tabs defaultValue="scanner" className="w-full">
            <TabsList className="grid w-full grid-cols-2 bg-slate-900 mb-6">
              <TabsTrigger value="scanner" className="font-bold uppercase italic"><Camera className="w-4 h-4 mr-2"/> Escáner</TabsTrigger>
              <TabsTrigger value="history" className="font-bold uppercase italic"><History className="w-4 h-4 mr-2"/> Historial</TabsTrigger>
            </TabsList>
            
            <TabsContent value="scanner">
              {(currentDriver?.saldo || 0) < config.costo_por_vale ? (
                <div className="p-8 border-2 border-dashed border-red-500/30 rounded-[2.5rem] bg-red-500/5 text-center space-y-4">
                  <AlertCircle className="w-16 h-16 text-red-500 mx-auto" />
                  <h2 className="text-2xl font-black italic uppercase text-red-500">Saldo Insuficiente</h2>
                  <p className="text-slate-400 text-sm italic">Tu saldo es ${currentDriver?.saldo || 0}. Recarga para continuar.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className={cn(
                    "w-full aspect-[4/5] rounded-[2.5rem] border-2 border-dashed transition-all flex flex-col items-center justify-center",
                    loading ? "bg-slate-900/50 border-blue-500/50 cursor-wait" : "border-slate-800 bg-slate-900/30 cursor-pointer hover:border-blue-500"
                  )}
                       onClick={() => !loading && fileInputRef.current?.click()}>
                    {loading ? (
                      <Loader2 className="w-16 h-16 text-blue-500 mb-4 animate-spin" />
                    ) : (
                      <Camera className="w-16 h-16 text-blue-500 mb-4" />
                    )}
                    <h2 className="text-2xl font-black italic uppercase">
                      {loading ? "Leyendo..." : "Tomar Foto"}
                    </h2>
                    <input type="file" accept="image/*" capture="environment" className="hidden" ref={fileInputRef} onChange={(e) => e.target.files?.[0] && processFile(e.target.files[0])} disabled={loading} />
                  </div>
                  <Button 
                    variant="outline" 
                    disabled={loading}
                    className="w-full h-16 rounded-2xl border-slate-800 bg-slate-900/50 font-black italic uppercase" 
                    onClick={() => fileGalleryRef.current?.click()}
                  >
                    {loading ? (
                      <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                    ) : (
                      <ImageIcon className="w-5 h-5 mr-2" />
                    )}
                    Galería de Archivos
                    <input type="file" accept="image/*" className="hidden" ref={fileGalleryRef} onChange={(e) => e.target.files?.[0] && processFile(e.target.files[0])} disabled={loading} />
                  </Button>
                </div>
              )}
            </TabsContent>

            <TabsContent value="history" className="space-y-4 pb-20">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase italic text-slate-500">Vales Registrados</h3>
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setIsSelectionMode(!isSelectionMode)} className="text-[10px] font-bold uppercase">
                    {isSelectionMode ? 'Cancelar' : 'Seleccionar'}
                  </Button>
                  {isSelectionMode && (
                    <Button size="sm" onClick={handleSharePlanilla} disabled={loading} className="bg-green-600 h-8 text-[10px] font-black uppercase">
                      {loading ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Share2 className="w-3 h-3 mr-1" />}
                      Planilla ({selectedVales.length})
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                {history.length === 0 ? (
                  <div className="py-20 text-center text-slate-600 font-bold uppercase italic text-xs">Sin registros aún</div>
                ) : history.map(v => (
                  <div key={v.id} onClick={() => isSelectionMode && toggleSelection(v.id)} 
                       className={cn(
                         "bg-slate-900 border transition-all rounded-2xl overflow-hidden",
                         selectedVales.includes(v.id) ? "border-blue-500 bg-blue-500/5" : "border-slate-800"
                       )}>
                    <div className="p-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {isSelectionMode && (
                          <div className="flex-shrink-0">
                            {selectedVales.includes(v.id) ? <CheckSquare className="w-5 h-5 text-blue-500" /> : <Square className="w-5 h-5 text-slate-700" />}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-black text-blue-400 uppercase truncate">VALE #{v.numeroVale}</p>
                          <p className="text-[10px] font-bold text-slate-500 uppercase">{v.fecha}</p>
                        </div>
                      </div>
                      <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); setSelectedVoucherDetail(v); }} className="h-8 text-[10px] font-black uppercase italic text-blue-500 hover:text-blue-400">
                        <Eye className="w-3 h-3 mr-1" /> Ver
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </TabsContent>
          </Tabs>
        )}

        {loading && step !== 'scan' && (
          <div className="py-20 flex flex-col items-center gap-4">
            <Loader2 className="w-12 h-12 animate-spin text-blue-500" />
            <p className="text-xs font-black uppercase italic text-slate-500 animate-pulse">Procesando...</p>
          </div>
        )}

        {step === 'review' && !loading && (
          <div className="space-y-6 pb-24">
            {previewUrl && (
              <div className="relative rounded-[2rem] overflow-hidden border-2 border-slate-800 bg-slate-900 aspect-[4/3]">
                <img src={previewUrl} alt="Vista previa" className="w-full h-full object-contain" />
              </div>
            )}

            <div className="bg-slate-900/50 border border-slate-800 p-4 rounded-2xl">
              <p className="text-[10px] font-black text-blue-500 uppercase mb-2 italic">Resumen Narrativo</p>
              <p className="text-xs text-slate-200 italic leading-relaxed">
                {getNarrativeText()}
              </p>
            </div>

            {duplicateAlert && (
              <div className="bg-red-600/20 border border-red-600 p-4 rounded-2xl flex items-start gap-3">
                <AlertCircle className="text-red-600 w-5 h-5" />
                <div>
                  <p className="text-red-500 font-black uppercase text-xs">POSIBLE DUPLICADO</p>
                  <p className="text-[10px] text-red-300">Vale ya registrado por {duplicateAlert.nombre} el {duplicateAlert.fecha}.</p>
                </div>
              </div>
            )}
            
            <Card className="bg-slate-900 border-slate-800">
              <CardHeader className="p-4 border-b border-slate-800 flex flex-row items-center justify-between">
                <CardTitle className="text-sm font-black uppercase italic">Revisión de Extracción</CardTitle>
                <Badge variant="outline" className="text-[9px] uppercase">IA Multimodal</Badge>
              </CardHeader>
              <CardContent className="p-4 space-y-4">
                {VOUCHER_FIELDS.map((field) => (
                  <div key={field.id} className="space-y-1">
                    <Label className="text-[8px] font-black uppercase text-slate-500">{field.label}</Label>
                    <Input 
                      value={(voucherData as any)[field.id] || ''} 
                      onChange={(e) => setVoucherData({...voucherData, [field.id]: e.target.value})} 
                      placeholder={field.placeholder}
                      className="bg-slate-950 text-xs h-9 border-slate-800" 
                    />
                  </div>
                ))}
              </CardContent>
            </Card>

            <div className="fixed bottom-0 left-0 right-0 p-4 bg-slate-950/90 border-t border-slate-800 flex gap-3 backdrop-blur-md z-40">
              <Button variant="outline" onClick={() => setStep('scan')} className="flex-1 h-14 font-black uppercase rounded-2xl">Volver</Button>
              <Button disabled={!!duplicateAlert} onClick={handleOpenForm} className="flex-[2] h-14 bg-blue-600 font-black text-lg italic uppercase rounded-2xl shadow-lg shadow-blue-600/20">Guardar y Abrir</Button>
            </div>
          </div>
        )}

        {step === 'awaiting_form' && (
          <div className="py-12 flex flex-col items-center text-center gap-8">
            <div className="w-20 h-20 bg-blue-600/10 rounded-full flex items-center justify-center animate-pulse"><FileCheck className="w-10 h-10 text-blue-500" /></div>
            <div>
              <h2 className="text-xl font-black italic uppercase">¿Ya enviaste el formulario?</h2>
              <p className="text-slate-400 text-xs mt-2 italic px-4">Confirma para registrar en el historial.</p>
            </div>
            <div className="w-full space-y-3 px-4">
              <Button onClick={handleFinalConfirm} disabled={loading} className="w-full h-16 bg-green-600 font-black text-lg italic uppercase rounded-2xl">
                SÍ, YA LO ENVIÉ
              </Button>
              <Button variant="outline" onClick={() => setStep('review')} className="w-full h-14 border-slate-800 text-slate-500 uppercase font-bold text-xs italic rounded-2xl">
                NO, VOLVER A REVISAR
              </Button>
            </div>
          </div>
        )}

        {step === 'success' && (
          <div className="py-20 flex flex-col items-center text-center gap-6">
            <div className="w-20 h-20 bg-green-500/10 rounded-full flex items-center justify-center text-green-500"><CheckCircle2 className="w-12 h-12" /></div>
            <h2 className="text-2xl font-black italic uppercase">¡ÉXITO!</h2>
            <p className="text-slate-400 text-sm italic">Vale registrado correctamente.</p>
            <Button onClick={() => setStep('scan')} className="w-full h-14 bg-white text-slate-950 font-black italic rounded-2xl uppercase">Nuevo Escaneo</Button>
          </div>
        )}
      </div>

      <Dialog open={!!selectedVoucherDetail} onOpenChange={(open) => !open && setSelectedVoucherDetail(null)}>
        <DialogContent className="bg-slate-950 border-slate-800 text-slate-50 max-w-lg max-h-[90vh] overflow-y-auto p-0 rounded-3xl">
          <div className="sticky top-0 bg-slate-950/80 backdrop-blur-md p-4 border-b border-slate-800 flex items-center justify-between z-10">
            <DialogTitle className="text-lg font-black uppercase italic">Detalle de Vale</DialogTitle>
            <DialogClose className="w-8 h-8 flex items-center justify-center bg-slate-900 rounded-full text-slate-400">
              <X className="w-4 h-4" />
            </DialogClose>
          </div>
          
          {selectedVoucherDetail && (
            <div className="p-4 space-y-6">
              {selectedVoucherDetail.fotoVoucher && (
                <div className="rounded-2xl overflow-hidden border border-slate-800 bg-slate-900 aspect-[4/3]">
                  <img src={selectedVoucherDetail.fotoVoucher} alt="Foto Vale" className="w-full h-full object-contain" />
                </div>
              )}

              <div className="bg-blue-600/5 border border-blue-600/20 p-4 rounded-2xl">
                <p className="text-[10px] font-black text-blue-500 uppercase mb-2 italic">Resumen del Servicio</p>
                <p className="text-xs text-slate-200 italic leading-relaxed">
                  {selectedVoucherDetail.textoRedactado || "Sin resumen narrativo."}
                </p>
              </div>

              <div className="space-y-4">
                <p className="text-[10px] font-black text-slate-500 uppercase italic">Datos Técnicos</p>
                <div className="grid grid-cols-2 gap-3">
                  {VOUCHER_FIELDS.map((field) => (
                    <div key={field.id} className="bg-slate-900/50 p-2 rounded-xl border border-slate-900">
                      <p className="text-[8px] font-black text-slate-500 uppercase">{field.label}</p>
                      <p className="text-[10px] font-bold text-slate-300 mt-1 truncate">
                        {selectedVoucherDetail[field.id] || "---"}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}
